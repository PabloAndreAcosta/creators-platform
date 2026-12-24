import { describe, expect, it } from "vitest";
import { loadExtraAttendance } from "@/lib/attendees";
import { loadManagedBookings, managedListingIds, statsListingIds } from "../managed-listings";
import { CO, fakeDb, INVITED, OWNER, REMOVED, scenario, STATS_ONLY } from "./fake-db";

describe("managedListingIds", () => {
  it("medarrangören får sina annonser, inte ägarens övriga", async () => {
    expect(await managedListingIds(scenario(), CO)).toEqual(["t1", "t2", "kort"]);
  });
  it.each([REMOVED, INVITED, STATS_ONLY, "okänd"])("%s får inga", async (u) => {
    expect(await managedListingIds(scenario(), u)).toEqual([]);
  });
  it("statistikrätt räknas bara i statsListingIds", async () => {
    expect(await statsListingIds(scenario(), STATS_ONLY)).toEqual(["t1", "t2", "kort"]);
    expect(await statsListingIds(scenario(), REMOVED)).toEqual([]);
  });
  it("databasfel ger ingen åtkomst", async () => {
    const q: any = { select: () => q, eq: () => q, then: (ok: any) => ok({ data: null, error: { message: "x" } }) };
    expect(await managedListingIds({ from: () => q } as any, CO)).toEqual([]);
  });
});

describe("loadManagedBookings", () => {
  it("bara rader på de angivna annonserna", async () => {
    const rows = await loadManagedBookings<{ id: string }>(scenario(), CO, ["t1", "kort"], "id");
    expect(rows.map((r) => r.id)).toEqual(["b1", "b3"]);
  });
  it("tom lista ger inga rader", async () => {
    expect(await loadManagedBookings(scenario(), CO, [], "id")).toEqual([]);
  });
  it("egna försäljningar dubbleras inte", async () => {
    expect(await loadManagedBookings(scenario(), OWNER, ["t1"], "id")).toEqual([]);
  });
  it("läser förbi 1000 rader", async () => {
    const db = fakeDb({
      bookings: Array.from({ length: 1500 }, (_, i) => ({ id: String(i), listing_id: "t1", creator_id: OWNER })),
    });
    expect(await loadManagedBookings(db, CO, ["t1"], "id")).toHaveLength(1500);
  });
});

describe("loadExtraAttendance", () => {
  it("med annonslista kommer inget från ägarens andra kvällar", async () => {
    const rows = await loadExtraAttendance(scenario(), { listingIds: ["t1", "t2"] }, { clipRevenue: false });
    expect(rows.map((r) => r.id)).toEqual(["k1", "s1"]);
  });
  it("tom lista ger inget", async () => {
    expect(await loadExtraAttendance(scenario(), { listingIds: [] }, { clipRevenue: false })).toEqual([]);
  });
  it("med ägarens id kommer allt, som förut", async () => {
    const rows = await loadExtraAttendance(scenario(), OWNER, { clipRevenue: false });
    expect(rows.map((r) => r.id)).toEqual(["k1", "k2", "s1", "s2"]);
  });
});
