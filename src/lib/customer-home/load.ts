import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmailProven } from "@/lib/auth/email-proven";
import { normalizeEmail } from "@/lib/email/normalize";
import type { OwnBooking } from "./home";

const COLUMNS =
  "id, listing_id, status, scheduled_at, refunded_at, guest_count, sessions_total, sessions_redeemed, pass_expires_at, listings(title, slug, category, image_url, is_active, listing_type, event_date, event_time, event_end_time, event_location, event_city, event_place_id, event_lat, event_lng, pass_series_id, pass_series_ids)";

/** Tillräckligt för varje rimligt konto, och ett tak för sidans laddning. */
const LIMIT = 200;

/** Tecknen _ och % är jokertecken i ilike. En adress får innehålla understreck. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Den inloggades egna bokningar: kontots, och gästköp på samma adress.
 *
 * Läses med service-role, eftersom ett klippkort vars annons inte längre säljs
 * (is_active = false) annars tappar både namn och serier: RLS på listings
 * visar bara aktiva annonser. Därför är villkoret på customer_id det enda som
 * skiljer den här besökarens bokningar från alla andras. `user` måste komma
 * från getCurrentUser, aldrig från något besökaren skickat.
 *
 * Gästköpen följer samma regel som /app/tickets: bara när kontot bevisat att
 * det äger adressen (lib/auth/email-proven.ts).
 */
export async function loadOwnBookings(user: User): Promise<OwnBooking[]> {
  const admin = createAdminClient();
  const email = isEmailProven(user) ? normalizeEmail(user.email) : null;

  const [own, guest] = await Promise.all([
    admin
      .from("bookings")
      .select(COLUMNS)
      .eq("customer_id", user.id)
      .neq("status", "canceled")
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    email
      ? admin
          .from("bookings")
          .select(`guest_email, ${COLUMNS}`)
          .is("customer_id", null)
          .ilike("guest_email", escapeLike(email))
          .neq("status", "canceled")
          .order("created_at", { ascending: false })
          .limit(LIMIT)
      : Promise.resolve({ data: null }),
  ]);

  const guestRows = ((guest.data ?? []) as unknown as (OwnBooking & { guest_email: string | null })[]).filter(
    (b) => normalizeEmail(b.guest_email) === email,
  );
  const byId = new Map<string, OwnBooking>();
  for (const b of [...((own.data ?? []) as unknown as OwnBooking[]), ...guestRows]) {
    byId.set(b.id, { ...b, listings: Array.isArray(b.listings) ? (b.listings[0] ?? null) : b.listings });
  }
  return [...byId.values()];
}
