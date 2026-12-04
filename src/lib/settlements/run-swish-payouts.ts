/**
 * Körningen som för över partnerns andel av Swish-försäljningen.
 *
 * Besluten ligger i swish-payout.ts. Samma ordning som run-payouts: raden
 * skrivs FÖRE överföringen (UNIQUE(listing_id, seq) är låset), en överföring
 * som redan gått hittas igen på transfer_group, och balance_insufficient
 * lämnar raden som pending till nästa natt.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/client";
import { destinationAccountId } from "./destination";
import { isDeferrable, stockholmToday } from "./payout";
import { swishTotalsByListing } from "./swish";
import {
  decideSwishPayout,
  isMissingTable,
  swishPayoutFrom,
  swishPayoutsEnabled,
  swishTransferGroup,
  type SwishPayoutRow,
} from "./swish-payout";
import type { Split } from "./split";

const TABLE = "event_settlement_swish_payouts";

export interface SwishPayoutRunResult {
  today: string;
  live: boolean;
  from: string;
  /** Migrationen inte körd: inget gjordes. */
  tableMissing: boolean;
  paid: number;
  dryRun: number;
  totalOre: number;
  blocked: { listingId: string; title: string; reason: string }[];
  deferred: { listingId: string; title: string; amountOre: number }[];
  failed: { listingId: string; title: string; error: string }[];
  overpaid: { listingId: string; title: string; excessOre: number }[];
  transfers: { title: string; eventDate: string; amountOre: number; transferId: string; partnerName: string; destinationAccountId: string | null }[];
}

interface ShareRow {
  listing_id: string;
  partner_percent: number;
  vat_rate: number | string;
  payout_delay_days: number;
  listing: { id: string; title: string | null; event_date: string | null } | null;
  partner: {
    id: string;
    full_name?: string | null;
    company_name?: string | null;
    stripe_account_id: string | null;
    company_verified_at: string | null;
    company_form: string | null;
    org_number: string | null;
    f_tax_verified_at: string | null;
    stripe_charges_enabled: boolean | null;
    stripe_payouts_enabled: boolean | null;
  } | null;
}

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

function splitColumns(s: Split, dueOre: number, vatOnTopOre: number) {
  return {
    gross_ore: s.grossOre,
    refunded_ore: s.refundedOre,
    platform_fee_ore: s.platformFeeOre,
    vat_ore: s.vatOre,
    basis_ore: s.basisOre,
    partner_percent: s.partnerPercent,
    vat_rate: s.vatRate,
    due_ore: dueOre,
    vat_on_top_ore: vatOnTopOre,
  };
}

export async function runSwishPayouts(now: Date = new Date()): Promise<SwishPayoutRunResult> {
  const db = createAdminClient();
  const today = stockholmToday(now);
  const live = swishPayoutsEnabled();
  const from = swishPayoutFrom();

  const result: SwishPayoutRunResult = {
    today, live, from, tableMissing: false,
    paid: 0, dryRun: 0, totalOre: 0,
    blocked: [], deferred: [], failed: [], overpaid: [], transfers: [],
  };

  // Finns tabellen? Annars är migrationen inte körd och vi gör ingenting.
  const probe = await db.from(TABLE).select("id").limit(1);
  if (probe.error) {
    if (isMissingTable(probe.error)) {
      result.tableMissing = true;
      return result;
    }
    throw new Error(`Kunde inte läsa ${TABLE}: ${probe.error.message}`);
  }

  const { data: shares, error } = await db
    .from("event_revenue_shares")
    .select(
      "listing_id, partner_percent, vat_rate, payout_delay_days, " +
        "listing:listings!listing_id!inner(id, title, event_date), " +
        "partner:profiles!partner_profile_id(id, full_name, company_name, stripe_account_id, company_verified_at, company_form, org_number, f_tax_verified_at, stripe_charges_enabled, stripe_payouts_enabled)"
    )
    .gte("listing.event_date", from);
  if (error) throw new Error(`Kunde inte läsa delningsavtal: ${error.message}`);

  const rows = ((shares ?? []) as unknown as ShareRow[])
    .map((s) => ({ ...s, listing: one(s.listing), partner: one(s.partner) }))
    .filter((s) => s.listing?.event_date && s.partner);
  if (rows.length === 0) return result;

  const totalsByListing = await swishTotalsByListing(db, rows.map((r) => r.listing!.id));
  const vatOnTop = await vatOnTopRates(db, [...new Set(rows.map((r) => r.partner!.id))]);

  for (const share of rows) {
    const listing = share.listing!;
    const partner = share.partner!;
    const totals = totalsByListing.get(listing.id);
    if (!totals) continue; // ingen Swish den kvällen
    const title = listing.title ?? "";
    const eventDate = listing.event_date!.slice(0, 10);

    const [{ data: existing, error: exErr }, { data: statement }] = await Promise.all([
      db.from(TABLE).select("id, seq, status, amount_ore").eq("listing_id", listing.id).order("seq"),
      db.from("settlement_statements")
        .select("internal_sent_at, partner_sent_at")
        .eq("partner_profile_id", partner.id)
        .eq("period", eventDate.slice(0, 7))
        .maybeSingle(),
    ]);
    if (exErr) {
      result.failed.push({ listingId: listing.id, title, error: exErr.message });
      continue;
    }

    const decision = decideSwishPayout({
      listingId: listing.id,
      eventDate,
      today,
      payoutDelayDays: share.payout_delay_days,
      totals,
      vatRate: Number(share.vat_rate),
      partnerPercent: Number(share.partner_percent),
      partner,
      existing: (existing ?? []) as SwishPayoutRow[],
      statementAlreadySent: !!(statement?.internal_sent_at || statement?.partner_sent_at),
      from,
      live,
      vatOnTopRate: vatOnTop.get(partner.id) ?? 0,
    });

    if (decision.kind === "skip" || decision.kind === "balanced") continue;
    if (decision.kind === "blocked") {
      result.blocked.push({ listingId: listing.id, title, reason: decision.reason });
      continue;
    }
    if (decision.kind === "overpaid") {
      result.overpaid.push({ listingId: listing.id, title, excessOre: decision.excessOre });
      continue;
    }

    let rowId: string;
    let seq: number;
    let amountOre: number;

    if (decision.kind === "retry") {
      rowId = decision.row.id;
      seq = decision.row.seq;
      amountOre = decision.row.amount_ore;
    } else if (decision.kind === "promote") {
      // Torrkörd rad: räkna om beloppen. Skarpt blir den "pending" (låset),
      // annars får den bara nya siffror.
      const { error: updErr } = await db
        .from(TABLE)
        .update({
          ...splitColumns(decision.split, decision.dueOre, decision.vatOnTopOre),
          status: live ? "pending" : "dry_run",
          amount_ore: decision.amountOre,
          previously_paid_ore: decision.alreadyPaidOre,
          tickets: totals.tickets,
          destination_account_id: partner.stripe_account_id ?? null,
        })
        .eq("id", decision.row.id)
        .eq("status", "dry_run");
      if (updErr) {
        result.failed.push({ listingId: listing.id, title, error: updErr.message });
        continue;
      }
      rowId = decision.row.id;
      seq = decision.row.seq;
      amountOre = decision.amountOre;
    } else {
      const { data: ins, error: insErr } = await db
        .from(TABLE)
        .insert({
          listing_id: listing.id,
          partner_profile_id: partner.id,
          seq: decision.seq,
          status: live ? "pending" : "dry_run",
          amount_ore: decision.amountOre,
          previously_paid_ore: decision.alreadyPaidOre,
          tickets: totals.tickets,
          destination_account_id: partner.stripe_account_id ?? null,
          ...splitColumns(decision.split, decision.dueOre, decision.vatOnTopOre),
        })
        .select("id")
        .single();
      if (insErr || !ins) {
        // 23505 = en annan körning hann före. Rätt utfall, inte ett fel.
        if (insErr?.code !== "23505") {
          result.failed.push({ listingId: listing.id, title, error: insErr?.message ?? "insert utan rad" });
        }
        continue;
      }
      rowId = ins.id as string;
      seq = decision.seq;
      amountOre = decision.amountOre;
    }

    if (!live) {
      result.dryRun += 1;
      result.totalOre += amountOre;
      continue;
    }

    const group = swishTransferGroup(listing.id, partner.id, seq);
    try {
      const stripe = getStripe();
      // Överföringen kan redan finnas om förra körningen dog efter Stripe men
      // före databasen. Idempotensnycklar lever ett dygn; gruppen för alltid.
      const prior = await stripe.transfers.list({ transfer_group: group, limit: 1 });
      const transfer =
        prior.data[0] ??
        (await stripe.transfers.create(
          {
            amount: amountOre,
            currency: "sek",
            destination: partner.stripe_account_id!,
            transfer_group: group,
            // Ingen source_transaction: Swish-pengarna finns inte i Stripe,
            // överföringen tas ur plattformens tillgängliga saldo.
            description: `Intäktsdelning Swish ${title} ${eventDate}`,
            metadata: {
              kind: "swish",
              listing_id: listing.id,
              partner_profile_id: partner.id,
              event_date: eventDate,
              seq: String(seq),
              partner_percent: String(share.partner_percent),
            },
          },
          { idempotencyKey: group }
        ));

      const dest = destinationAccountId(transfer.destination) ?? partner.stripe_account_id ?? null;
      await db
        .from(TABLE)
        .update({ status: "paid", stripe_transfer_id: transfer.id, destination_account_id: dest, paid_at: new Date().toISOString(), error: null })
        .eq("id", rowId);

      result.paid += 1;
      result.totalOre += amountOre;
      result.transfers.push({
        title,
        eventDate,
        amountOre,
        transferId: transfer.id,
        partnerName: partner.company_name || partner.full_name || "partner",
        destinationAccountId: dest,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (isDeferrable(e)) {
        // Saldot räcker inte. Raden står kvar som pending och tas om i morgon
        // med samma nyckel och samma belopp.
        await db.from(TABLE).update({ status: "pending", error: message }).eq("id", rowId);
        result.deferred.push({ listingId: listing.id, title, amountOre });
        continue;
      }
      await db.from(TABLE).update({ status: "failed", error: message }).eq("id", rowId);
      result.failed.push({ listingId: listing.id, title, error: message });
    }
  }

  return result;
}

/**
 * Moms ovanpå andelen per partner (partner_self_invoice_settings.vat_mode =
 * on_top). Saknas tabellen eller raden: 0, dagens beteende.
 */
export async function vatOnTopRates(
  db: ReturnType<typeof createAdminClient>,
  partnerIds: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (partnerIds.length === 0) return out;
  const { data, error } = await db
    .from("partner_self_invoice_settings")
    .select("partner_profile_id, vat_mode, vat_rate")
    .in("partner_profile_id", [...partnerIds]);
  if (error) {
    if (!isMissingTable(error)) console.error("[swish-payouts] kunde inte läsa partnerinställningar:", error);
    return out;
  }
  for (const r of data ?? []) {
    if (r.vat_mode === "on_top") out.set(r.partner_profile_id as string, Number(r.vat_rate));
  }
  return out;
}
