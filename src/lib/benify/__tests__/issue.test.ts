import { describe, it, expect, vi } from "vitest";
import { benifyPurchaseInstant, issueBenifyPass, validateBenifyInput, type BenifyIssueInput } from "../issue";
import { withdrawalState } from "@/lib/bookings/withdrawal";

const LISTING = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const NOW = new Date("2026-12-07T09:00:00Z");
const input: BenifyIssueInput = {
  listingId: LISTING,
  name: " Anna Svensson ",
  email: "Anna@Example.se ",
  orderNo: " BEN-123 ",
  amountKr: 1040,
  purchaseDay: "2026-12-03",
  locale: "sv",
};

type Row = Record<string, unknown>;
function fakeDb(listing: Row | null, bookings: Row[] = [], insertError: unknown = null) {
  const tables: Record<string, Row[]> = { listings: listing ? [listing] : [], bookings };
  const from = (table: string) => {
    const rows = tables[table];
    const filters: [string, unknown][] = [];
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      maybeSingle: async () => ({ data: rows.find((r) => filters.every(([k, v]) => r[k] === v)) ?? null, error: null }),
      insert: (row: Row) => ({
        select: () => ({
          single: async () => {
            if (insertError) return { data: null, error: insertError };
            const withId = { id: "b1", ...row };
            rows.push(withId);
            return { data: withId, error: null };
          },
        }),
      }),
    };
    return q;
  };
  return { tables, client: { from } as never };
}

const card = {
  id: LISTING,
  user_id: "owner",
  title: "The Lab 10-kort",
  listing_type: "package",
  session_count: 10,
  is_active: true,
  is_wellness_eligible: true,
};

const ctx = (over: Partial<Parameters<typeof issueBenifyPass>[2]> = {}) => ({
  actorId: "owner",
  isAdmin: false,
  appUrl: "https://usha.se",
  sendMail: vi.fn().mockResolvedValue(true),
  now: NOW,
  ...over,
});

describe("validateBenifyInput", () => {
  it("rensar fälten och sätter köpdagen mitt på dagen svensk tid", () => {
    const v = validateBenifyInput(input, NOW)!;
    expect(v).toMatchObject({ name: "Anna Svensson", email: "anna@example.se", orderNo: "BEN-123" });
    expect(v.purchasedAt.toISOString()).toBe("2026-12-03T11:00:00.000Z");
  });
  it("nekar framtida, för gamla och trasiga datum, och tomma fält", () => {
    expect(validateBenifyInput({ ...input, purchaseDay: "2026-12-08" }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, purchaseDay: "2026-09-01" }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, purchaseDay: "2026-02-30" }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, orderNo: " " }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, email: "nej" }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, amountKr: 0 }, NOW)).toBeNull();
    expect(validateBenifyInput({ ...input, purchaseDay: "2026-12-07" }, NOW)).not.toBeNull();
  });
  it("köpdagen hamnar på rätt dag även vintertid", () => {
    expect(benifyPurchaseInstant("2026-01-15")!.toISOString()).toBe("2026-01-15T11:00:00.000Z");
  });
});

describe("issueBenifyPass", () => {
  it("utfärdar en gästbokning från köpdagen och skickar bekräftelsen", async () => {
    const db = fakeDb(card);
    const c = ctx();
    const r = await issueBenifyPass(db.client, input, c);
    expect(r).toEqual({ ok: true, bookingId: "b1", ticketUrl: "https://usha.se/biljett/b1", mailed: true });
    const b = db.tables.bookings[0];
    expect(b).toMatchObject({
      payment_method: "benify",
      external_order_ref: "BEN-123",
      status: "confirmed",
      customer_id: null,
      guest_email: "anna@example.se",
      guest_name: "Anna Svensson",
      sessions_total: 10,
      amount_paid: 104000,
      created_at: "2026-12-03T11:00:00.000Z",
    });
    // Giltig lika många månader som klipp, från köpdagen.
    expect(String(b.pass_expires_at).slice(0, 10)).toBe("2027-10-03");
    // Ångerfristen räknas från köpdagen: sista dag 17 december.
    expect(withdrawalState(b as never, NOW)).toEqual({ kind: "open", lastDay: "2026-12-17" });
    expect(c.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "anna@example.se",
        orderNo: "BEN-123",
        priceOre: 104000,
        withdrawalLastDay: "2026-12-17",
        ticketUrl: "https://usha.se/biljett/b1",
      })
    );
  });

  it("samma order ger inte två kort", async () => {
    const db = fakeDb(card, [{ id: "x", payment_method: "benify", external_order_ref: "BEN-123" }]);
    expect(await issueBenifyPass(db.client, input, ctx())).toEqual({ ok: false, error: "duplicate" });
    const race = fakeDb(card, [], { code: "23505" });
    expect(await issueBenifyPass(race.client, input, ctx())).toEqual({ ok: false, error: "duplicate" });
  });

  it("bara ägaren eller en admin", async () => {
    expect(await issueBenifyPass(fakeDb(card).client, input, ctx({ actorId: "annan" }))).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect((await issueBenifyPass(fakeDb(card).client, input, ctx({ actorId: "annan", isAdmin: true }))).ok).toBe(true);
  });

  it("bara aktiva klippkort märkta för friskvård", async () => {
    expect(await issueBenifyPass(fakeDb({ ...card, is_wellness_eligible: false }).client, input, ctx())).toEqual({
      ok: false,
      error: "card",
    });
    expect(await issueBenifyPass(fakeDb(null).client, input, ctx())).toEqual({ ok: false, error: "card" });
  });

  it("kortet står kvar om mejlet inte går iväg", async () => {
    const r = await issueBenifyPass(fakeDb(card).client, input, ctx({ sendMail: vi.fn().mockRejectedValue(new Error("x")) }));
    expect(r).toMatchObject({ ok: true, mailed: false });
  });
});
