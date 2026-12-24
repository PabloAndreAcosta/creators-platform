import type { SupabaseClient } from "@supabase/supabase-js";

export interface SeriesEvening {
  id: string;
  series_id: string;
}
export interface EveningManager {
  listing_id: string;
  user_id: string;
  role: string;
  can_scan: boolean | null;
  can_view_stats: boolean | null;
}
export interface InheritedManager {
  user_id: string;
  role: string;
  can_scan: boolean;
  can_manage: true;
  can_view_stats: boolean;
}

/**
 * Medarrangörerna ett klippkort ska ärva: de som är medarrangör på VARJE kommande
 * kväll i VARJE serie kortet gäller.
 *
 * Alla serier, inte någon: ett kort som även gäller en annan serie har köpare som
 * den ena seriens medarrangör inte har med att göra. En serie utan kommande
 * kvällar ger därför ingen arvtagare alls. Skanning och statistik följer bara med
 * om de också finns på alla kvällar.
 */
export function commonManagers(
  seriesIds: string[],
  evenings: SeriesEvening[],
  managers: EveningManager[]
): InheritedManager[] {
  if (seriesIds.length === 0) return [];
  if (!seriesIds.every((s) => evenings.some((e) => e.series_id === s))) return [];
  const eveningIds = new Set(evenings.map((e) => e.id));
  const byUser = new Map<string, EveningManager[]>();
  for (const m of managers) {
    if (!eveningIds.has(m.listing_id)) continue;
    byUser.set(m.user_id, [...(byUser.get(m.user_id) ?? []), m]);
  }
  return [...byUser.entries()]
    .filter(([, rows]) => new Set(rows.map((r) => r.listing_id)).size === eveningIds.size)
    .map(([user_id, rows]) => ({
      user_id,
      role: rows[0].role,
      can_scan: rows.every((r) => !!r.can_scan),
      can_manage: true as const,
      can_view_stats: rows.every((r) => !!r.can_view_stats),
    }));
}

/**
 * Lägger seriens gemensamma medarrangörer på klippkortet. En rad som redan finns
 * rörs inte, så en medarrangör som ägaren tagit bort från kortet kommer inte
 * tillbaka. `ownerId` begränsar till ägarens egna kvällar. Kastar aldrig: kortet
 * är redan sparat, och medarrangören går att lägga till för hand.
 */
export async function inheritSeriesManagers(
  admin: SupabaseClient,
  input: { passListingId: string; ownerId: string; seriesIds: string[]; today: string }
): Promise<number> {
  try {
    if (input.seriesIds.length === 0) return 0;
    const { data: evenings, error: eveningsErr } = await admin
      .from("listings")
      .select("id, series_id")
      .in("series_id", input.seriesIds)
      .eq("user_id", input.ownerId)
      .gte("event_date", input.today);
    if (eveningsErr) throw eveningsErr;
    if (!evenings?.length) return 0;

    const { data: managers, error: managersErr } = await admin
      .from("listing_collaborators")
      .select("listing_id, user_id, role, can_scan, can_view_stats")
      .in("listing_id", evenings.map((e) => e.id))
      .eq("status", "accepted")
      .eq("can_manage", true);
    if (managersErr) throw managersErr;

    const inherit = commonManagers(
      input.seriesIds,
      evenings as SeriesEvening[],
      (managers ?? []) as EveningManager[]
    ).filter((m) => m.user_id !== input.ownerId);
    if (inherit.length === 0) return 0;

    const { error } = await admin.from("listing_collaborators").upsert(
      inherit.map((m) => ({
        ...m,
        listing_id: input.passListingId,
        status: "accepted",
        accepted_at: new Date().toISOString(),
        invited_by: input.ownerId,
      })),
      { onConflict: "listing_id,user_id", ignoreDuplicates: true }
    );
    if (error) throw error;
    return inherit.length;
  } catch (err) {
    console.error("inheritSeriesManagers misslyckades:", err);
    return 0;
  }
}
