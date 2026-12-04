import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "fs";
import { join } from "path";
import { createTranslator } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import BookingReminder from "@/components/emails/BookingReminder";
import type { Translate } from "@/lib/i18n/server";
import {
  THEME_DESCRIPTION_MAX_LENGTH,
  THEME_MAX_LENGTH,
  descriptionWithTheme,
  fetchListingThemes,
  fetchListingTheme,
  normalizeThemeText,
  parseThemeForm,
  saveListingTheme,
  titleWithTheme,
} from "../theme";

const DIPS = "Fundamentala principer för dips och tricks";

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

/** En minimal Supabase-dubbel: from().select().in() och from().update().in(). */
function fakeDb(result: { data?: unknown; error?: { message: string } | null }, onUpdate?: (v: unknown, ids: string[]) => void) {
  return {
    from: () => ({
      select: () => ({ in: async () => ({ data: result.data ?? null, error: result.error ?? null }) }),
      update: (v: unknown) => ({
        in: async (_col: string, ids: string[]) => {
          onUpdate?.(v, ids);
          return { error: result.error ?? null };
        },
      }),
    }),
  } as unknown as SupabaseClient;
}

describe("normalizeThemeText", () => {
  it("trimmar och ger null för tomt", () => {
    expect(normalizeThemeText("  ", 120)).toBeNull();
    expect(normalizeThemeText(null, 120)).toBeNull();
    expect(normalizeThemeText(`  ${DIPS}  `, 120)).toBe(DIPS);
  });

  it("slår ihop radbrytningar i temat till en rad", () => {
    expect(normalizeThemeText("Medvetenhet\noch   dans", 120)).toBe("Medvetenhet och dans");
  });

  it("behåller stycken i beskrivningen", () => {
    expect(normalizeThemeText("Rad ett\n\n\n\nRad två", 500, false)).toBe("Rad ett\n\nRad två");
  });

  it("kortar till max antal tecken, räknat som tecken och inte UTF-16", () => {
    const lång = "å".repeat(THEME_MAX_LENGTH + 10);
    expect(Array.from(normalizeThemeText(lång, THEME_MAX_LENGTH)!).length).toBe(THEME_MAX_LENGTH);
    const emoji = "💃".repeat(THEME_MAX_LENGTH);
    expect(normalizeThemeText(emoji, THEME_MAX_LENGTH)).toBe(emoji);
  });
});

describe("parseThemeForm", () => {
  it("läser tema och beskrivning", () => {
    expect(parseThemeForm(form({ theme: DIPS, theme_description: "Vi börjar med grunderna." }))).toEqual({
      theme: DIPS,
      theme_description: "Vi börjar med grunderna.",
    });
  });

  it("sparar ingen beskrivning utan tema", () => {
    expect(parseThemeForm(form({ theme: " ", theme_description: "Lös text" }))).toEqual({
      theme: null,
      theme_description: null,
    });
  });

  it("saknade fält ger inget tema", () => {
    expect(parseThemeForm(form({}))).toEqual({ theme: null, theme_description: null });
  });

  it("kortar beskrivningen till gränsen i databasen", () => {
    const r = parseThemeForm(form({ theme: "X", theme_description: "a".repeat(THEME_DESCRIPTION_MAX_LENGTH + 50) }));
    expect(r.theme_description!.length).toBe(THEME_DESCRIPTION_MAX_LENGTH);
  });
});

describe("titleWithTheme", () => {
  it("lägger temat efter rubriken", () => {
    expect(titleWithTheme("The Lab", DIPS)).toBe(`The Lab – ${DIPS}`);
  });
  it("lämnar rubriken orörd utan tema", () => {
    expect(titleWithTheme("The Lab", null)).toBe("The Lab");
    expect(titleWithTheme("The Lab", "  ")).toBe("The Lab");
  });
});

describe("fetchListingThemes", () => {
  it("ger en karta med teman per kväll och hoppar över tomma", async () => {
    const db = fakeDb({
      data: [
        { id: "a", theme: DIPS, theme_description: " " },
        { id: "b", theme: null, theme_description: null },
      ],
    });
    const m = await fetchListingThemes(db, ["a", "b"]);
    expect(m.get("a")).toEqual({ theme: DIPS, theme_description: null });
    expect(m.has("b")).toBe(false);
  });

  it("ger tomt, inte ett fel, när kolumnen saknas (migrationen inte körd)", async () => {
    const db = fakeDb({ error: { message: 'column listings.theme does not exist' } });
    expect((await fetchListingThemes(db, ["a"])).size).toBe(0);
    expect(await fetchListingTheme(db, "a")).toEqual({ theme: null, theme_description: null });
  });

  it("frågar inte alls utan id:n", async () => {
    const from = vi.fn();
    const m = await fetchListingThemes({ from } as unknown as SupabaseClient, []);
    expect(m.size).toBe(0);
    expect(from).not.toHaveBeenCalled();
  });
});

describe("saveListingTheme", () => {
  it("skriver temat på alla angivna kvällar", async () => {
    const calls: [unknown, string[]][] = [];
    const ok = await saveListingTheme(
      fakeDb({}, (v, ids) => calls.push([v, ids])),
      ["a", "b"],
      { theme: DIPS, theme_description: null }
    );
    expect(ok).toBe(true);
    expect(calls).toEqual([[{ theme: DIPS, theme_description: null }, ["a", "b"]]]);
  });

  it("returnerar false vid fel i stället för att kasta", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = await saveListingTheme(fakeDb({ error: { message: "nej" } }), ["a"], { theme: "X", theme_description: null });
    expect(ok).toBe(false);
    spy.mockRestore();
  });
});

describe("påminnelsemejlet", () => {
  const messages = JSON.parse(readFileSync(join(process.cwd(), "src/i18n/messages/sv.json"), "utf8"));
  const t = createTranslator({ locale: "sv", messages, namespace: "emails" }) as unknown as Translate;
  const base = {
    customerName: "Pau",
    serviceName: "The Lab",
    scheduledAt: new Date("2026-12-10T17:00:00Z"),
    creatorName: "Usha",
    t,
    locale: "sv" as const,
  };

  it("visar kvällens tema när det finns", () => {
    const html = renderToStaticMarkup(createElement(BookingReminder, { ...base, theme: DIPS }));
    expect(html).toContain(`Kvällens tema: ${DIPS}`);
  });

  it("visar ingen temarad utan tema", () => {
    const html = renderToStaticMarkup(createElement(BookingReminder, base));
    expect(html).not.toContain("Kvällens tema");
  });
});

describe("descriptionWithTheme", () => {
  it("lägger temat och beskrivningen först", () => {
    expect(descriptionWithTheme("Text", { theme: "Dips", theme_description: "Mer" })).toBe(
      "Kvällens tema: Dips\nMer\n\nText"
    );
  });
  it("utan text blir det bara temat", () => {
    expect(descriptionWithTheme(null, { theme: "Dips", theme_description: null })).toBe("Kvällens tema: Dips");
  });
  it("egen etikett", () => {
    expect(descriptionWithTheme("x", { theme: "Dips" }, "Tonight's theme")).toBe("Tonight's theme: Dips\n\nx");
  });
  it("utan tema är texten oförändrad", () => {
    expect(descriptionWithTheme(" Text ", null)).toBe("Text");
    expect(descriptionWithTheme("Text", { theme: null, theme_description: "ignoreras" })).toBe("Text");
  });
});
