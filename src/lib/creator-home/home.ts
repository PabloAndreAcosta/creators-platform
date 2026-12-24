import { isCancelled } from "@/lib/entrance/door-link";
import { splitEveningTitle } from "@/lib/listings/evening-title";
import { passSeriesIds } from "@/lib/passes/series-pass";
import { aggregateEventBookings, type SettlementBookingRow } from "@/lib/settlements/aggregate";
import { COMMISSION_RATES } from "@/lib/stripe/commission";
import { eventEndsAt, eveningStartsAt } from "@/lib/tickets/evening";
import { stockholmDay } from "@/lib/tickets/event-day";
import { whenOf, type When } from "@/lib/customer-home/home";
import type { ManagedAccess } from "@/lib/listings/managed-listings";

/**
 * Kreatörens startsida svarar på en fråga: hur går nästa kväll?
 *
 * Ren logik utan databas. Egna annonser och de man är medarrangör på räknas
 * lika: den som sköter en kväll åt någon annan har samma fråga. Vad
 * medarrangören får se av pengarna är ägarens val (settlement-access.ts).
 */
export interface HomeListing {
  id: string;
  user_id: string;
  title: string;
  slug: string | null;
  price: number | null;
  image_url: string | null;
  is_active: boolean | null;
  listing_type: string | null;
  event_date: string | null;
  event_time: string | null;
  event_end_time: string | null;
  capacity: number | null;
  max_guests: number | null;
  series_id: string | null;
  pass_series_id: string | null;
  pass_series_ids: string[] | null;
  venue_profile_id: string | null;
  venue_confirmed_at: string | null;
  venue_declined_at: string | null;
}

export interface HomeSale extends SettlementBookingRow {
  id: string;
  listing_id: string;
  booking_type: string | null;
  payment_method: string | null;
}

/** Så långt före start blir insläppet dagens huvudsak. */
const DOOR_HOURS_BEFORE = 4;
/** Så långt fram letas kvällar utan bild. */
const IMAGE_DAYS = 30;
/** Så många kvällar i listan under den stora. */
const UPCOMING = 5;

export interface EveningSummary {
  id: string;
  name: string;
  date: string;
  time: string | null;
  sold: number;
  comanaged: boolean;
  published: boolean;
  venue: "waiting" | "declined" | null;
}

export interface NextEvening extends EveningSummary {
  shareSlug: string;
  title: string;
  when: When;
  daysLeft: number;
  capacity: number | null;
  /** Swish från eventsidan som ingen jämfört mot Swish-appen än. Räknas inte som sålt. */
  pendingSwish: number;
  /** Det statistiksidan visar som intäkt: gällande biljetter plus kvällens dragna klipp. */
  soldOre: number;
  /** Dragna klipp som ingår i soldOre. */
  clips: number;
  /** Efter Ushas avgift, som avräkningen räknar. Null = får inte se avräkningen. */
  netOre: number | null;
  /** Sålda klippkort som gäller kvällens serie. Egna pengar, inte kvällens. */
  passes: { count: number; ore: number } | null;
  /** Insläppet har öppnat eller öppnar snart, och personen får skanna. */
  doorNow: boolean;
}

export type HomeTodo =
  | { kind: "swish"; count: number; evening: EveningSummary }
  | { kind: "volunteers"; count: number; evening: EveningSummary }
  | { kind: "venueDeclined" | "venueWaiting" | "noImage"; count: number; evening: EveningSummary }
  | { kind: "bookingRequests" | "venueRequests" | "gigApplications"; count: number }
  | { kind: "stripe" };

export interface CreatorHome {
  next: NextEvening | null;
  upcoming: EveningSummary[];
  /** Kommande kvällar totalt, för länken till hela listan. */
  total: number;
  todos: HomeTodo[];
  /** Tjänster utan datum: privatlektioner, foto. */
  services: HomeListing[];
}

const ACTIVE = new Set(["confirmed", "completed"]);
const isSwish = (b: HomeSale) => b.payment_method === "swish";
const isTicket = (b: HomeSale) => b.booking_type === "ticket";
const seats = (b: HomeSale) => b.guest_count ?? 1;

/** Kvällens biljetter: summerade som avräkningen gör, kort och Swish var för sig. */
export function eveningMoney(tickets: readonly HomeSale[], clips: readonly SettlementBookingRow[]) {
  const card = aggregateEventBookings([...tickets.filter((b) => !isSwish(b)), ...clips], COMMISSION_RATES.gratis);
  const swish = aggregateEventBookings(tickets.filter(isSwish), 0);
  return {
    sold: tickets.filter((b) => ACTIVE.has(b.status ?? "")).reduce((n, b) => n + seats(b), 0),
    soldOre: [...tickets, ...clips]
      .filter((b) => ACTIVE.has(b.status ?? ""))
      .reduce((n, b) => n + (b.amount_paid ?? 0), 0),
    netOre: [card, swish].reduce((n, t) => n + t.grossOre - t.refundedOre - t.platformFeeOre, 0),
  };
}

/** Sålda biljetter per kväll. Väntande Swish och klippkort räknas inte. */
export function soldByListing(sales: readonly HomeSale[]): Map<string, number> {
  const sold = new Map<string, number>();
  for (const b of sales) {
    if (isTicket(b) && ACTIVE.has(b.status ?? "")) sold.set(b.listing_id, (sold.get(b.listing_id) ?? 0) + seats(b));
  }
  return sold;
}

/** Har insläppet öppnat, eller öppnar det snart? */
export function doorIsOpen(l: HomeListing, now: Date): boolean {
  const start = eveningStartsAt(l);
  if (!start) return false;
  return now.getTime() >= start.getTime() - (l.event_time ? DOOR_HOURS_BEFORE * 3_600_000 : 0);
}

export const venueState = (l: HomeListing): EveningSummary["venue"] =>
  !l.venue_profile_id || l.venue_profile_id === l.user_id || l.venue_confirmed_at
    ? null
    : l.venue_declined_at
      ? "declined"
      : "waiting";

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export type Evening = HomeListing & { event_date: string };

/** Kvällarna som inte är slut, närmast först. En kväll som pågår efter midnatt är kvar. */
export function upcomingEvenings(listings: readonly HomeListing[], now: Date): Evening[] {
  const byId = new Map(listings.map((l) => [l.id, l]));
  return [...byId.values()]
    .filter((l): l is Evening => !!l.event_date && l.listing_type !== "package")
    .filter((l) => (eventEndsAt(l)?.getTime() ?? 0) > now.getTime())
    .sort((a, b) => (eveningStartsAt(a)?.getTime() ?? 0) - (eveningStartsAt(b)?.getTime() ?? 0));
}

/** Klippkorten som gäller på kvällen: bland de egna och dem man är medarrangör på. */
export function passesFor(evening: HomeListing, listings: readonly HomeListing[]): HomeListing[] {
  if (!evening.series_id) return [];
  return listings.filter((l) => l.listing_type === "package" && passSeriesIds(l).includes(evening.series_id!));
}

/** Kvällen startsidan handlar om: den närmaste som är publicerad och inte inställd. */
export function pickNextEvening(evenings: readonly Evening[]): Evening | null {
  return evenings.find((l) => l.is_active === true && !isCancelled(l.title)) ?? null;
}

export function buildCreatorHome(input: {
  userId: string;
  listings: readonly HomeListing[];
  managed: ReadonlyMap<string, ManagedAccess>;
  sales: readonly HomeSale[];
  /** Kvällens dragna klipp (passRedemptionRows), bara för nästa kväll. */
  clips: readonly SettlementBookingRow[];
  volunteersByListing: ReadonlyMap<string, number>;
  bookingRequests: number;
  venueRequests: number;
  gigApplications: number;
  payoutsMissing: boolean;
  now: Date;
}): CreatorHome {
  const { userId, managed, now } = input;
  // Sista spärren: bara egna annonser och de man är medarrangör på just nu.
  const listings = input.listings.filter((l) => l.user_id === userId || managed.has(l.id));
  const salesByListing = new Map<string, HomeSale[]>();
  for (const b of input.sales) {
    const list = salesByListing.get(b.listing_id);
    if (list) list.push(b);
    else salesByListing.set(b.listing_id, [b]);
  }
  const ticketsOf = (id: string) => (salesByListing.get(id) ?? []).filter(isTicket);
  const pendingOf = (id: string) => ticketsOf(id).filter((b) => b.status === "pending" && isSwish(b));

  const summary = (l: Evening): EveningSummary => ({
    id: l.id,
    name: splitEveningTitle(l.title).name,
    date: l.event_date.slice(0, 10),
    time: l.event_time?.slice(0, 5) ?? null,
    sold: eveningMoney(ticketsOf(l.id), []).sold,
    comanaged: l.user_id !== userId,
    published: l.is_active === true,
    venue: venueState(l),
  });

  const evenings = upcomingEvenings(listings, now);
  const nextListing = pickNextEvening(evenings);
  const today = stockholmDay(now);

  let next: NextEvening | null = null;
  if (nextListing) {
    const l = nextListing;
    const isOwner = l.user_id === userId;
    const access = managed.get(l.id);
    const money = eveningMoney(ticketsOf(l.id), input.clips);
    const cards = passesFor(l, listings);
    const cardSales = cards.flatMap((c) => (salesByListing.get(c.id) ?? []).filter((b) => ACTIVE.has(b.status ?? "")));
    const base = summary(l);
    next = {
      ...base,
      title: l.title,
      shareSlug: l.slug || l.id,
      when: whenOf(base.date, base.time, now),
      daysLeft: Math.max(0, daysBetween(today, base.date)),
      capacity: l.capacity ?? l.max_guests ?? null,
      pendingSwish: pendingOf(l.id).reduce((n, b) => n + seats(b), 0),
      soldOre: money.soldOre,
      clips: input.clips.length,
      netOre: isOwner || access?.canViewSettlement ? money.netOre : null,
      passes: cards.length
        ? { count: cardSales.length, ore: cardSales.reduce((n, b) => n + (b.amount_paid ?? 0), 0) }
        : null,
      doorNow: (isOwner || access?.canScan === true) && doorIsOpen(l, now),
    };
  }

  const todos: HomeTodo[] = [];
  // Det gästerna väntar på först, sedan det andra väntar på, sist det egna.
  for (const l of evenings) {
    const count = pendingOf(l.id).length;
    // Den som inte får sköta entrén kan inte bekräfta, och ska inte få uppgiften.
    if (count > 0 && (l.user_id === userId || managed.get(l.id)?.canScan)) {
      todos.push({ kind: "swish", count, evening: summary(l) });
    }
  }
  if (input.bookingRequests > 0) todos.push({ kind: "bookingRequests", count: input.bookingRequests });
  if (input.venueRequests > 0) todos.push({ kind: "venueRequests", count: input.venueRequests });
  if (input.gigApplications > 0) todos.push({ kind: "gigApplications", count: input.gigApplications });
  for (const l of evenings) {
    const count = input.volunteersByListing.get(l.id) ?? 0;
    if (count > 0) todos.push({ kind: "volunteers", count, evening: summary(l) });
  }
  const grouped = (kind: "venueDeclined" | "venueWaiting" | "noImage", hits: Evening[]) => {
    if (hits.length > 0) todos.push({ kind, count: hits.length, evening: summary(hits[0]) });
  };
  const live = evenings.filter((l) => l.is_active === true && !isCancelled(l.title));
  grouped("venueDeclined", live.filter((l) => venueState(l) === "declined"));
  grouped("noImage", live.filter((l) => !l.image_url && daysBetween(today, l.event_date.slice(0, 10)) <= IMAGE_DAYS));
  const own = listings.filter((l) => l.user_id === userId);
  const sellsOwn =
    own.some((l) => l.is_active === true && (l.price ?? 0) > 0 && !l.event_date) ||
    live.some((l) => l.user_id === userId && (l.price ?? 0) > 0);
  if (input.payoutsMissing && sellsOwn) todos.push({ kind: "stripe" });
  grouped("venueWaiting", live.filter((l) => venueState(l) === "waiting"));

  return {
    next,
    upcoming: evenings
      .filter((l) => l !== nextListing)
      .slice(0, UPCOMING)
      .map(summary),
    total: evenings.length,
    todos,
    services: own.filter((l) => !l.event_date && l.listing_type !== "package").slice(0, 3),
  };
}
