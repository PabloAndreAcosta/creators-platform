import type { NextResponse } from "next/server";
import { birthDateOrNull } from "@/lib/bankid/birth-date";
import { signCookieValue } from "@/lib/signicat/crypto";
import { identityKey, parseIdMethod } from "@/lib/bankid/identity";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { computeAge } from "@/lib/age";
import type { BankIdVerifiedData } from "@/types/bankid";
import { findBankIdLoginTarget } from "@/lib/bankid/login";
import { signInServerSide, finishSignIn } from "@/lib/bankid/session";
import { gamesReturnUrl, gamesSecret, signGamesHandoff } from "@/lib/bankid/games-token";

/**
 * Det som händer när en BankID-legitimering är klar, oavsett leverantör.
 *
 * Signicat (callback-routen) och den direkta kopplingen mot BankID (collect-
 * routen) lämnar båda över hit, så att databasen får exakt samma fält och
 * spärren "ett personnummer per konto" gäller likadant för båda.
 * Flyttat oförändrat ur api/auth/bankid/callback/route.ts 2026-12-07.
 */

/** Den verifierade personen, i samma form som Signicats subject. */
export interface BankIdSubject {
  id?: string | null;
  firstName: string;
  lastName: string;
  name: string;
  dateOfBirth: string;
  nin?: { value?: string | null; issuingCountry?: string | null } | null;
}

/** Innehållet i den signerade bankid_session-cookien. */
export interface BankIdSessionData {
  sessionId: string;
  role: string;
  subcategory?: string;
  mode?: "signup" | "add" | "login" | "games";
  next?: string | null;
  ret?: string;
  method?: string;
}

/** Hur svaret byggs: redirect för callbacken, JSON för collect-routen. */
export type Respond = (url: string) => NextResponse;

export type BankIdStatus = "success" | "abort" | "error";

function clearSession(response: NextResponse): NextResponse {
  response.cookies.set("bankid_session", "", { path: "/", maxAge: 0 });
  return response;
}

/**
 * @param status    leverantörens utfall ("success", "abort" eller annat = fel)
 * @param getSubject hämtar den verifierade personen; null = misslyckad
 */
export async function finishBankId(
  sessionData: BankIdSessionData,
  status: string | null,
  getSubject: () => Promise<BankIdSubject | null>,
  baseUrl: string,
  respond: Respond,
): Promise<NextResponse> {
  if (sessionData.mode === "games") return finishGames(status, getSubject, sessionData.ret ?? "", respond);

  const isAddMode = sessionData.mode === "add";
  const isLoginMode = sessionData.mode === "login";
  const safeNext = typeof sessionData.next === "string" && sessionData.next.startsWith("/") && !sessionData.next.startsWith("//") ? sessionData.next : null;
  const errorBase = isAddMode
    ? `${baseUrl}/dashboard/profile`
    : isLoginMode
      ? `${baseUrl}/login`
      : `${baseUrl}/signup`;
  const done = (url: string) => clearSession(respond(url));

  if (status !== "success") {
    return done(`${errorBase}?bankid=${status === "abort" ? "aborted" : "failed"}`);
  }

  try {
    const subject = await getSubject();
    if (!subject) return done(`${errorBase}?bankid=failed`);

    const { firstName, lastName, name, dateOfBirth } = subject;

    if (sessionData.subcategory === "taxi_dancer") {
      const age = computeAge(dateOfBirth);
      if (age < 18) return done(`${errorBase}?bankid=age_restricted`);
    }

    // Svenskt personnummer, utländskt ID-nummer med landskod, eller Frejas
    // fasta användar-id för den som saknar nummer. Se lib/bankid/identity.ts.
    const hashedNin = identityKey(subject, parseIdMethod(sessionData.method));
    if (!hashedNin) return done(`${errorBase}?bankid=failed`);

    const admin = createAdminClient();

    // Fortsätt med BankID: finns ett konto kopplat loggas det in direkt, med en
    // session som skapas på servern. Annars går man vidare till att skapa ett
    // konto (/signup/bankid) med den verifierade identiteten i den signerade
    // bankid_verified-cookien, precis som vid vanlig BankID-registrering.
    if (isLoginMode) {
      const target = await findBankIdLoginTarget(admin, hashedNin);
      if (!target.ok && target.reason === "no_account") {
        const verified: BankIdVerifiedData = {
          name,
          firstName,
          lastName,
          dateOfBirth,
          hashedNin,
          verifiedAt: new Date().toISOString(),
          role:
            sessionData.role === "creator" || sessionData.role === "venue" ? sessionData.role : "customer",
          subcategory: sessionData.subcategory === "taxi_dancer" ? "taxi_dancer" : "general",
        };
        const createUrl = `${baseUrl}/signup/bankid${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`;
        const response = respond(createUrl);
        response.cookies.set("bankid_verified", signCookieValue(verified), {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 600,
        });
        return clearSession(response);
      }
      if (!target.ok) return done(`${errorBase}?bankid=${target.reason}`);

      await signInServerSide(admin, target.email);
      const response = clearSession(respond(`${baseUrl}${safeNext ?? "/app"}`));
      await finishSignIn(admin, response, { id: target.userId, email: target.email, emailProven: target.emailProven });
      return response;
    }

    let currentUserId: string | null = null;
    if (isAddMode) {
      const userClient = await createClient();
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return done(`${baseUrl}/login?bankid=unauthenticated`);
      currentUserId = user.id;
    }

    // Ett personnummer per konto.
    const dupQuery = admin
      .from("profiles")
      .select("id")
      .eq("bankid_personal_number", hashedNin);
    if (currentUserId) dupQuery.neq("id", currentUserId);
    const { data: existing } = await dupQuery.maybeSingle();

    if (existing) return done(`${errorBase}?bankid=duplicate`);

    if (isAddMode && currentUserId) {
      const { error: updateErr } = await admin
        .from("profiles")
        .update({
          bankid_personal_number: hashedNin,
          bankid_verified_at: new Date().toISOString(),
          bankid_name: name,
          bankid_birth_date: birthDateOrNull(dateOfBirth),
        })
        .eq("id", currentUserId);

      if (updateErr) {
        console.error("BankID add-mode update failed:", updateErr.message);
        return done(`${errorBase}?bankid=error`);
      }

      const successUrl = safeNext
        ? `${baseUrl}${safeNext}${safeNext.includes("?") ? "&" : "?"}bankid=success`
        : `${baseUrl}/dashboard/profile?bankid=success`;
      return done(successUrl);
    }

    const verifiedData: BankIdVerifiedData = {
      name,
      firstName,
      lastName,
      dateOfBirth,
      hashedNin,
      verifiedAt: new Date().toISOString(),
      role: sessionData.role as "creator" | "venue",
      subcategory:
        sessionData.subcategory === "taxi_dancer" ? "taxi_dancer" : "general",
    };

    const response = respond(`${baseUrl}/signup?bankid=success`);
    response.cookies.set("bankid_verified", signCookieValue(verifiedData), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return clearSession(response);
  } catch (err) {
    // Bara meddelandet: personnummer får aldrig hamna i loggen.
    console.error("BankID finish error:", err instanceof Error ? err.message : "unknown");
    return done(`${errorBase}?bankid=error`);
  }
}

/**
 * Legitimering för vuxenspelen på ushagames.se. Inget konto skapas och inget
 * sparas: BankID visar åldern, och spelaren skickas tillbaka med ett bevis
 * som bara säger "över 18". Se src/lib/bankid/games-token.ts.
 */
async function finishGames(
  status: string | null,
  getSubject: () => Promise<BankIdSubject | null>,
  ret: string,
  respond: Respond,
): Promise<NextResponse> {
  const back = (fragment: Parameters<typeof gamesReturnUrl>[1]) => clearSession(respond(gamesReturnUrl(ret, fragment)));
  if (status !== "success") return back({ fel: status === "abort" ? "avbrutet" : "fel" });

  try {
    const secret = gamesSecret();
    if (!secret) return back({ fel: "fel" });
    const subject = await getSubject();
    if (!subject) return back({ fel: "fel" });
    const age = computeAge(subject.dateOfBirth);
    if (Number.isNaN(age)) return back({ fel: "fel" });
    if (age < 18) return back({ fel: "under18" });
    return back({ legitimering: signGamesHandoff(secret) });
  } catch (err) {
    console.error("BankID games callback error:", err instanceof Error ? err.message : err);
    return back({ fel: "fel" });
  }
}
