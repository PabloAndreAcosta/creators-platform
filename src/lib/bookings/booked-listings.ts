import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Annonserna bakom en köpares bokningar, också när de inte längre säljs.
 *
 * RLS på listings visar bara aktiva annonser. Den som läste sin biljett med
 * annonsen inbäddad fick därför null när ett klippkort byttes ut eller en
 * kväll avpublicerades: "Bokning" i stället för namnet, ingen bild och inget
 * datum. Köpet gäller ju ändå.
 *
 * Läses med service-role, så anroparen svarar för att bokningarna är den
 * inloggades egna: hämta dem med användarens egen klient (RLS), eller med ett
 * villkor på hens id. Skicka aldrig in id:n som besökaren själv angett.
 */
export async function listingsForBookings<T extends { id: string }>(
  bookings: readonly { listing_id?: string | null }[],
  columns: string,
): Promise<Map<string, T>> {
  const ids = [...new Set(bookings.map((b) => b.listing_id).filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const { data } = await createAdminClient().from("listings").select(`id, ${columns}`).in("id", ids);
  return new Map(((data ?? []) as unknown as T[]).map((l) => [l.id, l]));
}

/** Bokningarna med sin annons inbäddad som `listings`, samma form som ett embed. */
export async function withListings<B extends { listing_id?: string | null }>(
  bookings: readonly B[],
  columns: string,
): Promise<(B & { listings: Record<string, unknown> | null })[]> {
  const byId = await listingsForBookings<{ id: string } & Record<string, unknown>>(bookings, columns);
  return bookings.map((b) => ({ ...b, listings: (b.listing_id && byId.get(b.listing_id)) || null }));
}
