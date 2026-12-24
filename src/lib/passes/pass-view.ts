import { isPassBooking, passExpired, passRemaining } from "./series-pass";

export interface PassViewBooking {
  status: string;
  refunded_at?: string | null;
  sessions_total?: number | null;
  sessions_redeemed?: number | null;
  pass_expires_at?: string | null;
}

export interface PassView {
  /** Går kortet att använda nu? Samma krav som dörren (tickets/checkin.ts). */
  usable: boolean;
  remaining: number;
  total: number;
  expiresAt: string | null;
}

/**
 * Hur ett klippkort ska visas för köparen, eller null när bokningen inte är
 * ett kort. Ett kort har inget datum: tiden på bokningen är köpögonblicket, så
 * den säger ingenting om ifall kortet är använt.
 */
export function passView(b: PassViewBooking, now: Date = new Date()): PassView | null {
  const card = { sessions_total: b.sessions_total ?? null, sessions_redeemed: b.sessions_redeemed ?? null };
  if (!isPassBooking(card)) return null;
  const remaining = passRemaining(card);
  return {
    usable: b.status === "confirmed" && !b.refunded_at && remaining > 0 && !passExpired(b.pass_expires_at, now),
    remaining,
    total: card.sessions_total ?? 0,
    expiresAt: b.pass_expires_at ?? null,
  };
}
