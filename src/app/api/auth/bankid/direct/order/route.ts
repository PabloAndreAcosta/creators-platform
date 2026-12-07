import { NextRequest, NextResponse } from "next/server";
import { loadDirect } from "@/lib/bankid/direct/collect";
import { qrData, qrSeconds } from "@/lib/bankid/direct/qr";
import { autoStartUrl } from "@/lib/bankid/direct/order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/bankid/direct/order
 * Aktuell QR-kod (byts varje sekund) och länken som öppnar BankID-appen på
 * samma enhet. Inget anrop till BankID; allt räknas ur den krypterade ordern.
 */
export async function GET(req: NextRequest) {
  const loaded = loadDirect(req);
  if (!loaded) return NextResponse.json({ error: "no_order" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { order } = loaded;
  return NextResponse.json(
    {
      qr: qrData(order.qrStartToken, order.qrStartSecret, qrSeconds(order.startedAt)),
      autoStartUrl: autoStartUrl(order.autoStartToken),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
