import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit";
import { createNotification } from "@/lib/notifications/create";
import { UTM_COOKIE, utmBookingFieldsFromCookie } from "@/lib/analytics/utm";

/**
 * Kunden väljer "Betala med friskvårdsbidrag (Epassi)" på ett klippkort.
 *
 * Epassi har inget API i Sverige, så betalningen sker i Epassi-appen och vi
 * kan inte se den härifrån. Här skapas därför bara ett vilande klippkort
 * (status pending, payment_method epassi) som arrangören bekräftar på
 * /app/epassi när köpet syns i Epassis leverantörsportal. Inget pris, ingen
 * giltighetstid och inget klipp räknas förrän dess.
 *
 * Bara klippkort som är flaggade som friskvård (is_wellness_eligible) kan
 * väljas — samma kort som finns som produkter i Epassi.
 *
 * Inget konto krävs (Pablo 2026-12-14: så få tryck som möjligt). Som Swish:
 * namn och e-post följer med, förifyllda för inloggade, och bokningen blir en
 * gästbokning (customer_id null) när ingen är inloggad. Namnet är det
 * arrangören letar efter i Epassis portal, därför krävs det här. Kortet
 * mejlas till adressen när arrangören bekräftat.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Fler vilande Epassi-kort än så per adress är ett fel eller missbruk, inte ett köp. */
const MAX_PENDING_PER_EMAIL = 3;

export async function POST(req: NextRequest) {
  // Tak per IP, som Swish: utan konto är det här som stoppar brus.
  const rl = rateLimit(getRateLimitKey(req, "epassi"), 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "too_many_requests" }, { status: 429 });

  let payload: { listingId?: unknown; name?: unknown; email?: unknown };
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const listingId = payload?.listingId;
  if (typeof listingId !== "string" || !UUID.test(listingId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const user = await getCurrentUser();
  const admin = createAdminClient();
  // Inloggad utan ifyllda fält: kontots namn och adress räcker.
  const profile = user
    ? (await admin.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle()).data
    : null;
  const name = (String(payload.name ?? "").trim() || profile?.full_name || "").trim().slice(0, 120);
  const email = (String(payload.email ?? "").trim() || profile?.email || user?.email || "")
    .trim()
    .toLowerCase()
    .slice(0, 254);
  if (!EMAIL.test(email)) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ error: "name_required" }, { status: 400 });

  const { data: listing } = await admin
    .from("listings")
    .select("id, user_id, title, price, listing_type, session_count, is_active, is_public, is_wellness_eligible")
    .eq("id", listingId)
    .maybeSingle();

  if (
    !listing ||
    listing.listing_type !== "package" ||
    !(listing.session_count > 0) ||
    !listing.is_active ||
    !listing.is_public ||
    !listing.is_wellness_eligible ||
    !(listing.price > 0)
  ) {
    return NextResponse.json({ error: "not_epassi_eligible" }, { status: 400 });
  }

  // Samma adress och samma kort: återanvänd den vilande bokningen i stället
  // för att skapa en ny för varje tryck. Inloggade räknas även på kontot, så
  // att vilande köp från före gästvägen (utan guest_email) också syns.
  // Separata eq() i stället för en or()-sträng: adressen kommer från
  // formuläret och får inte hamna i PostgREST:s filtersyntax.
  const pendingFor = (column: "guest_email" | "customer_id", value: string) =>
    admin
      .from("bookings")
      .select("id, listing_id")
      .eq(column, value)
      .eq("payment_method", "epassi")
      .eq("status", "pending");
  const [byEmail, byAccount] = await Promise.all([
    pendingFor("guest_email", email),
    user ? pendingFor("customer_id", user.id) : Promise.resolve({ data: [] as { id: string; listing_id: string }[] }),
  ]);
  const pending = new Map<string, { id: string; listing_id: string }>();
  for (const b of [...(byEmail.data ?? []), ...(byAccount.data ?? [])]) pending.set(b.id, b);

  const existing = [...pending.values()].find((b) => b.listing_id === listing.id);
  if (existing) {
    return NextResponse.json({ bookingId: existing.id, title: listing.title, price: listing.price, name, reused: true });
  }
  if (pending.size >= MAX_PENDING_PER_EMAIL) {
    return NextResponse.json({ error: "too_many_pending" }, { status: 429 });
  }

  const { data: booking, error } = await admin
    .from("bookings")
    .insert({
      listing_id: listing.id,
      creator_id: listing.user_id,
      customer_id: user?.id ?? null,
      guest_name: name,
      guest_email: email,
      status: "pending",
      booking_type: "ticket",
      scheduled_at: new Date().toISOString(),
      payment_method: "epassi",
      sessions_total: listing.session_count,
      sessions_redeemed: 0,
      platform_fee_amount: 0,
      // Kanalen (usha_utm), som Stripe-vägen. Se lib/analytics/utm.ts.
      ...utmBookingFieldsFromCookie(req.cookies.get(UTM_COOKIE)?.value),
    })
    .select("id")
    .single();

  if (error || !booking) {
    console.error("Epassi: kunde inte skapa vilande klippkort", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  await createNotification({
    userId: listing.user_id,
    type: "booking_new",
    titleKey: "epassiRequestTitle",
    bodyKey: "epassiRequestMsg",
    params: { name, service: listing.title },
    link: "/app/epassi",
  });

  return NextResponse.json({ bookingId: booking.id, title: listing.title, price: listing.price, name });
}
