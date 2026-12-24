import type { SupabaseClient } from "@supabase/supabase-js";
import type { HomeTodo } from "@/lib/creator-home/home";
import { LISTING_COLUMNS, loadCreatorHome } from "@/lib/creator-home/load";
import type { HomeListing } from "@/lib/creator-home/home";
import { isCancelled } from "@/lib/entrance/door-link";
import { stockholmDay } from "@/lib/tickets/event-day";
import { venuesUserHasCapability } from "@/lib/venues/members";
import { buildVenueHome, mondayOf, openRequests, previousKey, type VenueHome, type VenueListing } from "./home";

const LIMIT = 500;

export interface VenueHomeData {
  home: VenueHome;
  /** Det som väntar i de egna kvällarna, samma lista som kreatören har. */
  todos: HomeTodo[];
  services: HomeListing[];
  /** Sålt den här månaden på egna annonser. Null = inget sålt, eller gick inte att räkna. */
  month: { ore: number; date: string } | null;
  ownCount: number;
  /** Bekräftade evenemang som andra håller hos lokalen, även passerade. */
  hostedCount: number;
}

type Row = HomeListing & { organiser: { full_name: string | null } | null; venue: { full_name: string | null } | null };

/**
 * Allt lokalens startsida visar.
 *
 * Andras annonser läses med den inloggades egen klient, precis som
 * /app/venue-requests, så att startsidan aldrig visar mer än den sidan. De egna
 * kvällarna, försäljningen och det som väntar i dem kommer från samma inläsning
 * som kreatörens startsida.
 */
export async function loadVenueHome(opts: {
  supabase: SupabaseClient;
  userId: string;
  payoutsMissing: boolean;
  now?: Date;
}): Promise<VenueHomeData> {
  const { supabase, userId } = opts;
  const now = opts.now ?? new Date();
  const today = stockholmDay(now);
  const yesterday = stockholmDay(new Date(now.getTime() - 24 * 3_600_000));
  const monday = mondayOf(today);
  // Hela veckan för remsan, och gårdagen för en kväll som pågår efter midnatt.
  const from = monday < yesterday ? monday : yesterday;

  const [mine, theirs, hostedCount] = await Promise.all([
    loadCreatorHome({ userId, payoutsMissing: opts.payoutsMissing, now, listingsFrom: from, skipVenueRequests: true }),
    venueListings(supabase, userId, from, today, now),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("venue_profile_id", userId)
      .neq("user_id", userId)
      .not("venue_confirmed_at", "is", null)
      .eq("is_active", true)
      .then((r) => r.count ?? 0),
  ]);

  return {
    home: buildVenueHome({
      userId,
      venueIds: theirs.venueIds,
      rows: theirs.rows,
      previous: theirs.previous,
      listings: mine.listings,
      managed: mine.managed,
      sold: mine.sold,
      now,
    }),
    todos: mine.home.todos,
    services: mine.home.services,
    month: mine.month && mine.month.ownOre > 0 ? { ore: mine.month.ownOre, date: mine.month.date } : null,
    ownCount: mine.ownCount,
    hostedCount,
  };
}

/** Annonserna andra knutit till lokalerna man svarar för, och hur ofta arrangören varit där. */
async function venueListings(supabase: SupabaseClient, userId: string, from: string, today: string, now: Date) {
  // Samma krets som förfrågningssidan: den egna lokalen och dem man har `page` på.
  const venueIds = [userId, ...(await venuesUserHasCapability(userId, "page").catch(() => [] as string[]))];
  const { data, error } = await supabase
    .from("listings")
    .select(`${LISTING_COLUMNS}, organiser:profiles!user_id(full_name), venue:profiles!venue_profile_id(full_name)`)
    .in("venue_profile_id", venueIds)
    .neq("user_id", userId)
    .eq("is_active", true)
    .or(`event_date.gte.${from},event_date.is.null`)
    .order("event_date", { ascending: true, nullsFirst: false })
    .limit(LIMIT);
  if (error) throw new Error(`venueListings: ${error.message}`);
  const rows: VenueListing[] = ((data ?? []) as unknown as Row[]).map(({ organiser, venue, ...l }) => ({
    ...l,
    organiser: organiser?.full_name ?? null,
    venueName: venue?.full_name ?? null,
  }));

  const previous = new Map<string, number>();
  const open = new Set(openRequests(rows, { userId, venueIds, previous, now }).map((r) => r.id));
  const organisers = [...new Set(rows.filter((l) => open.has(l.id)).map((l) => l.user_id))];
  if (organisers.length) {
    const past = await supabase
      .from("listings")
      .select("user_id, venue_profile_id, title")
      .in("venue_profile_id", venueIds)
      .in("user_id", organisers)
      .not("venue_confirmed_at", "is", null)
      .eq("is_active", true)
      .lt("event_date", today)
      .limit(1000);
    // Bara en upplysning: utan svar står inget antal där.
    for (const p of past.data ?? []) {
      if (isCancelled(p.title)) continue;
      const key = previousKey(p.user_id, p.venue_profile_id);
      previous.set(key, (previous.get(key) ?? 0) + 1);
    }
  }
  return { venueIds, rows, previous };
}
