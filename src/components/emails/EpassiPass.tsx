import type { Translate } from "@/lib/i18n/server";
import type { Locale } from "@/i18n/config";
import { formatEmailDate } from "@/lib/email/i18n";
import { Shell } from "./Withdrawal";
import { linkify } from "./BenifyPass";

/**
 * Besked till köparen när arrangören hanterat ett Epassi-köp på /app/epassi.
 *
 * Bekräftat: kortet och länken till det (/biljett/[id]), där QR-koden finns.
 * Avvisat: ingen betalning hittades i Epassi. Gästköp har inget konto att
 * skicka en notis till, så mejlet är beskedet.
 */

export type EpassiOutcome = "confirmed" | "rejected";

export interface EpassiPassMailProps {
  outcome: EpassiOutcome;
  name: string;
  cardName: string;
  sessions: number | null;
  /** Bara för bekräftade kort med giltighetstid. */
  expiresAt: Date | null;
  ticketUrl: string;
  t: Translate;
  locale: Locale;
}

const P = { fontSize: 14, color: "#a1a1a1", margin: "0 0 16px", lineHeight: 1.6 } as const;
const DAY_FORMAT: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };

export function getEpassiPassSubject(p: Pick<EpassiPassMailProps, "outcome" | "t">): string {
  return p.t(p.outcome === "confirmed" ? "epassiConfirmedSubject" : "epassiRejectedSubject");
}

export function epassiPassTexts(p: EpassiPassMailProps): string[] {
  const { t } = p;
  const greeting = t("epassiGreeting", { name: p.name });
  if (p.outcome === "rejected") {
    return [greeting, t("epassiRejectedBody", { cardName: p.cardName })];
  }
  return [
    greeting,
    t("epassiConfirmedBody", { cardName: p.cardName }),
    ...(p.expiresAt ? [t("epassiConfirmedValid", { expiresAt: formatEmailDate(p.expiresAt, p.locale, DAY_FORMAT) })] : []),
    t("epassiConfirmedLink", { ticketUrl: p.ticketUrl }),
    t("epassiConfirmedDoor"),
  ];
}

/** Samma innehåll som ren text, för mejlklienter utan HTML. */
export function epassiPassText(p: EpassiPassMailProps): string {
  return epassiPassTexts(p).join("\n\n");
}

export function EpassiPassEmail(p: EpassiPassMailProps) {
  const [greeting, ...rest] = epassiPassTexts(p);
  const ticket = { phrase: p.ticketUrl, href: p.ticketUrl };
  return (
    <Shell>
      <p style={{ fontSize: 18, fontWeight: 600, color: "#fafaf9", margin: "0 0 8px" }}>{greeting}</p>
      {rest.map((line, i) => (
        <p key={i} style={i === rest.length - 1 ? { ...P, margin: 0 } : P}>
          {linkify(line, [ticket])}
        </p>
      ))}
    </Shell>
  );
}
