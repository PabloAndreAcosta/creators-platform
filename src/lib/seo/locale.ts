import { locales, type Locale } from "@/i18n/config";

/**
 * Den del av språkmodellen som middleware behöver. Egen fil utan next/headers,
 * så edge-bundlen inte drar med sig servermoduler. Modellen beskrivs i
 * ./metadata.ts.
 */

/** Header som middleware sätter när adressen hade ett giltigt ?lang=. */
export const URL_LANG_HEADER = "x-usha-url-lang";

/** Är värdet ett språk vi stöder? Används av ?lang-hanteringen. */
export function asLocale(value: string | null | undefined): Locale | null {
  return locales.includes(value as Locale) ? (value as Locale) : null;
}
