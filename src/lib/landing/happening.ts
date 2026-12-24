import { isCancelled } from "@/lib/entrance/door-link";
import { splitEveningTitle } from "@/lib/listings/evening-title";

/**
 * "Händer på Usha nu" på landningssidan: en rad per serie, inte per kväll.
 *
 * Raden svarar på "vad är det här för ställe", inte "när är nästa kväll".
 * Därför står serien, veckodagen och lokalen, och länken går till seriens sida.
 */
export interface HappeningRow {
  id: string;
  slug: string | null;
  title: string;
  event_date: string | null;
  event_venue: string | null;
  event_city: string | null;
  event_location: string | null;
  image_url: string | null;
  series_id: string | null;
  series_slug: string | null;
  organizer_name: string | null;
}

export interface Happening {
  key: string;
  href: string;
  name: string;
  place: string | null;
  image: string | null;
  /** Närmaste kvällen, YYYY-MM-DD. */
  firstDate: string;
  /** Återkommande: veckodagarna (0 = söndag), måndag först. Tom för en enstaka kväll. */
  weekdays: number[];
  /** Serien har inte börjat än: skriv ut när, annars lovar "Tisdagar" för mycket. */
  startsLater: boolean;
}

/** Längre bort än så här skrivs startdatumet ut. */
const STARTS_LATER_DAYS = 21;

const WEEKDAY_SUFFIX =
  /\s+(måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag)(ar)?$|\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?$/i;

/**
 * "The Lab Torsdag" → "The Lab": veckodagen står på raden under. Arrangörens
 * namn används när det är samma namn i längre form ("Brazilian Zouk Stockholm").
 */
export function happeningName(title: string, organizer: string | null): string {
  const full = splitEveningTitle(title).name;
  const name = full.replace(WEEKDAY_SUFFIX, "") || full;
  const org = organizer?.trim();
  return org && org.toLowerCase().startsWith(name.toLowerCase()) ? org : name;
}

const utcDay = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00Z`);

export function groupHappenings(listings: readonly HappeningRow[], today: string, max = 4): Happening[] {
  const groups = new Map<string, (HappeningRow & { event_date: string })[]>();
  const live = listings
    .filter((l): l is HappeningRow & { event_date: string } => !!l.event_date && l.event_date.slice(0, 10) >= today)
    // En inställd kväll är inget exempel på vad som händer.
    .filter((l) => !isCancelled(l.title))
    .sort((a, b) => a.event_date.localeCompare(b.event_date));

  for (const l of live) {
    // Terminer i samma serie kan ha olika series_id men delar series_slug.
    const key = l.series_slug || l.series_id || `ensam:${l.id}`;
    const g = groups.get(key);
    if (g) g.push(l);
    else groups.set(key, [l]);
  }

  return [...groups.entries()].slice(0, max).map(([key, g]) => {
    const first = g[0];
    const recurring = g.length > 1;
    const days = recurring ? [...new Set(g.map((l) => utcDay(l.event_date).getUTCDay()))] : [];
    const daysAway = (utcDay(first.event_date).getTime() - utcDay(today).getTime()) / 86_400_000;
    return {
      key,
      href: recurring && first.series_slug ? `/series/${first.series_slug}` : `/event/${first.slug || first.id}`,
      name: recurring ? happeningName(first.title, first.organizer_name) : splitEveningTitle(first.title).name,
      place:
        first.event_venue?.trim() || first.event_city?.trim() || first.event_location?.split(",")[0]?.trim() || null,
      image: first.image_url ?? g.find((l) => l.image_url)?.image_url ?? null,
      firstDate: first.event_date.slice(0, 10),
      weekdays: days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)),
      startsLater: recurring && daysAway > STARTS_LATER_DAYS,
    };
  });
}
