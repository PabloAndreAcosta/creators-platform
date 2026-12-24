import { eveningIsOver, eveningStartsAt } from "./evening";

export interface TicketStatusInput {
  status: string;
  refunded_at?: string | null;
  scheduled_at: string;
  listing?: { event_date?: string | null; event_time?: string | null; event_end_time?: string | null } | null;
}

/**
 * Var en biljett hör hemma i "Mina biljetter".
 *
 * Kvällens biljett är aktiv tills kvällen är slut, inte tills den börjar: det
 * är i kön, efter starttiden, den behövs. Gränsen är samma som för
 * incheckningen (evening.ts). Den som checkat in har sin biljett kvar resten
 * av kvällen. Datumlösa bokningar går på bokad tid.
 */
export function ticketStatus(b: TicketStatusInput, now: Date = new Date()): "active" | "upcoming" | "used" {
  if (b.status === "canceled" || b.refunded_at) return "used";
  const dated = b.listing?.event_date ? b.listing : null;
  if (dated ? eveningIsOver(dated, now) : b.status === "completed" || new Date(b.scheduled_at) < now) return "used";
  const starts = dated ? eveningStartsAt(dated) : new Date(b.scheduled_at);
  const hours = starts ? (starts.getTime() - now.getTime()) / 3_600_000 : 0;
  return hours <= 24 ? "active" : "upcoming";
}
