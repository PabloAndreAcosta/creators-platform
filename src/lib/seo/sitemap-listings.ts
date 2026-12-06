import type { Locale } from "@/i18n/config";
import { asLocale } from "./locale";

/**
 * Vilka aktiva annonser sitemapen får ta med.
 *
 * Sitemapen tog med varje aktiv, publik annons. Men /listing/[id] (tjänster
 * och klippkort, utan datum) kräver också att säljarens profil går att läsa —
 * RLS släpper bara igenom profiler med is_public = true — annars svarar sidan
 * 404. Två sådana adresser låg i sitemapen och gav 404 i Search Console.
 *
 * Daterade evenemang (/event/[slug]) visas oavsett om värdens profil är dold,
 * så där gäller bara is_active/is_public, som frågan redan filtrerar på.
 */
export function filterSitemapListings<T extends { event_date: string | null; user_id: string }>(
  listings: T[],
  publicOwnerIds: ReadonlySet<string>
): T[] {
  return listings.filter((l) => !!l.event_date || publicOwnerIds.has(l.user_id));
}

type LockedListing = {
  id: string;
  slug: string | null;
  event_date: string | null;
  series_slug: string | null;
  content_language: string | null;
};

/**
 * Sidor som renderas på ett låst språk oavsett ?lang, nyckel = sökväg.
 *
 * Samma regler som sidorna själva: /event/[slug] följer kvällens
 * content_language, /series/[slug] följer den tidigaste kvällens (seriesidan
 * hämtar tillfällena sorterade på datum och tar språket från det första).
 * /listing/[id] låser aldrig språket. En låst sida har bara en version och
 * ska ha en enda sitemap-post utan hreflang.
 */
export function lockedLocalePaths<T extends LockedListing>(listings: T[]): Map<string, Locale> {
  const out = new Map<string, Locale>();
  const firstInSeries = new Map<string, T>();
  for (const l of listings) {
    if (!l.event_date) continue;
    const locked = asLocale(l.content_language);
    if (locked) out.set(`/event/${l.slug || l.id}`, locked);
    if (l.series_slug) {
      const prev = firstInSeries.get(l.series_slug);
      if (!prev || l.event_date < (prev.event_date ?? "")) firstInSeries.set(l.series_slug, l);
    }
  }
  firstInSeries.forEach((first, slug) => {
    const locked = asLocale(first.content_language);
    if (locked) out.set(`/series/${slug}`, locked);
  });
  return out;
}
