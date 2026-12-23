import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Vem får se kvällens avräkning?
 *
 * - "owner": allt, och får ändra delningen.
 * - "read":  medarrangör (can_manage) som ägaren aktivt gett insyn
 *            (can_view_settlement). Ser siffrorna, ändrar inget.
 * - "none":  ingen insyn. Standard, även för medarrangörer: hur mycket ekonomi
 *            en medarrangör ser är ägarens val.
 *
 * Tills migrationen 20261223120000 är körd saknas kolumnen. Då ger frågan ett
 * fel och svaret blir "none", alltså som före ändringen.
 *
 * Kräver service-role-klient, som stats-access.ts.
 */
export type SettlementAccess = "owner" | "read" | "none";

export async function settlementAccess(
  admin: SupabaseClient,
  userId: string,
  listingId: string,
  ownerId: string
): Promise<SettlementAccess> {
  if (userId === ownerId) return "owner";
  const { data, error } = await admin
    .from("listing_collaborators")
    .select("can_view_settlement")
    .eq("listing_id", listingId)
    .eq("user_id", userId)
    .eq("status", "accepted")
    .eq("can_manage", true)
    .maybeSingle();
  if (error) return "none";
  return (data as { can_view_settlement?: boolean } | null)?.can_view_settlement === true ? "read" : "none";
}

/** Postgres och PostgREST har var sin kod för en kolumn som inte finns. */
export function isMissingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}
