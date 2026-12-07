import { NextRequest, NextResponse } from "next/server";
import { signCookieValue } from "@/lib/signicat/crypto";
import { frejaEnabled, parseIdMethod } from "@/lib/bankid/identity";
import { bankIdProvider, setOrderCookie, startIdentification } from "@/lib/bankid/provider";
import { createClient } from "@/lib/supabase/server";

// Den direkta BankID-kopplingen använder klientcertifikat (mTLS) via Node.
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { role, subcategory, mode, next, method: rawMethod } = await req.json();
    const method = parseIdMethod(rawMethod);
    // Freja går bara via Signicat; den direkta kopplingen är Mobilt BankID.
    if (method === "freja" && (!frejaEnabled() || bankIdProvider() === "direct")) {
      return NextResponse.json({ error: "Freja eID är inte tillgängligt ännu." }, { status: 400 });
    }

    const resolvedMode: "signup" | "add" | "login" =
      mode === "add" ? "add" : mode === "login" ? "login" : "signup";

    // Varje start skapar en session hos Signicat; begränsa per IP.
    const { rateLimit, getRateLimitKey } = await import("@/lib/rate-limit");
    const rl = rateLimit(getRateLimitKey(req, "bankid-start"), 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "För många försök. Försök igen om en stund." }, { status: 429 });
    }

    // Vid registrering avgör rollen vilket konto som skapas. När ett befintligt
    // konto verifierar sig ("add") används rollen inte alls — callbacken skriver
    // bara BankID-fälten — så där får även Publik-konton verifiera sig, t.ex.
    // taxidansare som måste ha Mobilt BankID.
    const allowedRoles = resolvedMode === "add" ? ["creator", "venue", "customer"] : ["creator", "venue"];
    // "login" betyder fortsätt med BankID: ett befintligt konto loggas in,
    // annars skapas ett nytt med rollen som valdes (Publik om ingen valts).
    if (resolvedMode === "login" ? role != null && !["customer", "creator", "venue"].includes(role) : !role || !allowedRoles.includes(role)) {
      return NextResponse.json(
        { error: "Ogiltig roll" },
        { status: 400 }
      );
    }

    const resolvedSubcategory =
      role === "creator" && subcategory === "taxi_dancer"
        ? "taxi_dancer"
        : "general";

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
    // Läget "add": ordern binds till den inloggade användaren.
    let uid: string | null = null;
    if (resolvedMode === "add" && bankIdProvider() === "direct") {
      const { data: { user } } = await (await createClient()).auth.getUser();
      if (!user) return NextResponse.json({ error: "Logga in och försök igen." }, { status: 401 });
      uid = user.id;
    }
    const session = await startIdentification(req, baseUrl, method, { uid });

    const response = NextResponse.json({
      authenticationUrl: session.authenticationUrl,
    });
    setOrderCookie(response, session);

    const safeNext = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : null;

    // Sign the cookie — it carries server-trusted role/mode/next that the
    // callback acts on, so it must not be attacker-forgeable plaintext.
    response.cookies.set("bankid_session", signCookieValue({
      sessionId: session.sessionId,
      role: resolvedMode === "login" ? role ?? "customer" : role,
      subcategory: resolvedSubcategory,
      mode: resolvedMode,
      next: safeNext,
      method,
    }), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return response;
  } catch (err) {
    console.error("BankID start error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Kunde inte starta BankID-verifiering. Försök igen." },
      { status: 500 }
    );
  }
}
