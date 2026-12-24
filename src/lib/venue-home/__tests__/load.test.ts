import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = [string, ...unknown[]];
type Query = { client: "egen" | "admin"; calls: Call[] };
const queries: Query[] = [];
let answer: (q: Query) => unknown = () => ({});

const client = (name: Query["client"]) => ({
  from: (table: string) => {
    const query: Query = { client: name, calls: [["from", table]] };
    queries.push(query);
    const q: Record<string, unknown> = new Proxy({}, {
      get: (_t, prop: string) =>
        prop === "then"
          ? (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
              Promise.resolve({ data: [], count: 0, error: null, ...(answer(query) as object) }).then(ok, bad)
          : (...args: unknown[]) => (query.calls.push([prop, ...args]), q),
    });
    return q;
  },
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client("admin") }));

import { loadVenueHome } from "../load";

const NOW = new Date("2027-01-04T11:00:00Z");
const table = (q: Query) => q.calls[0][1];
const has = (q: Query, ...call: Call) => q.calls.some((c) => JSON.stringify(c) === JSON.stringify(call));
const load = (now = NOW) => loadVenueHome({ supabase: client("egen") as never, userId: "lokal", payoutsMissing: false, now });
const rad = {
  id: "f", user_id: "robin", title: "Salsa", slug: "f", is_active: true, listing_type: "event", event_date: "2027-01-22", event_time: "18:00:00",
  event_end_time: "23:00:00", series_id: null, venue_profile_id: "lokal", venue_confirmed_at: null, venue_declined_at: null,
  organiser: { full_name: "Robin" }, venue: { full_name: "Lokalen" },
};
const venueRows = (q: Query) => q.client === "egen" && table(q) === "listings" && has(q, "limit", 500);

describe("loadVenueHome", () => {
  beforeEach(() => {
    queries.length = 0;
    answer = (q) => {
      if (venueRows(q)) return { data: [rad] };
      if (q.client === "egen" && has(q, "limit", 1000))
        return { data: [{ user_id: "robin", venue_profile_id: "lokal", title: "A" }, { user_id: "robin", venue_profile_id: "lokal", title: "INSTÄLLT B" }] };
      return {};
    };
  });

  it("förfrågan kommer med, med arrangörens tidigare kvällar utan de inställda", async () => {
    const r = await load();
    expect(r.home.requests).toEqual([expect.objectContaining({ id: "f", organiser: "Robin", previous: 1 })]);
  });

  it("andras annonser läses med den egna klienten, aldrig med service-role", async () => {
    await load();
    for (const q of queries.filter((q) => q.client === "admin" && table(q) === "listings")) {
      expect(has(q, "eq", "user_id", "lokal"), JSON.stringify(q.calls)).toBe(true);
    }
    expect(queries.filter((q) => table(q) === "bookings").every((q) => has(q, "eq", "creator_id", "lokal"))).toBe(true);
  });

  it("bara lokaler där medlemmen har page kommer med", async () => {
    const bas = answer;
    answer = (q) =>
      table(q) === "venue_members"
        ? { data: [{ venue_profile_id: "sida", capabilities: ["page"] }, { venue_profile_id: "dorr", capabilities: ["events", "scan", "stats"] }] }
        : bas(q);
    await load();
    expect(has(queries.find(venueRows)!, "in", "venue_profile_id", ["lokal", "sida"])).toBe(true);
    const member = queries.find((q) => table(q) === "venue_members")!;
    expect(has(member, "not", "accepted_at", "is", null) && has(member, "is", "removed_at", null)).toBe(true);
  });

  it("hela veckan hämtas, och på måndagen även söndagen", async () => {
    const from = async (now: Date) => {
      queries.length = 0;
      await load(now);
      return String(queries.find(venueRows)!.calls.find(([m]) => m === "or")![1]).slice(0, 25);
    };
    expect(await from(new Date("2027-01-07T11:00:00Z"))).toBe("event_date.gte.2027-01-04");
    expect(await from(NOW)).toBe("event_date.gte.2027-01-03");
  });

  it("utan förfrågningar ställs ingen fråga om tidigare kvällar", async () => {
    answer = () => ({});
    const r = await load();
    expect(r.month).toBeNull();
    expect(queries.some((q) => has(q, "limit", 1000) && q.client === "egen")).toBe(false);
  });

  it("månaden är bara egna annonser, inte dem lokalen är medarrangör på", async () => {
    answer = (q) => {
      if (table(q) === "listing_collaborators") return { data: [{ listing_id: "m", can_scan: true, can_view_settlement: false }] };
      if (table(q) === "bookings" && has(q, "eq", "creator_id", "lokal") && q.calls.some(([m]) => m === "limit")) return { data: [{ id: "1", amount_paid: 5000 }] };
      if (table(q) === "bookings" && has(q, "in", "listing_id", ["m"])) return { data: [{ id: "2", listing_id: "m", amount_paid: 90000 }] };
      return {};
    };
    expect((await load()).month?.ore).toBe(5000);
  });

  it("går förfrågningarna inte att läsa sägs det, i stället för att de ser tomma ut", async () => {
    answer = (q) => (venueRows(q) ? { data: null, error: { message: "nere" } } : {});
    await expect(load()).rejects.toThrow("nere");
  });
});
