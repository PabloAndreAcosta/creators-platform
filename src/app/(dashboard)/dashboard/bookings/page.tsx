import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadManagedBookings, managedListingIds } from "@/lib/listings/managed-listings";
import { stockholmToday } from "@/lib/time";
import { KOMPLETTERING_FONSTER_DAGAR } from "@/lib/settlements/supplement";

/** "YYYY-MM-DD" n dagar före ett annat "YYYY-MM-DD". */
function daysBefore(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Calendar, Clock, Users, CreditCard } from "lucide-react";
import {
  ConfirmButton,
  CancelButton,
  CompleteButton,
  FreeToggleButton,
} from "./booking-actions";
import { RescheduleButton } from "./reschedule-button";
import { NoBookings } from "@/components/ui/empty-state";
import { ReviewForm } from "@/components/review-form";
import { BookingsViewToggle } from "./bookings-view-toggle";
import { PayB2BButton } from "./pay-b2b-button";
import { RedeemSessionButton, DanceCounter } from "./redeem-session-button";
import { RedeemMinutesButton, MinutesCounter } from "./redeem-minutes-button";
import { bookingStartsAt, cancellationDeadline, customerCancelBlock } from "@/lib/bookings/cancellation";
import { loadAssignmentRoutes } from "@/lib/assignments/load";
import { payrollRouteLive } from "@/lib/assignments/route";

const STATUS_LABELS: Record<string, { labelKey: string; className: string }> = {
  pending: { labelKey: "statusPending", className: "bg-yellow-500/10 text-yellow-400" },
  confirmed: { labelKey: "statusConfirmed", className: "bg-green-500/10 text-green-400" },
  completed: { labelKey: "statusCompleted", className: "bg-blue-500/10 text-blue-400" },
  canceled: { labelKey: "statusCanceled", className: "bg-red-500/10 text-red-400" },
};

interface ManagedBooking {
  id: string;
  status: string;
  scheduled_at: string;
  listing_id: string;
  customer_id: string | null;
  guest_name: string | null;
  guest_count: number | null;
  notes: string | null;
  special_requests: string | null;
  amount_paid: number | null;
  sessions_total: number | null;
  sessions_redeemed: number | null;
}

export default async function BookingsPage() {
  const t = await getTranslations("bookingsPage");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Incoming bookings (as creator)
  const { data: incoming } = await supabase
    .from("bookings")
    .select(
      "id, status, scheduled_at, notes, created_at, listing_id, customer_id, guest_count, special_requests, amount_paid, stripe_payment_id, is_free, sessions_total, sessions_redeemed, minutes_total, minutes_redeemed, agreed_price"
    )
    .eq("creator_id", user.id)
    .order("scheduled_at", { ascending: true });

  // Outgoing bookings (as customer)
  const { data: outgoing } = await supabase
    .from("bookings")
    .select(
      "id, status, scheduled_at, notes, created_at, listing_id, creator_id, guest_count, special_requests, stripe_payment_id, amount_paid, sessions_total, sessions_redeemed, minutes_total, minutes_redeemed, agreed_price"
    )
    .eq("customer_id", user.id)
    .order("scheduled_at", { ascending: true });

  // Bokningar på annonser man är medarrangör på, klippkort inräknade. Visas utan
  // knappar: avbokning och återbetalning är ägarens, och åtgärderna i actions.ts
  // kräver att man är säljaren.
  const admin = createAdminClient();
  const managed = (
    await loadManagedBookings<ManagedBooking>(
      admin,
      user.id,
      await managedListingIds(admin, user.id),
      "id, status, scheduled_at, listing_id, customer_id, guest_name, guest_count, notes, special_requests, amount_paid, sessions_total, sessions_redeemed"
    )
  ).sort((a, b) => (a.scheduled_at ?? "").localeCompare(b.scheduled_at ?? ""));
  const managedCustomerIds = [...new Set(managed.map((b) => b.customer_id).filter((id): id is string => !!id))];
  const managedListings = [...new Set(managed.map((b) => b.listing_id))];
  const [{ data: managedTitles }, { data: managedProfiles }] = await Promise.all([
    managedListings.length
      ? admin.from("listings").select("id, title").in("id", managedListings)
      : { data: [] as { id: string; title: string }[] },
    managedCustomerIds.length
      ? admin.from("profiles").select("id, full_name").in("id", managedCustomerIds)
      : { data: [] as { id: string; full_name: string | null }[] },
  ]);
  const managedTitle = new Map((managedTitles ?? []).map((l) => [l.id, l.title]));
  const managedName = new Map((managedProfiles ?? []).map((p) => [p.id, p.full_name]));
  const managedPerson = (b: ManagedBooking) =>
    (b.customer_id ? managedName.get(b.customer_id) : null) || b.guest_name || t("fallbackPersonName");

  // Gather related listing and profile data
  const listingIds = Array.from(
    new Set([
      ...(incoming?.map((b) => b.listing_id) ?? []),
      ...(outgoing?.map((b) => b.listing_id) ?? []),
    ])
  );
  const profileIds = Array.from(
    new Set([
      ...(incoming?.map((b) => b.customer_id) ?? []),
      ...(outgoing?.map((b) => b.creator_id) ?? []),
    ])
  );

  const [{ data: listings }, { data: profiles }] = await Promise.all([
    listingIds.length > 0
      ? // Service-role: id:na kommer ur de egna bokningarna ovan (RLS), och en
        // annons som slutat säljas ska ändå ha sitt namn och sitt datum här.
        admin
          .from("listings")
          .select("id, title, listing_type, price, event_date, event_time, series_id")
          .in("id", listingIds)
      : { data: [] as { id: string; title: string; listing_type: string | null; price: number | null; event_date: string | null; event_time: string | null; series_id: string | null }[] },
    profileIds.length > 0
      ? supabase
          .from("profiles")
          .select("id, full_name, cancellation_hours")
          .in("id", profileIds)
      : { data: [] as { id: string; full_name: string | null; cancellation_hours: number | null }[] },
  ]);

  const listingMap: Record<string, string> = Object.fromEntries(
    (listings ?? []).map((l) => [l.id, l.title])
  );
  const listingMetaMap: Record<string, { listing_type: string | null; price: number | null }> = Object.fromEntries(
    (listings ?? []).map((l) => [l.id, {
      listing_type: (l as { listing_type?: string | null }).listing_type ?? null,
      price: (l as { price?: number | null }).price ?? null,
    }])
  );
  const profileMap = Object.fromEntries(
    (profiles ?? []).map((p) => [p.id, p.full_name || t("fallbackPersonName")])
  );
  // Säljarens avbokningstid: efter den får köparen inte avboka själv.
  const sellerHours = new Map((profiles ?? []).map((p) => [p.id, (p as { cancellation_hours?: number | null }).cancellation_hours ?? null]));
  const now = new Date();
  const customerCancel = (b: NonNullable<typeof outgoing>[number]) => {
    const l = (listings ?? []).find((x) => x.id === b.listing_id) as
      | { listing_type?: string | null; event_date?: string | null; event_time?: string | null }
      | undefined;
    const deadline = cancellationDeadline(
      bookingStartsAt({
        scheduledAt: b.scheduled_at,
        listingType: l?.listing_type ?? null,
        eventDate: l?.event_date ?? null,
        eventTime: l?.event_time ?? null,
      }),
      sellerHours.get(b.creator_id) ?? null
    );
    return {
      deadline,
      block: customerCancelBlock({ now, deadline, sessionsRedeemed: b.sessions_redeemed, minutesRedeemed: b.minutes_redeemed }),
    };
  };
  // Uppdrag till en kreatör utan bolag betalas som lön via Usha, inte direkt.
  // Bara kreatörer man själv bokat slås upp.
  // När lönevägen är i drift betalas uppdraget till Usha som vanligt, så då
  // ska knappen synas. Annars förklaras varför den saknas.
  const payrollLive = (creatorId: string) => payrollRouteLive({ customerId: user.id, creatorId });
  const assignmentRoutes = await loadAssignmentRoutes(
    (outgoing ?? [])
      .filter((b) => listingMetaMap[b.listing_id]?.listing_type === "b2b_offering")
      .map((b) => b.creator_id)
  );

  // Kommande kvällar per serie, för ombokning av biljetter. En biljett bor på
  // en kväll (listings.event_date) — det är den dörren läser — så den flyttas
  // genom att peka om till en annan kväll i serien, inte genom att skriva
  // scheduled_at.
  const seriesIds = [
    ...new Set(
      (listings ?? [])
        .filter((l) => (l as { event_date?: string | null }).event_date)
        .map((l) => (l as { series_id?: string | null }).series_id)
        .filter((id): id is string => !!id)
    ),
  ];
  const { data: occurrenceRows } = seriesIds.length
    ? await supabase
        .from("listings")
        .select("id, title, event_date, event_time, series_id")
        .in("series_id", seriesIds)
        .eq("is_active", true)
        .eq("is_public", true)
        // Arrangören får flytta till en kväll som redan varit, inom
        // kompletteringsfönstret (se move-occurrence.ts). Gästen ser bara
        // kommande kvällar — filtreras i occurrencesFor.
        .gte("event_date", daysBefore(stockholmToday(), KOMPLETTERING_FONSTER_DAGAR))
        .order("event_date", { ascending: true })
    : { data: [] as { id: string; title: string; event_date: string | null; event_time: string | null; series_id: string | null }[] };

  const occurrencesBySeries: Record<string, { id: string; date: string; time: string | null }[]> = {};
  for (const o of occurrenceRows ?? []) {
    const sid = (o as { series_id?: string | null }).series_id;
    if (!sid || !o.event_date) continue;
    (occurrencesBySeries[sid] ??= []).push({
      id: o.id,
      date: o.event_date,
      time: (o as { event_time?: string | null }).event_time ?? null,
    });
  }

  /** Kvällar den här bokningen kan flyttas till, tom lista = inte en biljett. */
  const occurrencesFor = (listingId: string, includePast = false) => {
    const l = (listings ?? []).find((x) => x.id === listingId) as
      | { event_date?: string | null; series_id?: string | null }
      | undefined;
    if (!l?.event_date || !l.series_id) return [];
    const all = occurrencesBySeries[l.series_id] ?? [];
    if (includePast) return all;
    const today = stockholmToday();
    return all.filter((o) => o.date >= today);
  };

  // Fetch existing reviews for outgoing completed bookings
  const completedBookingIds = (outgoing ?? [])
    .filter((b) => b.status === "completed")
    .map((b) => b.id);
  let reviewedBookingIds = new Set<string>();
  if (completedBookingIds.length > 0) {
    const { data: existingReviews } = await supabase
      .from("reviews")
      .select("booking_id")
      .in("booking_id", completedBookingIds);
    reviewedBookingIds = new Set((existingReviews ?? []).map((r) => r.booking_id));
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("sv-SE", {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  // Queue positions (as customer)
  const { data: queueEntries } = await supabase
    .from("booking_queue")
    .select("id, listing_id, position, created_at")
    .eq("user_id", user.id)
    .eq("auto_booked", false)
    .order("position", { ascending: true });

  // Fetch listing titles for queue entries
  const queueListingIds = (queueEntries ?? []).map((q) => q.listing_id).filter(
    (id) => !listingIds.includes(id)
  );
  if (queueListingIds.length > 0) {
    const { data: queueListings } = await supabase
      .from("listings")
      .select("id, title")
      .in("id", queueListingIds);
    for (const l of queueListings ?? []) {
      listingMap[l.id] = l.title;
    }
  }

  // Check if user is a creator and fetch availability
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const userIsCreator = profile?.role === "creator" || profile?.role === "venue" || profile?.role === "creator" || profile?.role === "venue";

  let availableDates: string[] = [];
  if (userIsCreator) {
    const now = new Date();
    const startOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    const lastDayNum = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const endOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(lastDayNum).padStart(2, "0")}`;
    const { data: availabilityData } = await supabase
      .from("creator_availability")
      .select("available_date")
      .eq("user_id", user.id)
      .gte("available_date", startOfMonth)
      .lte("available_date", endOfMonth);
    availableDates = (availabilityData || []).map((r) => r.available_date);
  }

  const hasIncoming = incoming && incoming.length > 0;
  const hasOutgoing = outgoing && outgoing.length > 0;
  const hasQueue = queueEntries && queueEntries.length > 0;

  // Build calendar data from all bookings
  const calendarBookings = [
    ...(incoming ?? []).map((b) => ({
      id: b.id,
      title: listingMap[b.listing_id] || t("fallbackServiceTitle"),
      status: b.status,
      scheduledAt: b.scheduled_at,
      personName: profileMap[b.customer_id] || t("fallbackPersonName"),
      type: "incoming" as const,
    })),
    // Egna köp ligger redan bland de utgående.
    ...managed
      .filter((b) => b.customer_id !== user.id)
      .map((b) => ({
        id: b.id,
        title: managedTitle.get(b.listing_id) || t("fallbackServiceTitle"),
        status: b.status,
        scheduledAt: b.scheduled_at,
        personName: managedPerson(b),
        type: "incoming" as const,
      })),
    ...(outgoing ?? []).map((b) => ({
      id: b.id,
      title: listingMap[b.listing_id] || t("fallbackServiceTitle"),
      status: b.status,
      scheduledAt: b.scheduled_at,
      personName: profileMap[b.creator_id] || t("fallbackPersonName"),
      type: "outgoing" as const,
    })),
  ];

  const listContent = (
    <>
      {/* Incoming bookings (as creator) */}
      <section className={hasIncoming || managed.length === 0 ? "mb-10" : "hidden"}>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
          <Calendar size={18} className="text-[var(--usha-gold)]" />
          {t("incomingHeading")}
        </h2>
        {!hasIncoming ? (
          <NoBookings />
        ) : (
          <div className="space-y-3">
            {incoming.map((booking) => {
              const status = STATUS_LABELS[booking.status] ?? STATUS_LABELS.pending;
              return (
                <div
                  key={booking.id}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {listingMap[booking.listing_id] || t("fallbackServiceTitle")}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}
                      >
                        {t(status.labelKey)}
                      </span>
                      {booking.amount_paid && booking.amount_paid > 0 && (
                        <span className="flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-xs font-medium text-green-400">
                          <CreditCard size={10} />
                          {t("paidBadge")}
                        </span>
                      )}
                      {(booking as { sessions_total?: number | null }).sessions_total != null &&
                        (booking as { sessions_total?: number | null }).sessions_total! > 0 && (
                          <DanceCounter
                            redeemed={(booking as { sessions_redeemed?: number | null }).sessions_redeemed ?? 0}
                            total={(booking as { sessions_total?: number | null }).sessions_total!}
                          />
                        )}
                      {(booking as { minutes_total?: number | null }).minutes_total != null &&
                        (booking as { minutes_total?: number | null }).minutes_total! > 0 && (
                          <MinutesCounter
                            redeemed={(booking as { minutes_redeemed?: number | null }).minutes_redeemed ?? 0}
                            total={(booking as { minutes_total?: number | null }).minutes_total!}
                          />
                        )}
                      {(booking as { agreed_price?: number | null }).agreed_price != null && (
                        <span className="rounded-full bg-[var(--usha-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--usha-accent)]">
                          {t("compensation", { amount: (booking as { agreed_price?: number | null }).agreed_price ?? 0 })}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--usha-muted)]">
                      <span>{t("customerLabel", { name: profileMap[booking.customer_id] || t("fallbackPersonName") })}</span>
                      <span className="flex items-center gap-1">
                        <Clock size={12} />
                        {formatDate(booking.scheduled_at)}
                      </span>
                      {booking.guest_count > 1 && (
                        <span className="flex items-center gap-1">
                          <Users size={12} />
                          {t("guestCount", { count: booking.guest_count })}
                        </span>
                      )}
                    </div>
                    {booking.notes && (
                      <p className="mt-2 text-sm text-[var(--usha-muted)] italic">
                        &ldquo;{booking.notes}&rdquo;
                      </p>
                    )}
                    {booking.special_requests && (
                      <p className="mt-1 text-sm text-[var(--usha-gold)]/80 italic">
                        {t("specialRequests", { requests: booking.special_requests })}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {booking.status === "pending" && (
                      <>
                        <ConfirmButton bookingId={booking.id} />
                        <CancelButton
                          bookingId={booking.id}
                          isPaid={!!booking.amount_paid && booking.amount_paid > 0}
                          paidAmount={booking.amount_paid ?? null}
                        />
                      </>
                    )}
                    {booking.status === "confirmed" && (
                      <>
                        {(booking as { sessions_total?: number | null }).sessions_total != null &&
                          (booking as { sessions_total?: number | null }).sessions_total! > 0 && (
                            <RedeemSessionButton
                              bookingId={booking.id}
                              redeemed={(booking as { sessions_redeemed?: number | null }).sessions_redeemed ?? 0}
                              total={(booking as { sessions_total?: number | null }).sessions_total!}
                            />
                          )}
                        {(booking as { minutes_total?: number | null }).minutes_total != null &&
                          (booking as { minutes_total?: number | null }).minutes_total! > 0 && (
                            <RedeemMinutesButton
                              bookingId={booking.id}
                              redeemed={(booking as { minutes_redeemed?: number | null }).minutes_redeemed ?? 0}
                              total={(booking as { minutes_total?: number | null }).minutes_total!}
                            />
                          )}
                        <RescheduleButton
                          bookingId={booking.id}
                          currentDate={booking.scheduled_at}
                          occurrences={occurrencesFor(booking.listing_id, true)}
                          currentListingId={booking.listing_id}
                        />
                        {/* Comp a paid service/b2b booking (free intro etc.) — hides
                            the customer's "Betala" button. Only while unpaid. */}
                        {!(booking as { stripe_payment_id?: string | null }).stripe_payment_id &&
                          (listingMetaMap[booking.listing_id]?.price ?? 0) > 0 &&
                          ["service", "b2b_offering"].includes(
                            listingMetaMap[booking.listing_id]?.listing_type ?? ""
                          ) && (
                            <FreeToggleButton
                              bookingId={booking.id}
                              isFree={!!(booking as { is_free?: boolean | null }).is_free}
                            />
                          )}
                        <CompleteButton bookingId={booking.id} />
                        <CancelButton
                          bookingId={booking.id}
                          isPaid={!!booking.amount_paid && booking.amount_paid > 0}
                          paidAmount={booking.amount_paid ?? null}
                        />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bokningar där man är medarrangör: bara läsning */}
      {managed.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
            <Users size={18} className="text-[var(--usha-gold)]" />
            {t("managedHeading")}
          </h2>
          <p className="mb-4 text-sm text-[var(--usha-muted)]">{t("managedNote")}</p>
          <div className="space-y-3">
            {managed.map((booking) => {
              const status = STATUS_LABELS[booking.status] ?? STATUS_LABELS.pending;
              return (
                <div
                  key={booking.id}
                  className="rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5"
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {managedTitle.get(booking.listing_id) || t("fallbackServiceTitle")}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}>
                      {t(status.labelKey)}
                    </span>
                    {!!booking.amount_paid && booking.amount_paid > 0 && (
                      <span className="flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-xs font-medium text-green-400">
                        <CreditCard size={10} />
                        {t("paidBadge")}
                      </span>
                    )}
                    {!!booking.sessions_total && booking.sessions_total > 0 && (
                      <DanceCounter redeemed={booking.sessions_redeemed ?? 0} total={booking.sessions_total} />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--usha-muted)]">
                    <span>{t("customerLabel", { name: managedPerson(booking) })}</span>
                    <span className="flex items-center gap-1">
                      <Clock size={12} />
                      {formatDate(booking.scheduled_at)}
                    </span>
                    {(booking.guest_count ?? 1) > 1 && (
                      <span className="flex items-center gap-1">
                        <Users size={12} />
                        {t("guestCount", { count: booking.guest_count ?? 1 })}
                      </span>
                    )}
                  </div>
                  {booking.notes && (
                    <p className="mt-2 text-sm italic text-[var(--usha-muted)]">&ldquo;{booking.notes}&rdquo;</p>
                  )}
                  {booking.special_requests && (
                    <p className="mt-1 text-sm italic text-[var(--usha-gold)]/80">
                      {t("specialRequests", { requests: booking.special_requests })}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Outgoing bookings (as customer) */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
          <Calendar size={18} className="text-[var(--usha-accent)]" />
          {t("myBookingsHeading")}
        </h2>
        {!hasOutgoing ? (
          <NoBookings />
        ) : (
          <div className="space-y-3">
            {outgoing.map((booking) => {
              const status = STATUS_LABELS[booking.status] ?? STATUS_LABELS.pending;
              return (
                <div
                  key={booking.id}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {listingMap[booking.listing_id] || t("fallbackServiceTitle")}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}
                      >
                        {t(status.labelKey)}
                      </span>
                      {(booking as { sessions_total?: number | null }).sessions_total != null &&
                        (booking as { sessions_total?: number | null }).sessions_total! > 0 && (
                          <DanceCounter
                            redeemed={(booking as { sessions_redeemed?: number | null }).sessions_redeemed ?? 0}
                            total={(booking as { sessions_total?: number | null }).sessions_total!}
                          />
                        )}
                      {(booking as { minutes_total?: number | null }).minutes_total != null &&
                        (booking as { minutes_total?: number | null }).minutes_total! > 0 && (
                          <MinutesCounter
                            redeemed={(booking as { minutes_redeemed?: number | null }).minutes_redeemed ?? 0}
                            total={(booking as { minutes_total?: number | null }).minutes_total!}
                          />
                        )}
                      {(booking as { agreed_price?: number | null }).agreed_price != null && (
                        <span className="rounded-full bg-[var(--usha-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--usha-accent)]">
                          {t("compensation", { amount: (booking as { agreed_price?: number | null }).agreed_price ?? 0 })}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--usha-muted)]">
                      <span>{t("creatorLabel", { name: profileMap[booking.creator_id] || t("fallbackPersonName") })}</span>
                      <span className="flex items-center gap-1">
                        <Clock size={12} />
                        {formatDate(booking.scheduled_at)}
                      </span>
                    </div>
                    {booking.notes && (
                      <p className="mt-2 text-sm text-[var(--usha-muted)] italic">
                        &ldquo;{booking.notes}&rdquo;
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {booking.status === "confirmed" &&
                      !payrollLive(booking.creator_id) &&
                      listingMetaMap[booking.listing_id]?.listing_type === "b2b_offering" &&
                      ((booking as { agreed_price?: number | null }).agreed_price ?? 0) > 0 &&
                      assignmentRoutes.get(booking.creator_id) === "payroll" && (
                        <span className="max-w-xs rounded-lg bg-[var(--usha-gold)]/10 px-3 py-1.5 text-xs text-[var(--usha-gold)]">
                          {t("assignmentPayrollPending")}
                        </span>
                      )}
                    {booking.status === "confirmed" &&
                      ["b2b_offering", "service"].includes(
                        listingMetaMap[booking.listing_id]?.listing_type ?? ""
                      ) &&
                      !(
                        !payrollLive(booking.creator_id) &&
                        listingMetaMap[booking.listing_id]?.listing_type === "b2b_offering" &&
                        assignmentRoutes.get(booking.creator_id) === "payroll"
                      ) &&
                      !(booking as { stripe_payment_id?: string | null }).stripe_payment_id &&
                      (listingMetaMap[booking.listing_id]?.price ?? 0) > 0 && (
                        <PayB2BButton
                          bookingId={booking.id}
                          price={
                            (booking as { agreed_price?: number | null }).agreed_price ??
                            (listingMetaMap[booking.listing_id]?.price ?? 0)
                          }
                        />
                      )}
                    {(booking.status === "pending" ||
                      booking.status === "confirmed") && (
                      <>
                        <RescheduleButton
                          bookingId={booking.id}
                          currentDate={booking.scheduled_at}
                          occurrences={occurrencesFor(booking.listing_id)}
                          currentListingId={booking.listing_id}
                        />
                        {(() => {
                          const { deadline, block } = customerCancel(booking);
                          if (block) {
                            return (
                              <span className="max-w-xs text-xs text-[var(--usha-muted)]">
                                {block === "packageInUse" ? t("cancelPackageInUse") : t("cancelDeadlinePassed")}
                              </span>
                            );
                          }
                          return (
                            <span className="flex flex-col items-end gap-1">
                              <CancelButton
                                bookingId={booking.id}
                                isPaid={!!(booking as { stripe_payment_id?: string | null }).stripe_payment_id}
                                paidAmount={(booking as { amount_paid?: number | null }).amount_paid ?? null}
                              />
                              {deadline && (
                                <span className="text-[10px] text-[var(--usha-muted)]">
                                  {t("cancelUntil", { when: formatDate(deadline.toISOString()) })}
                                </span>
                              )}
                            </span>
                          );
                        })()}
                      </>
                    )}
                    {booking.status === "completed" &&
                      !reviewedBookingIds.has(booking.id) && (
                        <ReviewForm bookingId={booking.id} />
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Queue positions */}
      {hasQueue && (
        <section className="mt-10">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
            <Users size={18} className="text-[var(--usha-gold)]" />
            {t("myQueueHeading")}
          </h2>
          <div className="space-y-3">
            {queueEntries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-4 rounded-xl border border-[var(--usha-gold)]/20 bg-[var(--usha-gold)]/5 p-5"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--usha-gold)]/10">
                  <span className="text-sm font-bold text-[var(--usha-gold)]">
                    #{entry.position}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <span className="font-semibold">
                    {listingMap[entry.listing_id] || t("fallbackServiceTitle")}
                  </span>
                  <p className="text-xs text-[var(--usha-muted)]">
                    {t("queueAutoBookNote")}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[var(--usha-gold)]/10 px-3 py-1 text-xs font-medium text-[var(--usha-gold)]">
                  {t("queuePosition", { position: entry.position })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );

  return (
    <>
      <div className="mb-8">
        <Link
          href="/dashboard"
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-[var(--usha-muted)] transition-colors hover:text-[var(--usha-white)]"
        >
          <ArrowLeft size={14} />
          {t("back")}
        </Link>
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-[var(--usha-muted)]">
          {t("subtitle")}
        </p>
      </div>

      <BookingsViewToggle bookings={calendarBookings} listView={listContent} isCreator={userIsCreator} initialAvailableDates={availableDates} />
    </>
  );
}
