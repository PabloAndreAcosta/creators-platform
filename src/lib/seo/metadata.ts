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

/** Språk → og:locale. */
export const OG_LOCALE: Record<Locale, string> = { sv: "sv_SE", en: "en_US", es: "es_ES" };

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/**
 * Sidans delningskort utan `url` och `locale` – de två sätts av
 * buildIndexable så att og:url alltid är samma adress som canonical.
 */
export type ShareCard = OpenGraph extends infer T
  ? T extends unknown
    ? Omit<T, "url" | "locale">
    : never
  : never;

/**
 * Reservbilden för sidor utan eget delningskort (samma som app/opengraph-image).
 * Behövs eftersom openGraph ersätts per segment: en sida som får openGraph
 * (för og:url) tappar annars layoutens bild.
 */
export const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "Usha Platform — Skapa event, sälj biljetter, checka in i dörren",
};

export type IndexableOptions = {
  /**
   * Sidan renderas alltid på ett språk oavsett ?lang (t.ex. ett evenemang där
   * värden låst språket). Då finns bara en version: canonical = ren adress,
   * inga hreflang-alternativ.
   */
  fixedLocale?: Locale | null;
  /**
   * Sidans delningskort (titel, beskrivning, bild, typ). `url` och `locale`
   * får sidan inte sätta själv: Next.js slår inte ihop openGraph mellan
   * layout och sida, så de sätts här, från samma språkversion som canonical.
   * Saknar kortet `images` får sidan sajtens standardbild (DEFAULT_OG_IMAGE),
   * och utan `og` ärver kortet dessutom titel/beskrivning från sidans egen
   * title/description.
   */
  og?: ShareCard;
  /**
   * Rutten har en egen opengraph-image-fil (filkonventionen). Next lägger bara
   * på filens bild när sidans openGraph saknar nyckeln `images`, så då får
   * ingen reservbild läggas till – den skulle skugga filens bild.
   */
  ogImageFromFile?: boolean;
};

/** Språket som en sidas canonical pekar ut. */
function seoLocale(urlLocale: Locale | null, opts: IndexableOptions): Locale {
  return opts.fixedLocale ?? urlLocale ?? DEFAULT_SEO_LOCALE;
}

/**
 * Delningskortet för en språkversion: sidans eget kort + og:url (= canonical)
 * + og:locale. Plattformar som Facebook samlar delningar och gilla på og:url,
 * så den måste peka på exakt den version som visas.
 */
export function buildOpenGraph(
  canonicalUrl: string,
  urlLocale: Locale | null,
  opts: IndexableOptions = {}
): OpenGraph {
  const og: ShareCard = opts.og ?? {};
  const { images, ...card } = og as ShareCard & { images?: unknown };
  // Nyckeln `images` sätts bara när det finns en bild att visa: en tom nyckel
  // räcker för att Next ska hoppa över en opengraph-image-fil i rutten.
  const image = hasImages(images)
    ? { images }
    : opts.ogImageFromFile
      ? {}
      : { images: [DEFAULT_OG_IMAGE] };
  return {
    type: "website",
    siteName: "Usha Platform",
    ...card,
    ...image,
    url: canonicalUrl,
    locale: OG_LOCALE[seoLocale(urlLocale, opts)],
  } as OpenGraph;
}

function hasImages(images: unknown): boolean {
  if (images == null) return false;
  return Array.isArray(images) ? images.length > 0 : true;
}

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
): IndexableMetadata {
  if (opts.fixedLocale) {
    const canonical = absoluteUrl(canonicalPath);
    return {
      alternates: { canonical },
      openGraph: buildOpenGraph(canonical, urlLocale, opts),
    };
  }
  const canonical = localizedUrl(canonicalPath, seoLocale(urlLocale, opts));
  return {
    alternates: { canonical, languages: languageAlternates(canonicalPath) },
    openGraph: buildOpenGraph(canonical, urlLocale, opts),
  };
}

type IndexableMetadata = {
  alternates: NonNullable<Metadata["alternates"]>;
  openGraph: OpenGraph;
};

export type HeadLink = { rel: "canonical" | "alternate"; href: string; hrefLang?: string };

/** Startsidans head-taggar: <link>-taggarna plus og:url (samma som canonical). */
export type HomeHead = { links: HeadLink[]; ogUrl: string };

/**
 * Startsidans canonical + hreflang som färdiga <link>-taggar.
 *
 * Startsidan kan inte gå via `alternates` i metadata. Nexts resolver gör om
 * varje URL vars sökväg är "/" till bara origin och kastar frågesträngen
 * (next/dist/lib/metadata/resolvers/resolve-url.js:
 * `result.pathname === '/' ? result.origin : result.href`). Då blir
 * "https://usha.se/?lang=en" till "https://usha.se", och alla tre
 * språkversionerna pekar ut samma canonical och samma hreflang.
 *
 * Att nollställa metadataBase för sidan räddar länkarna men flyttar og:image
 * till Nexts reservbas (localhost/preview-domänen), så startsidan renderar
 * taggarna själv i stället. React 19 lyfter <link> och <meta> till <head>.
 * Samma modell, samma funktion (buildIndexable) – bara utan Nexts omskrivning.
 *
 * og:url har samma problem (openGraph.url går genom samma resolver), så den
 * renderas här också och startsidans openGraph saknar `url` – se
 * homeOpenGraph. Då blir det exakt en og:url-tagg.
 */
export function homeHeadLinks(urlLocale: Locale | null): HomeHead {
  const { alternates, openGraph } = buildIndexable("/", urlLocale);
  const links: HeadLink[] = [{ rel: "canonical", href: String(alternates.canonical) }];
  for (const [hrefLang, href] of Object.entries(alternates.languages ?? {})) {
    links.push({ rel: "alternate", hrefLang, href: String(href) });
  }
  return { links, ogUrl: String(openGraph.url) };
}

/** homeHeadLinks för den aktuella förfrågan (?lang från middleware-headern). */
export async function homeHeadLinksForRequest(): Promise<HomeHead> {
  const h = await headers();
  return homeHeadLinks(asLocale(h.get(URL_LANG_HEADER)));
}

/**
 * Startsidans openGraph: delningskortet + og:locale för språkversionen, men
 * utan `url` (den renderas i Home() via homeHeadLinksForRequest, eftersom
 * Next stryker ?lang ur en og:url på "/").
 */
export async function homeOpenGraph(og: ShareCard): Promise<OpenGraph> {
  const h = await headers();
  // Startsidans bild kommer från app/opengraph-image (filkonventionen).
  const { url: _url, ...rest } = buildIndexable("/", asLocale(h.get(URL_LANG_HEADER)), {
    og,
    ogImageFromFile: true,
  })
    .openGraph as OpenGraph & { url?: unknown };
  return rest as OpenGraph;
}

/**
 * Det som sidorna använder i generateMetadata: läser ?lang från headern som
 * middleware satte och bygger canonical + hreflang + openGraph (med og:url =
 * canonical). Varken alternates eller openGraph slås ihop mellan layout och
 * sida i Next.js, så båda sätts bara här – sidan lämnar sitt delningskort i
 * `og` och sätter aldrig `openGraph` själv.
 */
export async function indexablePage(
  canonicalPath: string,
  opts: IndexableOptions = {}
): Promise<IndexableMetadata> {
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
