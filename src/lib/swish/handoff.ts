/**
 * Eventsidans Swish-tryck: vart gästen ska efter /api/swish/intent, och vad
 * som minns lokalt till nästa köp. Rena funktioner, så att de går att testa
 * utan webbläsare.
 */

export const SWISH_EMAIL_KEY = "usha.swish.email";
export const SWISH_NAME_KEY = "usha.swish.name";
/** Biljettsidan startar betalningen själv (dator: QR direkt). */
export const AUTO_PAY_PARAM = "betala";

export type SwishNextStep =
  /** Mobil, Swish Handel: öppna appen i samma tryck. Biljettsidan tar emot gästen efteråt. */
  | { kind: "app"; appUrl: string; ticketUrl: string }
  /** Biljettsidan: dator (QR direkt), Swish Företag eller reserv när starten misslyckades. */
  | { kind: "page"; url: string };

export function swishNextStep(data: { ticketUrl: string; appUrl?: string | null }, mobile: boolean): SwishNextStep {
  if (data.appUrl && mobile) return { kind: "app", appUrl: data.appUrl, ticketUrl: data.ticketUrl };
  if (data.appUrl) {
    const sep = data.ticketUrl.includes("?") ? "&" : "?";
    return { kind: "page", url: `${data.ticketUrl}${sep}${AUTO_PAY_PARAM}=1` };
  }
  return { kind: "page", url: data.ticketUrl };
}

type KV = Pick<Storage, "getItem" | "setItem">;

function storage(): KV | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** E-post och namn från förra Swish-köpet i den här webbläsaren. Bara lokalt, aldrig till servern. */
export function loadSwishContact(s: KV | null = storage()): { email: string; name: string } {
  try {
    return { email: s?.getItem(SWISH_EMAIL_KEY) ?? "", name: s?.getItem(SWISH_NAME_KEY) ?? "" };
  } catch {
    return { email: "", name: "" };
  }
}

export function saveSwishContact(contact: { email: string; name: string }, s: KV | null = storage()): void {
  try {
    const email = contact.email.trim();
    if (!email) return;
    s?.setItem(SWISH_EMAIL_KEY, email.slice(0, 254));
    s?.setItem(SWISH_NAME_KEY, contact.name.trim().slice(0, 120));
  } catch {
    // Privat läge eller blockerad lagring: köpet går igenom ändå.
  }
}

export function isMobileUA(ua: string, maxTouchPoints = 0): boolean {
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
}
