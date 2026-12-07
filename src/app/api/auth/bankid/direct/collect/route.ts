import { NextRequest, NextResponse } from "next/server";
import { BankIdApiError, bankIdCollect } from "@/lib/bankid/direct/client";
import { appBaseUrl, clearOrder, interpretCollect, loadDirect, noOrderRedirect, nonceMatches, parseLaunchMode } from "@/lib/bankid/direct/collect";
import { finishBankId } from "@/lib/bankid/finish";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * POST /api/auth/bankid/direct/collect  { launch: "qr" | "app", nonce?: string }
 *
 * Frågar BankID hur det går (sidan anropar var 2:a sekund). orderRef kommer
 * bara ur den krypterade cookien, aldrig från klienten. När ordern är klar
 * lämnas resultatet till lib/bankid/finish.ts – samma väg som Signicat – och
 * svaret säger vart webbläsaren ska.
 */
export async function POST(req: NextRequest) {
  const baseUrl = appBaseUrl(req);
  const body = (await req.json().catch(() => ({}))) as { launch?: unknown; nonce?: unknown };
  const launch = parseLaunchMode(body.launch);

  // Grovt skydd per IP (många kan legitimera sig samtidigt på samma wifi,
  // t.ex. ett evenemang: varje legitimering frågar 30 gånger i minuten).
  const { rateLimit, getRateLimitKey } = await import("@/lib/rate-limit");
  const tooMany = () => NextResponse.json({ status: "pending", hintKey: "hintInProgress" }, { status: 429, headers: noStore });
  if (!rateLimit(getRateLimitKey(req, "bankid-collect-ip"), 600, 60_000).allowed) return tooMany();

  const loaded = loadDirect(req);
  if (!loaded) {
    return clearOrder(NextResponse.json({ status: "failed", hintKey: "failExpired", redirect: noOrderRedirect(req, baseUrl) }, { headers: noStore }));
  }
  const { order, session } = loaded;

  // Den egentliga gränsen gäller ordern, inte nätet.
  if (!rateLimit(`bankid-collect-order:${order.sid}`, 60, 60_000).allowed) return tooMany();

  const finishAs = (status: "pending" | "failed" | "complete", hintKey?: string) => (url: string) =>
    clearOrder(NextResponse.json({ status, hintKey, redirect: url }, { headers: noStore }));

  // Fel nonce i returnUrl = någon annans eller en gammal länk. Avbryt.
  if (!nonceMatches(order, body.nonce)) {
    return finishBankId(session, "error", async () => null, baseUrl, finishAs("failed", "failUnknown"));
  }

  // Läget "add": samma inloggade användare som startade ordern.
  if (order.uid) {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (user?.id !== order.uid) {
      return finishBankId(session, "error", async () => null, baseUrl, finishAs("failed", "failUnknown"));
    }
  }

  let result;
  try {
    result = await bankIdCollect(order.orderRef);
  } catch (err) {
    // Ordern finns inte längre (utgången, redan hämtad): slut. Annars ett
    // tillfälligt fel hos BankID – sidan frågar igen om två sekunder.
    if (err instanceof BankIdApiError && (err.httpStatus === 404 || err.errorCode === "notFound" || err.errorCode === "invalidParameters")) {
      return finishBankId(session, "error", async () => null, baseUrl, finishAs("failed", "failExpired"));
    }
    console.error("BankID collect error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ status: "pending", hintKey: "failInternal" }, { headers: noStore });
  }

  const view = interpretCollect(result, launch);
  if (view.state === "pending") {
    return NextResponse.json({ status: "pending", hintKey: view.hintKey }, { headers: noStore });
  }
  if (view.state === "failed") {
    return finishBankId(session, view.finish, async () => null, baseUrl, finishAs("failed", view.hintKey));
  }
  return finishBankId(session, "success", async () => view.subject, baseUrl, finishAs("complete"));
}
