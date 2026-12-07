import type { SupabaseClient } from "@supabase/supabase-js";
import { isUndatedPurchase, sameEmail, withdrawalState } from "./withdrawal";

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
  | { ok: false; error: "notFound" | "notAllowed" | "withdrawn" | "emailMismatch" | "failed" };

/**
 * Begäran sänker återbetalningen vid en ånger och kan inte tas tillbaka. Därför
 * räcker inte länken ensam: köparens e-postadress måste stämma, som vid Ångra
 * köpet. Inloggad köpare (bokningens customer_id) behöver ingen adress.
 */
export async function requestEarlyStart(
  admin: SupabaseClient,
  input: { bookingId: string; email?: string | null; viewerId?: string | null; now?: Date }
): Promise<EarlyStartResult> {
  const now = input.now ?? new Date();
  const { data: b } = await admin
    .from("bookings")
    .select("id, status, created_at, amount_paid, is_free, sessions_total, minutes_total, payment_method, pass_early_start_requested_at, guest_email, customer_id")
    .eq("id", input.bookingId)
    .maybeSingle();
  if (!b) return { ok: false, error: "notFound" };

  const isOwner = !!input.viewerId && !!b.customer_id && b.customer_id === input.viewerId;
  if (!isOwner) {
    let buyerEmail: string | null = b.guest_email ?? null;
    if (!buyerEmail && b.customer_id) {
      const { data: prof } = await admin.from("profiles").select("email").eq("id", b.customer_id).maybeSingle();
      buyerEmail = prof?.email ?? null;
    }
    if (!sameEmail(buyerEmail, input.email)) return { ok: false, error: "emailMismatch" };
  }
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
