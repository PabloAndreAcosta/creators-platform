import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { attendeeKey, attendeeName, bookingEmail, attachProfiles, loadExtraAttendance, type AttendanceKind, type BookingLike } from "@/lib/attendees";
import { listingStatsAccess } from "@/lib/listings/stats-access";
import { managedListingIds, statsListingIds } from "@/lib/listings/managed-listings";
import { hasVenueCapabilityForListing } from "@/lib/venues/listing-access";
import { stockholmLocalToUtcISO } from "@/lib/time";

// Per-event attendee statistics: how many booked/came, who, and which of them
// are returning (also attended another of the host's events).
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: listing } = await admin
    .from("listings")
    .select("id, title, max_guests, user_id, event_date, event_end_time")
    .eq("id", eventId)
    .single();
  // Ägare, medarrangör och lokalteamets `stats` ser allt. can_view_stats ser
  // bara siffrorna — deltagarlistan utelämnas längre ner.
  //
  // `stats` är en egen behörighet i lokalteamet. Den som bara fått "Evenemang"
  // ska inte få statistik på köpet — då vore kryssrutorna lögn.
  const access = listing
    ? await listingStatsAccess(admin, user.id, eventId, listing.user_id)
    : "none";
  if (!listing || access === "none") {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  // Vilka av ägarens evenemang räknas i "återkommande"? Ägaren och lokalens team
  // med `stats` (som når alla lokalens evenemang) ser alla: null. En medarrangör
  // ser bara dem hen själv har tillgång till, annars berättar siffran hur ofta en
  // namngiven gäst går på ägarens andra kvällar.
  let countedIds: Set<string> | null = null;
  if (
    user.id !== listing.user_id &&
    !(await hasVenueCapabilityForListing(admin, user.id, eventId, "stats"))
  ) {
    const ids = access === "full" ? managedListingIds : statsListingIds;
    countedIds = new Set([eventId, ...(await ids(admin, user.id))]);
  }

  // The OWNER's attendee bookings (read via service role, filtered by the owner's
  // creator_id, not the caller's). Used both for this event's list and to detect
  // repeat attendees across the events the caller may see.
  const { data: all } = await admin
    .from("bookings")
    .select("id, listing_id, customer_id, guest_name, guest_email, checked_in_at, created_at, status, amount_paid")
    .eq("creator_id", listing.user_id)
    .in("status", ["confirmed", "completed"]);

  // Klipp på klippkort och volontärpass är ingen bokningsrad på kvällen men
  // lika mycket närvaro. Kvällens andel av kortet räknas som intäkt här.
  const extra = await loadExtraAttendance(admin, listing.user_id, { clipRevenue: true });
  const allBookings = await attachProfiles(
    admin,
    [...((all ?? []) as unknown as BookingLike[]), ...extra].filter(
      (b) => !countedIds || countedIds.has(b.listing_id)
    )
  );

  // distinct events per attendee key across the host
  const eventsByKey = new Map<string, Set<string>>();
  for (const b of allBookings) {
    const k = attendeeKey(b);
    if (!eventsByKey.has(k)) eventsByKey.set(k, new Set());
    eventsByKey.get(k)!.add(b.listing_id);
  }

  const eventBookings = allBookings.filter((b) => b.listing_id === eventId);

  // One row per attendee on this event
  // bookingId följer med ut, så att listan kan checka in någon i efterhand.
  // Skannern i dörren missar folk — vid Test and taste kom nio, fem skannades,
  // och en av de fyra "no-shows" stod i rummet hela kvällen. Utan ett sätt att
  // rätta det blir siffran fel för alltid, och den ligger till grund för både
  // statistiken och bilden av vem som faktiskt kommer.
  const byKey = new Map<
    string,
    {
      name: string;
      email: string | null;
      checkedIn: boolean;
      bookingId: string;
      kind: AttendanceKind;
      role: string | null;
      roleLabel: string | null;
    }
  >();
  for (const b of eventBookings) {
    const k = attendeeKey(b);
    const cur = byKey.get(k);
    if (cur) {
      if (b.checked_in_at) cur.checkedIn = true;
      if (cur.name === "Gäst") cur.name = attendeeName(b);
      // Har personen både biljett och klipp/pass är det klippet eller passet
      // som förklarar varför hen inte står i bokningslistan — visa det.
      if (b.kind && b.kind !== "ticket" && cur.kind === "ticket") {
        cur.kind = b.kind;
        cur.role = b.role ?? null;
        cur.roleLabel = b.roleLabel ?? null;
      }
    } else {
      byKey.set(k, {
        name: attendeeName(b),
        email: bookingEmail(b),
        checkedIn: !!b.checked_in_at,
        bookingId: b.id,
        kind: b.kind ?? "ticket",
        role: b.role ?? null,
        roleLabel: b.roleLabel ?? null,
      });
    }
  }

  const list = Array.from(byKey.entries()).map(([k, v]) => {
    const eventsCount = eventsByKey.get(k)?.size ?? 1;
    return {
      name: v.name,
      email: v.email,
      eventsCount,
      checkedIn: v.checkedIn,
      returning: eventsCount >= 2,
      // För ett klipp eller ett pass är det inte ett boknings-id, och knappen
      // "Kom" ska inte gå mot biljettincheckningen. Klienten läser kind.
      bookingId: v.bookingId,
      kind: v.kind,
      role: v.role,
      roleLabel: v.roleLabel,
    };
  });
  list.sort((a, b) => Number(b.checkedIn) - Number(a.checkedIn) || a.name.localeCompare(b.name, "sv"));

  const attendees = list.length;
  const returning = list.filter((a) => a.returning).length;
  const checkedIn = list.filter((a) => a.checkedIn).length;
  const revenue = eventBookings.reduce((s, b) => s + (b.amount_paid || 0), 0);
  const capacity = listing.max_guests ?? null;

  // Swish från eventsidan är vilande tills någon i dörren bekräftar det mot
  // Swish-appen. Utan den här raden såg ett obekräftat köp ut som ett köp som
  // aldrig hänt (17 nov: statistiken visade 1 deltagare när 8 hade swishat).
  const { data: pendingRows } = await admin
    .from("bookings")
    .select("guest_count, amount_paid")
    .eq("listing_id", eventId)
    .eq("status", "pending")
    .eq("payment_method", "swish");
  const pendingSwish = {
    count: (pendingRows ?? []).reduce((n, b) => n + ((b.guest_count as number | null) || 1), 0),
    amount: (pendingRows ?? []).reduce((n, b) => n + ((b.amount_paid as number | null) || 0), 0),
  };

  // "No-show" only means something once the event is over — before then, nobody
  // has had the chance to check in, so every attendee would falsely count as a
  // no-show. Derive the end instant (Stockholm end-time if set, else end of the
  // event day) and only expose no-shows / check-in-rate after it has passed.
  const endLocal = listing.event_date
    ? `${listing.event_date}T${listing.event_end_time || "23:59"}`
    : null;
  const endIso = stockholmLocalToUtcISO(endLocal);
  const eventEnded = endIso ? new Date(endIso).getTime() < Date.now() : false;

  return NextResponse.json({
    event: { id: listing.id, title: listing.title, capacity, eventDate: listing.event_date ?? null },
    bookings: eventBookings.length,
    attendees,
    checkedIn,
    returning,
    new: attendees - returning,
    eventEnded,
    noShows: eventEnded ? attendees - checkedIn : null,
    checkInRate: eventEnded && attendees > 0 ? Math.round((checkedIn / attendees) * 100) : null,
    revenue,
    pendingSwish,
    fillRate: capacity ? Math.round((attendees / capacity) * 100) : null,
    // Siffrorna är evenemangets, namnen och mejladresserna är gästernas. Den
    // som bara fått läsa statistik får därför en tom lista — inte en kortad,
    // utan ingen alls, så att klienten kan dölja avsnittet helt.
    list: access === "full" ? list : [],
    listWithheld: access !== "full",
  });
}
