import { describe, expect, it } from "vitest";
import { fakeDb } from "@/lib/listings/__tests__/fake-db";
import { commonManagers, inheritSeriesManagers } from "../inherit-managers";

const m = (listing_id: string, user_id: string, extra = {}) => ({
  listing_id, user_id, role: "co_host", can_scan: true, can_view_stats: false, ...extra,
});
const evenings = [
  { id: "a1", series_id: "A" },
  { id: "a2", series_id: "A" },
  { id: "b1", series_id: "B" },
];
const A = evenings.slice(0, 2);

describe("commonManagers", () => {
  it("den som är med på alla kvällar ärvs, den som är med på en gör det inte", () => {
    const r = commonManagers(["A"], A, [m("a1", "x"), m("a2", "x"), m("a1", "gäst")]);
    expect(r).toEqual([{ user_id: "x", role: "co_host", can_scan: true, can_manage: true, can_view_stats: false }]);
  });
  it("kort på två serier: bara den som är medarrangör i båda", () => {
    const rows = [m("a1", "x"), m("a2", "x"), m("a1", "y"), m("a2", "y"), m("b1", "y")];
    expect(commonManagers(["A", "B"], evenings, rows).map((r) => r.user_id)).toEqual(["y"]);
  });
  it("en serie utan kommande kvällar ger ingen", () => {
    expect(commonManagers(["A", "B"], A, [m("a1", "x"), m("a2", "x")])).toEqual([]);
  });
  it("skanning följer bara med om den finns på alla kvällar", () => {
    expect(commonManagers(["A"], A, [m("a1", "x"), m("a2", "x", { can_scan: false })])[0].can_scan).toBe(false);
  });
});

describe("inheritSeriesManagers", () => {
  const db = (extra: any[] = []) =>
    fakeDb({
      listings: [
        ...A.map((e) => ({ ...e, user_id: "o", event_date: "2027-01-05" })),
        { id: "gammal", series_id: "A", user_id: "o", event_date: "2026-01-01" },
        { id: "frammande", series_id: "A", user_id: "annan", event_date: "2027-01-05" },
      ],
      listing_collaborators: [
        ...["a1", "a2"].map((l) => ({ ...m(l, "x"), status: "accepted", can_manage: true })),
        ...extra,
      ],
    });
  const run = (d: any) =>
    inheritSeriesManagers(d, { passListingId: "kort", ownerId: "o", seriesIds: ["A"], today: "2026-12-23" });
  const onPass = (d: any) => d.tables.listing_collaborators.filter((r: any) => r.listing_id === "kort");

  it("lägger seriens medarrangör på kortet", async () => {
    const d = db();
    await run(d);
    expect(onPass(d)).toMatchObject([{ user_id: "x", status: "accepted", can_manage: true, can_scan: true }]);
  });
  it("en borttagen medarrangör på kortet kommer inte tillbaka", async () => {
    const d = db([{ ...m("kort", "x"), status: "removed", can_manage: true }]);
    await run(d);
    expect(onPass(d).map((r: any) => r.status)).toEqual(["removed"]);
  });
});
