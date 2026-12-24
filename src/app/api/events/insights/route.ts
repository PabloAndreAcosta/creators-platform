import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { groupAttendees, attachProfiles, loadExtraAttendance, type BookingLike } from "@/lib/attendees";
import { loadManagedBookings, managedListingIds } from "@/lib/listings/managed-listings";
import { stockholmLocalToUtcISO } from "@/lib/time";

const COLUMNS =
  "id, listing_id, customer_id, guest_name, guest_email, checked_in_at, created_at, scheduled_at, status, amount_paid";
const STATUSES = ["confirmed", "completed"];

// Besökarstatistik över alla egna evenemang och dem man är medarrangör på.
// Medarrangören får bara med sina annonser, aldrig ägarens övriga, så
// "återkommande" räknas inom det hen har tillgång till.
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: all } = await supabase
    .from("bookings")
    .select(COLUMNS)
    .eq("creator_id", user.id)
    .in("status", STATUSES);

  // Klipp och volontärpass räknas som närvaro. Klippets belopp räknas INTE
  // här: hela kortköpet ligger redan som intäkt på kortets egen bokning.
  const admin = createAdminClient();
  const managedIds = await managedListingIds(admin, user.id);
  const [extra, managed, managedExtra] = await Promise.all([
    loadExtraAttendance(admin, user.id, { clipRevenue: false }),
    loadManagedBookings<BookingLike>(admin, user.id, managedIds, COLUMNS, { statuses: STATUSES }),
    loadExtraAttendance(admin, { listingIds: managedIds }, { clipRevenue: false }),
  ]);
  // Ett klipp kan komma båda vägarna: eget kort, draget på en kväll man är
  // medarrangör på. Raden räknas en gång.
  const byId = new Map(
    [...((all ?? []) as unknown as BookingLike[]), ...extra, ...managed, ...managedExtra].map((b) => [b.id, b])
  );
  const bookings = await attachProfiles(admin, [...byId.values()]);
  const attendees = groupAttendees(bookings);

  const uniqueAttendees = attendees.size;
  let returning = 0;
  let totalCheckedIn = 0;
  const topReturning: { name: string; email: string | null; eventsCount: number; lastSeen: string }[] = [];
  for (const a of Array.from(attendees.values())) {
    totalCheckedIn += a.checkedIn;
    if (a.eventIds.size >= 2) {
      returning += 1;
      topReturning.push({ name: a.name, email: a.email, eventsCount: a.eventIds.size, lastSeen: a.lastSeen });
    }
  }
  topReturning.sort((x, y) => y.eventsCount - x.eventsCount || y.lastSeen.localeCompare(x.lastSeen));

  // Per-event summary
  const listingIds = Array.from(new Set(bookings.map((b) => b.listing_id)));
  const titleById = new Map<string, { title: string; event_date: string | null }>();
  // Which events have already ended — check-in-rate only counts those, otherwise
  // upcoming events (nobody checked in yet) would drag the rate toward 0%.
  const endedById = new Map<string, boolean>();
  if (listingIds.length) {
    // Service-role: RLS döljer avstängda annonser för medarrangören. Id:na kommer
    // från raderna ovan, som redan är begränsade.
    const { data: listings } = await admin
      .from("listings")
      .select("id, title, event_date, event_end_time")
      .in("id", listingIds);
    for (const l of listings ?? []) {
      titleById.set(l.id, { title: l.title, event_date: l.event_date });
      const endLocal = l.event_date ? `${l.event_date}T${l.event_end_time || "23:59"}` : null;
      const endIso = stockholmLocalToUtcISO(endLocal);
      endedById.set(l.id, endIso ? new Date(endIso).getTime() < Date.now() : false);
    }
  }
  const perEventMap = new Map<string, { bookings: number; checkedIn: number }>();
  for (const b of bookings) {
    const cur = perEventMap.get(b.listing_id) ?? { bookings: 0, checkedIn: 0 };
    cur.bookings += 1;
    if (b.checked_in_at) cur.checkedIn += 1;
    perEventMap.set(b.listing_id, cur);
  }
  const perEvent = Array.from(perEventMap.entries())
    .map(([id, v]) => ({
      id,
      title: titleById.get(id)?.title ?? "Event",
      eventDate: titleById.get(id)?.event_date ?? null,
      bookings: v.bookings,
      checkedIn: v.checkedIn,
    }))
    .sort((a, b) => (b.eventDate ?? "").localeCompare(a.eventDate ?? ""));

  const managedIdSet = new Set(managedIds);
  const managedEventCount = listingIds.filter((id) => managedIdSet.has(id)).length;

  const totalRevenue = bookings.reduce((s, b) => s + (b.amount_paid || 0), 0);
  const eventCount = listingIds.length;

  // Check-in rate over ENDED events only (see endedById above).
  let endedBookings = 0;
  let endedCheckedIn = 0;
  for (const b of bookings) {
    if (!endedById.get(b.listing_id)) continue;
    endedBookings += 1;
    if (b.checked_in_at) endedCheckedIn += 1;
  }

  // Monthly trend (last 6 months, by event date with booking-date fallback)
  const now = new Date();
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  const trendMap = new Map(months.map((m) => [m, { checkedIn: 0, revenue: 0, bookings: 0 }]));
  for (const b of bookings) {
    const key = (b.scheduled_at || b.created_at || "").slice(0, 7);
    const e = trendMap.get(key);
    if (!e) continue;
    e.bookings += 1;
    if (b.checked_in_at) e.checkedIn += 1;
    e.revenue += b.amount_paid || 0;
  }
  const monthlyTrend = months.map((m) => ({ month: m, ...trendMap.get(m)! }));

  return NextResponse.json({
    uniqueAttendees,
    returning,
    new: uniqueAttendees - returning,
    returningRate: uniqueAttendees > 0 ? Math.round((returning / uniqueAttendees) * 100) : 0,
    totalCheckedIn,
    totalBookings: bookings.length,
    eventCount,
    managedEventCount,
    totalRevenue,
    avgCheckInRate: endedBookings > 0 ? Math.round((endedCheckedIn / endedBookings) * 100) : 0,
    avgAttendeesPerEvent: eventCount > 0 ? Math.round(bookings.length / eventCount) : 0,
    monthlyTrend,
    topReturning: topReturning.slice(0, 50),
    perEvent,
  });
}
