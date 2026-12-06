import { describe, it, expect, vi, beforeEach } from "vitest";

const headerValues = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => headerValues.get(k) ?? null }),
}));

import {
  absoluteUrl,
  languageAlternates,
  localizedUrl,
  buildIndexable,
  homeHeadLinks,
  type HeadLink,
  indexablePage,
  localizedSitemapEntries,
  notIndexable,
  asLocale,
  SITE_URL,
  URL_LANG_HEADER,
} from "../metadata";

describe("absoluteUrl", () => {
  it("gör relativa vägar absoluta och lämnar absoluta i fred", () => {
    expect(absoluteUrl("/kalender")).toBe(`${SITE_URL}/kalender`);
    expect(absoluteUrl("kalender")).toBe(`${SITE_URL}/kalender`);
    expect(absoluteUrl("https://usha.se/om")).toBe("https://usha.se/om");
  });
});

describe("localizedUrl", () => {
  it("svenska bor på den rena adressen, en/es på ?lang=", () => {
    expect(localizedUrl("/kalender", "sv")).toBe(`${SITE_URL}/kalender`);
    expect(localizedUrl("/kalender", "en")).toBe(`${SITE_URL}/kalender?lang=en`);
    expect(localizedUrl("/kalender", "es")).toBe(`${SITE_URL}/kalender?lang=es`);
  });

  it("använder & när adressen redan har en frågesträng", () => {
    expect(localizedUrl("/upplevelser?category=dance", "en")).toBe(
      `${SITE_URL}/upplevelser?category=dance&lang=en`
    );
  });
});

describe("languageAlternates", () => {
  it("ger en adress per språk plus x-default, aldrig ?lang=sv", () => {
    expect(languageAlternates("/kalender")).toEqual({
      sv: `${SITE_URL}/kalender`,
      en: `${SITE_URL}/kalender?lang=en`,
      es: `${SITE_URL}/kalender?lang=es`,
      "x-default": `${SITE_URL}/kalender`,
    });
  });
});

describe("buildIndexable", () => {
  const path = "/event/the-lab";

  it("ren adress → canonical = ren adress", () => {
    expect(buildIndexable(path, null).alternates?.canonical).toBe(`${SITE_URL}${path}`);
  });

  it("?lang=sv → canonical = ren adress (ingen svensk dubblett)", () => {
    expect(buildIndexable(path, "sv").alternates?.canonical).toBe(`${SITE_URL}${path}`);
  });

  it("?lang=en/es → egen canonical, så hreflang inte ignoreras", () => {
    expect(buildIndexable(path, "en").alternates?.canonical).toBe(`${SITE_URL}${path}?lang=en`);
    expect(buildIndexable(path, "es").alternates?.canonical).toBe(`${SITE_URL}${path}?lang=es`);
  });

  it("canonical finns alltid bland hreflang-adresserna", () => {
    for (const l of ["sv", "en", "es"] as const) {
      const a = buildIndexable(path, l).alternates!;
      expect(Object.values(a.languages ?? {})).toContain(a.canonical);
    }
  });

  it("samma hreflang-uppsättning oavsett vilken version som renderas", () => {
    expect(buildIndexable(path, "en").alternates?.languages).toEqual(
      buildIndexable(path, null).alternates?.languages
    );
  });

  it("låst språk → en version: ren canonical, inga alternativ", () => {
    const a = buildIndexable(path, "en", { fixedLocale: "es" }).alternates!;
    expect(a.canonical).toBe(`${SITE_URL}${path}`);
    expect(a.languages).toBeUndefined();
  });
});

describe("indexablePage", () => {
  beforeEach(() => headerValues.clear());

  it("läser ?lang från middleware-headern", async () => {
    headerValues.set(URL_LANG_HEADER, "en");
    expect((await indexablePage("/om")).alternates?.canonical).toBe(`${SITE_URL}/om?lang=en`);
  });

  it("utan header → ren adress", async () => {
    expect((await indexablePage("/om")).alternates?.canonical).toBe(`${SITE_URL}/om`);
  });

  it("ogiltigt värde ignoreras", async () => {
    headerValues.set(URL_LANG_HEADER, "de");
    expect((await indexablePage("/om")).alternates?.canonical).toBe(`${SITE_URL}/om`);
  });
});

describe("localizedSitemapEntries", () => {
  it("en post per språkversion, alla med samma hreflang", () => {
    const out = localizedSitemapEntries({ url: `${SITE_URL}/kalender`, priority: 0.8 });
    expect(out.map((e) => e.url)).toEqual([
      `${SITE_URL}/kalender`,
      `${SITE_URL}/kalender?lang=en`,
      `${SITE_URL}/kalender?lang=es`,
    ]);
    for (const e of out) {
      expect(e.priority).toBe(0.8);
      expect(e.alternates?.languages).toEqual(languageAlternates("/kalender"));
    }
  });

  it("startsidan utan avslutande snedstreck blir /", () => {
    expect(localizedSitemapEntries({ url: SITE_URL })[0].url).toBe(`${SITE_URL}/`);
  });

  it("låst språk → en enda post utan alternativ", () => {
    const entry = { url: `${SITE_URL}/event/x` };
    expect(localizedSitemapEntries(entry, { fixedLocale: "sv" })).toEqual([entry]);
  });

  it("sitemapens adresser är exakt sidornas canonicals", () => {
    const urls = localizedSitemapEntries({ url: `${SITE_URL}/om` }).map((e) => e.url);
    const canonicals = [null, "en", "es"].map(
      (l) => buildIndexable("/om", l as "en" | "es" | null).alternates?.canonical
    );
    expect(urls).toEqual(canonicals);
  });
});

describe("notIndexable", () => {
  it("håller kvitton och bekräftelser utanför index men följer länkar", () => {
    expect(notIndexable().robots).toEqual({ index: false, follow: true });
  });
});

describe("asLocale", () => {
  it("släpper bara igenom språk vi har", () => {
    expect(asLocale("sv")).toBe("sv");
    expect(asLocale("es")).toBe("es");
    expect(asLocale("de")).toBeNull();
    expect(asLocale(null)).toBeNull();
  });
});

/**
 * Startsidan. Nexts resolver gör om "https://usha.se/?lang=en" till
 * "https://usha.se" (sökväg "/" → bara origin, frågesträngen kastas), så
 * startsidan renderar canonical + hreflang själv via homeHeadLinks.
 */
describe("startsidan", () => {
  const href = (links: HeadLink[], rel: string, lang?: string) =>
    links.filter((l) => l.rel === rel && l.hrefLang === lang).map((l) => l.href);

  it("?lang=en/es har egen canonical, ren adress och ?lang=sv → usha.se/", () => {
    expect(href(homeHeadLinks("en"), "canonical")).toEqual([`${SITE_URL}/?lang=en`]);
    expect(href(homeHeadLinks("es"), "canonical")).toEqual([`${SITE_URL}/?lang=es`]);
    expect(href(homeHeadLinks(null), "canonical")).toEqual([`${SITE_URL}/`]);
    expect(href(homeHeadLinks("sv"), "canonical")).toEqual([`${SITE_URL}/`]);
  });

  it("exakt en canonical och en hreflang per språk + x-default", () => {
    for (const l of [null, "sv", "en", "es"] as const) {
      const links = homeHeadLinks(l);
      expect(links.filter((x) => x.rel === "canonical")).toHaveLength(1);
      expect(Object.fromEntries(links.filter((x) => x.rel === "alternate").map((x) => [x.hrefLang, x.href]))).toEqual({
        sv: `${SITE_URL}/`,
        en: `${SITE_URL}/?lang=en`,
        es: `${SITE_URL}/?lang=es`,
        "x-default": `${SITE_URL}/`,
      });
    }
  });

  it("Nexts resolver stryker ?lang på rotsökvägen – därför går startsidan förbi den", async () => {
    // Slår detta test om (Next har lagat felet) kan startsidan gå tillbaka
    // till indexablePage("/") i generateMetadata.
    const mod = await import("next/dist/lib/metadata/resolvers/resolve-basics.js");
    const r = await mod.resolveAlternates(
      buildIndexable("/", "en").alternates,
      new URL(SITE_URL),
      Promise.resolve("/"),
      { trailingSlash: false, isStaticMetadataRouteFile: false }
    );
    expect(r?.canonical?.url).toBe(SITE_URL);
  });

  it("startsidans generateMetadata sätter ingen alternates (inga dubbla canonical)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.resolve(__dirname, "../../../app/page.tsx"), "utf8");
    expect(src).not.toMatch(/indexablePage\(|alternates\s*:/);
    expect(src).toMatch(/homeHeadLinksForRequest\(\)/);
  });
});
