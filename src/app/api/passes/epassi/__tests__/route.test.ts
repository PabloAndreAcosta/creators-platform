import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Epassi-klippkortet: vilande bokning som arrangören bekräftar. Sedan
 * 2026-12-14 utan inloggningskrav, som Swish: namn + e-post, gästbokning med
 * customer_id null. Databasen är en liten fake som förstår eq-filter.
 */

type Row = Record<string, unknown>;
const bookings: Row[] = [];
const LISTING = "11111111-1111-4111-8111-111111111111";
const LISTING_2 = "22222222-2222-4222-8222-222222222222";
let currentUser: { id: string; email: string } | null = null;
let profile: Row | null = null;
let rateAllowed = true;
const notify = vi.fn(async (..._args: unknown[]) => {});

function listingRow(id: string): Row {
  return {
    id,
    user_id: "owner",
    title: "Klippkort 10",
    price: 1200,
    listing_type: "package",
    session_count: 10,
    is_active: true,
    is_public: true,
    is_wellness_eligible: true,
  };
}

function query(table: string) {
  let op: "select" | "insert" = "select";
  let payload: Row = {};
  const filters: [string, unknown][] = [];
  const rows = (): Row[] => {
    const all =
      table === "listings"
        ? [listingRow(LISTING), listingRow(LISTING_2)]
        : table === "profiles"
          ? profile
            ? [profile]
            : []
          : bookings;
    return all.filter((r) => filters.every(([k, v]) => r[k] === v));
  };
  const run = () => {
    if (op === "insert") {
      const row = { ...payload, id: `b${bookings.length + 1}` };
      bookings.push(row);
      return { data: row, error: null };
    }
    return { data: rows(), error: null };
  };
  const b = {
    select: () => b,
    insert: (p: Row) => ((op = "insert"), (payload = p), b),
    eq: (k: string, v: unknown) => (filters.push([k, v]), b),
    maybeSingle: async () => ({ data: (run().data as Row[])[0] ?? null, error: null }),
    single: async () => run(),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: query }) }));
vi.mock("@/lib/supabase/current-user", () => ({ getCurrentUser: async () => currentUser }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ allowed: rateAllowed }), getRateLimitKey: () => "k" }));
vi.mock("@/lib/notifications/create", () => ({ createNotification: (...a: unknown[]) => notify(...a) }));

import { POST } from "../route";

function req(body: Row, cookie?: string) {
  return new NextRequest("https://usha.se/api/passes/epassi", {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}
const guest = (extra: Row = {}) => ({ listingId: LISTING, name: "Ana Gäst", email: "Ana@Example.com", ...extra });

beforeEach(() => {
  bookings.length = 0;
  currentUser = null;
  profile = null;
  rateAllowed = true;
  notify.mockClear();
});

describe("POST /api/passes/epassi — gästköp utan konto", () => {
  it("skapar en vilande gästbokning med namn och e-post", async () => {
    const res = await POST(req(guest()));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ bookingId: "b1", title: "Klippkort 10", price: 1200, name: "Ana Gäst" });
    expect(bookings[0]).toMatchObject({
      customer_id: null,
      guest_name: "Ana Gäst",
      guest_email: "ana@example.com",
      payment_method: "epassi",
      status: "pending",
      sessions_total: 10,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "owner", params: { name: "Ana Gäst", service: "Klippkort 10" } })
    );
  });

  it("ogiltig e-post: 400 invalid_email, ingen bokning", async () => {
    const res = await POST(req(guest({ email: "inte-en-adress" })));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_email");
    expect(bookings).toHaveLength(0);
  });

  it("namn saknas: 400 name_required (arrangören matchar på namnet)", async () => {
    const res = await POST(req(guest({ name: " " })));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("name_required");
    expect(bookings).toHaveLength(0);
  });

  it("kort som inte är friskvård: 400", async () => {
    const res = await POST(req(guest({ listingId: "33333333-3333-4333-8333-333333333333" })));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("not_epassi_eligible");
  });
});

describe("POST /api/passes/epassi — inloggad", () => {
  it("tomma fält fylls från kontot och bokningen knyts till kontot", async () => {
    currentUser = { id: "kund", email: "ana@example.com" };
    profile = { id: "kund", full_name: "Ana Konto", email: "ana@example.com" };
    const res = await POST(req({ listingId: LISTING }));
    expect(res.status).toBe(200);
    expect(bookings[0]).toMatchObject({ customer_id: "kund", guest_name: "Ana Konto", guest_email: "ana@example.com" });
  });

  it("konto utan namn: name_required så att rutan kan öppnas", async () => {
    currentUser = { id: "kund", email: "ana@example.com" };
    profile = { id: "kund", full_name: null, email: "ana@example.com" };
    const res = await POST(req({ listingId: LISTING }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("name_required");
  });
});

describe("POST /api/passes/epassi — dubbletter och tak", () => {
  it("samma e-post och samma kort: återanvänder den vilande bokningen", async () => {
    await POST(req(guest()));
    const res = await POST(req(guest({ email: "ana@example.com " })));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ bookingId: "b1", reused: true });
    expect(bookings).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("inloggad med ett äldre vilande köp utan guest_email: återanvänds via kontot", async () => {
    currentUser = { id: "kund", email: "ana@example.com" };
    profile = { id: "kund", full_name: "Ana", email: "ana@example.com" };
    bookings.push({ id: "old", listing_id: LISTING, customer_id: "kund", guest_email: null, payment_method: "epassi", status: "pending" });
    const res = await POST(req({ listingId: LISTING }));
    expect(await res.json()).toMatchObject({ bookingId: "old", reused: true });
    expect(bookings).toHaveLength(1);
  });

  it("tre vilande köp på samma adress: 429 too_many_pending", async () => {
    for (const id of ["x1", "x2", "x3"])
      bookings.push({ id, listing_id: `other-${id}`, guest_email: "ana@example.com", payment_method: "epassi", status: "pending" });
    const res = await POST(req(guest()));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("too_many_pending");
    expect(bookings).toHaveLength(3);
  });

  it("bekräftade köp räknas inte mot taket", async () => {
    for (const id of ["x1", "x2", "x3"])
      bookings.push({ id, listing_id: `other-${id}`, guest_email: "ana@example.com", payment_method: "epassi", status: "confirmed" });
    const res = await POST(req(guest()));
    expect(res.status).toBe(200);
  });

  it("tak per IP: 429 innan något läses", async () => {
    rateAllowed = false;
    const res = await POST(req(guest()));
    expect(res.status).toBe(429);
    expect(bookings).toHaveLength(0);
  });
});

describe("POST /api/passes/epassi — kanalen (usha_utm)", () => {
  it("skriver kanalen på det vilande klippkortet", async () => {
    const res = await POST(req(guest(), "usha_utm=source%3Aig%7Cmedium%3Asocial"));
    expect(res.status).toBe(200);
    expect(bookings[0]).toMatchObject({
      payment_method: "epassi",
      status: "pending",
      utm_source: "ig",
      utm_medium: "social",
      utm_campaign: null,
      utm_content: null,
    });
  });

  it("ingen cookie: inga utm-fält", async () => {
    const res = await POST(req(guest()));
    expect(res.status).toBe(200);
    expect(Object.keys(bookings[0]).filter((k) => k.startsWith("utm_"))).toEqual([]);
  });
});
