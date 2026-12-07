import type { SupabaseClient } from "@supabase/supabase-js";
import { isUndatedPurchase, withdrawalState } from "./withdrawal";

/**
 * "Börja använda kortet nu" (2 kap. 15 § p. 3 distansavtalslagen).
 *
 * Kort köpta via en förmånsportal (Benify, Epassi) går inte genom Ushas kassa,
 * där frågan annars ställs med en kryssruta. Köparen gör begäran i stället på
 * kortet. Utan begäran dras ingenting av vid ånger. Dörren nekar aldrig den
 * som inte tryckt: begäran påverkar bara beloppet vid en ånger.
 */
export const EARLY_START_METHODS = ["benify", "epassi"] as const;

export interface EarlyStartBookingLike {
  status: string | null;
  created_at: string | null;
  amount_paid: number | null;
  is_free?: boolean | null;
  sessions_total: number | null;
  minutes_total?: number | null;
  payment_method: string | null;
  pass_early_start_requested_at?: string | null;
}

/** Ska knappen visas? Bara förmånskort inom ångerfristen som inte redan begärt. */
export function canRequestEarlyStart(b: EarlyStartBookingLike, now: Date = new Date()): boolean {
  if (!(EARLY_START_METHODS as readonly string[]).includes(b.payment_method ?? "")) return false;
  if (b.pass_early_start_requested_at) return false;
  if (!isUndatedPurchase(b)) return false;
  return withdrawalState(b, now).kind === "open";
}

export type EarlyStartResult =
  | { ok: true; requestedAt: string; already: boolean }
  | { ok: false; error: "notFound" | "notAllowed" | "withdrawn" | "failed" };

export async function requestEarlyStart(
  admin: SupabaseClient,
  bookingId: string,
  now: Date = new Date()
): Promise<EarlyStartResult> {
  const { data: b } = await admin
    .from("bookings")
    .select("id, status, created_at, amount_paid, is_free, sessions_total, minutes_total, payment_method, pass_early_start_requested_at")
    .eq("id", bookingId)
    .maybeSingle();
  if (!b) return { ok: false, error: "notFound" };
  if (b.pass_early_start_requested_at) {
    return { ok: true, requestedAt: b.pass_early_start_requested_at, already: true };
  }
  const { data: withdrawn } = await admin
    .from("booking_withdrawals")
    .select("id")
    .eq("booking_id", b.id)
    .maybeSingle();
  if (withdrawn) return { ok: false, error: "withdrawn" };
  if (!canRequestEarlyStart(b, now)) return { ok: false, error: "notAllowed" };

  const at = now.toISOString();
  const { error } = await admin
    .from("bookings")
    .update({ pass_early_start_requested_at: at, updated_at: at })
    .eq("id", b.id)
    .is("pass_early_start_requested_at", null);
  if (error) {
    console.error("Begäran om att börja direkt kunde inte sparas:", error);
    return { ok: false, error: "failed" };
  }
  return { ok: true, requestedAt: at, already: false };
}
