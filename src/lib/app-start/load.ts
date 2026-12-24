import { createClient } from "@/lib/supabase/server";
import { BROWSABLE_TYPES } from "@/lib/listings/browse";
import { todayStockholm } from "@/lib/listings/time-window";
import type { EveningRow } from "./evenings";

/**
 * Kvällarna till appens startskärm och till listan "Alla kvällar". En enda
 * fråga för båda, så att räknaren på startskärmen aldrig säger ett annat antal
 * än listan visar.
 *
 * Samma urval som på webben: publika kvällar från i dag och framåt, inga
 * klippkort och inga tjänster utan datum.
 */
export async function loadEvenings(): Promise<EveningRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("listings")
    .select(
      "id, slug, title, price, event_date, event_time, event_end_time, event_venue, event_city, event_location, image_url, series_id, series_slug, organizer_name, capacity, tickets_sold, early_bird_start, early_bird_end, early_bird_price, public_sale_at, ticket_types(price)",
    )
    .eq("is_active", true)
    .eq("is_public", true)
    .or(BROWSABLE_TYPES)
    .gte("event_date", todayStockholm())
    .order("event_date", { ascending: true })
    .limit(500);
  return (data as EveningRow[] | null) ?? [];
}
