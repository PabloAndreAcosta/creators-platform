import { describe, it, expect } from "vitest";
import { filterSitemapListings, lockedLocalePaths } from "../sitemap-listings";

describe("lockedLocalePaths", () => {
  const row = (o: Partial<Parameters<typeof lockedLocalePaths>[0][number]>) => ({
    id: "id",
    slug: null,
    event_date: "2026-12-10",
    series_slug: null,
    content_language: null,
    ...o,
  });

  it("evenemang med låst språk, inte de utan", () => {
    const m = lockedLocalePaths([row({ slug: "a", content_language: "en" }), row({ slug: "b" })]);
    expect(m.get("/event/a")).toBe("en");
    expect(m.has("/event/b")).toBe(false);
  });

  it("serien följer sin tidigaste kväll, som seriesidan", () => {
    const m = lockedLocalePaths([
      row({ slug: "sen", series_slug: "lab", event_date: "2026-12-17", content_language: null }),
      row({ slug: "tidig", series_slug: "lab", event_date: "2026-12-10", content_language: "es" }),
    ]);
    expect(m.get("/series/lab")).toBe("es");
  });

  it("odaterade annonser (/listing) låser aldrig språket", () => {
    expect(lockedLocalePaths([row({ slug: "t", event_date: null, content_language: "en" })]).size).toBe(0);
  });

  it("okänt språk ignoreras", () => {
    expect(lockedLocalePaths([row({ slug: "x", content_language: "de" })]).size).toBe(0);
  });
});

describe("filterSitemapListings", () => {
  const publik = new Set(["synlig"]);

  it("tar med en tjänst vars säljare har publik profil", () => {
    expect(filterSitemapListings([{ id: "a", event_date: null, user_id: "synlig" }], publik)).toHaveLength(1);
  });

  it("tar bort en tjänst vars säljare är dold (sidan ger 404)", () => {
    expect(filterSitemapListings([{ id: "b", event_date: null, user_id: "dold" }], publik)).toHaveLength(0);
  });

  it("behåller ett daterat evenemang även om värden är dold", () => {
    expect(
      filterSitemapListings([{ id: "c", event_date: "2026-12-01", user_id: "dold" }], publik)
    ).toHaveLength(1);
  });
});
