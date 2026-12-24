import { describe, expect, it } from "vitest";
import type { EveningRow } from "@/lib/app-start/evenings";
import { buildCustomerHome, type OwnBooking } from "@/lib/customer-home/home";
import { hamtaKort } from "@/lib/entrance/door-occurrences";
import { checkInSeriesPass, type CheckinBooking } from "@/lib/tickets/checkin";
import { fakeAdmin } from "@/lib/tickets/__tests__/fake-db";
import { extendPassesForCanceledEvening } from "../expiry-extension";
import { passRedemptionRows } from "../series-pass";

/**
 * Ett klippkort på två serier som avlöser varandra (två block av samma kväll).
 * Serierna läses ur kortets annons, aldrig ur köpet: läggs block två till i
 * efterhand gäller det direkt även för kort som redan är sålda.
 */
const BLOCK1 = "86f8433a-531e-41d1-9862-f27b2fbdcac7";
const BLOCK2 = "bd0fe1b5-ff14-4257-a2d1-347cbc27072f";
const kvall = (id: string, series_id: string, event_date: string) => ({
  id, series_id, event_date, title: "Zouk Tisdag", is_active: true, event_time: "17:00:00", event_end_time: "22:00:00", event_location: null,
});

function db(series: string[]) {
  return {
    bookings: [{
      id: "kort", listing_id: "annons", creator_id: "arr", customer_id: null, status: "confirmed", created_at: "2026-12-23T10:00:00Z",
      sessions_total: 8, sessions_redeemed: 0, pass_expires_at: "2027-08-23T10:00:00Z", amount_paid: 65000, platform_fee_amount: 2625,
      credit_applied_ore: 0, refunded_at: null, checked_in_at: null, guest_count: 1,
    }] as Record<string, unknown>[],
    listings: [
      { id: "annons", title: "Häfte 8 tisdagar", price: 650, session_count: 8, is_active: true, is_public: true, series_id: null, event_date: null, pass_series_id: series[0], pass_series_ids: series },
      kvall("b1-sista", BLOCK1, "2027-03-30"),
      kvall("b2-forsta", BLOCK2, "2027-04-06"),
    ] as Record<string, unknown>[],
    pass_redemptions: [] as Record<string, unknown>[],
    pass_expiry_extensions: [] as Record<string, unknown>[],
  };
}
const admin = (tables: ReturnType<typeof db>) =>
  fakeAdmin({ tables, unique: { pass_expiry_extensions: [["booking_id", "listing_id"]], pass_redemptions: [["booking_id", "listing_id", "is_manual"]] } }) as never;
const klipp = (tables: ReturnType<typeof db>, now: string) =>
  checkInSeriesPass({ admin: admin(tables), booking: tables.bookings[0] as unknown as CheckinBooking, actorId: "dorr", t: (k) => k, now: new Date(now) });

describe("klippkort på två serier", () => {
  it("klipps på kvällar i båda serierna", async () => {
    const tables = db([BLOCK1, BLOCK2]);
    expect((await klipp(tables, "2027-03-30T16:00:00Z")).body).toMatchObject({ success: true, occurrenceId: "b1-sista", passRemaining: 7 });
    expect((await klipp(tables, "2027-04-06T16:00:00Z")).body).toMatchObject({ success: true, occurrenceId: "b2-forsta", passRemaining: 6 });
    // Klippet hör till den kväll det drogs på, med en åttondel av priset.
    const rows = tables.pass_redemptions.map((r) => ({ listing: r.listing_id, ore: r.amount_paid_ore }));
    expect(rows).toEqual([{ listing: "b1-sista", ore: 8125 }, { listing: "b2-forsta", ore: 8125 }]);
  });

  it("ett sålt kort får den nya serien i samma stund som annonsen ändras", async () => {
    const tables = db([BLOCK1]);
    expect((await klipp(tables, "2027-04-06T16:00:00Z")).body).toEqual({ success: false, error: "passNoEventToday" });
    tables.listings[0].pass_series_ids = [BLOCK1, BLOCK2];
    expect((await klipp(tables, "2027-04-06T16:00:00Z")).body).toMatchObject({ success: true, occurrenceId: "b2-forsta" });
  });

  it("säljs på båda seriernas kvällar, men inte på en tredje serie", async () => {
    const tables = db([BLOCK1, BLOCK2]);
    const till = async (s: string) => (await hamtaKort(admin(tables), s)).map((k) => k.id);
    expect(await till(BLOCK1)).toEqual(["annons"]);
    expect(await till(BLOCK2)).toEqual(["annons"]);
    expect(await till("00000000-0000-4000-8000-000000000000")).toEqual([]);
  });

  it("en vecka till per inställd kväll, en gång var, oavsett serie", async () => {
    const tables = db([BLOCK1, BLOCK2]);
    const now = new Date("2027-03-20T10:00:00Z");
    const installd = (id: string) => extendPassesForCanceledEvening(admin(tables), id, now);
    expect(await installd("b1-sista")).toBe(1);
    expect(tables.bookings[0].pass_expires_at).toBe("2027-08-30T10:00:00.000Z");
    expect(await installd("b2-forsta")).toBe(1);
    expect(tables.bookings[0].pass_expires_at).toBe("2027-09-06T10:00:00.000Z");
    expect(await installd("b2-forsta")).toBe(0);
    expect(tables.bookings[0].pass_expires_at).toBe("2027-09-06T10:00:00.000Z");
  });

  it("startsidan visar nästa kväll, också när den ligger i den andra serien", () => {
    const evenings = db([]).listings.slice(1).map((l) => ({ ...l, slug: l.id, price: 130, series_slug: "zouk", event_venue: null, event_city: null, image_url: null })) as unknown as EveningRow[];
    const kort = { ...db([]).bookings[0], scheduled_at: null, listings: { title: "Häfte", listing_type: "package", event_date: null, pass_series_id: BLOCK1, pass_series_ids: [BLOCK1, BLOCK2] } } as unknown as OwnBooking;
    const next = (now: string) => buildCustomerHome([kort], evenings, new Date(now)).passes[0]?.next?.id;
    expect(next("2027-03-29T10:00:00Z")).toBe("b1-sista");
    expect(next("2027-03-31T10:00:00Z")).toBe("b2-forsta");
  });

  it("nuläge: ett avbokat kort försvinner ur avräkningen, även för kvällar som redan klippts", async () => {
    const rad = (status: string) => ({
      from: () => ({ select: () => ({ eq: async () => ({ data: [{ amount_paid_ore: 8125, platform_fee_ore: 328, credit_ore: 0, booking: { status, amount_paid: 65000, platform_fee_amount: 2625, sessions_total: 8 } }] }) }) }),
    });
    expect(await passRedemptionRows(rad("confirmed") as never, "b1-sista")).toHaveLength(1);
    expect(await passRedemptionRows(rad("canceled") as never, "b1-sista")).toHaveLength(0);
  });
});
