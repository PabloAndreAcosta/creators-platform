import { describe, it, expect, vi, beforeEach } from "vitest";

type Call = [string, ...unknown[]];
const queries: Call[][] = [];
let answer: (calls: Call[]) => unknown = () => ({ data: [], count: 0, error: null });

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const calls: Call[] = [["from", table]];
      queries.push(calls);
      const q: Record<string, unknown> = new Proxy(
        {},
        {
          get: (_t, prop: string) =>
            prop === "then"
              ? (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(calls)).then(ok, bad)
              : (...args: unknown[]) => (calls.push([prop, ...args]), q),
        },
      );
      return q;
    },
  }),
}));

import { loadCreatorHome } from "../load";

const NOW = new Date("2026-12-24T11:00:00Z");
const has = (c: Call[], ...call: Call) => c.some((x) => JSON.stringify(x) === JSON.stringify(call));
const rad = (id: string, user_id: string) => ({
  id, user_id, title: "Zouk", slug: id, price: 130, image_url: "/b.jpg", is_active: true, listing_type: "event",
  event_date: "2027-02-09", event_time: "17:00:00", event_end_time: "23:00:00", series_id: "s", pass_series_ids: null,
});

describe("loadCreatorHome: vad som läses", () => {
  beforeEach(() => {
    queries.length = 0;
    answer = (c) => {
      const table = c[0][1];
      if (table === "listing_collaborators") return { data: [{ listing_id: "m1", can_scan: true, can_view_settlement: false }], error: null };
      if (table === "listings" && has(c, "in", "id", ["m1"])) return { data: [rad("m1", "agare")], error: null };
      if (table === "bookings" && has(c, "in", "listing_id", ["m1"]))
        return { data: [{ id: "b", listing_id: "m1", status: "confirmed", booking_type: "ticket", amount_paid: 13000, guest_count: 1 }], error: null };
      return { data: [], count: 0, error: null };
    };
  });

  it("medarrangör utan egna annonser får kvällen och månadens försäljning", async () => {
    const r = await loadCreatorHome({ userId: "jag", payoutsMissing: true, now: NOW });
    expect(r.home.next).toMatchObject({ id: "m1", sold: 1, comanaged: true, netOre: null });
    expect(r.month?.ore).toBe(13000);
    expect(r.home.todos).toEqual([]);
  });

  it("frågar aldrig på ägarens id: bara den inloggades id eller uttryckliga annonser", async () => {
    await loadCreatorHome({ userId: "jag", payoutsMissing: false, now: NOW });
    expect(JSON.stringify(queries)).not.toContain("agare");
    for (const c of queries) {
      const table = c[0][1];
      if (table !== "listings" && table !== "bookings") continue;
      const scoped =
        has(c, "eq", "user_id", "jag") ||
        has(c, "eq", "creator_id", "jag") ||
        c.some(([m, col]) => m === "in" && (col === "id" || col === "listing_id" || col === "venue_profile_id"));
      expect(scoped, JSON.stringify(c)).toBe(true);
    }
  });

  it("medarrangörskapet kräver accepterad och can_manage", async () => {
    await loadCreatorHome({ userId: "jag", payoutsMissing: false, now: NOW });
    const c = queries.find((x) => x[0][1] === "listing_collaborators")!;
    expect(has(c, "eq", "user_id", "jag") && has(c, "eq", "status", "accepted") && has(c, "eq", "can_manage", true)).toBe(true);
  });

  it("månaden börjar vid midnatt i Stockholm", async () => {
    await loadCreatorHome({ userId: "jag", payoutsMissing: false, now: new Date("2026-12-31T23:30:00Z") });
    const starts = queries.flatMap((c) => c.filter(([m, col]) => m === "gte" && col === "created_at").map((x) => x[2]));
    expect(new Set(starts.map((s) => new Date(String(s)).toISOString()))).toEqual(new Set(["2026-12-31T23:00:00.000Z"]));
  });

  it("går försäljningen inte att läsa visas inga siffror alls", async () => {
    const bas = answer;
    answer = (c) => (c[0][1] === "bookings" && has(c, "in", "listing_id", ["m1"]) ? { data: null, error: { message: "nere" } } : bas(c));
    await expect(loadCreatorHome({ userId: "jag", payoutsMissing: false, now: NOW })).rejects.toThrow("nere");
  });
});
