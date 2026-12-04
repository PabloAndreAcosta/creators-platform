/**
 * Självfakturor mot databasen: nummer, ögonblicksbild och underlag.
 *
 * Används av månadsunderlaget (framåt) och av den manuella rutten för
 * tidigare månader (/api/admin/self-invoices). Allt bakom
 * SWISH_SELF_INVOICE_ENABLED, och bara när partnerns uppgifter och
 * avtalsdatum finns (partner_self_invoice_settings).
 *
 * En sparad faktura (settlement_statements.self_invoice) genereras aldrig om.
 * Rättelse = kreditfaktura (inte byggd).
 */

import type { createAdminClient } from "@/lib/supabase/admin";
import type { Translate } from "@/lib/i18n/server";
import type { MonthlyStatement } from "./monthly-statement";
import { stockholmDate } from "./monthly-statement";
import {
  buildSelfInvoice,
  selfInvoiceIssueBlocked,
  settingsFromRow,
  type SelfInvoice,
  type SelfInvoiceEvening,
  type VatMode,
} from "./self-invoice";
import { isMissingTable } from "./swish-payout";

type Db = ReturnType<typeof createAdminClient>;

/** Kort- och Swish-rader ur ett månadsunderlag. */
export function eveningsFromStatement(statement: MonthlyStatement): SelfInvoiceEvening[] {
  return statement.rows.flatMap((r) => [
    { kind: "card" as const, eventDate: r.eventDate, title: r.title, paidOre: r.paidOre, transferIds: r.transferIds },
    {
      kind: "swish" as const,
      eventDate: r.eventDate,
      title: r.title,
      paidOre: r.swishPaidOre,
      vatOnTopOre: r.swishVatOnTopOre,
      transferIds: r.swishTransferIds,
    },
  ]);
}

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * Det som redan förts över via Stripe för partnerns kvällar i perioden:
 * ordinarie kortavräkning, kompletteringar och Swish-rader, med transfer-id.
 * Rör inga belopp — läser bara vad som betalats.
 */
export async function loadPaidEvenings(db: Db, partnerId: string, period: string): Promise<SelfInvoiceEvening[]> {
  const [y, m] = period.split("-").map(Number);
  const from = `${period}-01`;
  const to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;

  const { data: payouts, error } = await db
    .from("event_settlement_payouts")
    .select("listing_id, amount_ore, status, stripe_transfer_id, paid_at, listing:listings!inner(event_date, title)")
    .eq("partner_profile_id", partnerId)
    .gte("listing.event_date", from)
    .lt("listing.event_date", to);
  if (error) throw error;

  const byListing = new Map<string, SelfInvoiceEvening>();
  for (const p of payouts ?? []) {
    const l = one(p.listing as unknown as { event_date: string | null; title: string | null } | null);
    byListing.set(p.listing_id as string, {
      kind: "card",
      eventDate: (l?.event_date ?? "").slice(0, 10),
      title: l?.title ?? "",
      paidOre: p.status === "paid" ? (p.amount_ore as number) : 0,
      transferIds: p.status === "paid" && p.stripe_transfer_id ? [p.stripe_transfer_id as string] : [],
    });
  }
  const ids = [...byListing.keys()];
  if (ids.length) {
    const { data: supps } = await db
      .from("event_settlement_supplements")
      .select("listing_id, amount_ore, stripe_transfer_id, paid_at, seq")
      .in("listing_id", ids)
      .eq("status", "paid")
      .order("seq");
    for (const s of supps ?? []) {
      // Samma regel som månadsunderlaget: bara kompletteringar betalda senast i perioden.
      if (!s.paid_at || stockholmDate(s.paid_at as string).slice(0, 7) > period) continue;
      const e = byListing.get(s.listing_id as string)!;
      e.paidOre += s.amount_ore as number;
      if (s.stripe_transfer_id) e.transferIds.push(s.stripe_transfer_id as string);
    }
  }

  const out = [...byListing.values()];
  const { data: sw, error: swErr } = await db
    .from("event_settlement_swish_payouts")
    .select("listing_id, amount_ore, vat_on_top_ore, stripe_transfer_id, listing:listings!inner(event_date, title)")
    .eq("partner_profile_id", partnerId)
    .eq("status", "paid")
    .gte("listing.event_date", from)
    .lt("listing.event_date", to);
  if (swErr && !isMissingTable(swErr)) throw swErr;
  const swBy = new Map<string, SelfInvoiceEvening>();
  for (const r of sw ?? []) {
    const l = one(r.listing as unknown as { event_date: string | null; title: string | null } | null);
    const e = swBy.get(r.listing_id as string) ?? {
      kind: "swish" as const,
      eventDate: (l?.event_date ?? "").slice(0, 10),
      title: l?.title ?? "",
      paidOre: 0,
      vatOnTopOre: 0,
      transferIds: [],
    };
    e.paidOre += r.amount_ore as number;
    e.vatOnTopOre = (e.vatOnTopOre ?? 0) + ((r.vat_on_top_ore as number | null) ?? 0);
    if (r.stripe_transfer_id) e.transferIds.push(r.stripe_transfer_id as string);
    swBy.set(r.listing_id as string, e);
  }
  return [...out, ...swBy.values()];
}

export interface IssueResult {
  invoice?: SelfInvoice;
  /** Varför ingen faktura togs fram. */
  reason?: string;
  /** Ett redan sparat original återanvändes. */
  reused?: boolean;
}

/**
 * Tar fram självfakturan för en partner och månad.
 *
 * dryRun: bygg en förhandsvisning utan nummer och utan att spara något.
 * Annars: tilldela nummer (luckfritt, i databasen), spara ögonblicksbilden
 * en gång. Finns ett original returneras det oförändrat.
 */
export async function issueSelfInvoice(
  db: Db,
  opts: {
    partnerId: string;
    partnerName: string;
    period: string;
    issueDate: string;
    totals: unknown;
    evenings: readonly SelfInvoiceEvening[];
    t: Translate;
    dryRun?: boolean;
    vatModeOverride?: VatMode;
  },
): Promise<IssueResult> {
  const [{ data: settingsRow, error: setErr }, { data: saved, error: savedErr }] = await Promise.all([
    db.from("partner_self_invoice_settings").select("*").eq("partner_profile_id", opts.partnerId).maybeSingle(),
    db.from("settlement_statements").select("self_invoice").eq("partner_profile_id", opts.partnerId).eq("period", opts.period).maybeSingle(),
  ]);
  if (setErr) return { reason: isMissingTable(setErr) ? "migrationen är inte körd" : setErr.message };
  if (savedErr && !/self_invoice/.test(savedErr.message ?? "")) return { reason: savedErr.message };
  if (saved?.self_invoice) return { invoice: saved.self_invoice as SelfInvoice, reused: true };

  const settings = settingsFromRow(settingsRow as Record<string, unknown> | null);
  const blocked = selfInvoiceIssueBlocked(settings, opts.issueDate);
  if (blocked) return { reason: blocked };
  if (!opts.evenings.some((e) => e.paidOre > 0)) return { reason: "inget betalt via Stripe i perioden" };

  const build = (number: string) =>
    buildSelfInvoice({
      number,
      issueDate: opts.issueDate,
      period: opts.period,
      settings: settings!,
      partnerFallbackName: opts.partnerName,
      evenings: opts.evenings,
      vatModeOverride: opts.vatModeOverride,
      defaultDescription: (title, kind) =>
        opts.t(kind === "card" ? "selfInvoiceServiceCard" : "selfInvoiceServiceDefault", { title }),
    });

  if (opts.dryRun) return { invoice: build("(förhandsvisning)") };

  const { data: number, error: numErr } = await db.rpc("assign_self_invoice_number", {
    p_partner: opts.partnerId,
    p_period: opts.period,
    p_date: opts.issueDate,
    p_totals: opts.totals,
  });
  if (numErr || !number) return { reason: numErr?.message ?? "inget nummer (saknas inställningar?)" };

  const invoice = build(number as string);
  // Ögonblicksbilden sparas EN gång och skrivs aldrig över.
  const { error: saveErr } = await db
    .from("settlement_statements")
    .update({ self_invoice: invoice })
    .eq("partner_profile_id", opts.partnerId)
    .eq("period", opts.period)
    .is("self_invoice", null);
  if (saveErr) return { invoice, reason: `kunde inte spara: ${saveErr.message}` };
  return { invoice };
}
