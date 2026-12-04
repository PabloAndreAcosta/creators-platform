import { NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { stockholmToday } from "@/lib/time";
import { swishSelfInvoiceEnabled } from "@/lib/settlements/swish-payout";
import { issueSelfInvoice, loadPaidEvenings } from "@/lib/settlements/self-invoice-store";
import { buildSelfInvoice, periodsBetween, settingsFromRow } from "@/lib/settlements/self-invoice";
import { getEmailIntl } from "@/lib/email/i18n";
import { resolveRecipientLocale } from "@/lib/i18n/recipient";

export const runtime = "nodejs";

/**
 * Självfakturor för TIDIGARE månader, manuellt utlöst (Pablo 2026-12-04:
 * Bacchis kortandel har betalats via Stripe sedan september utan faktura).
 *
 * POST { partnerId, from: "2026-09", to: "2026-11", dryRun?: boolean }
 * med Authorization: Bearer CRON_SECRET.
 *
 * - Bara med SWISH_SELF_INVOICE_ENABLED=true (som kräver SWISH_PAYOUTS_ENABLED).
 * - Bara när partnern har uppgifter och avtalsdatum i
 *   partner_self_invoice_settings, och utfärdandedagen inte ligger före avtalet.
 * - En faktura per månad. Raderna är det som REDAN förts över (transfer-id per
 *   kväll), betalt = överfört. Inga belopp ändras.
 * - Momsen räknas UR det betalda ("included") för gamla månader; momstillägget
 *   gäller bara framåt. Förhandsvisningen visar också hur det skulle se ut med
 *   momsen ovanpå (alternativ för Ludvig), utan att något sparas.
 * - Skickar inget mejl. Returnerar fakturorna; utskick görs av en människa.
 */
export async function POST(req: NextRequest) {
  if (!verifyCronAuth(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!swishSelfInvoiceEnabled()) return NextResponse.json({ error: "självfakturor är avstängda" }, { status: 409 });

  let body: { partnerId?: unknown; from?: unknown; to?: unknown; dryRun?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const partnerId = typeof body.partnerId === "string" ? body.partnerId : "";
  const from = typeof body.from === "string" ? body.from : "";
  const to = typeof body.to === "string" ? body.to : "";
  const dryRun = body.dryRun !== false; // förhandsvisning om inget annat sägs
  const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
  if (!partnerId || !isPeriod(from) || !isPeriod(to) || from > to) {
    return NextResponse.json({ error: "partnerId, from och to (YYYY-MM) krävs" }, { status: 400 });
  }

  const today = stockholmToday();
  // Bara avslutade månader.
  if (to >= today.slice(0, 7)) return NextResponse.json({ error: "bara avslutade månader" }, { status: 400 });

  const db = createAdminClient();
  const [{ data: partner }, { data: settingsRow }] = await Promise.all([
    db.from("profiles").select("full_name, company_name").eq("id", partnerId).maybeSingle(),
    db.from("partner_self_invoice_settings").select("*").eq("partner_profile_id", partnerId).maybeSingle(),
  ]);
  const partnerName = partner?.company_name || partner?.full_name || "partner";
  const { t } = await getEmailIntl(await resolveRecipientLocale({ userId: partnerId }));
  const settings = settingsFromRow(settingsRow as Record<string, unknown> | null);

  const results = [];
  for (const period of periodsBetween(from, to)) {
    const evenings = await loadPaidEvenings(db, partnerId, period);
    const res = await issueSelfInvoice(db, {
      partnerId,
      partnerName,
      period,
      issueDate: today,
      totals: { retro: true, paidOre: evenings.reduce((n, e) => n + e.paidOre, 0) },
      evenings,
      t,
      dryRun,
      vatModeOverride: "included",
    });
    // Alternativet "moms ovanpå" för samma månad, bara som förhandsvisning.
    const onTopPreview =
      settings && evenings.some((e) => e.paidOre > 0)
        ? buildSelfInvoice({
            number: "(alternativ: moms ovanpå)",
            issueDate: today,
            period,
            settings,
            partnerFallbackName: partnerName,
            evenings,
            vatModeOverride: "on_top",
            defaultDescription: (title, kind) =>
              t(kind === "card" ? "selfInvoiceServiceCard" : "selfInvoiceServiceDefault", { title }),
          }).totals
        : null;
    results.push({ period, ...res, onTopPreview });
  }

  console.log(`[self-invoices] ${partnerName} ${from}–${to} dryRun=${dryRun}: ${results.map((r) => `${r.period}:${r.invoice?.number ?? r.reason}`).join(", ")}`);
  return NextResponse.json({ ok: true, dryRun, results });
}
