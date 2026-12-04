/**
 * Självfaktura för partnerns Swish-andel (förberedd, bakom
 * SWISH_SELF_INVOICE_ENABLED).
 *
 * Fälten följer juristens lista 2026-12-04 (17 kap. 24 § ML 2023:200):
 * utfärdandedatum, löpnummer i egen serie per partner, båda parters
 * momsregnr, namn och adress, tjänstens art och omfattning per kväll, datum
 * för varje kväll, belopp exkl. moms per momssats, momssats, momsbelopp och
 * ordet "Självfakturering". Vid momsfri tjänst hänvisas till 10 kap. 35 § ML
 * i stället för sats och belopp.
 *
 * Momsen per partner (vat_mode): Pablo 2026-12-04 — Syres moms läggs OVANPÅ
 * andelen (25 %). Med on_top innehåller den överförda Swish-raden redan
 * momsen (vat_on_top_ore); för äldre rader utan den räknas momsen ovanpå
 * och redovisas som återstående. Fakturan ändrar aldrig ett belopp själv.
 *
 * Inga gästuppgifter.
 */

/** Ushas uppgifter. Kommer från villkoren (s1Body) och sajtens JSON-LD. */
export const USHA_SELLER_PARTY = {
  name: "Usha AB",
  orgNumber: "559401-8326",
  vatNumber: "SE559401832601",
  address: "c/o Ludvig Acosta, Hornsbergs Strand 21, 112 16 Stockholm",
} as const;

export type VatMode = "included" | "on_top" | "exempt";

export interface PartnerSelfInvoiceSettings {
  seriesPrefix: string;
  vatNumber: string | null;
  legalName: string | null;
  address: string | null;
  vatMode: VatMode;
  vatRate: number;
  serviceDescription: string | null;
  agreementReference: string | null;
  agreementDate: string | null;
  objectionDays: number;
}

export interface SelfInvoiceEvening {
  /** Kortandel (event_settlement_payouts + kompletteringar) eller Swish-andel. Utelämnad = swish. */
  kind?: "card" | "swish";
  eventDate: string;
  title: string;
  /** Överfört via Stripe för kvällen (betalda rader). */
  paidOre: number;
  /** Därav moms ovanpå andelen (vat_on_top_ore). */
  vatOnTopOre?: number;
  transferIds: string[];
}

export interface SelfInvoiceLine {
  eventDate: string;
  description: string;
  exclVatOre: number;
  vatOre: number;
  totalOre: number;
  paidOre: number;
  transferIds: string[];
}

export interface SelfInvoice {
  marking: "Självfakturering";
  number: string;
  issueDate: string;
  period: string;
  /** Säljaren = partnern (fakturan utfärdas av köparen Usha för partnerns räkning). */
  seller: { name: string; vatNumber: string; address: string };
  buyer: { name: string; vatNumber: string; address: string; orgNumber: string };
  vatMode: VatMode;
  /** Null vid momsfri tjänst. */
  vatRate: number | null;
  exemptionReference: string | null;
  lines: SelfInvoiceLine[];
  totals: { exclVatOre: number; vatOre: number; totalOre: number; paidOre: number; remainingOre: number };
  agreement: { reference: string; date: string | null } | null;
  objectionDays: number;
}

export const EXEMPTION_REFERENCE = "10 kap. 35 § mervärdesskattelagen (2023:200)";

/** Saknas något obligatoriskt? Då skapas ingen självfaktura. */
export function selfInvoiceMissingFields(s: PartnerSelfInvoiceSettings | null): string[] {
  if (!s) return ["inställningar"];
  const missing: string[] = [];
  if (!s.seriesPrefix?.trim()) missing.push("serieprefix");
  if (!s.vatNumber?.trim()) missing.push("momsregistreringsnummer");
  if (!s.legalName?.trim()) missing.push("namn");
  if (!s.address?.trim()) missing.push("adress");
  return missing;
}

/**
 * Delar upp ett belopp i exkl. moms och moms enligt partnerns läge.
 * included: beloppet innehåller momsen (räknas ur). on_top: beloppet är exkl.
 * och momsen läggs ovanpå. exempt: ingen moms.
 */
export function vatBreakdown(amountOre: number, mode: VatMode, rate: number): { exclVatOre: number; vatOre: number; totalOre: number } {
  if (mode === "exempt" || rate <= 0) return { exclVatOre: amountOre, vatOre: 0, totalOre: amountOre };
  if (mode === "on_top") {
    const vatOre = Math.round(amountOre * rate);
    return { exclVatOre: amountOre, vatOre, totalOre: amountOre + vatOre };
  }
  const vatOre = Math.round(amountOre * (rate / (1 + rate)));
  return { exclVatOre: amountOre - vatOre, vatOre, totalOre: amountOre };
}

export function buildSelfInvoice(input: {
  number: string;
  issueDate: string;
  period: string;
  settings: PartnerSelfInvoiceSettings;
  partnerFallbackName: string;
  evenings: readonly SelfInvoiceEvening[];
  /** Tjänstens art, i mottagarens språk, om inställningen saknar egen text. */
  defaultDescription: (title: string, kind: "card" | "swish") => string;
  /**
   * Tvinga momsläge, t.ex. "included" för gamla månader: momstillägget gäller
   * bara framåt (Pablo 2026-12-04), och inget gammalt belopp ändras.
   */
  vatModeOverride?: VatMode;
}): SelfInvoice {
  const s = input.vatModeOverride ? { ...input.settings, vatMode: input.vatModeOverride } : input.settings;
  const lines: SelfInvoiceLine[] = input.evenings
    .filter((e) => e.paidOre > 0)
    .slice()
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || (a.kind ?? "swish").localeCompare(b.kind ?? "swish"))
    .map((e) => {
      // Med on_top och sparad moms ingår momsen redan i det överförda.
      const b =
        s.vatMode === "on_top" && (e.vatOnTopOre ?? 0) > 0
          ? { exclVatOre: e.paidOre - e.vatOnTopOre!, vatOre: e.vatOnTopOre!, totalOre: e.paidOre }
          : vatBreakdown(e.paidOre, s.vatMode, s.vatRate);
      return {
        eventDate: e.eventDate,
        description: s.serviceDescription
          ? `${s.serviceDescription} – ${e.title}`
          : input.defaultDescription(e.title, e.kind ?? "swish"),
        ...b,
        paidOre: e.paidOre,
        transferIds: e.transferIds,
      };
    });
  const sum = (f: (l: SelfInvoiceLine) => number) => lines.reduce((n, l) => n + f(l), 0);
  const totalOre = sum((l) => l.totalOre);
  const paidOre = sum((l) => l.paidOre);
  return {
    marking: "Självfakturering",
    number: input.number,
    issueDate: input.issueDate,
    period: input.period,
    seller: { name: s.legalName || input.partnerFallbackName, vatNumber: s.vatNumber ?? "", address: s.address ?? "" },
    buyer: { ...USHA_SELLER_PARTY },
    vatMode: s.vatMode,
    vatRate: s.vatMode === "exempt" ? null : s.vatRate,
    exemptionReference: s.vatMode === "exempt" ? EXEMPTION_REFERENCE : null,
    lines,
    totals: {
      exclVatOre: sum((l) => l.exclVatOre),
      vatOre: sum((l) => l.vatOre),
      totalOre,
      paidOre,
      remainingOre: Math.max(0, totalOre - paidOre),
    },
    agreement: s.agreementReference ? { reference: s.agreementReference, date: s.agreementDate } : null,
    objectionDays: s.objectionDays,
  };
}

/** Rad från partner_self_invoice_settings → inställningar. */
export function settingsFromRow(r: Record<string, unknown> | null | undefined): PartnerSelfInvoiceSettings | null {
  if (!r) return null;
  const mode = r.vat_mode === "on_top" || r.vat_mode === "exempt" ? r.vat_mode : "included";
  return {
    seriesPrefix: String(r.series_prefix ?? ""),
    vatNumber: (r.vat_number as string | null) ?? null,
    legalName: (r.legal_name as string | null) ?? null,
    address: (r.address as string | null) ?? null,
    vatMode: mode,
    vatRate: Number(r.vat_rate ?? 0.25),
    serviceDescription: (r.service_description as string | null) ?? null,
    agreementReference: (r.agreement_reference as string | null) ?? null,
    agreementDate: (r.agreement_date as string | null) ?? null,
    objectionDays: Number(r.objection_days ?? 14),
  };
}

/** Föregående och kommande månader mellan två perioder, inklusive båda. */
export function periodsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m === 13) { m = 1; y += 1; }
    if (out.length > 120) break;
  }
  return out;
}

/**
 * Får en självfaktura utfärdas? Kräver ett konfigurerat avtalsdatum
 * (överenskommelse om självfakturering) och att utfärdandedagen inte ligger
 * före det. Perioden som faktureras får ligga före avtalet — det är just
 * så tidigare månader (sep–nov 2026) tas fram i efterhand.
 */
export function selfInvoiceIssueBlocked(settings: PartnerSelfInvoiceSettings | null, issueDate: string): string | null {
  const missing = selfInvoiceMissingFields(settings);
  if (missing.length) return `saknar ${missing.join(", ")}`;
  if (!settings!.agreementDate) return "inget avtalsdatum för självfakturering";
  if (issueDate < settings!.agreementDate) return `avtalet gäller från ${settings!.agreementDate}`;
  return null;
}
