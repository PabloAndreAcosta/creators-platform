/**
 * "Snart dags"-påminnelsen: när den går ut och om den bär "Checka in nu".
 *
 * Förr gick den inom två timmar före start (jobbet kördes varje timme), alltså
 * innan självincheckningen öppnat. Gästen fick mejlet, men knappen på
 * biljetten sa "öppnar 18:30" och gästen skannade i dörren i stället.
 *
 * Beslut Pablo 2026-12-01: påminnelsen ska vara ett knapptryck från
 * incheckningen. Därför:
 *  - Bokningar som kan checkas in själv (betald, kväll med datum, inte
 *    klippkort, inte redan incheckad) får påminnelsen när fönstret öppnar,
 *    start − 30 min (lib/tickets/evening.ts). Jobbet körs varje kvart. En
 *    sen körning skickar fortfarande, så länge fönstret är öppet och starten
 *    inte ligger mer än en timme bakåt.
 *  - Allt annat (tjänster utan kvällsdatum, klippkort) får påminnelsen som
 *    förut: inom två timmar före start.
 *  - Fortfarande högst ett "snart"-mejl per bokning: reminder_soon_sent_at
 *    stämplas villkorat innan mejlet går (hellre ett missat än två).
 *
 * Rena funktioner; tider in som Date/ISO.
 */

import { selfCheckinWindow, type EveningLike } from "@/lib/tickets/evening";

const MIN = 60_000;

/** Utan självincheckning: så här långt före start går påminnelsen (som förr). */
export const SOON_HORIZON_MINUTES = 120;
/** Klockan på servern kan gå ett par sekunder före; räkna fönstret som öppet så här tidigt. */
export const SOON_CHECKIN_SLACK_MINUTES = 2;
/** En kväll som började för längre sedan än så får ingen påminnelse. */
export const SOON_LATE_MINUTES = 60;

/** Spannet av starttider jobbet frågar databasen efter. */
export function soonReminderRange(now: Date): { from: string; to: string } {
  return {
    from: new Date(now.getTime() - SOON_LATE_MINUTES * MIN).toISOString(),
    to: new Date(now.getTime() + SOON_HORIZON_MINUTES * MIN).toISOString(),
  };
}

export interface SoonCandidate {
  scheduled_at: string;
  status: string;
  refunded_at?: string | null;
  checked_in_at?: string | null;
  sessions_total?: number | null;
}

/** Kan bokningen checkas in av gästen själv på kvällen? */
export function canSelfCheckinBooking(b: SoonCandidate, ev: EveningLike | null): boolean {
  if (!ev?.event_date) return false;
  if ((b.sessions_total ?? 0) > 0) return false; // klippkort: följer serien, inte bokningen
  if (b.refunded_at) return false;
  if (b.status !== "confirmed" && b.status !== "completed") return false;
  return true;
}

export type SoonDecision =
  /** Skicka nu, med "Checka in nu". */
  | "checkin"
  /** Skicka nu, som vanlig påminnelse. */
  | "plain"
  /** Inte än, eller inte alls. */
  | null;

/** Ska påminnelsen gå nu, och i så fall vilken sort? */
export function soonReminderDecision(b: SoonCandidate, ev: EveningLike | null, now: Date): SoonDecision {
  if (b.checked_in_at) return null; // redan inne — inget att påminna om
  const start = Date.parse(b.scheduled_at);
  if (!Number.isFinite(start)) return null;

  if (canSelfCheckinBooking(b, ev)) {
    const w = selfCheckinWindow(ev!, new Date(now.getTime() + SOON_CHECKIN_SLACK_MINUTES * MIN));
    if (w.state !== "open") return null; // före: nästa körning; efter: för sent
    if (now.getTime() >= w.closesAt.getTime()) return null;
    if (start < now.getTime() - SOON_LATE_MINUTES * MIN) return null;
    return "checkin";
  }

  if (start < now.getTime()) return null;
  if (start > now.getTime() + SOON_HORIZON_MINUTES * MIN) return null;
  return "plain";
}

/** Länken bakom "Checka in nu". Sidan checkar aldrig in av att öppnas. */
export function checkinLink(bookingId: string): string {
  return `/biljett/${bookingId}?checkin=1`;
}

export interface SoonChannelsInput {
  decision: Exclude<SoonDecision, null>;
  /** Bokningen hör till ett konto (push finns bara för konton). */
  hasAccount: boolean;
  /** Det finns en adress att mejla till. */
  hasEmail: boolean;
  /**
   * Kontots inställning för bokningsmejl (notif_booking_confirmed). Gäster
   * har ingen inställning och räknas som true.
   */
  prefAllows: boolean;
}

/**
 * Vilka kanaler påminnelsen går i. Beslut Pablo 2026-12-01: den som stängt av
 * bokningsmejlen får inte heller pushen för "snart"-påminnelsen.
 */
export function soonReminderChannels(i: SoonChannelsInput): { email: boolean; push: boolean } {
  if (!i.prefAllows) return { email: false, push: false };
  return {
    email: i.hasEmail,
    push: i.decision === "checkin" && i.hasAccount,
  };
}
