import type { Metadata, MetadataRoute } from "next";
import { headers } from "next/headers";
import { locales, type Locale } from "@/i18n/config";
import { asLocale, URL_LANG_HEADER } from "./locale";

export { asLocale, URL_LANG_HEADER };

/**
 * Delade metadata-byggare för de publika sidorna.
 *
 * Två problem de löser:
 *
 * 1. **Canonical.** Samma innehåll nås ofta på flera adresser — en kväll bor på
 *    /event/<slug> men delas som /listing/<id>, en profil nås både som
 *    /creators/<id> och via kreatörens korta /<slug>. Utan en utpekad canonical
 *    väljer sökmotorn själv, och väljer ibland fel.
 *
 * 2. **Språk.** Sajten finns på svenska, engelska och spanska, men språket
 *    avgjordes bara av en cookie. En sökmotor har ingen cookie: den ser en enda
 *    språkversion och de andra två blir osynliga. `?lang=` ger varje språk en
 *    egen adress att peka ut med hreflang, utan att den vanliga besökarens
 *    upplevelse ändras.
 */
export const SITE_URL = "https://usha.se";

/**
 * Språkmodellen (en enda, här):
 *
 * - Den rena adressen är den svenska versionen och x-default. Utan ?lang
 *   avgör cookie/Accept-Language vad en människa ser, men en sökmotor skickar
 *   inget språk och får svenska (middleware + i18n/request.ts).
 * - Engelska och spanska har egna adresser: ?lang=en och ?lang=es.
 * - ?lang=sv är samma innehåll som den rena adressen och pekar dit med
 *   canonical. Annars blir det två svenska adresser som Google själv måste
 *   välja mellan ("Dubblett utan användarvald kanonisk sida").
 * - Varje språkversion är sin egen canonical. Pekar ?lang=en på den svenska
 *   adressen ignorerar Google hreflang och den engelska versionen försvinner.
 *
 * Ingen omdirigering: ?lang=sv svarar direkt, canonical gör jobbet.
 */
export const DEFAULT_SEO_LOCALE: Locale = "sv";

/** Adressen för en språkversion av en sida. */
export function localizedUrl(path: string, locale: Locale): string {
  const base = absoluteUrl(path);
  if (locale === DEFAULT_SEO_LOCALE) return base;
  return `${base}${base.includes("?") ? "&" : "?"}lang=${locale}`;
}

/** Språkvarianterna av en sida, plus x-default för den som saknar träff. */
export function languageAlternates(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of locales) out[l] = localizedUrl(path, l);
  out["x-default"] = absoluteUrl(path);
  return out;
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export type IndexableOptions = {
  /**
   * Sidan renderas alltid på ett språk oavsett ?lang (t.ex. ett evenemang där
   * värden låst språket). Då finns bara en version: canonical = ren adress,
   * inga hreflang-alternativ.
   */
  fixedLocale?: Locale | null;
};

/**
 * Canonical + hreflang för en indexerbar sida (ren funktion, testbar).
 *
 * `canonicalPath` är adressen vi vill ha indexerad — inte nödvändigtvis den
 * besökaren kom in på. `urlLocale` är språket ur ?lang= (null om inget).
 */
export function buildIndexable(
  canonicalPath: string,
  urlLocale: Locale | null,
  opts: IndexableOptions = {}
): Pick<Metadata, "alternates"> {
  if (opts.fixedLocale) {
    return { alternates: { canonical: absoluteUrl(canonicalPath) } };
  }
  return {
    alternates: {
      canonical: localizedUrl(canonicalPath, urlLocale ?? DEFAULT_SEO_LOCALE),
      languages: languageAlternates(canonicalPath),
    },
  };
}

/**
 * Det som sidorna använder i generateMetadata: läser ?lang från headern som
 * middleware satte och bygger canonical + hreflang. alternates slås inte
 * ihop mellan layout och sida i Next.js, så `alternates` sätts bara här.
 */
export async function indexablePage(
  canonicalPath: string,
  opts: IndexableOptions = {}
): Promise<Pick<Metadata, "alternates">> {
  const h = await headers();
  return buildIndexable(canonicalPath, asLocale(h.get(URL_LANG_HEADER)), opts);
}

type SitemapEntry = MetadataRoute.Sitemap[number];

/**
 * En sitemap-post per språkversion, alla med samma hreflang-uppsättning
 * (Google vill att varje version listar sig själv och de andra). En sida med
 * fast språk får en enda post utan alternativ.
 */
export function localizedSitemapEntries(
  entry: SitemapEntry,
  opts: IndexableOptions = {}
): SitemapEntry[] {
  if (opts.fixedLocale) return [entry];
  const path = entry.url.replace(SITE_URL, "") || "/";
  const alternates = { languages: languageAlternates(path) };
  return locales.map((l) => ({ ...entry, url: localizedUrl(path, l), alternates }));
}

/**
 * Sidor som inte hör hemma i ett sökresultat: kvitton, bekräftelselänkar,
 * inloggning, avregistrering. `follow` behålls så länkar därifrån ändå följs.
 */
export function notIndexable(): Pick<Metadata, "robots"> {
  return { robots: { index: false, follow: true } };
}

/** Sidor som varken ska indexeras eller följas (engångstokens, radering). */
export function privatePage(): Pick<Metadata, "robots"> {
  return { robots: { index: false, follow: false } };
}
