/**
 * Partnerns andel av Swish-försäljningen, utbetald via Stripe.
 *
 * Swish-pengarna landar på Usha AB:s konto i Nordea, inte hos Stripe. Partnerns
 * andel av dem betalades tidigare för hand via bank utifrån månadsunderlaget.
 * Nu förs den över från plattformens Stripe-saldo (en transfer utan
 * source_transaction) i samma nattkörning som kortandelen, men som en egen
 * rad i event_settlement_swish_payouts. Kortdelens lås och kompletteringar
 * rörs inte.
 *
 * Besluten här är rena funktioner. I/O ligger i run-swish-payouts.ts.
 *
 * Tre spärrar mot fel pengar:
 * - AV som standard (SWISH_PAYOUTS_ENABLED). Utan flaggan skrivs dry_run-rader.
 * - Startdatum (SWISH_PAYOUT_FROM). Äldre kvällar betalas aldrig automatiskt;
 *   backloggen kräver Pablos uttryckliga ja.
 * - Har månadsunderlaget för kvällens månad redan gått ut med "via bank" kan
 *   Ludvig ha betalat för hand. Då blockeras kvällen i stället för att riskera
 *   dubbelbetalning.
 */

import { feeBeforeSplit, splitEventRevenue, type Split } from "./split";
import { isPayoutDue, payoutBlockedReason, type PartnerPayoutProfile } from "./payout";
import type { SwishTotals } from "./swish";

/**
 * Första kväll som får betalas ut automatiskt. Satt efter införandet
 * (PR 2026-12-04) så att ingen kväll som redan står "via bank" i ett
 * underlag eller i backloggen (nov–3 dec, ca 2 790 kr) betalas en gång till.
 */
export const SWISH_PAYOUT_FROM = "2026-12-05";

/** Hela funktionen. AV om inte uttryckligen "true". */
export function swishPayoutsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SWISH_PAYOUTS_ENABLED === "true";
}

/**
 * Självfakturan i månadsunderlaget. Kräver att utbetalningarna är på OCH en
 * egen flagga, eftersom juristen ännu inte bekräftat kraven på dokumentet.
 */
export function swishSelfInvoiceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return swishPayoutsEnabled(env) && env.SWISH_SELF_INVOICE_ENABLED === "true";
}

/**
 * Startdatumet. SWISH_PAYOUT_FROM i miljön får bara flytta det FRAMÅT. Att
 * betala äldre kvällar (backloggen) är ett eget beslut och görs inte genom att
 * ändra en variabel.
 */
export function swishPayoutFrom(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.SWISH_PAYOUT_FROM?.trim();
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v > SWISH_PAYOUT_FROM) return v;
  return SWISH_PAYOUT_FROM;
}

/**
 * Stripe-grupp och idempotensnyckel: kväll + partner + typ "swish" + löpnummer.
 * Skild från kortdelens `settlement_<listing>` och kompletteringarnas `_k<seq>`
 * så att ingen av dem hittar den andras överföring som "redan gjord".
 */
export function swishTransferGroup(listingId: string, partnerId: string, seq: number): string {
  return `settlement_${listingId}_${partnerId}_swish_${seq}`;
}

/** Tidigare rad för kvällen. */
export interface SwishPayoutRow {
  id: string;
  seq: number;
  status: string; // pending | paid | failed | dry_run
  amount_ore: number;
}

export interface SwishPayoutInput {
  listingId: string;
  eventDate: string;
  today: string;
  payoutDelayDays: number;
  totals: SwishTotals;
  vatRate: number;
  partnerPercent: number;
  partner: PartnerPayoutProfile | null;
  existing: readonly SwishPayoutRow[];
  /** Har månadsunderlaget för kvällens månad redan skickats? */
  statementAlreadySent: boolean;
  from: string;
  live: boolean;
  /**
   * Moms ovanpå andelen (partnerinställning vat_mode = on_top), t.ex. 0.25.
   * 0 = dagens beteende, inget läggs på. Beslut Pablo 2026-12-04: Syre 25 %.
   */
  vatOnTopRate?: number;
}

/** Andelen med eventuell moms ovanpå. Avrundas till hela ören. */
export function withVatOnTop(partnerOre: number, rate: number | undefined): { dueOre: number; vatOnTopOre: number } {
  const r = rate && rate > 0 && rate < 1 ? rate : 0;
  const vatOnTopOre = Math.round(partnerOre * r);
  return { dueOre: partnerOre + vatOnTopOre, vatOnTopOre };
}

export type SwishPayoutDecision =
  /** Inget att göra i dag, med orsak (loggas inte som fel). */
  | { kind: "skip"; reason: string }
  /** Får inte betalas ut, men borde kunna: loggas som blockerad. */
  | { kind: "blocked"; reason: string; split: Split }
  /** Allt är betalt. */
  | { kind: "balanced"; split: Split }
  /** Partnern har fått mer än andelen. Rättas aldrig automatiskt. */
  | { kind: "overpaid"; split: Split; excessOre: number }
  /** En rad står kvar som pending/failed: försök igen med SAMMA nyckel och belopp. */
  | { kind: "retry"; row: SwishPayoutRow; split: Split }
  /** En torrkörd rad ska bli skarp, eller räknas om medan det är torrt. */
  | { kind: "promote"; row: SwishPayoutRow; split: Split; amountOre: number; alreadyPaidOre: number; dueOre: number; vatOnTopOre: number }
  /** Ny rad med nästa löpnummer. */
  | { kind: "new"; seq: number; split: Split; amountOre: number; alreadyPaidOre: number; dueOre: number; vatOnTopOre: number };

export function swishSplit(totals: SwishTotals, vatRate: number, partnerPercent: number, eventDate: string): Split {
  return splitEventRevenue({
    grossOre: totals.grossOre,
    refundedOre: totals.refundedOre,
    platformFeeOre: feeBeforeSplit(eventDate) ? (totals.platformFeeOre ?? 0) : 0,
    vatRate,
    partnerPercent,
  });
}

/**
 * Vad ska hända med kvällens Swish-andel? Ren funktion.
 */
export function decideSwishPayout(i: SwishPayoutInput): SwishPayoutDecision {
  if (!/^\d{4}-\d{2}-\d{2}/.test(i.eventDate)) return { kind: "skip", reason: "kvällen saknar datum" };
  const date = i.eventDate.slice(0, 10);
  if (date < i.from) return { kind: "skip", reason: `före startdatum ${i.from}` };
  if (!isPayoutDue(date, i.payoutDelayDays, i.today)) return { kind: "skip", reason: "inte förfallen" };

  const split = swishSplit(i.totals, i.vatRate, i.partnerPercent, date);

  // En rad som inte gått igenom tas om med sin egen nyckel och sitt eget
  // belopp. Ingen ny rad skapas förrän den är betald — annars kunde två
  // överföringar med olika nycklar gå för samma pengar.
  const open = i.existing.find((r) => r.status === "pending" || r.status === "failed");
  if (open) {
    if (!i.live) return { kind: "skip", reason: `rad ${open.seq} har status ${open.status}` };
    const blocked = payoutBlockedReason(i.partner);
    if (blocked) return { kind: "blocked", reason: blocked, split };
    return { kind: "retry", row: open, split };
  }

  const alreadyPaidOre = i.existing.filter((r) => r.status === "paid").reduce((n, r) => n + r.amount_ore, 0);
  const { dueOre, vatOnTopOre } = withVatOnTop(split.partnerOre, i.vatOnTopRate);
  const deltaOre = dueOre - alreadyPaidOre;

  if (deltaOre === 0) return { kind: "balanced", split };
  if (deltaOre < 0) return { kind: "overpaid", split, excessOre: -deltaOre };

  // Underlaget har gått ut med "via bank" för månaden: Ludvig kan ha betalat.
  if (i.statementAlreadySent) {
    return { kind: "blocked", reason: "månadsunderlaget har redan gått ut med Swish via bank, regleras för hand", split };
  }

  const blocked = payoutBlockedReason(i.partner);
  if (blocked) return { kind: "blocked", reason: blocked, split };

  const dry = i.existing.find((r) => r.status === "dry_run");
  if (dry) return { kind: "promote", row: dry, split, amountOre: deltaOre, alreadyPaidOre, dueOre, vatOnTopOre };

  const seq = i.existing.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
  return { kind: "new", seq, split, amountOre: deltaOre, alreadyPaidOre, dueOre, vatOnTopOre };
}

/** Saknas tabellen (migrationen inte körd)? Då ska koden tyst falla tillbaka. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|could not find the table/i.test(error.message ?? "")
  );
}
