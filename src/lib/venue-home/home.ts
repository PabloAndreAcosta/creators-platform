import { isCancelled } from "@/lib/entrance/door-link";
import {
  doorIsOpen,
  pickNextEvening,
  upcomingEvenings,
  venueState,
  type Evening,
  type HomeListing,
} from "@/lib/creator-home/home";
import { whenOf, type When } from "@/lib/customer-home/home";
import { splitEveningTitle } from "@/lib/listings/evening-title";
import type { ManagedAccess } from "@/lib/listings/managed-listings";
import { eventEndsAt } from "@/lib/tickets/evening";
import { stockholmDay } from "@/lib/tickets/event-day";

/**
 * Lokalens startsida svarar på: vad händer hos oss, och vad väntar på vårt svar?
 *
 * Ren logik utan databas. Tre gränser hålls här:
 * - Förfrågningar visas för den egna lokalen och dem man har `page` på, samma
 *   krets som får svara (confirm_venue_listing).
 * - "Hos er" är bara den egna lokalen, och bara kvällar man sagt ja till.
 * - Antal sålda och insläpp hör till arrangören. Lokalen ser dem på egna
 *   kvällar och dem den är medarrangör på, aldrig för att kvällen hålls där.
 */
export interface VenueListing extends HomeListing {
  organiser: string | null;
  /** Lokalens namn, när förfrågan gäller en annan lokal man sköter. */
  venueName: string | null;
}

/** Så många förfrågningar på startsidan. Resten finns på /app/venue-requests. */
const REQUESTS = 3;
const UPCOMING = 5;

export interface VenueRequest {
  /** Den första kvällen: det är den svaret gäller när förfrågan är en enda kväll. */
  id: string;
  title: string;
  organiser: string | null;
  venueName: string | null;
  date: string | null;
  time: string | null;
  endTime: string | null;
  /** Flera kvällar i samma serie visas som en förfrågan. */
  evenings: number;
  lastDate: string | null;
  /** Kvällar arrangören redan haft hos lokalen. */
  previous: number;
}

export interface VenueEvening {
  id: string;
  name: string;
  date: string;
  time: string | null;
  endTime: string | null;
  /** Null = lokalens egen kväll. */
  organiser: string | null;
  own: boolean;
  published: boolean;
  /** Egen kväll på en annan lokal som inte svarat, eller sagt nej. */
  venue: "waiting" | "declined" | null;
  /** Null = lokalen får inte se försäljningen. */
  sold: number | null;
  /** Till redigeringen för den som får sköta kvällen, annars eventsidan. */
  href: string;
}

export interface VenueNext extends VenueEvening {
  when: When;
  /** Insläppet är öppet eller öppnar snart, och kontot får skanna kvällen. */
  doorNow: boolean;
}

export interface WeekDay {
  date: string;
  booked: boolean;
  today: boolean;
  past: boolean;
}

export interface VenueHome {
  requests: VenueRequest[];
  requestsTotal: number;
  organisersWaiting: number;
  next: VenueNext | null;
  /** Kortet för nästa kväll: bara när inget väntar på svar, eller när insläppet öppnar. */
  showNext: boolean;
  /** Veckan måndag till söndag i Stockholm. Null när lokalen inte har något på Usha än. */
  week: WeekDay[] | null;
  upcoming: VenueEvening[];
  total: number;
  /** Andra arrangörer har kvällar här framöver. */
  hasHosted: boolean;
}

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Måndagen i veckan som `date` ligger i. */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

const hhmm = (time: string | null) => time?.slice(0, 5) ?? null;

export const previousKey = (organiserId: string, venueId: string) => `${organiserId}:${venueId}`;

/** Obesvarade förfrågningar, närmast först. En passerad kväll går inte att svara på i tid. */
export function openRequests(
  rows: readonly VenueListing[],
  opts: { userId: string; venueIds: readonly string[]; previous: ReadonlyMap<string, number>; now: Date },
): VenueRequest[] {
  const open = rows.filter(
    (l) =>
      l.user_id !== opts.userId &&
      !!l.venue_profile_id &&
      opts.venueIds.includes(l.venue_profile_id) &&
      l.is_active === true &&
      !l.venue_confirmed_at &&
      !l.venue_declined_at &&
      !isCancelled(l.title) &&
      (!l.event_date || (eventEndsAt(l)?.getTime() ?? 0) > opts.now.getTime()),
  );
  open.sort((a, b) =>
    `${a.event_date ?? "9999"} ${a.event_time ?? ""}`.localeCompare(`${b.event_date ?? "9999"} ${b.event_time ?? ""}`),
  );
  const groups = new Map<string, VenueListing[]>();
  for (const l of open) {
    const key = l.series_id && l.event_date ? `${l.user_id}:${l.venue_profile_id}:${l.series_id}` : l.id;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups.values()].map((group) => {
    const first = group[0];
    return {
      id: first.id,
      title: first.title,
      organiser: first.organiser,
      venueName: first.venue_profile_id === opts.userId ? null : first.venueName,
      date: first.event_date?.slice(0, 10) ?? null,
      time: hhmm(first.event_time),
      endTime: hhmm(first.event_end_time),
      evenings: group.length,
      lastDate: group[group.length - 1].event_date?.slice(0, 10) ?? null,
      previous: opts.previous.get(previousKey(first.user_id, first.venue_profile_id!)) ?? 0,
    };
  });
}

export function buildVenueHome(input: {
  userId: string;
  /** Egen lokal plus dem man har `page` på. */
  venueIds: readonly string[];
  /** Annonser knutna till de lokalerna. */
  rows: readonly VenueListing[];
  /** Egna annonser och dem man är medarrangör på (loadCreatorHome). */
  listings: readonly HomeListing[];
  managed: ReadonlyMap<string, ManagedAccess>;
  sold: ReadonlyMap<string, number>;
  previous: ReadonlyMap<string, number>;
  now: Date;
}): VenueHome {
  const { userId, managed, now } = input;
  const today = stockholmDay(now);

  const allRequests = openRequests(input.rows, input);
  const waiting = new Set(
    input.rows
      .filter((l) => allRequests.some((r) => r.id === l.id))
      .map((l) => l.user_id),
  );

  const hosted = input.rows.filter(
    (l) => l.user_id !== userId && l.venue_profile_id === userId && !!l.venue_confirmed_at && l.is_active === true,
  );
  const own = input.listings.filter((l) => l.user_id === userId);
  // En egen kväll utan vald lokal hålls hemma. Med en annan lokal vald hålls den där.
  const ownHere = own.filter((l) => l.is_active === true && (!l.venue_profile_id || l.venue_profile_id === userId));
  const here = [...hosted, ...ownHere];
  const organisers = new Map(hosted.map((l) => [l.id, l.organiser]));

  const view = (l: Evening): VenueEvening => {
    const isOwn = l.user_id === userId;
    const manages = isOwn || managed.has(l.id);
    return {
      id: l.id,
      name: splitEveningTitle(l.title).name,
      date: l.event_date.slice(0, 10),
      time: hhmm(l.event_time),
      endTime: hhmm(l.event_end_time),
      organiser: organisers.get(l.id) ?? null,
      own: isOwn,
      published: l.is_active === true,
      venue: isOwn ? venueState(l) : null,
      sold: manages ? input.sold.get(l.id) ?? 0 : null,
      href: manages ? `/app/events/${l.id}/edit` : `/event/${l.slug || l.id}`,
    };
  };

  const nextListing = pickNextEvening(upcomingEvenings(here, now));
  let next: VenueNext | null = null;
  if (nextListing) {
    const base = view(nextListing);
    next = {
      ...base,
      when: whenOf(base.date, base.time, now),
      doorNow: (base.own || managed.get(base.id)?.canScan === true) && doorIsOpen(nextListing, now),
    };
  }
  const showNext = !!next && (allRequests.length === 0 || next.doorNow);

  const evenings = upcomingEvenings([...hosted, ...own], now);
  const booked = new Set(
    here
      .filter((l) => !!l.event_date && l.listing_type !== "package" && !isCancelled(l.title))
      .map((l) => l.event_date!.slice(0, 10)),
  );
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, booked: booked.has(date), today: date === today, past: date < today };
  });

  return {
    requests: allRequests.slice(0, REQUESTS),
    requestsTotal: allRequests.length,
    organisersWaiting: waiting.size,
    next,
    showNext,
    week: next || week.some((d) => d.booked) ? week : null,
    upcoming: evenings
      .filter((l) => !showNext || l.id !== next!.id)
      .slice(0, UPCOMING)
      .map(view),
    total: evenings.length,
    hasHosted: evenings.some((l) => l.user_id !== userId),
  };
}
