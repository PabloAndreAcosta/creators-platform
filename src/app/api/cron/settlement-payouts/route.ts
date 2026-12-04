import { NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron/auth";
import * as Sentry from "@sentry/nextjs";
import { runSettlementPayouts } from "@/lib/settlements/run-payouts";
import { runSwishPayouts, type SwishPayoutRunResult } from "@/lib/settlements/run-swish-payouts";
import { getResend, getFromEmail } from "@/lib/email/resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { stuckPayouts, trolligOrsak, FASTNAD_EFTER_DAGAR, type PayoutRow } from "@/lib/settlements/stuck";

/**
 * Vem som ska veta att pengar lämnat bolaget.
 *
 * Samma lista som övriga ekonomilarm, och den innehåller ägaren. Att hårdkoda
 * en enda adress här vore att ge en av två delägare insyn i utbetalningar.
 */
function recipients(): string[] {
  const raw = process.env.PLATFORM_SALE_ALERT_TO || "pablo.acosta@usha.se";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

const kr = (ore: number) => `${(ore / 100).toFixed(2)} kr`;

function esc(v: string) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Cron: för över partnerns andel för kvällar som varit.
 *
 * Körs en gång per dygn. Med payout_delay_days = 1 innebär det att pengarna går
 * dagen efter arrangemanget.
 *
 * Överföringar är avstängda tills SETTLEMENT_PAYOUTS_ENABLED=true. Dessförinnan
 * räknar jobbet ut allt och skriver en rad med status "dry_run" utan att flytta
 * pengar, så att beloppen går att jämföra mot Stripe innan det blir skarpt.
 */
/**
 * Mejlar om avräkningar som väntat för länge. Tyst när allt flyter — samma
 * princip som resten av jobbet: ett larm varje natt slutar läsas.
 */
async function larmaOmFastnade(): Promise<void> {
  const { data } = await createAdminClient()
    .from("event_settlement_payouts")
    .select("listing_id, status, amount_ore, created_at, error")
    .in("status", ["pending", "failed"]);

  const fastnade = stuckPayouts((data as PayoutRow[] | null) ?? []);
  if (fastnade.length === 0) return;

  const summa = fastnade.reduce((n, f) => n + f.amountOre, 0);
  const orsak = fastnade.map((f) => trolligOrsak(f.error)).find(Boolean);

  const rader = fastnade
    .map(
      (f) =>
        `<tr><td style="padding:6px 10px">${esc(f.listingId)}</td>` +
        `<td style="padding:6px 10px;text-align:right;white-space:nowrap">${kr(f.amountOre)}</td>` +
        `<td style="padding:6px 10px">${f.dagar} dygn</td>` +
        `<td style="padding:6px 10px;color:#666;font-size:12px">${esc(f.error ?? "")}</td></tr>`
    )
    .join("");

  const { error: mailError } = await getResend().emails.send({
    from: getFromEmail(),
    to: recipients(),
    subject: `Usha: ${kr(summa)} i avräkning har fastnat`,
    html:
      `<h2>Avräkningar som inte gått igenom</h2>` +
      `<p>${fastnade.length} utbetalning${fastnade.length === 1 ? "" : "ar"} har väntat ` +
      `mer än ${FASTNAD_EFTER_DAGAR} dygn. Partnern har alltså inte fått sina pengar.</p>` +
      (orsak ? `<p><strong>Trolig orsak:</strong> ${esc(orsak)}</p>` : "") +
      `<table style="border-collapse:collapse;font-family:system-ui,sans-serif;font-size:14px">${rader}</table>`,
  });

  if (mailError) console.error("[settlement-payouts] kunde inte larma om fastnade:", mailError);
}

/**
 * Loggar Swish-delen och larmar i Sentry när saldot inte räcker eller något
 * gick fel. Ett uppskjutet Swish-belopp löser sig INTE av sig självt som
 * kortdelen gör (pengarna kommer aldrig in i Stripe), så det larmas direkt.
 */
function logSwish(r: SwishPayoutRunResult): void {
  if (r.tableMissing) {
    console.log("[settlement-payouts] Swish: tabellen saknas (migrationen inte körd), hoppar över");
    return;
  }
  console.log(
    `[settlement-payouts] Swish ${r.today} live=${r.live} från=${r.from} ` +
      `betalda=${r.paid} torrkörda=${r.dryRun} blockerade=${r.blocked.length} ` +
      `uppskjutna=${r.deferred.length} misslyckade=${r.failed.length} överbetalda=${r.overpaid.length} ` +
      `summa=${(r.totalOre / 100).toFixed(2)} kr`
  );
  for (const b of r.blocked) console.log(`[settlement-payouts] Swish blockerad ${b.title}: ${b.reason}`);
  for (const o of r.overpaid) console.warn(`[settlement-payouts] Swish ÖVERBETALD ${o.title}: ${kr(o.excessOre)} för mycket, rättas för hand`);
  for (const d of r.deferred) {
    console.warn(`[settlement-payouts] Swish uppskjuten ${d.title}: ${kr(d.amountOre)}, Stripe-saldot räcker inte`);
    Sentry.captureMessage(`Swish-andel uppskjuten: Stripe-saldot räcker inte (${d.title}, ${kr(d.amountOre)})`, {
      level: "warning",
      tags: { cron: "settlement-payouts", part: "swish" },
      extra: { listingId: d.listingId },
    });
  }
  for (const f of r.failed) {
    console.error(`[settlement-payouts] Swish MISSLYCKAD ${f.title}: ${f.error}`);
    Sentry.captureMessage(`Swish-andel misslyckades: ${f.title}: ${f.error}`, {
      level: "error",
      tags: { cron: "settlement-payouts", part: "swish" },
      extra: { listingId: f.listingId },
    });
  }
}

export async function GET(req: NextRequest) {
  if (!verifyCronAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runSettlementPayouts();

    // Swish-andelen i samma körning men som egen del: ett fel här får inte
    // stoppa kortdelen, och kortdelens resultat får inte stoppa den här.
    let swish: SwishPayoutRunResult | null = null;
    try {
      swish = await runSwishPayouts();
      logSwish(swish);
    } catch (e) {
      console.error("[settlement-payouts] Swish-delen kraschade:", e);
      Sentry.captureException(e, { tags: { cron: "settlement-payouts", part: "swish" } });
    }

    console.log(
      `[settlement-payouts] ${result.today} live=${result.live} ` +
        `betalda=${result.paid} torrkörda=${result.dryRun} ` +
        `blockerade=${result.blocked.length} uppskjutna=${result.deferred.length} ` +
        `misslyckade=${result.failed.length} ` +
        `summa=${(result.totalOre / 100).toFixed(2)} kr`
    );
    for (const b of result.blocked) console.log(`[settlement-payouts] blockerad ${b.title}: ${b.reason}`);
    for (const d of result.deferred)
      console.log(`[settlement-payouts] uppskjuten ${d.title}: saldot räcker inte ännu, försöker igen i morgon`);
    for (const f of result.failed) console.error(`[settlement-payouts] MISSLYCKAD ${f.title}: ${f.error}`);

    // Pengar som lämnat bolaget ska inte bara hamna i en logg ingen läser.
    // Beskedet går bara när något faktiskt fördes över eller misslyckades —
    // en tyst natt är det normala och ska förbli tyst.
    const allTransfers = [
      ...result.transfers,
      ...(swish?.transfers ?? []).map((t) => ({ ...t, title: `${t.title} (Swish)` })),
    ];
    const allFailed = [...result.failed, ...(swish?.failed ?? []).map((f) => ({ ...f, title: `${f.title} (Swish)` }))];
    const allDeferred = result.deferred.length + (swish?.deferred.length ?? 0);
    if (allTransfers.length > 0 || allFailed.length > 0) {
      const rader = [
        ...allTransfers.map(
          (t) =>
            `<tr><td style="padding:6px 10px;white-space:nowrap">${esc(t.eventDate)}</td>` +
            `<td style="padding:6px 10px">${esc(t.title)}</td>` +
            `<td style="padding:6px 10px">${esc(t.partnerName)}</td>` +
            `<td style="padding:6px 10px;text-align:right;white-space:nowrap">${kr(t.amountOre)}</td>` +
            `<td style="padding:6px 10px;color:#666;font-size:12px">${esc(t.transferId)}<br>` +
            // Mottagarkontot står med sedan Bacchi frågade var 1 980 kr tog
            // vägen och ingen kunde svara. Nu finns svaret i inkorgen innan
            // frågan ställs.
            `${esc(t.destinationAccountId ?? "okänt konto")}</td></tr>`
        ),
        ...allFailed.map(
          (f) =>
            `<tr style="color:#b00"><td style="padding:6px 10px">—</td>` +
            `<td style="padding:6px 10px">${esc(f.title)}</td>` +
            `<td colspan="3" style="padding:6px 10px">MISSLYCKADES: ${esc(f.error)}</td></tr>`
        ),
      ].join("");

      const summa = allTransfers.reduce((n, t) => n + t.amountOre, 0);
      const { error: mailError } = await getResend().emails.send({
        from: getFromEmail(),
        to: recipients(),
        subject:
          allFailed.length > 0
            ? `Usha: avräkning med ${allFailed.length} misslyckad${allFailed.length === 1 ? "" : "e"}`
            : `Usha: ${kr(summa)} utbetalt i avräkning`,
        html:
          `<h2>Avräkning ${esc(result.today)}</h2>` +
          `<p>${allTransfers.length} överföring${allTransfers.length === 1 ? "" : "ar"}, ` +
          `totalt <strong>${kr(summa)}</strong>.</p>` +
          `<table style="border-collapse:collapse;font-family:system-ui,sans-serif;font-size:14px">${rader}</table>` +
          (allDeferred > 0
            ? `<p style="color:#666">${allDeferred} kväll${allDeferred === 1 ? "" : "ar"} ` +
              `väntar på att pengarna ska bli tillgängliga i Stripe. De tas om i morgon.</p>`
            : "") +
          `<p style="color:#666;font-size:12px">Beloppet är partnerns andel efter moms. ` +
          `Sista kolumnen är Stripe-överföringen och mottagarkontot. ` +
          `Mejlet skickas bara när något förts över eller misslyckats.</p>`,
      });

      if (mailError) console.error("[settlement-payouts] kunde inte skicka besked:", mailError);
    }

    // En uppskjuten rad tas om i morgon och larmar inte — rimligt, så länge
    // saldot faktiskt blir tillgängligt. Står Stripe på automatiska
    // utbetalningar sveps det till banken löpande, och då blir "i morgon"
    // aldrig. Raden ligger kvar som pending i evighet och partnern får inte
    // betalt, utan att någon får veta. Det här är kontrollen som skiljer
    // "uppskjuten i natt" från "fastnad". Se lib/settlements/stuck.ts.
    await larmaOmFastnade();

    return NextResponse.json({ ...result, swish });
  } catch (error) {
    console.error("[settlement-payouts] körningen kraschade:", error);
    return NextResponse.json({ error: "Settlement payout run failed" }, { status: 500 });
  }
}
