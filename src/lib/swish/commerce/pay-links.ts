import type { SupabaseClient } from "@supabase/supabase-js";
import { commerce, swishAppUrl } from "./index";
import { startPayment, type StartResult } from "./payment";

export type PayLinks =
  | { ok: true; instructionId: string; reused: boolean; appUrl: string; qrUrl: string }
  | { ok: false; error: Extract<StartResult, { ok: false }>["error"] | "disabled"; codes?: string[] };

/**
 * Starta (eller återanvänd) betalningsförfrågan för en vilande Swish-bokning
 * och ge tillbaka det klienten behöver: swish://-länken (mobil) och
 * QR-adressen (dator). Delas av /api/swish/commerce/start (Betala-knappen på
 * biljettsidan) och /api/swish/intent (eventsidans "Fortsätt till Swish", så
 * att appen kan öppnas i samma tryck som bokningen skapas).
 *
 * Swish skickar gästen tillbaka till biljettsidan, som ser att en förfrågan
 * väntar och börjar fråga efter svaret.
 */
export async function startCommercePay(admin: SupabaseClient, bookingId: string): Promise<PayLinks> {
  const c = commerce();
  if (!c) return { ok: false, error: "disabled" };
  const r = await startPayment(admin, c.client, c.cfg, bookingId);
  if (!r.ok) return { ok: false, error: r.error, codes: r.codes };
  const site = process.env.NEXT_PUBLIC_APP_URL || "https://usha.se";
  return {
    ok: true,
    instructionId: r.instructionId,
    reused: r.reused,
    appUrl: swishAppUrl(r.token, `${site}/biljett/${bookingId}`),
    qrUrl: `/api/swish/commerce/qr?id=${r.instructionId}`,
  };
}
