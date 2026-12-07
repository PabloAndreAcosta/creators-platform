import { NextRequest, NextResponse } from "next/server";
import { bankIdCancel } from "@/lib/bankid/direct/client";
import { appBaseUrl, clearOrder, loadDirect } from "@/lib/bankid/direct/collect";
import { finishBankId } from "@/lib/bankid/finish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/bankid/direct/cancel
 * Användaren tryckte Avbryt: ordern avbryts hos BankID och sidan skickas
 * tillbaka dit den kom ifrån med ?bankid=aborted.
 */
export async function POST(req: NextRequest) {
  const baseUrl = appBaseUrl(req);
  const loaded = loadDirect(req);
  if (!loaded) return clearOrder(NextResponse.json({ redirect: `${baseUrl}/signup?bankid=aborted` }));

  try {
    await bankIdCancel(loaded.order.orderRef);
  } catch (err) {
    // Redan klar eller utgången – avbrottet gäller ändå för oss.
    console.error("BankID cancel error:", err instanceof Error ? err.message : "unknown");
  }
  return finishBankId(loaded.session, "abort", async () => null, baseUrl, (url) =>
    clearOrder(NextResponse.json({ redirect: url }, { headers: { "Cache-Control": "no-store" } })),
  );
}
