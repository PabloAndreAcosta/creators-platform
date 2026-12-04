/**
 * iCal (.ics) generator for Usha Platform bookings.
 * Produces a valid iCalendar feed that can be subscribed to
 * from Google Calendar, Apple Calendar, Outlook, etc.
 *
 * Kreatörens sida: EN post per tillfälle (listing + starttid), med alla
 * aktiva bokningar listade i beskrivningen. Tidigare blev varje bokning en
 * egen post, så ett pass med tio bokningar gav tio identiska poster.
 * Kundens sida: en post per egen bokning, som förut.
 */

import { descriptionWithTheme, titleWithTheme } from "@/lib/listings/theme";

export interface BookingEvent {
  id: string;
  listing_id: string | null;
  scheduled_at: string;
  status: "pending" | "confirmed" | "completed" | "canceled";
  notes: string | null;
  listing_title: string;
  duration_minutes: number | null;
  creator_name: string | null;
  customer_name: string | null;
  is_creator: boolean;
  /** Senaste ändring av bokningen; styr LAST-MODIFIED och SEQUENCE. */
  updated_at?: string | null;
  /** Kvällens tema (lib/listings/theme.ts), hämtat per lista med fetchListingThemes. */
  theme?: string | null;
  theme_description?: string | null;
}

/** Fast nollpunkt för SEQUENCE (sekunder sedan dess), håller talet litet. */
const SEQUENCE_EPOCH_MS = Date.UTC(2024, 0, 1);

function escapeIcal(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function formatIcalDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function statusLabel(status: BookingEvent["status"]): string {
  return status === "confirmed"
    ? "Bekräftad"
    : status === "pending"
      ? "Väntande"
      : status === "completed"
        ? "Slutförd"
        : "Avbokad";
}

function isActive(b: BookingEvent): boolean {
  return b.status === "pending" || b.status === "confirmed";
}

function lastModifiedOf(bookings: BookingEvent[], fallback: Date): Date {
  let max = 0;
  for (const b of bookings) {
    const t = b.updated_at ? Date.parse(b.updated_at) : NaN;
    if (!Number.isNaN(t) && t > max) max = t;
  }
  return max > 0 ? new Date(max) : fallback;
}

function sequenceFor(lastModified: Date): number {
  return Math.max(0, Math.floor((lastModified.getTime() - SEQUENCE_EPOCH_MS) / 1000));
}

function vevent(fields: {
  uid: string;
  start: Date;
  durationMinutes: number | null;
  summary: string;
  description: string;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  lastModified: Date;
  now: Date;
}): string {
  const end = new Date(fields.start.getTime() + (fields.durationMinutes || 60) * 60 * 1000);
  return [
    "BEGIN:VEVENT",
    `UID:${fields.uid}`,
    `DTSTAMP:${formatIcalDate(fields.now)}`,
    `LAST-MODIFIED:${formatIcalDate(fields.lastModified)}`,
    `SEQUENCE:${sequenceFor(fields.lastModified)}`,
    `DTSTART:${formatIcalDate(fields.start)}`,
    `DTEND:${formatIcalDate(end)}`,
    `SUMMARY:${escapeIcal(fields.summary)}`,
    `DESCRIPTION:${escapeIcal(fields.description)}`,
    `STATUS:${fields.status}`,
    "END:VEVENT",
  ].join("\r\n");
}

/** Kundens egen bokning: en post per bokning, samma utseende som tidigare. */
function buildCustomerEvent(booking: BookingEvent, now: Date): string {
  const description = descriptionWithTheme(
    [`Status: ${statusLabel(booking.status)}`, booking.notes ? `Anteckningar: ${booking.notes}` : ""]
      .filter(Boolean)
      .join("\n"),
    booking
  );

  return vevent({
    uid: `booking-${booking.id}@usha.se`,
    start: new Date(booking.scheduled_at),
    durationMinutes: booking.duration_minutes,
    summary: `${titleWithTheme(booking.listing_title, booking.theme)} – ${booking.creator_name || "Kreatör"}`,
    description,
    status: booking.status === "confirmed" ? "CONFIRMED" : "TENTATIVE",
    lastModified: lastModifiedOf([booking], now),
    now,
  });
}

export function occasionSummary(title: string, confirmed: number, pending: number): string {
  const total = confirmed + pending;
  const count = `${total} ${total === 1 ? "bokning" : "bokningar"}`;
  const parts = [`${confirmed} ${confirmed === 1 ? "bekräftad" : "bekräftade"}`];
  if (pending > 0) parts.push(`${pending} väntande`);
  return `${title} – ${count} (${parts.join(", ")})`;
}

/**
 * Kreatörens tillfälle: alla bokningar på samma listing och starttid.
 * `all` får innehålla avbokade bokningar; de räknas inte men deras
 * ändringstid höjer LAST-MODIFIED/SEQUENCE så att avbokningen slår igenom.
 */
function buildOccasionEvent(listingKey: string, all: BookingEvent[], now: Date): string | null {
  const active = all.filter(isActive);
  if (active.length === 0) return null;

  const first = active[0];
  const start = new Date(first.scheduled_at);
  const confirmed = active.filter((b) => b.status === "confirmed").length;
  const pending = active.length - confirmed;

  const bookingLines = active
    .map((b) => {
      const line = `• ${b.customer_name || "Kund"} – ${statusLabel(b.status)}`;
      return b.notes ? `${line} – ${b.notes.replace(/\r?\n/g, " ")}` : line;
    })
    .join("\n");
  const description = descriptionWithTheme(bookingLines, first);

  return vevent({
    uid: `occasion-${listingKey}-${formatIcalDate(start)}@usha.se`,
    start,
    durationMinutes: first.duration_minutes,
    summary: occasionSummary(titleWithTheme(first.listing_title, first.theme), confirmed, pending),
    description,
    status: confirmed > 0 ? "CONFIRMED" : "TENTATIVE",
    lastModified: lastModifiedOf(all, now),
    now,
  });
}

export function generateIcalFeed(bookings: BookingEvent[], now: Date = new Date()): string {
  const events: { start: number; text: string }[] = [];
  const occasions = new Map<string, { listingKey: string; bookings: BookingEvent[] }>();

  for (const b of bookings) {
    if (b.is_creator) {
      // Utan listing (ska inte förekomma) blir bokningen sitt eget tillfälle.
      const listingKey = b.listing_id ?? `booking-${b.id}`;
      const key = `${listingKey}|${new Date(b.scheduled_at).getTime()}`;
      const group = occasions.get(key);
      if (group) group.bookings.push(b);
      else occasions.set(key, { listingKey, bookings: [b] });
    } else if (isActive(b)) {
      events.push({ start: Date.parse(b.scheduled_at), text: buildCustomerEvent(b, now) });
    }
  }

  for (const { listingKey, bookings: group } of occasions.values()) {
    const text = buildOccasionEvent(listingKey, group, now);
    if (text) events.push({ start: Date.parse(group[0].scheduled_at), text });
  }

  events.sort((a, b) => a.start - b.start);

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Usha Platform//Bokningar//SV",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Usha Platform Bokningar",
    "X-WR-TIMEZONE:Europe/Stockholm",
    ...events.map((e) => e.text),
    "END:VCALENDAR",
  ].join("\r\n");
}
