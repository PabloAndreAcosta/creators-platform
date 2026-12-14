import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Tidsstyrd strömbrytare för annonser.
 *
 * listings.deactivate_at / activate_at säger när is_active ska slås om. Jobbet
 * avaktiverar FÖRST och aktiverar sedan: vid ett byte (gamla klippkort ut, nya
 * in samma minut) finns då aldrig ett ögonblick där båda säljs.
 *
 * Kolumnen nollas i samma uppdatering som omslaget, så nästa körning hittar
 * inget att göra (idempotent) och en senare manuell ändring av is_active står
 * sig. Filtret `lte(now)` gör att en tidpunkt i framtiden aldrig rörs.
 */
export interface ScheduledActivationResult {
  deactivated: string[];
  activated: string[];
}

export async function applyScheduledActivation(
  admin: SupabaseClient,
  now: Date = new Date()
): Promise<ScheduledActivationResult> {
  const nowIso = now.toISOString();

  const off = await admin
    .from("listings")
    .update({ is_active: false, deactivate_at: null })
    .not("deactivate_at", "is", null)
    .lte("deactivate_at", nowIso)
    .select("id");
  if (off.error) throw new Error(`deactivate: ${off.error.message}`);

  const on = await admin
    .from("listings")
    .update({ is_active: true, activate_at: null })
    .not("activate_at", "is", null)
    .lte("activate_at", nowIso)
    .select("id");
  if (on.error) throw new Error(`activate: ${on.error.message}`);

  return {
    deactivated: ((off.data ?? []) as { id: string }[]).map((r) => r.id),
    activated: ((on.data ?? []) as { id: string }[]).map((r) => r.id),
  };
}
