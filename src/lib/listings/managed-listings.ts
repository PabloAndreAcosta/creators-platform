import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Annonser någon får administrera utan att äga dem: accepterad medarrangör med
 * can_manage. Samma regel som canManageListing, men för listor och summeringar
 * där sidan måste veta VILKA annonser det gäller.
 *
 * Allt här läser med service-role, eftersom RLS på bookings bara släpper igenom
 * säljaren och köparen. Därför går varje läsning på uttryckliga annons-id, aldrig
 * på ägarens id: ägaren kan ha andra evenemang som medarrangören inte har med
 * att göra.
 */

/** Långa id-listor delas upp så att adressen inte blir för lång. */
const ID_CHUNK = 100;
/** PostgREST lämnar högst 1000 rader per svar, utan att säga till. */
const PAGE = 1000;

export async function managedListingIds(admin: SupabaseClient, userId: string): Promise<string[]> {
  return collaboratorListingIds(admin, userId, "can_manage");
}

/** Annonser där personen har minst en av behörigheterna can_manage och can_view_stats. */
export async function statsListingIds(admin: SupabaseClient, userId: string): Promise<string[]> {
  const [managed, stats] = await Promise.all([
    collaboratorListingIds(admin, userId, "can_manage"),
    collaboratorListingIds(admin, userId, "can_view_stats"),
  ]);
  return [...new Set([...managed, ...stats])];
}

async function collaboratorListingIds(
  admin: SupabaseClient,
  userId: string,
  permission: "can_manage" | "can_view_stats"
): Promise<string[]> {
  const { data, error } = await admin
    .from("listing_collaborators")
    .select("listing_id")
    .eq("user_id", userId)
    .eq("status", "accepted")
    .eq(permission, true);
  // Fel ger ingen åtkomst, aldrig mer.
  if (error) {
    console.error("collaboratorListingIds misslyckades:", error.message);
    return [];
  }
  return [...new Set((data ?? []).map((r) => r.listing_id as string))];
}

/**
 * Bokningarna på annonserna i `listingIds`. Tom lista ger inga rader. Rader där
 * personen själv är säljare utelämnas: dem hämtar sidorna redan som egna.
 */
export async function loadManagedBookings<T>(
  admin: SupabaseClient,
  userId: string,
  listingIds: string[],
  columns: string,
  opts: { statuses?: string[] } = {}
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < listingIds.length; i += ID_CHUNK) {
    const chunk = listingIds.slice(i, i + ID_CHUNK);
    for (let from = 0; ; from += PAGE) {
      let query = admin.from("bookings").select(columns).in("listing_id", chunk).neq("creator_id", userId);
      if (opts.statuses) query = query.in("status", opts.statuses);
      const { data, error } = await query.order("id", { ascending: true }).range(from, from + PAGE - 1);
      if (error) {
        console.error("loadManagedBookings misslyckades:", error.message);
        return rows;
      }
      rows.push(...((data ?? []) as unknown as T[]));
      if ((data ?? []).length < PAGE) break;
    }
  }
  return rows;
}

export interface ManagedAccess {
  canScan: boolean;
  /** Ägaren har gett insyn i avräkningen (lib/listings/settlement-access.ts). */
  canViewSettlement: boolean;
}

/**
 * Annonserna personen är medarrangör på, med de rättigheter startsidan behöver.
 * Samma urval som managedListingIds. Saknas kolumnen för avräkningen blir den
 * rätten nej, som i settlementAccess.
 */
export async function managedListingAccess(admin: SupabaseClient, userId: string): Promise<Map<string, ManagedAccess>> {
  const { data, error } = await admin
    .from("listing_collaborators")
    .select("listing_id, can_scan, can_view_settlement")
    .eq("user_id", userId)
    .eq("status", "accepted")
    .eq("can_manage", true);
  if (error) {
    const ids = await managedListingIds(admin, userId);
    return new Map(ids.map((id) => [id, { canScan: false, canViewSettlement: false }]));
  }
  return new Map(
    (data ?? []).map((r) => [
      r.listing_id as string,
      { canScan: r.can_scan === true, canViewSettlement: r.can_view_settlement === true },
    ])
  );
}

/**
 * Bokningarna på givna annonser, alla sidor. Anroparen svarar för att id:na är
 * den inloggades egna eller kommer från managedListingIds.
 */
export async function loadBookingsOnListings<T>(
  admin: SupabaseClient,
  listingIds: readonly string[],
  columns: string,
  opts: { statuses: string[]; createdFrom?: string }
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < listingIds.length; i += ID_CHUNK) {
    for (let from = 0; ; from += PAGE) {
      let query = admin
        .from("bookings")
        .select(columns)
        .in("listing_id", listingIds.slice(i, i + ID_CHUNK))
        .in("status", opts.statuses);
      if (opts.createdFrom) query = query.gte("created_at", opts.createdFrom);
      const { data, error } = await query.order("id", { ascending: true }).range(from, from + PAGE - 1);
      // Hellre ingen siffra än en för låg: sidan visar resten utan försäljningen.
      if (error) throw new Error(`loadBookingsOnListings: ${error.message}`);
      rows.push(...((data ?? []) as unknown as T[]));
      if ((data ?? []).length < PAGE) break;
    }
  }
  return rows;
}
