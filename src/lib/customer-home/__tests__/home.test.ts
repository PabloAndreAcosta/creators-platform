import { describe, it, expect } from "vitest";
import { buildCustomerHome, ticketListingIds, whenOf, type BookedListing, type OwnBooking } from "../home";
import { escapeLike } from "../load";
import type { EveningRow } from "@/lib/app-start/evenings";

/** Torsdag 24 december 2026, 12.00 i Stockholm. */
const NOW = new Date("2026-12-24T11:00:00Z");
const LAB = "11111111-1111-4111-8111-111111111111";
const ZOUK = "22222222-2222-4222-8222-222222222222";

function annons(over: Partial<BookedListing> = {}): BookedListing {
  return {
    title: "The Lab Torsdag – Practica",
    slug: "lab",
    category: "dance",
    image_url: null,
    is_active: true,
    listing_type: "event",
    event_date: "2026-12-31",
    event_time: "17:00:00",
    event_end_time: "23:00:00",
    event_location: "Bacchi Syre, Järntorgsgatan 5",
    event_city: "Stockholm",
    event_place_id: null,
    event_lat: null,
    event_lng: null,
    pass_series_id: null,
    pass_series_ids: null,
    ...over,
  };
}
function biljett(id: string, listing: Partial<BookedListing> = {}, over: Partial<OwnBooking> = {}): OwnBooking {
  return {
    id,
    listing_id: `l-${id}`,
    status: "confirmed",
    scheduled_at: null,
    refunded_at: null,
    guest_count: 1,
    sessions_total: null,
    sessions_redeemed: null,
    pass_expires_at: null,
    listings: annons(listing),
    ...over,
  };
}
const kort = (id: string, series: string[], over: Partial<OwnBooking> = {}): OwnBooking =>
  biljett(
    id,
    { title: "Klippkort 10 kvällar", listing_type: "package", event_date: null, event_time: null, event_end_time: null, pass_series_ids: series },
    { sessions_total: 10, sessions_redeemed: 5, pass_expires_at: "2027-10-14T10:00:00Z", ...over },
  );
function kvall(series: string, date: string, over: Partial<EveningRow> = {}): EveningRow {
  const lab = series === LAB;
  return {
    id: `${lab ? "lab" : "zouk"}-${date}`,
    slug: `${lab ? "lab" : "zouk"}-${date}`,
    title: lab ? "The Lab Torsdag – Practica" : "Brazilian Zouk Tisdag – Social",
    price: 130,
    event_date: date,
    event_time: "17:00:00",
    event_end_time: "23:00:00",
    event_venue: "Bacchi Syre",
    event_city: "Stockholm",
    event_location: null,
    image_url: null,
    series_id: series,
    series_slug: lab ? "the-lab-torsdag" : "zouk",
    organizer_name: lab ? "The Lab" : "Brazilian Zouk Stockholm",
    ...over,
  };
}
const KVALLAR = [
  kvall(LAB, "2027-01-07"),
  kvall(LAB, "2027-01-14"),
  kvall(LAB, "2027-01-21"),
  kvall(ZOUK, "2027-02-09"),
  kvall(ZOUK, "2027-02-16"),
];
const hero = (b: OwnBooking[], now = NOW, k = KVALLAR) => buildCustomerHome(b, k, now).hero;

describe("whenOf: orden för när", () => {
  const w = (date: string, time: string | null = "17:00", now = NOW) => whenOf(date, time, now).kind;
  it("i dag, i kväll, i morgon, veckodag och datum", () => {
    expect(w("2026-12-24")).toBe("tonight");
    expect(w("2026-12-24", "13:00")).toBe("today");
    expect(w("2026-12-25")).toBe("tomorrow");
    expect(w("2026-12-26")).toBe("weekday");
    expect(w("2026-12-30")).toBe("weekday");
    // Samma veckodag som i dag, en vecka bort: "på torsdag" vore tvetydigt.
    expect(w("2026-12-31")).toBe("date");
    expect(w("2027-01-21")).toBe("date");
  });
  it("räknar dygnet i Stockholm, inte i UTC", () => {
    // 23.30 UTC den 24:e är 00.30 den 25:e i Stockholm.
    const now = new Date("2026-12-24T23:30:00Z");
    expect(w("2026-12-25", "17:00", now)).toBe("tonight");
    expect(w("2026-12-26", "17:00", now)).toBe("tomorrow");
  });
});

describe("startsidan med biljett", () => {
  it("närmaste biljetten är huvudsaken, resten ligger under", () => {
    const home = buildCustomerHome(
      [biljett("b", { event_date: "2027-01-21" }), biljett("a", { event_date: "2026-12-25" })],
      KVALLAR,
      NOW,
    );
    expect(home.hero).toMatchObject({ kind: "ticket", ticket: { id: "a", href: "/biljett/a", when: { kind: "tomorrow" } } });
    expect(home.moreTickets.map((t) => t.id)).toEqual(["b"]);
  });

  it("biljett i kväll, i morgon och om fyra veckor", () => {
    for (const [date, kind] of [["2026-12-24", "tonight"], ["2026-12-25", "tomorrow"], ["2027-01-21", "date"]]) {
      expect(hero([biljett("x", { event_date: date })]), date).toMatchObject({ kind: "ticket", ticket: { when: { kind } } });
    }
  });

  it("kvällen är kvar som i kväll efter midnatt, och borta när den passerat", () => {
    const b = [biljett("x", { event_date: "2026-12-24" })];
    expect(hero(b, new Date("2026-12-24T23:30:00Z"))).toMatchObject({ kind: "ticket", ticket: { when: { kind: "tonight" } } });
    expect(hero(b, new Date("2026-12-25T01:30:00Z")).kind).toBe("evening");
  });

  it("den som checkat in ser sin biljett resten av kvällen", () => {
    expect(hero([biljett("x", { event_date: "2026-12-24" }, { status: "completed" })]).kind).toBe("ticket");
  });

  it("återbetald, avbokad och obetald biljett räknas inte", () => {
    expect(hero([biljett("x", {}, { refunded_at: "2026-12-20T10:00:00Z" })]).kind).toBe("evening");
    expect(hero([biljett("x", {}, { status: "canceled" })]).kind).toBe("evening");
    expect(hero([biljett("x", {}, { status: "pending" })]).kind).toBe("evening");
  });

  it("en inställd eller avpublicerad kväll lovas aldrig i rubriken men syns", () => {
    const home = buildCustomerHome(
      [
        biljett("i", { event_date: "2026-12-25", title: "INSTÄLLT: The Lab Torsdag" }),
        biljett("u", { event_date: "2026-12-26", is_active: false }),
        biljett("ok", { event_date: "2027-01-07" }),
      ],
      KVALLAR,
      NOW,
    );
    expect(home.hero).toMatchObject({ kind: "ticket", ticket: { id: "ok" } });
    expect(home.moreTickets.map((t) => [t.id, t.off])).toEqual([["i", "cancelled"], ["u", "unpublished"]]);
  });

  it("en bokad tjänst utan eventdatum använder bokningens tid", () => {
    const lektion = biljett(
      "s",
      { listing_type: "service", event_date: null, event_time: null, title: "Privatlektion" },
      { scheduled_at: "2026-12-29T14:30:00Z" },
    );
    expect(hero([lektion])).toMatchObject({
      kind: "ticket",
      ticket: { date: "2026-12-29", time: "15:30", isDance: false, href: "/app/tickets?show=s" },
    });
  });

  it("kvällen man har biljett till föreslås inte igen, inte heller en Swish som väntar", () => {
    const more = (status: string) =>
      buildCustomerHome([{ ...biljett("x", { event_date: "2027-01-07" }, { status }), listing_id: "lab-2027-01-07" }], KVALLAR, NOW);
    expect(more("confirmed").moreEvenings.map((e) => e.id)).not.toContain("lab-2027-01-07");
    const vantar = more("pending");
    expect(vantar.hero).toMatchObject({ kind: "evening", evening: { id: "lab-2027-01-14" } });
  });
});

describe("startsidan med bara klippkort", () => {
  it("nästa kväll kortet gäller är huvudsaken", () => {
    const home = buildCustomerHome([kort("k", [LAB, ZOUK])], KVALLAR, NOW);
    expect(home.hero).toMatchObject({ kind: "pass", pass: { id: "k", href: "/biljett/k" }, evening: { id: "lab-2027-01-07" } });
    expect(home.passes[0]).toMatchObject({ remaining: 5, total: 10, names: ["The Lab", "Brazilian Zouk Stockholm"] });
    expect(home.moreEvenings.map((e) => e.id)).not.toContain("lab-2027-01-07");
  });

  it("ett häfte för en serie som börjar långt fram visar den kvällen, inte närmaste kväll", () => {
    expect(hero([kort("k", [ZOUK])])).toMatchObject({
      kind: "pass",
      evening: { id: "zouk-2027-02-09", when: { kind: "date", date: "2027-02-09" } },
    });
  });

  it("utgånget, återbetalt, slutklippt och avbokat kort visas inte", () => {
    for (const over of [
      { pass_expires_at: "2026-12-24T10:59:00Z" },
      { refunded_at: "2026-12-20T10:00:00Z" },
      { sessions_redeemed: 10, status: "completed" },
      { sessions_redeemed: 10 },
      { status: "canceled" },
      { status: "pending" },
    ]) {
      const home = buildCustomerHome([kort("k", [LAB], over)], KVALLAR, NOW);
      expect(home.passes, JSON.stringify(over)).toEqual([]);
      expect(home.hero.kind).toBe("evening");
    }
  });

  it("kvällar efter sista giltighetsdagen räknas inte", () => {
    // Sista dagen: kvällen börjar 17.00 (16.00 UTC).
    expect(hero([kort("k", [LAB], { pass_expires_at: "2027-01-07T16:30:00Z" })])).toMatchObject({ kind: "pass" });
    expect(hero([kort("k", [LAB], { pass_expires_at: "2027-01-07T15:30:00Z" })]).kind).toBe("evening");
    const home = buildCustomerHome([kort("k", [ZOUK], { pass_expires_at: "2027-01-31T10:00:00Z" })], KVALLAR, NOW);
    expect(home.passes[0].next).toBeNull();
    expect(home.passes[0].names).toEqual(["Brazilian Zouk Stockholm"]);
  });

  it("ett kort vars annons inte längre säljs fungerar som förut", () => {
    const b = kort("k", [LAB]);
    b.listings!.is_active = false;
    expect(hero([b]).kind).toBe("pass");
  });

  it("med både biljett och kort: kortets nästa kväll är inte den man redan har biljett till", () => {
    const b = { ...biljett("x", { event_date: "2027-01-07" }), listing_id: "lab-2027-01-07" };
    const home = buildCustomerHome([b, kort("k", [LAB])], KVALLAR, NOW);
    expect(home.hero.kind).toBe("ticket");
    expect(home.passes[0].next?.id).toBe("lab-2027-01-14");
  });

  it("flera kort: det som går ut först står först", () => {
    const home = buildCustomerHome(
      [kort("sen", [LAB]), kort("snart", [LAB], { pass_expires_at: "2027-02-01T10:00:00Z" })],
      KVALLAR,
      NOW,
    );
    expect(home.passes.map((p) => p.id)).toEqual(["snart", "sen"]);
  });
});

describe("startsidan utan biljett och kort", () => {
  it("nästa kväll med köpknapp, och högst två förslag per serie", () => {
    const home = buildCustomerHome([], [...KVALLAR, kvall(LAB, "2027-01-28")], NOW);
    expect(home.hero).toMatchObject({ kind: "evening", evening: { id: "lab-2027-01-07", status: "buyable" } });
    expect(home.moreEvenings.map((e) => e.id)).toEqual([
      "lab-2027-01-14",
      "lab-2027-01-21",
      "zouk-2027-02-09",
      "zouk-2027-02-16",
    ]);
  });

  it("inga kvällar alls ger tomt läge", () => {
    expect(buildCustomerHome([], [], NOW)).toEqual({ hero: { kind: "empty" }, moreTickets: [], passes: [], moreEvenings: [] });
  });

  it("föreslår aldrig inställda eller slutsålda kvällar", () => {
    const home = buildCustomerHome(
      [],
      [
        kvall(LAB, "2027-01-07"),
        kvall(LAB, "2027-01-14", { title: "INSTÄLLT: The Lab Torsdag" }),
        kvall(LAB, "2027-01-21", { capacity: 10, tickets_sold: 10 }),
      ],
      NOW,
    );
    expect(home.moreEvenings).toEqual([]);
  });
});

describe("egna biljetter i listan", () => {
  it("märker betalda biljetter, inte kort, väntande eller återbetalda", () => {
    expect([
      ...ticketListingIds([
        biljett("a"),
        kort("k", [LAB]),
        biljett("p", {}, { status: "pending" }),
        biljett("r", {}, { refunded_at: "2026-12-01T00:00:00Z" }),
      ]),
    ]).toEqual(["l-a"]);
  });
});

describe("gästköp på samma adress", () => {
  it("understreck i adressen är inget jokertecken", () => {
    expect(escapeLike("anna_b%c@x.se")).toBe("anna\\_b\\%c@x.se");
  });
});
