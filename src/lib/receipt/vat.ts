import { parseVatRate, STANDARD_VAT_RATE } from "@/lib/stripe/vat";

/**
 * Momsen på ett kvitto, för betalningar som inte går genom Stripe (Swish).
 *
 * Kortköp får Stripes eget kvitto där momsen redan står. Ett Swish-köp får
 * bara vårt bekräftelsemejl, och utan momsraden duger det inte som underlag
 * för en köpare som ska dra av eller redovisa momsen.
 *
 * Beloppet är alltid INKLUSIVE moms (priset ändras aldrig av satsen):
 *   moms = belopp × sats / (1 + sats), avrundat till hela ören
 *   exkl. moms = belopp − moms  (så att raderna alltid går jämnt upp)
 *
 * Satsen kommer från den listing bokningen gäller (listings.vat_rate).
 * Saknas den gäller standardsatsen 25 %, samma som Stripe Tax räknar.
 * Klippkort och serier: bokningens egen listing, alltså kortets sats.
 */
export interface ReceiptVat {
  /** Satsen som bråk, t.ex. 0.06. */
  rate: number;
  /** Momsen i ören. */
  vatOre: number;
  /** Beloppet exklusive moms i ören. */
  netOre: number;
}

/**
 * Räknar fram momsraden. null när det inte finns något att redovisa:
 * okänt belopp, gratis (0 kr) eller ett negativt belopp.
 */
export function receiptVat(amountOre: number | null | undefined, vatRate: unknown): ReceiptVat | null {
  if (amountOre == null || !Number.isFinite(amountOre) || amountOre <= 0) return null;
  const rate = parseVatRate(vatRate) ?? STANDARD_VAT_RATE;
  // Räkna i heltal (hundradels procent) så att 0.06 inte blir 0.0599999…
  const bp = Math.round(rate * 10000);
  const total = Math.round(amountOre);
  const vatOre = Math.round((total * bp) / (10000 + bp));
  return { rate: bp / 10000, vatOre, netOre: total - vatOre };
}

/** Satsen som procenttal för kvittot: 0.06 → "6", 0.125 → "12,5". */
export function formatVatPercent(rate: number): string {
  return (Math.round(rate * 10000) / 100).toLocaleString("sv-SE", { maximumFractionDigits: 2 });
}

/** Ören som kronor med två decimaler, svensk gruppering: 736 → "7,36". */
export function formatOreAsSek(ore: number): string {
  return (ore / 100).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
