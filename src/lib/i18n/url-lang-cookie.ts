import { LOCALE_COOKIE_NAME, type Locale } from "@/i18n/config";
import { asLocale } from "@/lib/seo/locale";

/**
 * ?lang=sv|en|es i adressen ska följa med när besökaren klickar vidare.
 *
 * Middleware skriver INTE cookien för ?lang (src/middleware.ts): språk-
 * versionerna svaras ur edge-cachen, och ett cachat svar får aldrig bära
 * Set-Cookie. Därför skriver webbläsaren den själv, efter att sidan kommit
 * fram. Nästa anrop utan ?lang har då cookien, middleware löser språket ur
 * den och cache-nyckeln blir _anon=<språk> (lib/cache/public-pages.ts).
 *
 * Samma regel som decidePublicCache: exakt ett lang, och bara sv/en/es med
 * gemener. Allt annat skickar middleware vidare till adressen utan lang, så
 * det ska aldrig bli ett sparat val.
 */

/** Samma attribut som middleware och språkväljaren: hela sajten, ett år, Lax. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Språket i adressen, om det är giltigt och ensamt. Annars null. */
export function urlLangFromSearch(search: string): Locale | null {
  const params = new URLSearchParams(search);
  const all = params.getAll("lang");
  if (all.length !== 1) return null;
  return asLocale(all[0]);
}

/** Värdet på usha-locale i en document.cookie-sträng, eller null. */
export function readLocaleCookie(cookieString: string): string | null {
  for (const part of cookieString.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === LOCALE_COOKIE_NAME) return part.slice(eq + 1).trim();
  }
  return null;
}

/**
 * Cookie-raden att skriva, eller null om inget ska skrivas (inget giltigt
 * ?lang, eller cookien säger redan samma språk).
 */
export function localeCookieToWrite(search: string, cookieString: string): string | null {
  const urlLocale = urlLangFromSearch(search);
  if (!urlLocale) return null;
  if (readLocaleCookie(cookieString) === urlLocale) return null;
  return `${LOCALE_COOKIE_NAME}=${urlLocale};path=/;max-age=${LOCALE_COOKIE_MAX_AGE};samesite=lax`;
}
