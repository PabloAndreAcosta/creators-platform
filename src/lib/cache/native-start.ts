/**
 * Startsidan i butiksappen.
 *
 * Skalet (Capacitor) öppnar https://usha.se/. Den adressen är värvningssidan
 * för kreatörer och lokaler, och den edge-cachas för utloggade. Den som öppnar
 * appen ska i stället mötas av kvällarna (/start).
 *
 * Svaret på "/" får aldrig bero på user agent: då kunde en webbläsare få appens
 * sida ur cachen, eller appen värvningssidan. Därför renderas ingenting på "/"
 * för skalet. Middleware skickar vidare till en egen adress, före cachebeslutet
 * och utan att svaret får sparas. Middleware körs före CDN-cachen, så en cachad
 * "/" kan inte heller serveras till appen.
 *
 * Inloggad eller inte spelar ingen roll här: en utgången session ser ut som en
 * inloggning i cookien. /start frågar auth-servern och skickar inloggade till /app.
 */
import { NATIVE_UA_MARKER } from "@/lib/native-return";
import { ANON_PARAM } from "./public-pages";

export const NATIVE_START_PATH = "/start";
/** "Se alla kvällar" i appen. Egen adress av samma skäl: /upplevelser är webbens och cachas. */
export const ALL_EVENINGS_PATH = "/start/kvallar";

/** Adressen skalet ska till, eller null när anropet ska hanteras som vanligt. */
export function nativeStartUrl(input: {
  method: string;
  url: URL;
  userAgent: string | null;
}): URL | null {
  if (input.method !== "GET" && input.method !== "HEAD") return null;
  if (input.url.pathname !== "/") return null;
  if (!(input.userAgent ?? "").includes(NATIVE_UA_MARKER)) return null;
  // Språk, partnerkod och kampanj följer med; /start går den vanliga vägen
  // genom middleware och sätter sina cookies där.
  const out = new URL(input.url.toString());
  out.pathname = NATIVE_START_PATH;
  out.searchParams.delete(ANON_PARAM);
  return out;
}

/** Omdirigeringen får inte sparas någonstans: samma adress ger webben en annan sida. */
export const NATIVE_START_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  Vary: "User-Agent",
};
