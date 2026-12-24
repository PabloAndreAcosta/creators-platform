import { isCancelled } from "@/lib/entrance/door-link";
import { getSaleState, type SaleInput } from "@/lib/listings/sale-state";
import { splitEveningTitle } from "@/lib/listings/evening-title";

/**
 * Urvalet på appens startskärm: närmaste kvällen stort, sedan rader.
 *
 * The Lab går varje vecka. Utan tak fyller en enda serie hela skärmen med
 * samma rad, så varje serie får några datum och resten nås via "Se alla".
 */

/** Så många rader per serie, utöver den stora kvällen. */
export const MAX_ROWS_PER_SERIES = 2;
/** Så många rader totalt. */
export const MAX_ROWS = 6;

export interface EveningRow extends SaleInput {
  id: string;
  slug: string | null;
  title: string;
  event_date: string | null;
  event_time: string | null;
  event_venue: string | null;
  event_city: string | null;
  event_location: string | null;
  image_url: string | null;
  series_id: string | null;
  series_slug: string | null;
  organizer_name?: string | null;
  ticket_types?: { price: number | null }[] | null;
}

export type EveningStatus = "buyable" | "free" | "sold_out" | "not_open" | "cancelled";

export interface StartEvening {
  id: string;
  href: string;
  name: string;
  detail: string | null;
  date: string;
  /** "17:00", eller null när kvällen saknar starttid. */
  time: string | null;
  place: string | null;
  image: string | null;
  status: EveningStatus;
  price: number;
  /** Priset är det lägsta av flera. */
  fromPrice: boolean;
}

function toStartEvening(l: EveningRow & { event_date: string }, now: Date): StartEvening {
  const sale = getSaleState(l, now);
  const tiers = (l.ticket_types ?? [])
    .map((t) => t.price)
    .filter((p): p is number => typeof p === "number");
  const price = tiers.length > 0 ? Math.min(...tiers) : sale.price;
  const cancelled = isCancelled(l.title);
  const { name, detail } = splitEveningTitle(l.title);
  return {
    id: l.id,
    href: `/event/${l.slug || l.id}`,
    name,
    detail,
    date: l.event_date.slice(0, 10),
    time: l.event_time ? l.event_time.slice(0, 5) : null,
    place: l.event_venue?.trim() || l.event_city?.trim() || l.event_location?.split(",")[0]?.trim() || null,
    image: l.image_url,
    status: cancelled
      ? "cancelled"
      : sale.state === "sold_out"
        ? "sold_out"
        : !sale.buyable
          ? "not_open"
          : price > 0
            ? "buyable"
            : "free",
    price,
    fromPrice: new Set(tiers).size > 1,
  };
}

/** Terminerna i samma serie kan ha olika series_id (zouken vår/sommar) men delar series_slug. */
function seriesKey(l: EveningRow): string {
  return l.series_slug || l.series_id || `ensam:${l.id}`;
}

/** Alla kvällar som inte har varit, i tidsordning. Grunden för både räknaren och listan. */
function upcomingEvenings(listings: readonly EveningRow[], now: Date) {
  return listings
    .filter((l): l is EveningRow & { event_date: string } => !!l.event_date)
    .filter((l) => getSaleState(l, now).state !== "past")
    .sort((a, b) =>
      `${a.event_date} ${a.event_time ?? ""}`.localeCompare(`${b.event_date} ${b.event_time ?? ""}`),
    );
}

/** De närmaste kvällarna, högst några datum per serie så att en serie inte fyller listan. */
function capPerSeries<T extends EveningRow>(upcoming: readonly T[], max: number): T[] {
  const perSeries = new Map<string, number>();
  const out: T[] = [];
  for (const l of upcoming) {
    if (out.length >= max) break;
    const key = seriesKey(l);
    const n = perSeries.get(key) ?? 0;
    if (n >= MAX_ROWS_PER_SERIES) continue;
    perSeries.set(key, n + 1);
    out.push(l);
  }
  return out;
}

/**
 * Kvällar att föreslå den som är inloggad. Inställda föreslås aldrig, och med
 * `buyableOnly` inte heller slutsålda eller de som inte släppts än.
 */
export function suggestEvenings(
  listings: readonly EveningRow[],
  now: Date,
  opts: { max: number; buyableOnly: boolean },
): StartEvening[] {
  const upcoming = upcomingEvenings(listings, now).filter(
    (l) => !isCancelled(l.title) && (!opts.buyableOnly || getSaleState(l, now).buyable),
  );
  return capPerSeries(upcoming, opts.max).map((l) => toStartEvening(l, now));
}

export function pickStartEvenings(
  listings: readonly EveningRow[],
  now: Date,
): { hero: StartEvening | null; rows: StartEvening[]; total: number } {
  const upcoming = upcomingEvenings(listings, now);

  // En inställd kväll får inte stå som förslaget, men ligger kvar bland
  // raderna: den som tänkt gå ska se att den är inställd.
  const heroListing = upcoming.find((l) => !isCancelled(l.title)) ?? null;

  const rows = capPerSeries(upcoming.filter((l) => l !== heroListing), MAX_ROWS).map((l) => toStartEvening(l, now));

  return {
    hero: heroListing ? toStartEvening(heroListing, now) : null,
    rows,
    total: upcoming.length,
  };
}

export interface EveningMonth {
  /** "2027-01" */
  month: string;
  evenings: StartEvening[];
}

/** Listan "Alla kvällar": varje kväll, utan tak per serie, månad för månad. */
export function eveningsByMonth(listings: readonly EveningRow[], now: Date): EveningMonth[] {
  const months: EveningMonth[] = [];
  for (const l of upcomingEvenings(listings, now)) {
    const evening = toStartEvening(l, now);
    const month = evening.date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.evenings.push(evening);
    else months.push({ month, evenings: [evening] });
  }
  return months;
}
