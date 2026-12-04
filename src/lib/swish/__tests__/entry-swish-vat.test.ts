import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Swish registrerad i dörren: kvittomejlet ska bära momsen ur kvällens sats
 * (listings.vat_rate, null = 25 %). Bokningen själv ändras inte.
 */

type Row = Record<string, unknown>;
const db: { listings: Row[]; profiles: Row[]; inserted: Row[] } = { listings: [], profiles: [], inserted: [] };

function query(table: string) {
  const filters: [string, unknown][] = [];
  let insert: Row | null = null;
  const rows = () => (db as unknown as Record<string, Row[]>)[table] ?? [];
  const b = {
    select: () => b,
    insert: (r: Row) => ((insert = r), b),
    eq: (c: string, v: unknown) => (filters.push([c, v]), b),
    maybeSingle: async () => ({ data: rows().find((r) => filters.every(([c, v]) => r[c] === v)) ?? null, error: null }),
    single: async () => {
      if (insert) db.inserted.push(insert);
      return { data: { id: "44444444-4444-4444-8444-444444444444" }, error: null };
    },
  };
  return b;
}

const admin = { from: query, rpc: () => Promise.resolve({ error: null }) };

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));
vi.mock("@/lib/supabase/current-user", () => ({ getCurrentUser: async () => ({ id: "dorr" }) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ allowed: true }), getRateLimitKey: () => "k" }));
vi.mock("@/lib/scan-access", () => ({ canOperateEntrance: vi.fn(async () => true) }));
vi.mock("@/lib/swish/config", () => ({ getSwishNumber: async () => "1234567890" }));
vi.mock("@/lib/email/send-booking", () => ({ sendBookingConfirmationEmail: vi.fn(async () => {}) }));

import { POST } from "@/app/api/events/[id]/entry/swish/route";
import { sendBookingConfirmationEmail } from "@/lib/email/send-booking";

const LISTING = "11111111-1111-4111-8111-111111111111";

function call(body: Row) {
  const req = new NextRequest(`https://usha.se/api/events/${LISTING}/entry/swish`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id: LISTING }) });
}

beforeEach(() => {
  db.listings = [
    {
      id: LISTING,
      user_id: "owner",
      title: "The Lab",
      price: 130,
      event_date: "2026-12-03",
      event_time: "19:00:00",
      event_end_time: "23:00:00",
      event_location: "Bacchi",
      organizer_name: null,
      vat_rate: "0.06",
    },
  ];
  db.profiles = [{ id: "owner", is_usha_owned_seller: true, company_name: "Usha AB", org_number: "559000-0000", full_name: "X" }];
  db.inserted = [];
  vi.mocked(sendBookingConfirmationEmail).mockClear();
});

describe("entry/swish — momsen på kvittot", () => {
  it("130 kr på The Lab (6 %): 7,36 kr moms", async () => {
    const res = await call({ email: "gast@example.com" });
    expect(res.status).toBe(200);
    expect(sendBookingConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ amountOre: 13000, vat: { rate: 0.06, vatOre: 736, netOre: 12264 } })
    );
  });

  it("två gäster à 120 kr utan egen sats: 25 % på hela beloppet", async () => {
    db.listings[0].price = 120;
    db.listings[0].vat_rate = null;
    await call({ email: "gast@example.com", guestCount: 2 });
    expect(sendBookingConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ amountOre: 24000, vat: { rate: 0.25, vatOre: 4800, netOre: 19200 } })
    );
  });

  it("ingen e-post: inget mejl, bokningen skapas ändå", async () => {
    const res = await call({});
    expect(res.status).toBe(200);
    expect(db.inserted).toHaveLength(1);
    expect(sendBookingConfirmationEmail).not.toHaveBeenCalled();
  });
});
