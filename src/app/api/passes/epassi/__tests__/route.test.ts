import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Epassi-klippkortet betalas utanför Stripe, så kanalen (usha_utm) måste
 * skrivas på den vilande bokningen när den skapas. Databasen är en liten fake.
 */

const inserted: Record<string, unknown>[] = [];
const LISTING = "11111111-1111-4111-8111-111111111111";

function query(table: string) {
  let op: "select" | "insert" = "select";
  let payload: Record<string, unknown> = {};
  const rows = (): Record<string, unknown>[] => {
    if (table === "listings")
      return [
        {
          id: LISTING,
          user_id: "owner",
          title: "Klippkort 10",
          price: 1200,
          listing_type: "package",
          session_count: 10,
          is_active: true,
          is_public: true,
          is_wellness_eligible: true,
        },
      ];
    if (table === "profiles") return [{ full_name: "Ana", email: "ana@example.com" }];
    return [];
  };
  const run = () => {
    if (op === "insert") {
      const row = { ...payload, id: `b${inserted.length + 1}` };
      inserted.push(row);
      return { data: row, error: null };
    }
    return { data: table === "bookings" ? [] : rows(), error: null };
  };
  const b = {
    select: () => b,
    insert: (p: Record<string, unknown>) => ((op = "insert"), (payload = p), b),
    eq: () => b,
    maybeSingle: async () => ({ data: (run().data as Record<string, unknown>[])[0] ?? null, error: null }),
    single: async () => run(),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: query }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "kund", email: "ana@example.com" } } }) } }),
}));
vi.mock("@/lib/notifications/create", () => ({ createNotification: vi.fn(async () => {}) }));

import { POST } from "../route";

function req(cookie?: string) {
  return new NextRequest("https://usha.se/api/passes/epassi", {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ listingId: LISTING }),
  });
}

beforeEach(() => {
  inserted.length = 0;
});

describe("POST /api/passes/epassi — kanalen (usha_utm)", () => {
  it("skriver kanalen på det vilande klippkortet", async () => {
    const res = await POST(req("usha_utm=source%3Aig%7Cmedium%3Asocial"));
    expect(res.status).toBe(200);
    expect(inserted[0]).toMatchObject({
      payment_method: "epassi",
      status: "pending",
      utm_source: "ig",
      utm_medium: "social",
      utm_campaign: null,
      utm_content: null,
    });
  });

  it("ingen cookie: inga utm-fält", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(Object.keys(inserted[0]).filter((k) => k.startsWith("utm_"))).toEqual([]);
  });
});
