/**
 * Kvällens tema (2026-12-04).
 *
 * The Lab börjar varje kväll med teknikträning efter ett tema, och temat ska
 * synas överallt där kvällen marknadsförs: överst på eventsidan, i seriens
 * datumlista, i delningskortet och i påminnelsen dagen före. Varje datum i en
 * serie är en egen rad i listings, så temat sätts per kväll.
 *
 * Kolumnerna (listings.theme, listings.theme_description) kommer med
 * migrationen 20261204120000_kvallens_tema.sql, som körs för hand i prod efter
 * Pablos ja. Läsning och skrivning går därför i egna frågor som tål att
 * kolumnen saknas: innan migrationen är körd blir temat tomt i stället för att
 * eventsidan går sönder.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Samma gränser som check-villkoren i migrationen. */
export const THEME_MAX_LENGTH = 120;
export const THEME_DESCRIPTION_MAX_LENGTH = 500;

export interface ListingTheme {
  theme: string | null;
  theme_description: string | null;
}

export const NO_THEME: ListingTheme = { theme: null, theme_description: null };

/**
 * Trimmar och kortar till högst `max` tecken. Tomt → null. Temat är en rad:
 * radbrytningar och dubbla mellanslag slås ihop. Beskrivningen får behålla
 * sina stycken (`singleLine = false`).
 */
export function normalizeThemeText(
  raw: unknown,
  max: number,
  singleLine = true
): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.replace(/\r\n?/g, "\n");
  s = singleLine ? s.replace(/\s+/g, " ") : s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  s = s.trim();
  if (!s) return null;
  // Array.from räknar tecken, inte UTF-16-enheter, precis som char_length i Postgres.
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("").trim() : s;
}

/** Temat ur evenemangsformuläret. En beskrivning utan tema sparas inte. */
export function parseThemeForm(formData: FormData): ListingTheme {
  const theme = normalizeThemeText(formData.get("theme"), THEME_MAX_LENGTH);
  const theme_description = theme
    ? normalizeThemeText(formData.get("theme_description"), THEME_DESCRIPTION_MAX_LENGTH, false)
    : null;
  return { theme, theme_description };
}

/** Rubriken med temat, för delningskort och förhandsvisningar. */
export function titleWithTheme(title: string, theme: string | null | undefined): string {
  const tema = (theme ?? "").trim();
  return tema ? `${title} – ${tema}` : title;
}

/**
 * Kalenderpostens beskrivning med temat först: "Kvällens tema: …", sedan
 * temabeskrivningen och sist den vanliga texten. Utan tema blir texten
 * oförändrad. `label` är etiketten i mottagarens språk; de publika
 * kalenderflödena är svenska och använder standardvärdet.
 */
export function descriptionWithTheme(
  description: string | null | undefined,
  theme: Partial<ListingTheme> | null | undefined,
  label = "Kvällens tema"
): string {
  const rest = (description ?? "").trim();
  const tema = theme?.theme?.trim();
  if (!tema) return rest;
  const head = [`${label}: ${tema}`, theme?.theme_description?.trim()].filter(Boolean).join("\n");
  return rest ? `${head}\n\n${rest}` : head;
}

/**
 * Teman för en mängd kvällar. Fel (t.ex. att migrationen inte är körd än)
 * ger en tom karta — temat är ett tillägg och får aldrig stoppa sidan.
 */
export async function fetchListingThemes(
  db: SupabaseClient,
  listingIds: string[]
): Promise<Map<string, ListingTheme>> {
  const out = new Map<string, ListingTheme>();
  const ids = [...new Set(listingIds.filter(Boolean))];
  if (ids.length === 0) return out;
  try {
    const { data, error } = await db
      .from("listings")
      .select("id, theme, theme_description")
      .in("id", ids);
    if (error || !data) return out;
    for (const r of data as { id: string; theme: string | null; theme_description: string | null }[]) {
      if (r.theme?.trim()) {
        out.set(r.id, { theme: r.theme.trim(), theme_description: r.theme_description?.trim() || null });
      }
    }
  } catch {
    // Tomt tema hellre än en trasig sida.
  }
  return out;
}

/** Temat för en kväll, eller NO_THEME. */
export async function fetchListingTheme(db: SupabaseClient, listingId: string): Promise<ListingTheme> {
  return (await fetchListingThemes(db, [listingId])).get(listingId) ?? NO_THEME;
}

/**
 * Sparar temat på en eller flera kvällar. Egen skrivning efter huvudsparningen
 * så att ett fel här (kolumnen saknas innan migrationen) aldrig stoppar resten
 * av evenemanget. Returnerar false vid fel så att anroparen kan logga.
 */
export async function saveListingTheme(
  db: SupabaseClient,
  listingIds: string[],
  theme: ListingTheme
): Promise<boolean> {
  const ids = listingIds.filter(Boolean);
  if (ids.length === 0) return true;
  try {
    const { error } = await db.from("listings").update(theme).in("id", ids);
    if (error) {
      console.error("Kunde inte spara kvällens tema", { ids, fel: error.message });
      return false;
    }
    return true;
  } catch (e) {
    console.error("Kunde inte spara kvällens tema", { ids, fel: String(e) });
    return false;
  }
}
