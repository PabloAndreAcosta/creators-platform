import { eventEndsAt, type EveningLike } from "./evening";
import { stockholmLocalToUtcISO } from "@/lib/time";

/**
 * Gäller biljetten i dörren just nu, räknat i Stockholm?
 *
 * Skannern godkände en biljett för den 21:a på kvällen den 7:e — grön ruta,
 * "Giltig biljett". Bokningen var bekräftad och oanvänd, så statusen stämde;
 * det var datumet ingen tittade på. Jämförelsen görs i Stockholmstid, inte
 * UTC: kl. 00:30 svensk tid är det fortfarande "igår" i UTC, och en biljett
 * för en kväll som pågår efter midnatt ska inte plötsligt bli ogiltig.
 */
const STOCKHOLM_DAY = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** ISO-datum (YYYY-MM-DD) för ett ögonblick, i Stockholmstid. */
export function stockholmDay(at: Date): string {
  return STOCKHOLM_DAY.format(at); // sv-SE ger redan YYYY-MM-DD
}

/**
 * Marginal efter dörrens bas (midnatt, eller sluttiden om kvällen pågår efter
 * midnatt) då dörren fortfarande släpper in på biljetten: normalt till kl. 01.
 *
 * Dörren följer INTE köpspärren (eveningPassesAt, kl. 02). Beslut Pablo
 * 2026-12-07: "dörren stänger som vanligt, det är bara spärren som ska stänga
 * 02" – köp och betalning gäller kvällen till kl. 02 för den som betalar när
 * den går, men skannern i dörren är oförändrad.
 */
export const DOOR_MARGIN_MINUTES = 60;

/** Midnatt natten efter eventdagen, svensk tid. */
function midnightAfter(day: string): Date | null {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const iso = stockholmLocalToUtcISO(`${next}T00:00`);
  return iso ? new Date(iso) : null;
}

/** När dörren slutar släppa in på kvällens biljetter. Null utan datum. */
export function doorClosesAt(ev: EveningLike): Date | null {
  if (!ev.event_date) return null;
  const midnight = midnightAfter(ev.event_date);
  const end = eventEndsAt(ev);
  if (!midnight || !end) return null;
  const base = end > midnight ? end : midnight;
  return new Date(base.getTime() + DOOR_MARGIN_MINUTES * 60_000);
}

/**
 * Gäller en biljett för `eventDate` i dörren vid `at`? Från eventdagens
 * början (Stockholm) till doorClosesAt. Skicka med tiderna: utan sluttid
 * stänger dörren kl. 01 (midnatt + marginal).
 * Datumlösa poster släpps igenom som förut.
 */
export function isEventDay(
  eventDate: string | null | undefined,
  at: Date = new Date(),
  times?: Omit<EveningLike, "event_date"> | null
): boolean {
  if (!eventDate) return true; // inget datum att jämföra mot — släpp igenom som förut
  const day = eventDate.slice(0, 10);
  if (stockholmDay(at) < day) return false;
  const closes = doorClosesAt({ event_date: day, event_time: times?.event_time, event_end_time: times?.event_end_time });
  return !!closes && at < closes;
}
