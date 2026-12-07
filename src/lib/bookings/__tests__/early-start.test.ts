import { describe, it, expect } from "vitest";
import { canRequestEarlyStart, requestEarlyStart } from "../early-start";

const BOUGHT = "2026-11-10T14:00:00Z";
const NOW = new Date("2026-11-12T10:00:00Z");
const ID = "11111111-2222-3333-4444-555555555555";
const card = {
  id: ID,
  status: "confirmed",
  created_at: BOUGHT,
  amount_paid: 65000,
  is_free: false,
  sessions_total: 5,
  minutes_total: null,
  payment_method: "benify",
  pass_early_start_requested_at: null as string | null,
};

type Row = Record<string, unknown>;
function fakeDb(bookings: Row[], withdrawals: Row[] = []) {
  const tables: Record<string, Row[]> = { bookings, booking_withdrawals: withdrawals };
  const from = (table: string) => {
    const rows = tables[table];
    const filters: [string, unknown][] = [];
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      maybeSingle: async () => ({ data: rows.find((r) => filters.every(([k, v]) => r[k] === v)) ?? null, error: null }),
      update: (patch: Row) => {
        const f: [string, unknown][] = [];
        const u = {
          eq: (k: string, v: unknown) => (f.push([k, v]), u),
          is: (k: string, v: unknown) => (f.push([k, v]), u),
          then: (res: (x: { error: null }) => void) => {
            for (const r of rows) if (f.every(([k, v]) => (r[k] ?? null) === v)) Object.assign(r, patch);
            res({ error: null });
          },
        };
        return u;
      },
    };
    return q;
  };
  return { tables, client: { from } as never };
}

describe("canRequestEarlyStart", () => {
  it("Benify- och Epassi-kort inom ångerfristen", () => {
    expect(canRequestEarlyStart(card, NOW)).toBe(true);
    expect(canRequestEarlyStart({ ...card, payment_method: "epassi" }, NOW)).toBe(true);
  });
  it("inte kortköp via Stripe, Swish, efter fristen eller redan begärt", () => {
    expect(canRequestEarlyStart({ ...card, payment_method: null }, NOW)).toBe(false);
    expect(canRequestEarlyStart({ ...card, payment_method: "swish" }, NOW)).toBe(false);
    expect(canRequestEarlyStart(card, new Date("2026-11-30T10:00:00Z"))).toBe(false);
    expect(canRequestEarlyStart({ ...card, pass_early_start_requested_at: BOUGHT }, NOW)).toBe(false);
    expect(canRequestEarlyStart({ ...card, sessions_total: null }, NOW)).toBe(false);
  });
});

describe("requestEarlyStart", () => {
  it("sätter pass_early_start_requested_at", async () => {
    const db = fakeDb([{ ...card }]);
    const r = await requestEarlyStart(db.client, ID, NOW);
    expect(r).toEqual({ ok: true, requestedAt: NOW.toISOString(), already: false });
    expect(db.tables.bookings[0].pass_early_start_requested_at).toBe(NOW.toISOString());
  });
  it("ett andra tryck ändrar inte tidpunkten", async () => {
    const db = fakeDb([{ ...card, pass_early_start_requested_at: "2026-11-11T10:00:00.000Z" }]);
    const r = await requestEarlyStart(db.client, ID, NOW);
    expect(r).toEqual({ ok: true, requestedAt: "2026-11-11T10:00:00.000Z", already: true });
  });
  it("nekas för ångrat köp och för kort utan förmånsportal", async () => {
    expect(await requestEarlyStart(fakeDb([{ ...card }], [{ booking_id: ID, id: "w1" }]).client, ID, NOW)).toEqual({
      ok: false,
      error: "withdrawn",
    });
    expect(await requestEarlyStart(fakeDb([{ ...card, payment_method: null }]).client, ID, NOW)).toEqual({
      ok: false,
      error: "notAllowed",
    });
    expect(await requestEarlyStart(fakeDb([]).client, ID, NOW)).toEqual({ ok: false, error: "notFound" });
  });
});
