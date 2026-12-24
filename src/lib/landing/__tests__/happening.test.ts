import { describe, it, expect } from "vitest";
import { groupHappenings, happeningName, type HappeningRow } from "../happening";

const TODAY = "2026-12-24";
const rad = (over: Partial<HappeningRow> & { id: string; event_date: string | null }): HappeningRow => ({
  slug: over.id,
  title: "The Lab Torsdag – Practica (Kizomba)",
  event_venue: "Bacchi Syre",
  event_city: "Stockholm",
  event_location: null,
  image_url: null,
  series_id: "s1",
  series_slug: "the-lab-torsdag",
  organizer_name: "The Lab",
  ...over,
});

describe("groupHappenings", () => {
  it("en rad per serie med veckodag, lokal och länk till serien", () => {
    const [lab, ...rest] = groupHappenings(
      [rad({ id: "b", event_date: "2027-01-14", image_url: "/b.jpg" }), rad({ id: "a", event_date: "2027-01-07" })],
      TODAY,
    );
    expect(rest).toEqual([]);
    expect(lab).toMatchObject({
      href: "/series/the-lab-torsdag",
      name: "The Lab",
      place: "Bacchi Syre",
      image: "/b.jpg",
      firstDate: "2027-01-07",
      weekdays: [4],
      startsLater: false,
    });
  });

  it("slår ihop terminer med olika series_id, och säger till när serien börjar senare", () => {
    const zouk = { series_slug: "zouk", title: "Brazilian Zouk Tisdag – Social", organizer_name: "Brazilian Zouk Stockholm" };
    const r = groupHappenings(
      [
        rad({ id: "1", event_date: "2027-02-09", series_id: "t1", ...zouk }),
        rad({ id: "2", event_date: "2027-04-06", series_id: "t2", ...zouk }),
      ],
      TODAY,
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: "Brazilian Zouk Stockholm", weekdays: [2], startsLater: true });
  });

  it("en enstaka kväll länkar till kvällen och har ingen veckodag", () => {
    const [e] = groupHappenings([rad({ id: "x", event_date: "2027-01-07", series_id: null, series_slug: null })], TODAY);
    expect(e).toMatchObject({ href: "/event/x", weekdays: [], startsLater: false, name: "The Lab Torsdag" });
  });

  it("veckodagarna börjar på måndag", () => {
    const [e] = groupHappenings(
      [rad({ id: "sun", event_date: "2027-01-03" }), rad({ id: "mon", event_date: "2027-01-04" })],
      TODAY,
    );
    expect(e.weekdays).toEqual([1, 0]);
  });

  it("hoppar över inställda, passerade och datumlösa, och håller taket", () => {
    expect(
      groupHappenings(
        [
          rad({ id: "a", event_date: "2027-01-07", title: "INSTÄLLT: The Lab" }),
          rad({ id: "b", event_date: "2026-12-10" }),
          rad({ id: "c", event_date: null }),
        ],
        TODAY,
      ),
    ).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => rad({ id: `${i}`, event_date: `2027-01-1${i}`, series_slug: `s${i}` }));
    expect(groupHappenings(many, TODAY)).toHaveLength(4);
  });
});

describe("happeningName", () => {
  it("lånar arrangörens namn bara när det är samma namn", () => {
    expect(happeningName("Salsa Måndagar – Kurs", "Annan Arrangör")).toBe("Salsa");
    expect(happeningName("Torsdag", null)).toBe("Torsdag");
  });
});
