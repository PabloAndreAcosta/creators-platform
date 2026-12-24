import { describe, it, expect } from "vitest";
import { buildCreatorHome, eveningMoney, type HomeListing, type HomeSale } from "../home";
import type { ManagedAccess } from "@/lib/listings/managed-listings";

/** Torsdag 24 december 2026, 12.00 i Stockholm. */
const NOW = new Date("2026-12-24T11:00:00Z");
const JAG = "jag";
const AGARE = "agare";

const kvall = (id: string, date: string, over: Partial<HomeListing> = {}): HomeListing => ({
  id,
  user_id: JAG,
  title: "Torsdagsdans – Practica",
  slug: id,
  price: 130,
  image_url: "/b.jpg",
  is_active: true,
  listing_type: "event",
  event_date: date,
  event_time: "17:00:00",
  event_end_time: "23:00:00",
  capacity: null,
  max_guests: null,
  series_id: "lab",
  pass_series_id: null,
  pass_series_ids: null,
  venue_profile_id: null,
  venue_confirmed_at: null,
  venue_declined_at: null,
  ...over,
});
const kort = (id: string, series: string[], over: Partial<HomeListing> = {}) =>
  kvall(id, "", { listing_type: "package", event_date: null, event_time: null, series_id: null, pass_series_ids: series, ...over });
let n = 0;
const salt = (listing_id: string, over: Partial<HomeSale> = {}): HomeSale => ({
  id: `b${++n}`,
  listing_id,
  status: "confirmed",
  booking_type: "ticket",
  payment_method: null,
  amount_paid: 13000,
  platform_fee_amount: 805,
  refund_amount: null,
  guest_count: 1,
  credit_applied_ore: 0,
  ...over,
});
const ratt = (over: Partial<ManagedAccess> = {}): ManagedAccess => ({ canScan: true, canViewSettlement: false, ...over });
const bygg = (over: Partial<Parameters<typeof buildCreatorHome>[0]> = {}) =>
  buildCreatorHome({
    userId: JAG,
    listings: [],
    managed: new Map(),
    sales: [],
    clips: [],
    volunteersByListing: new Map(),
    bookingRequests: 0,
    venueRequests: 0,
    gigApplications: 0,
    payoutsMissing: false,
    now: NOW,
    ...over,
  });

describe("vems kvällar som räknas", () => {
  it("ägaren ser sin närmaste kväll", () => {
    const h = bygg({ listings: [kvall("b", "2027-01-14"), kvall("a", "2027-01-07")], sales: [salt("a"), salt("a", { guest_count: 2, amount_paid: 26000, platform_fee_amount: 1610 })] });
    expect(h.next).toMatchObject({ id: "a", sold: 3, soldOre: 39000, netOre: 39000 - 2415, comanaged: false, daysLeft: 14 });
    expect(h.upcoming.map((e) => e.id)).toEqual(["b"]);
  });

  it("medarrangör utan egna annonser möter kvällen, inte en tom sida", () => {
    const h = bygg({
      listings: [kvall("a", "2027-02-09", { user_id: AGARE }), kvall("b", "2027-02-16", { user_id: AGARE })],
      managed: new Map([["a", ratt()], ["b", ratt()]]),
      sales: [salt("a")],
    });
    expect(h.next).toMatchObject({ id: "a", sold: 1, soldOre: 13000, comanaged: true });
    expect(h.upcoming).toMatchObject([{ id: "b", comanaged: true }]);
    expect(h.services).toEqual([]);
  });

  it("egna och andras kvällar blandas i tidsordning", () => {
    const h = bygg({
      listings: [kvall("mitt", "2027-01-14"), kvall("deras", "2027-01-07", { user_id: AGARE })],
      managed: new Map([["deras", ratt()]]),
    });
    expect([h.next?.id, ...h.upcoming.map((e) => e.id)]).toEqual(["deras", "mitt"]);
  });

  it("ägarens övriga serier syns aldrig, även om de skulle följa med i underlaget", () => {
    const h = bygg({
      listings: [
        kvall("annan", "2026-12-26", { user_id: AGARE, series_id: "hemlig", image_url: null }),
        kvall("a", "2027-02-09", { user_id: AGARE, series_id: "zouk" }),
        kort("annat-kort", ["zouk"], { user_id: AGARE }),
      ],
      managed: new Map([["a", ratt({ canViewSettlement: true })]]),
      sales: [salt("annan"), salt("annat-kort", { amount_paid: 99900 }), salt("annan", { status: "pending", payment_method: "swish" })],
    });
    expect(h.next?.id).toBe("a");
    expect(h.next?.passes).toBeNull();
    expect(h.upcoming).toEqual([]);
    expect(h.todos).toEqual([]);
    expect(JSON.stringify(h)).not.toContain("annan");
  });

  it("borttagen medarrangör ser ingenting", () => {
    const h = bygg({ listings: [kvall("a", "2027-01-07", { user_id: AGARE })], managed: new Map(), sales: [salt("a")] });
    expect(h).toMatchObject({ next: null, upcoming: [], total: 0, todos: [] });
  });
});

describe("pengarna", () => {
  const medarr = (access: ManagedAccess) =>
    bygg({ listings: [kvall("a", "2027-01-07", { user_id: AGARE })], managed: new Map([["a", access]]), sales: [salt("a")] }).next;

  it("medarrangören ser det efter avgift bara när ägaren gett insyn", () => {
    expect(medarr(ratt())).toMatchObject({ soldOre: 13000, netOre: null });
    expect(medarr(ratt({ canViewSettlement: true }))).toMatchObject({ soldOre: 13000, netOre: 13000 - 805 });
  });

  it("noll sålda är noll, inte ett fel", () => {
    expect(bygg({ listings: [kvall("a", "2027-01-07")] }).next).toMatchObject({ sold: 0, soldOre: 0, netOre: 0, passes: null });
  });

  it("återbetalda och avbrutna räknas inte som sålda", () => {
    const h = bygg({
      listings: [kvall("a", "2027-01-07")],
      sales: [
        salt("a"),
        salt("a", { status: "canceled", refund_amount: 13000 }),
        salt("a", { status: "canceled" }),
        salt("a", { status: "pending" }),
      ],
    });
    expect(h.next).toMatchObject({ sold: 1, soldOre: 13000, netOre: 13000 - 805, pendingSwish: 0 });
  });

  it("Swish som inte bekräftats väntar, den räknas inte som såld", () => {
    const h = bygg({
      listings: [kvall("a", "2027-01-07")],
      sales: [salt("a", { status: "pending", payment_method: "swish", guest_count: 2 }), salt("a", { payment_method: "swish", platform_fee_amount: 805 })],
    });
    expect(h.next).toMatchObject({ sold: 1, soldOre: 13000, pendingSwish: 2, netOre: 13000 - 805 });
    expect(h.todos).toMatchObject([{ kind: "swish", count: 1, evening: { id: "a" } }]);
  });

  it("klippkort redovisas för sig, bara de som gäller kvällens serie", () => {
    const h = bygg({
      listings: [kvall("a", "2027-01-07"), kort("k", ["lab"]), kort("z", ["zouk"])],
      sales: [salt("a"), salt("k", { amount_paid: 65000 }), salt("k", { amount_paid: 65000 }), salt("k", { status: "pending" }), salt("z", { amount_paid: 50000 })],
    });
    expect(h.next).toMatchObject({ sold: 1, soldOre: 13000, passes: { count: 2, ore: 130000 } });
  });

  it("kvällens dragna klipp ingår i beloppet som på statistiksidan, inte i biljetterna", () => {
    const klipp = { status: "completed", guest_count: 1, refund_amount: null, amount_paid: 10400, platform_fee_amount: 81, credit_applied_ore: 0 };
    const h = bygg({ listings: [kvall("a", "2026-12-24")], sales: [salt("a")], clips: [klipp] });
    expect(h.next).toMatchObject({ sold: 1, soldOre: 23400, clips: 1, netOre: 23400 - 805 - 81 });
  });

  it("kort och Swish summeras som avräkningens två delar", () => {
    const r = eveningMoney([salt("a"), salt("a", { payment_method: "swish", platform_fee_amount: null })], []);
    // Swish utan sparad avgift räknas utan avgift, som i settlements/swish.ts.
    expect(r).toEqual({ sold: 2, soldOre: 26000, netOre: 26000 - 805 });
  });
});

describe("kvällens dag", () => {
  const listings = [kvall("a", "2026-12-24")];
  const vid = (iso: string, over = {}) => bygg({ listings, now: new Date(iso), ...over }).next;

  it("insläppet blir huvudsak fyra timmar före start, till kvällen är slut", () => {
    expect(vid("2026-12-24T11:59:00Z")).toMatchObject({ doorNow: false, when: { kind: "tonight" } });
    expect(vid("2026-12-24T12:00:00Z")?.doorNow).toBe(true);
    expect(vid("2026-12-24T21:59:00Z")?.doorNow).toBe(true);
    expect(vid("2026-12-24T22:01:00Z")).toBeNull();
  });

  it("en kväll som slutar efter midnatt är kvar till dess", () => {
    const sen = [kvall("a", "2026-12-24", { event_time: "21:00:00", event_end_time: "02:00:00" }), kvall("b", "2026-12-31")];
    const at = (iso: string) => bygg({ listings: sen, now: new Date(iso) }).next;
    expect(at("2026-12-25T00:30:00Z")).toMatchObject({ id: "a", when: { kind: "tonight" }, doorNow: true, daysLeft: 0 });
    expect(at("2026-12-25T01:01:00Z")?.id).toBe("b");
  });

  it("medarrangör utan skanningsrätt får inte insläppsknappen", () => {
    const d = [kvall("a", "2026-12-24", { user_id: AGARE })];
    const at = new Date("2026-12-24T17:00:00Z");
    expect(bygg({ listings: d, managed: new Map([["a", ratt({ canScan: false })]]), now: at }).next?.doorNow).toBe(false);
    expect(bygg({ listings: d, managed: new Map([["a", ratt()]]), now: at }).next?.doorNow).toBe(true);
  });
});

describe("nästa kväll", () => {
  it("är aldrig inställd eller opublicerad, men de syns i listan", () => {
    const h = bygg({
      listings: [
        kvall("utkast", "2026-12-26", { is_active: false }),
        kvall("inst", "2026-12-27", { title: "INSTÄLLT: Torsdagsdans" }),
        kvall("ok", "2027-01-07"),
      ],
    });
    expect(h.next?.id).toBe("ok");
    expect(h.upcoming).toMatchObject([{ id: "utkast", published: false }, { id: "inst" }]);
  });

  it("listan har högst fem, och räknar alla", () => {
    const h = bygg({ listings: Array.from({ length: 9 }, (_, i) => kvall(`${i}`, `2027-01-1${i}`)) });
    expect(h.upcoming).toHaveLength(5);
    expect(h.total).toBe(9);
  });

  it("platserna kommer från taket när det finns", () => {
    expect(bygg({ listings: [kvall("a", "2027-01-07", { capacity: 60 })] }).next?.capacity).toBe(60);
    expect(bygg({ listings: [kvall("a", "2027-01-07", { max_guests: 40 })] }).next?.capacity).toBe(40);
    expect(bygg({ listings: [kvall("a", "2027-01-07")] }).next?.capacity).toBeNull();
  });
});

describe("att göra", () => {
  const kinds = (over: Partial<Parameters<typeof buildCreatorHome>[0]>) => bygg(over).todos.map((t) => t.kind);

  it("är tom när inget väntar", () => {
    expect(kinds({ listings: [kvall("a", "2027-01-07")] })).toEqual([]);
  });

  it("lokalens svar, saknad bild inom 30 dagar och ansökningar", () => {
    const lokal = { venue_profile_id: "lokal" };
    expect(
      kinds({
        listings: [
          kvall("v", "2027-01-07", lokal),
          kvall("ja", "2027-01-08", { ...lokal, venue_confirmed_at: "x" }),
          kvall("nej", "2027-01-14", { ...lokal, venue_declined_at: "x" }),
          kvall("bild", "2027-01-21", { image_url: null }),
          kvall("sen", "2027-02-21", { image_url: null }),
        ],
        volunteersByListing: new Map([["v", 2]]),
        gigApplications: 1,
        venueRequests: 3,
        bookingRequests: 1,
      }),
    ).toEqual(["bookingRequests", "venueRequests", "gigApplications", "volunteers", "venueDeclined", "noImage", "venueWaiting"]);
    expect(bygg({ listings: [kvall("sen", "2027-02-21", { image_url: null })] }).todos).toEqual([]);
  });

  it("utbetalningar bara för den som säljer själv", () => {
    const deras = { listings: [kvall("a", "2027-01-07", { user_id: AGARE })], managed: new Map([["a", ratt()]]), payoutsMissing: true };
    expect(kinds(deras)).toEqual([]);
    expect(kinds({ listings: [kvall("a", "2027-01-07")], payoutsMissing: true })).toEqual(["stripe"]);
    expect(kinds({ listings: [kvall("a", "2027-01-07", { price: 0 })], payoutsMissing: true })).toEqual([]);
  });

  it("Swish visas bara för den som får bekräfta", () => {
    const vantar = [salt("a", { status: "pending", payment_method: "swish" })];
    const d = [kvall("a", "2027-01-07", { user_id: AGARE })];
    expect(kinds({ listings: d, managed: new Map([["a", ratt({ canScan: false })]]), sales: vantar })).toEqual([]);
    expect(kinds({ listings: d, managed: new Map([["a", ratt()]]), sales: vantar })).toEqual(["swish"]);
  });
});
