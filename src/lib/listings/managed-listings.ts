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
