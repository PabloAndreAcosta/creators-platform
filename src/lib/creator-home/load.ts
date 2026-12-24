import { createAdminClient } from "@/lib/supabase/admin";
import { loadBookingsOnListings, managedListingAccess, type ManagedAccess } from "@/lib/listings/managed-listings";
import { passRedemptionRows } from "@/lib/passes/series-pass";
import { approvalScopeKey } from "@/lib/taxi/approvals";
import { stockholmDay } from "@/lib/tickets/event-day";
import { stockholmLocalToUtcISO } from "@/lib/time";
import { venuesUserHasCapability } from "@/lib/venues/members";
import {
  buildCreatorHome,
  passesFor,
  pickNextEvening,
  soldByListing,
  upcomingEvenings,
  type CreatorHome,
  type HomeListing,
  type HomeSale,
} from "./home";

export const LISTING_COLUMNS =
  "id, user_id, title, slug, price, image_url, is_active, listing_type, event_date, event_time, event_end_time, capacity, max_guests, series_id, pass_series_id, pass_series_ids, venue_profile_id, venue_confirmed_at, venue_declined_at";
const SALE_COLUMNS =
  "id, listing_id, status, booking_type, payment_method, amount_paid, platform_fee_amount, refund_amount, guest_count, credit_applied_ore";
const LISTING_LIMIT = 300;

export interface CreatorHomeData {
  home: CreatorHome;
  /** Sålt den här månaden på egna annonser och dem man är medarrangör på. `ownOre` är bara de egna. */
  month: { ore: number; ownOre: number; date: string } | null;
  /** Egna annonser totalt, även passerade: kom-igång-steget och "ny kreatör". */
  ownCount: number;
  /** Underlaget, för lokalens startsida: egna annonser, dem man sköter, och sålda per kväll. */
  listings: HomeListing[];
  managed: ReadonlyMap<string, ManagedAccess>;
  sold: ReadonlyMap<string, number>;
}

/**
 * Allt kreatörens startsida visar.
 *
 * Läses med service-role: RLS på bokningar släpper bara fram säljaren, så en
 * medarrangör såg noll. Varje fråga går därför på den inloggades id eller på
 * uttryckliga annons-id från managedListingAccess, aldrig på ägarens id: ägaren
 * har andra serier som medarrangören inte har med att göra.
 */
export async function loadCreatorHome(opts: {
  userId: string;
  payoutsMissing: boolean;
  now?: Date;
  /** Hämta annonser från och med det här datumet i stället för från gårdagen. */
  listingsFrom?: string;
  /** Lokalens sida visar själva förfrågningarna och behöver inte antalet. */
  skipVenueRequests?: boolean;
}): Promise<CreatorHomeData> {
  const { userId } = opts;
  const now = opts.now ?? new Date();
  const admin = createAdminClient();
  const today = stockholmDay(now);
  // Gårdagen med: en kväll som slutar efter midnatt är inte slut.
  const from = opts.listingsFrom ?? stockholmDay(new Date(now.getTime() - 24 * 3_600_000));
  const monthStart = stockholmLocalToUtcISO(`${today.slice(0, 7)}-01T00:00`) ?? `${today.slice(0, 7)}-01T00:00:00Z`;
  const count = (r: { count: number | null }) => r.count ?? 0;

  // Steg ett: det som bara behöver den inloggades id.
  const [managed, ownRes, ownCount, venues, gigApplications, bookingRequests] = await Promise.all([
    managedListingAccess(admin, userId),
    admin
      .from("listings")
      .select(LISTING_COLUMNS)
      .eq("user_id", userId)
      .eq("from_gig", false)
      .or(`event_date.gte.${from},event_date.is.null`)
      .order("event_date", { ascending: true, nullsFirst: false })
      .limit(LISTING_LIMIT),
    admin.from("listings").select("id", { count: "exact", head: true }).eq("user_id", userId).then(count),
    opts.skipVenueRequests ? [] : venuesUserHasCapability(userId, "page").catch(() => [] as string[]),
    admin
      .from("gig_applications")
      .select("id, gigs!inner(arranger_id, status)", { count: "exact", head: true })
      .eq("status", "pending")
      .eq("gigs.arranger_id", userId)
      .eq("gigs.status", "open")
      .then(count),
    // En bokad tjänst väntar på säljarens ja. Biljetter och kort gör det inte.
    admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("creator_id", userId)
      .eq("status", "pending")
      .eq("booking_type", "manual")
      .gte("scheduled_at", now.toISOString())
      .then(count),
  ]);

  // Steg två: annonserna man är medarrangör på, och svar på lokalernas vägnar.
  const managedIds = [...managed.keys()];
  const [managedRes, venueRequests] = await Promise.all([
    managedIds.length
      ? admin
          .from("listings")
          .select(LISTING_COLUMNS)
          .in("id", managedIds)
          .or(`event_date.gte.${from},event_date.is.null`)
          .limit(LISTING_LIMIT)
      : Promise.resolve({ data: [] as unknown[] }),
    opts.skipVenueRequests
      ? 0
      : admin
          .from("listings")
          .select("id", { count: "exact", head: true })
          .in("venue_profile_id", [userId, ...venues])
          .neq("user_id", userId)
          .is("venue_confirmed_at", null)
          .is("venue_declined_at", null)
          .eq("is_active", true)
          .then(count),
  ]);

  const byId = new Map<string, HomeListing>();
  for (const l of [...(ownRes.data ?? []), ...(managedRes.data ?? [])] as unknown as HomeListing[]) byId.set(l.id, l);
  const listings = [...byId.values()];
  const evenings = upcomingEvenings(listings, now);
  const next = pickNextEvening(evenings);
  const saleIds = [...evenings.map((l) => l.id), ...(next ? passesFor(next, listings).map((l) => l.id) : [])];

  // Volontäransökningar avgörs av kvällens ägare, per serie eller arrangör.
  const scopes = new Map<string, string>();
  for (const l of evenings) {
    if (l.user_id !== userId) continue;
    const key = approvalScopeKey({ series_id: l.series_id, user_id: l.user_id });
    if (!scopes.has(key)) scopes.set(key, l.id);
  }

  // Steg tre: försäljningen.
  const paid = ["confirmed", "completed"];
  const [sales, clips, approvals, ownMonth, managedMonth] = await Promise.all([
    loadBookingsOnListings<HomeSale>(admin, saleIds, SALE_COLUMNS, { statuses: [...paid, "pending", "canceled"] }),
    // Klipp dras i dörren, så innan kvällen finns inga att hämta.
    next && next.event_date <= today ? passRedemptionRows(admin, next.id) : Promise.resolve([]),
    scopes.size
      ? admin.from("volunteer_approvals").select("scope_key").eq("status", "pending").in("scope_key", [...scopes.keys()])
      : Promise.resolve({ data: [] as { scope_key: string }[] }),
    admin
      .from("bookings")
      .select("id, amount_paid")
      .eq("creator_id", userId)
      .in("status", paid)
      .gte("created_at", monthStart)
      .limit(1000),
    loadBookingsOnListings<{ id: string; amount_paid: number | null }>(admin, managedIds, "id, amount_paid", {
      statuses: paid,
      createdFrom: monthStart,
    }).catch(() => null),
  ]);

  const volunteersByListing = new Map<string, number>();
  for (const r of approvals.data ?? []) {
    const id = scopes.get(r.scope_key as string);
    if (id) volunteersByListing.set(id, (volunteersByListing.get(id) ?? 0) + 1);
  }

  // Samma bokning kan komma båda vägarna: egen annons man också står som medarrangör på.
  type MonthRow = { id: string; amount_paid: number | null };
  const ownRows = (ownMonth.data ?? []) as MonthRow[];
  const monthRows = new Map([...ownRows, ...(managedMonth ?? [])].map((b) => [b.id, b]));
  const sum = (rows: Iterable<MonthRow>) => [...rows].reduce((n, b) => n + (b.amount_paid ?? 0), 0);
  const monthComplete = managedMonth !== null && !ownMonth.error && ownRows.length < 1000;

  return {
    home: buildCreatorHome({
      userId,
      listings,
      managed,
      sales,
      clips,
      volunteersByListing,
      bookingRequests,
      venueRequests,
      gigApplications,
      payoutsMissing: opts.payoutsMissing,
      now,
    }),
    month: monthComplete
      ? { ore: sum(monthRows.values()), ownOre: sum(ownRows), date: today }
      : null,
    ownCount,
    listings,
    managed,
    sold: soldByListing(sales),
  };
}
