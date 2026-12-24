import { describe, expect, it } from "vitest";
import type { ManagedAccess } from "@/lib/listings/managed-listings";
import { buildVenueHome, mondayOf, previousKey, type VenueListing } from "../home";

const NOW = new Date("2027-01-04T11:00:00Z"); // måndag 12.00 i Stockholm
const LOKAL = "lokal";

const kvall = (id: string, user_id: string, event_date: string | null, o: Partial<VenueListing> = {}): VenueListing => ({
  id, user_id, title: `Kväll ${id}`, slug: `slug-${id}`, price: 100, image_url: "/b.jpg", is_active: true, listing_type: "event",
  event_date, event_time: "18:00:00", event_end_time: "23:00:00", capacity: null, max_guests: null, series_id: null,
  pass_series_id: null, pass_series_ids: null, venue_profile_id: LOKAL, venue_confirmed_at: null, venue_declined_at: null,
  organiser: "Robin", venueName: "Lokalen", ...o,
});
const JA = { venue_confirmed_at: "2027-01-01T00:00:00Z" };
const egen = (id: string, date: string, o: Partial<VenueListing> = {}) => kvall(id, LOKAL, date, { venue_profile_id: null, ...o });

const bygg = (o: Partial<Parameters<typeof buildVenueHome>[0]> = {}) =>
  buildVenueHome({
    userId: LOKAL, venueIds: [LOKAL], rows: [], listings: [], managed: new Map<string, ManagedAccess>(),
    sold: new Map(), previous: new Map(), now: NOW, ...o,
  });

describe("förfrågningar", () => {
  it("räknar arrangörer, inte kvällar, och visar närmast först", () => {
    const h = bygg({
      rows: [kvall("c", "kim", "2027-01-27"), kvall("a", "robin", "2027-01-22"), kvall("b", "robin", "2027-01-23")],
      previous: new Map([[previousKey("robin", LOKAL), 6]]),
    });
    expect(h.organisersWaiting).toBe(2);
    expect(h.requests.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(h.requests[0]).toMatchObject({ previous: 6, time: "18:00", endTime: "23:00", evenings: 1, venueName: null });
    expect(h.requests[2].previous).toBe(0);
  });

  it("samma serie är en förfrågan, från första till sista kvällen", () => {
    const serie = Array.from({ length: 8 }, (_, i) =>
      kvall(`s${i}`, "robin", new Date(Date.UTC(2027, 0, 7 + 7 * i)).toISOString().slice(0, 10), { series_id: "s" }));
    const h = bygg({ rows: serie });
    expect(h.requestsTotal).toBe(1);
    expect(h.requests[0]).toMatchObject({ id: "s0", evenings: 8, date: "2027-01-07", lastDate: "2027-02-25" });
  });

  it("två arrangörer med samma serie-id slås aldrig ihop", () => {
    expect(bygg({ rows: [kvall("a", "x", "2027-01-07", { series_id: "s" }), kvall("b", "y", "2027-01-14", { series_id: "s" })] }).requestsTotal).toBe(2);
  });

  it("besvarade, passerade, inställda och utkast väntar inte på svar", () => {
    const h = bygg({
      rows: [
        kvall("ja", "r", "2027-01-20", JA),
        kvall("nej", "r", "2027-01-20", { venue_declined_at: "2027-01-01T00:00:00Z" }),
        kvall("igar", "r", "2027-01-03"),
        kvall("install", "r", "2027-01-20", { title: "INSTÄLLT: Zouk" }),
        kvall("utkast", "r", "2027-01-20", { is_active: false }),
      ],
    });
    expect(h).toMatchObject({ requestsTotal: 0, organisersWaiting: 0 });
  });

  it("en obesvarad kväll försvinner när den är slut, inte vid midnatt", () => {
    const rows = [kvall("natt", "r", "2027-01-04", { event_time: "20:00:00", event_end_time: "02:00:00" })];
    expect(bygg({ rows, now: new Date("2027-01-05T00:30:00Z") }).requestsTotal).toBe(1); // 01.30
    expect(bygg({ rows, now: new Date("2027-01-05T01:30:00Z") }).requestsTotal).toBe(0); // 02.30
  });

  it("högst tre visas, men alla räknas", () => {
    const h = bygg({ rows: ["1", "2", "3", "4", "5"].map((n) => kvall(n, `u${n}`, `2027-01-1${n}`)) });
    expect(h.requests).toHaveLength(3);
    expect(h).toMatchObject({ requestsTotal: 5, organisersWaiting: 5 });
  });
});

describe("behörigheter", () => {
  const annan = kvall("annan", "r", "2027-01-20", { venue_profile_id: "lokal2", venueName: "Lokal två" });

  it("andra lokalers förfrågningar kräver page, och säger vilken lokal det gäller", () => {
    expect(bygg({ rows: [annan] }).requestsTotal).toBe(0);
    expect(bygg({ rows: [annan], venueIds: [LOKAL, "lokal2"] }).requests[0].venueName).toBe("Lokal två");
  });

  it("andra lokalers bekräftade kvällar är inte 'hos er', även med page", () => {
    const h = bygg({ rows: [{ ...annan, ...JA }], venueIds: [LOKAL, "lokal2"] });
    expect(h).toMatchObject({ next: null, week: null, total: 0 });
  });

  it("försäljning, redigering och insläpp följer inte med att kvällen hålls här", () => {
    const h = bygg({ rows: [kvall("a", "r", "2027-01-04", JA)], sold: new Map([["a", 34]]), now: new Date("2027-01-04T16:30:00Z") });
    expect(h.next).toMatchObject({ sold: null, doorNow: false, own: false, organiser: "Robin", href: "/event/slug-a" });
  });

  it("som medarrangör ser lokalen sålda, och insläppet bara med skanna-rätt", () => {
    const run = (canScan: boolean) =>
      bygg({
        rows: [kvall("a", "r", "2027-01-04", JA)], sold: new Map([["a", 34]]), now: new Date("2027-01-04T16:30:00Z"),
        managed: new Map([["a", { canScan, canViewSettlement: false }]]),
      }).next;
    expect(run(true)).toMatchObject({ sold: 34, doorNow: true, href: "/app/events/a/edit" });
    expect(run(false)).toMatchObject({ sold: 34, doorNow: false });
  });

  it("kvällar lokalen sköter någon annanstans är inte 'hos er'", () => {
    const h = bygg({ listings: [kvall("borta", "r", "2027-01-20", { venue_profile_id: "x" })], managed: new Map([["borta", { canScan: true, canViewSettlement: false }]]) });
    expect(h).toMatchObject({ next: null, total: 0 });
  });
});

describe("nästa kväll och listan", () => {
  it("egna och andras kvällar i samma ordning, fem efter kortet", () => {
    const h = bygg({
      rows: [kvall("b", "r", "2027-01-07", JA), kvall("d", "r", "2027-01-21", JA)],
      listings: [egen("a", "2027-01-05"), egen("c", "2027-01-14"), ...[1, 2, 3].map((n) => egen(`e${n}`, `2027-02-0${n}`))],
      sold: new Map([["a", 18]]),
    });
    expect(h.next).toMatchObject({ id: "a", sold: 18, own: true, href: "/app/events/a/edit" });
    expect(h.showNext).toBe(true);
    expect(h.upcoming.map((e) => e.id)).toEqual(["b", "c", "d", "e1", "e2"]);
    expect(h).toMatchObject({ total: 7, hasHosted: true });
  });

  it("väntar någon på svar göms kortet, tills insläppet öppnar", () => {
    const o = { rows: [kvall("f", "r", "2027-01-20")], listings: [egen("a", "2027-01-04")] };
    const dag = bygg(o);
    expect(dag.showNext).toBe(false);
    expect(dag.upcoming.map((e) => e.id)).toEqual(["a"]);
    expect(bygg({ ...o, now: new Date("2027-01-04T13:30:00Z") })).toMatchObject({ showNext: true, next: { doorNow: true } });
  });

  it("egen kväll på en annan lokal syns i listan men räknas inte som hos er", () => {
    const h = bygg({ listings: [egen("ute", "2027-01-06", { venue_profile_id: "x" })] });
    expect(h).toMatchObject({ next: null, week: null });
    expect(h.upcoming[0]).toMatchObject({ id: "ute", venue: "waiting" });
  });

  it("ny lokal: ingenting alls", () => {
    expect(bygg()).toEqual({ requests: [], requestsTotal: 0, organisersWaiting: 0, next: null, showNext: false, week: null, upcoming: [], total: 0, hasHosted: false });
  });
});

describe("veckan", () => {
  const bokade = (h: ReturnType<typeof bygg>) => h.week?.filter((d) => d.booked).map((d) => d.date);

  it("måndag till söndag, bara det lokalen sagt ja till", () => {
    const h = bygg({
      now: new Date("2027-01-06T11:00:00Z"),
      rows: [kvall("a", "r", "2027-01-05", JA), kvall("fraga", "r", "2027-01-08"), kvall("install", "r", "2027-01-09", { ...JA, title: "INSTÄLLT Salsa" })],
      listings: [egen("b", "2027-01-07"), egen("utkast", "2027-01-10", { is_active: false })],
    });
    expect(h.week?.map((d) => d.date)).toEqual(["04", "05", "06", "07", "08", "09", "10"].map((d) => `2027-01-${d}`));
    expect(bokade(h)).toEqual(["2027-01-05", "2027-01-07"]);
    expect(h.week?.find((d) => d.today)?.date).toBe("2027-01-06");
    expect(h.week?.filter((d) => d.past)).toHaveLength(2);
  });

  it("veckan byter vid midnatt i Stockholm", () => {
    const listings = [egen("a", "2027-02-01")];
    expect(bygg({ listings, now: new Date("2027-01-10T22:59:00Z") }).week![0].date).toBe("2027-01-04");
    expect(bygg({ listings, now: new Date("2027-01-10T23:01:00Z") }).week![0].date).toBe("2027-01-11");
  });

  it("årsskiftet ligger mitt i veckan", () => {
    const h = bygg({ listings: [egen("nyar", "2026-12-31", { event_end_time: "03:00:00" }), egen("a", "2027-01-02")], now: new Date("2026-12-31T23:30:00Z") });
    expect(h.week!.map((d) => d.date.slice(5))).toEqual(["12-28", "12-29", "12-30", "12-31", "01-01", "01-02", "01-03"]);
    expect(h.week!.find((d) => d.today)!.date).toBe("2027-01-01");
    expect(h.next).toMatchObject({ id: "nyar", doorNow: true });
  });

  it("måndagen är sin egen vecka, söndagen den förra", () => {
    expect([mondayOf("2027-01-04"), mondayOf("2027-01-10"), mondayOf("2027-01-01")]).toEqual(["2027-01-04", "2027-01-04", "2026-12-28"]);
  });
});
