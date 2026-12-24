import { isCancelled } from "@/lib/entrance/door-link";
import { splitEveningTitle } from "@/lib/listings/evening-title";
import { happeningName } from "@/lib/landing/happening";
import { isPaidBooking } from "@/lib/tickets/checkin";
import { eveningIsOver, eveningStartsAt } from "@/lib/tickets/evening";
import { stockholmDay } from "@/lib/tickets/event-day";
import { isPassBooking, passExpired, passRemaining, passSeriesIds } from "@/lib/passes/series-pass";
import { suggestEvenings, type EveningRow, type StartEvening } from "@/lib/app-start/evenings";

/**
 * Publikens startsida svarar på en fråga: när dansar jag nästa gång?
 *
 * Ren logik utan databas, så att varje läge går att testa på minuten: biljett,
 * bara klippkort, eller ingetdera. All tid räknas i Stockholm.
 */

export interface BookedListing {
  title: string | null;
  slug: string | null;
  category: string | null;
  image_url: string | null;
  is_active: boolean | null;
  listing_type: string | null;
  event_date: string | null;
  event_time: string | null;
  event_end_time: string | null;
  event_location: string | null;
  event_city: string | null;
  event_place_id: string | null;
  event_lat: number | null;
  event_lng: number | null;
  pass_series_id: string | null;
  pass_series_ids: string[] | null;
}

export interface OwnBooking {
  id: string;
  listing_id: string | null;
  status: string;
  scheduled_at: string | null;
  refunded_at: string | null;
  guest_count: number | null;
  sessions_total: number | null;
  sessions_redeemed: number | null;
  pass_expires_at: string | null;
  listings: BookedListing | null;
}

/** När något händer, som texten säger det. */
export type When =
  | { kind: "tonight" | "today" | "tomorrow"; date: string }
  | { kind: "weekday" | "date"; date: string };

/** Från och med det här klockslaget heter dagens kväll "i kväll". */
const EVENING_FROM = "16:00";

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

export function whenOf(date: string, time: string | null, now: Date): When {
  const diff = dayNumber(date) - dayNumber(stockholmDay(now));
  // Efter midnatt pågår gårdagens kväll fortfarande (tickets/evening.ts).
  if (diff < 0) return { kind: "tonight", date };
  if (diff === 0) return { kind: !time || time >= EVENING_FROM ? "tonight" : "today", date };
  if (diff === 1) return { kind: "tomorrow", date };
  // En vecka bort är det samma veckodag som i dag, så då skrivs datumet.
  return { kind: diff < 7 ? "weekday" : "date", date };
}

export interface HomeTicket {
  id: string;
  listingId: string | null;
  href: string;
  name: string;
  detail: string | null;
  image: string | null;
  date: string;
  time: string | null;
  location: string | null;
  city: string | null;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  isDance: boolean;
  guests: number;
  when: When;
  /** Inställd eller avpublicerad: visas, men aldrig som nästa kväll. */
  off: "cancelled" | "unpublished" | null;
}

export interface HomePass {
  id: string;
  href: string;
  remaining: number;
  total: number;
  /** Serierna kortet gäller, som namn: "The Lab", "Brazilian Zouk Stockholm". */
  names: string[];
  expiresAt: string | null;
  /** Nästa kväll kortet gäller och som gästen inte redan har biljett till. */
  next: (StartEvening & { when: When }) | null;
}

export interface CustomerHome {
  hero:
    | { kind: "ticket"; ticket: HomeTicket }
    | { kind: "pass"; pass: HomePass; evening: StartEvening & { when: When } }
    | { kind: "evening"; evening: StartEvening }
    | { kind: "empty" };
  moreTickets: HomeTicket[];
  passes: HomePass[];
  moreEvenings: StartEvening[];
}

const stockholmTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  hour: "2-digit",
  minute: "2-digit",
});

function toTicket(b: OwnBooking, now: Date): (HomeTicket & { startsAt: number }) | null {
  if (isPassBooking(b) || !isPaidBooking(b)) return null;
  const l = b.listings;
  const base = {
    id: b.id,
    listingId: b.listing_id,
    image: l?.image_url ?? null,
    location: l?.event_location ?? null,
    city: l?.event_city ?? null,
    placeId: l?.event_place_id ?? null,
    lat: l?.event_lat ?? null,
    lng: l?.event_lng ?? null,
    isDance: l?.category === "dance",
    guests: Math.max(1, b.guest_count ?? 1),
    ...splitEveningTitle(l?.title ?? ""),
  };

  if (l?.event_date) {
    if (eveningIsOver(l, now)) return null;
    const date = l.event_date.slice(0, 10);
    const time = l.event_time?.slice(0, 5) ?? null;
    return {
      ...base,
      // Biljettsidan har allt på ett ställe: QR-kod (en per gäst), incheckningen
      // på kvällen och den levande biljetten.
      href: `/biljett/${b.id}`,
      date,
      time,
      when: whenOf(date, time, now),
      off: isCancelled(l.title ?? "") ? "cancelled" : l.is_active === false ? "unpublished" : null,
      startsAt: eveningStartsAt(l)?.getTime() ?? 0,
    };
  }

  // En bokad tjänst (privatlektion, foto) har tiden på bokningen, inte på annonsen.
  if (l?.listing_type === "package" || b.status !== "confirmed" || !b.scheduled_at) return null;
  const at = new Date(b.scheduled_at);
  if (Number.isNaN(at.getTime()) || at < now) return null;
  const date = stockholmDay(at);
  const time = stockholmTime.format(at);
  return {
    ...base,
    isDance: false,
    href: `/app/tickets?show=${b.id}`,
    date,
    time,
    when: whenOf(date, time, now),
    off: null,
    startsAt: at.getTime(),
  };
}

/** Kort som går att använda: betalda, giltiga och med klipp kvar. Närmast utgång först. */
export function activePasses(
  bookings: readonly OwnBooking[],
  evenings: readonly (EveningRow & { organizer_name?: string | null })[],
  taken: ReadonlySet<string>,
  now: Date,
): HomePass[] {
  return bookings
    .filter(
      (b) =>
        isPassBooking(b) &&
        b.status === "confirmed" &&
        isPaidBooking(b) &&
        passRemaining(b) > 0 &&
        !passExpired(b.pass_expires_at, now),
    )
    .sort((a, b) => (a.pass_expires_at ?? "9999").localeCompare(b.pass_expires_at ?? "9999"))
    .map((b) => {
      const series = new Set(passSeriesIds(b.listings));
      const inSeries = evenings.filter((e) => e.series_id && series.has(e.series_id) && !isCancelled(e.title));
      const lastDay = b.pass_expires_at ? stockholmDay(new Date(b.pass_expires_at)) : null;
      // Dörren prövar kortet mot klockslaget det går ut, så sista dagen räknas
      // bara om kvällen hinner börja innan dess.
      const usable = inSeries.filter((e) => {
        if (!e.event_date || taken.has(e.id)) return false;
        if (!lastDay || e.event_date < lastDay) return true;
        const starts = eveningStartsAt(e);
        return !!starts && !passExpired(b.pass_expires_at, starts);
      });
      const [next] = suggestEvenings(usable, now, { max: 1, buyableOnly: false });
      const names = [...new Set(inSeries.map((e) => happeningName(e.title, e.organizer_name ?? null)))];
      return {
        id: b.id,
        href: `/biljett/${b.id}`,
        remaining: passRemaining(b),
        total: b.sessions_total ?? 0,
        names: names.length > 0 ? names : [splitEveningTitle(b.listings?.title ?? "").name].filter(Boolean),
        expiresAt: b.pass_expires_at,
        next: next ? { ...next, when: whenOf(next.date, next.time, now) } : null,
      };
    });
}

/** Så många förslag under "Fler kvällar för dig". */
const MORE_EVENINGS = 4;

export function buildCustomerHome(
  bookings: readonly OwnBooking[],
  evenings: readonly (EveningRow & { organizer_name?: string | null })[],
  now: Date,
): CustomerHome {
  const tickets = bookings
    .map((b) => toTicket(b, now))
    .filter((t): t is HomeTicket & { startsAt: number } => t !== null)
    .sort((a, b) => a.startsAt - b.startsAt)
    .map(({ startsAt: _startsAt, ...t }) => t);

  // Kvällar gästen redan har något till, också en Swish som väntar på
  // bekräftelse, föreslås inte en gång till.
  const taken = new Set(
    bookings
      .filter((b) => !isPassBooking(b) && b.status !== "canceled" && !b.refunded_at && b.listing_id)
      .map((b) => b.listing_id as string),
  );

  const passes = activePasses(bookings, evenings, taken, now);
  const nextTicket = tickets.find((t) => !t.off) ?? null;
  const free = evenings.filter((e) => !taken.has(e.id));

  let hero: CustomerHome["hero"];
  if (nextTicket) {
    hero = { kind: "ticket", ticket: nextTicket };
  } else {
    const pass = passes
      .filter((p): p is HomePass & { next: NonNullable<HomePass["next"]> } => p.next !== null)
      .sort((a, b) => `${a.next.date} ${a.next.time ?? ""}`.localeCompare(`${b.next.date} ${b.next.time ?? ""}`))[0];
    if (pass) {
      hero = { kind: "pass", pass, evening: pass.next };
    } else {
      const [evening] = suggestEvenings(free, now, { max: 1, buyableOnly: false });
      hero = evening ? { kind: "evening", evening } : { kind: "empty" };
    }
  }

  const heroEveningId = hero.kind === "pass" || hero.kind === "evening" ? hero.evening.id : null;
  return {
    hero,
    moreTickets: tickets.filter((t) => t !== nextTicket),
    passes,
    moreEvenings: suggestEvenings(
      free.filter((e) => e.id !== heroEveningId),
      now,
      { max: MORE_EVENINGS, buyableOnly: true },
    ),
  };
}

/** Kvällarna gästen har en betald biljett till, för märkningen i listan. */
export function ticketListingIds(bookings: readonly OwnBooking[]): Set<string> {
  return new Set(
    bookings.filter((b) => !isPassBooking(b) && isPaidBooking(b) && b.listing_id).map((b) => b.listing_id as string),
  );
}
