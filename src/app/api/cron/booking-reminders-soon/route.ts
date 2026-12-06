import { NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron/auth";
import { createClient } from "@supabase/supabase-js";
import { sendBookingReminderEmail } from "@/lib/email/send-booking-reminder";
import { fetchListingTheme } from "@/lib/listings/theme";
import { shouldSendEmail } from "@/lib/email/check-preferences";
import { createNotification } from "@/lib/notifications/create";
import { checkinLink, soonReminderChannels, soonReminderDecision, soonReminderRange } from "@/lib/bookings/soon-reminder";
import { stockholmClock } from "@/lib/taxi/reminders";

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/**
 * Cron (varje kvart, vercel.json; usha-cron-workern pingar också varje timme):
 * "snart dags"-påminnelsen.
 *
 * Kan gästen checka in själv går påminnelsen när incheckningen öppnar (start
 * − 30 min) och bär en stor "Checka in nu" som leder till biljetten med
 * ?checkin=1. Annars som förr, inom två timmar före start. Reglerna står i
 * lib/bookings/soon-reminder.ts.
 *
 * Dubbletter: reminder_soon_sent_at stämplas villkorat INNAN mejlet går, så
 * att två körningar samtidigt (Vercel och workern) inte skickar två mejl.
 */
export async function GET(req: NextRequest) {
  if (!verifyCronAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  const now = new Date();
  const { from, to } = soonReminderRange(now);

  const { data: bookings, error } = await admin
    .from("bookings")
    .select("id, status, scheduled_at, customer_id, creator_id, listing_id, guest_email, guest_name, refunded_at, checked_in_at, sessions_total")
    .eq("status", "confirmed")
    .is("reminder_soon_sent_at", null)
    .gte("scheduled_at", from)
    .lte("scheduled_at", to);
  if (error) {
    console.error("booking-reminders-soon query failed:", error);
    return NextResponse.json({ error: "query" }, { status: 500 });
  }
  if (!bookings?.length) return NextResponse.json({ sent: 0 });

  let sent = 0;

  for (const b of bookings) {
    const { data: listing } = await admin
      .from("listings")
      .select("title, event_location, duration_minutes, organizer_name, event_date, event_time, event_end_time")
      .eq("id", b.listing_id)
      .single();

    const decision = soonReminderDecision(b, listing ?? null, now);
    if (!decision) continue;

    let to: string | null = null;
    let customerName = "Kund";
    let emailAllowed = true;

    if (b.customer_id) {
      emailAllowed = await shouldSendEmail(b.customer_id, "notif_booking_confirmed");
      const { data: cust } = await admin
        .from("profiles")
        .select("email, full_name")
        .eq("id", b.customer_id)
        .single();
      to = cust?.email ?? null;
      customerName = cust?.full_name || "Kund";
    } else if (b.guest_email) {
      to = b.guest_email;
      customerName = b.guest_name || "Gäst";
    }

    // Avstängda bokningsmejl stänger också pushen (beslut Pablo 2026-12-01).
    const channels = soonReminderChannels({
      decision,
      hasAccount: !!b.customer_id,
      hasEmail: !!to,
      prefAllows: emailAllowed,
    });
    const wantsEmail = channels.email;
    const wantsPush = channels.push;
    if (!wantsEmail && !wantsPush) continue;

    // Markera först: hellre en missad påminnelse än två.
    const { data: marked } = await admin
      .from("bookings")
      .update({ reminder_soon_sent_at: now.toISOString() })
      .eq("id", b.id)
      .is("reminder_soon_sent_at", null)
      .select("id");
    if (!marked?.length) continue;

    const checkinUrl = decision === "checkin" ? checkinLink(b.id) : undefined;
    // Kvällens tema, en gång för både mejl och push.
    const theme = (await fetchListingTheme(admin, b.listing_id)).theme;

    if (wantsEmail && to) {
      const { data: creator } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", b.creator_id)
        .single();
      try {
        await sendBookingReminderEmail({
          to,
          customerName,
          serviceName: listing?.title || "Din bokning",
          scheduledAt: new Date(b.scheduled_at),
          creatorName: listing?.organizer_name || creator?.full_name || "Arrangör",
          location: listing?.event_location || undefined,
          bookingId: b.id,
          durationMinutes: listing?.duration_minutes || undefined,
          variant: "soon",
          customerId: b.customer_id,
          theme,
          checkinPath: checkinUrl,
        });
      } catch (err) {
        console.error(`Booking soon-reminder failed for ${b.id}:`, err);
      }
    }

    if (wantsPush && checkinUrl) {
      await createNotification({
        userId: b.customer_id!,
        type: "ticket_checkin",
        titleKey: "ticketCheckinTitle",
        // Med tema en egen nyckel, så att temat står i meningen på läsarens språk.
        bodyKey: theme ? "ticketCheckinOpenThemeMsg" : "ticketCheckinOpenMsg",
        params: {
          title: listing?.title ?? "",
          time: stockholmClock(b.scheduled_at),
          ...(theme ? { theme } : {}),
        },
        link: checkinUrl,
        pushTag: `ticket-checkin-${b.id}`,
        pushActions: [{ action: "ticket-checkin", titleKey: "ticketCheckinAction", url: checkinUrl }],
      }).catch((e) => console.error("ticket check-in notification failed:", e));
    }

    sent++;
  }

  return NextResponse.json({ sent });
}
