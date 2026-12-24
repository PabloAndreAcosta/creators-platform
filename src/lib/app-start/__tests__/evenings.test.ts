import { describe, it, expect } from "vitest";
import { eveningsByMonth, pickStartEvenings, MAX_ROWS, MAX_ROWS_PER_SERIES, type EveningRow } from "../evenings";
import { splitEveningTitle } from "@/lib/listings/evening-title";

const NOW = new Date("2027-01-01T12:00:00Z");

function kvall(over: Partial<EveningRow> & { id: string; event_date: string | null }): EveningRow {
  return {
    slug: `slug-${over.id}`,
    title: "The Lab Torsdag – Practica (Kizomba)",
    price: 130,
    event_time: "17:00:00",
    event_venue: "Bacchi Syre",
    event_city: "Stockholm",
    event_location: "Bacchi Syre, Järntorgsgatan 5",
    image_url: null,
    series_id: "s1",
    series_slug: "the-lab-torsdag",
    ...over,
  };
}
const serie = (slug: string, dates: string[]) =>
  dates.map((d) => kvall({ id: `${slug}-${d}`, event_date: d, series_slug: slug }));

describe("pickStartEvenings", () => {
  it("närmaste kvällen stort, sedan högst några datum per serie i datumordning", () => {
    const lab = serie("lab", ["2027-01-28", "2027-01-07", "2027-01-14", "2027-01-21"]);
    const zouk = serie("zouk", ["2027-02-09", "2027-02-16", "2027-02-23"]);
    const r = pickStartEvenings([...zouk, ...lab], NOW);
    expect(r.hero?.date).toBe("2027-01-07");
    expect(r.rows.map((e) => e.date)).toEqual(["2027-01-14", "2027-01-21", "2027-02-09", "2027-02-16"]);
    expect(r.total).toBe(7);
  });

  it("räknar terminer med olika series_id men samma slug som en serie", () => {
    const l = serie("zouk", ["2027-02-09", "2027-02-16", "2027-02-23", "2027-04-06", "2027-04-13"]).map((x, i) => ({
      ...x,
      series_id: i > 2 ? "termin-2" : "termin-1",
    }));
    expect(pickStartEvenings(l, NOW).rows).toHaveLength(MAX_ROWS_PER_SERIES);
  });

  it("har ett tak även när varje kväll är sin egen", () => {
    const l = Array.from({ length: 12 }, (_, i) =>
      kvall({ id: `${i}`, event_date: `2027-02-${String(i + 10)}`, series_id: null, series_slug: null }),
    );
    expect(pickStartEvenings(l, NOW).rows).toHaveLength(MAX_ROWS);
  });

  it("lyfter aldrig en inställd kväll, men visar den bland raderna", () => {
    const r = pickStartEvenings(
      [
        kvall({ id: "a", event_date: "2027-01-07", title: "INSTÄLLT: The Lab Torsdag – Practica" }),
        kvall({ id: "b", event_date: "2027-01-14" }),
      ],
      NOW,
    );
    expect(r.hero?.id).toBe("b");
    expect(r.rows).toMatchObject([{ id: "a", status: "cancelled", name: "INSTÄLLT: The Lab Torsdag – Practica" }]);
  });

  it("säljer inte det som är slutsålt eller inte släppt", () => {
    const status = (over: Partial<EveningRow>) =>
      pickStartEvenings([kvall({ id: "x", event_date: "2027-01-07", ...over })], NOW).hero?.status;
    expect(status({})).toBe("buyable");
    expect(status({ price: 0 })).toBe("free");
    expect(status({ capacity: 10, tickets_sold: 10 })).toBe("sold_out");
    expect(status({ public_sale_at: "2027-01-05T10:00:00Z" })).toBe("not_open");
  });

  it("visar lägsta biljettpriset, och 'från' bara när priserna skiljer sig", () => {
    const hero = (prices: number[]) =>
      pickStartEvenings(
        [kvall({ id: "x", event_date: "2027-01-07", price: 50, ticket_types: prices.map((price) => ({ price })) })],
        NOW,
      ).hero;
    expect(hero([130])).toMatchObject({ price: 130, fromPrice: false });
    expect(hero([130, 100])).toMatchObject({ price: 100, fromPrice: true });
  });

  it("tom lista, passerade och datumlösa ger tomt läge", () => {
    expect(pickStartEvenings([], NOW)).toEqual({ hero: null, rows: [], total: 0 });
    expect(
      pickStartEvenings([kvall({ id: "x", event_date: "2026-12-01" }), kvall({ id: "y", event_date: null })], NOW).hero,
    ).toBeNull();
  });
});

describe("eveningsByMonth", () => {
  it("visar varje kväll, även när serien har fler än startskärmens tak", () => {
    const l = [
      ...serie("zouk", ["2027-02-09", "2027-02-16"]),
      ...serie("lab", ["2027-02-04", "2027-01-07", "2027-01-14", "2027-01-21", "2027-01-28"]),
    ];
    const months = eveningsByMonth(l, NOW);
    expect(months.map((m) => [m.month, m.evenings.map((e) => e.date.slice(8))])).toEqual([
      ["2027-01", ["07", "14", "21", "28"]],
      ["2027-02", ["04", "09", "16"]],
    ]);
  });

  it("listan har exakt så många kvällar som startskärmens räknare säger", () => {
    const l = [
      ...serie("lab", ["2026-12-01", "2027-01-07", "2027-01-14", "2028-01-06"]),
      kvall({ id: "i", event_date: "2027-01-21", title: "INSTÄLLT: The Lab Torsdag" }),
      kvall({ id: "d", event_date: null }),
    ];
    const months = eveningsByMonth(l, NOW);
    expect(months.flatMap((m) => m.evenings)).toHaveLength(pickStartEvenings(l, NOW).total);
    // Samma månad två olika år är två grupper.
    expect(months.map((m) => m.month)).toEqual(["2027-01", "2028-01"]);
  });

  it("är tom när inget är på gång", () => {
    expect(eveningsByMonth([], NOW)).toEqual([]);
  });
});

describe("splitEveningTitle", () => {
  it("delar namn och innehåll vid tankstrecket", () => {
    expect(splitEveningTitle("Brazilian Zouk Tisdag – Practica, Workshop & Social")).toEqual({
      name: "Brazilian Zouk Tisdag",
      detail: "Practica, Workshop & Social",
    });
    expect(splitEveningTitle("Salsa 19–23 på Söder")).toEqual({ name: "Salsa 19–23 på Söder", detail: null });
  });
});
