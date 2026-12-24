import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeAdmin } from "@/lib/tickets/__tests__/fake-db";

/**
 * Ett köpt kort gäller fast kortet slutat säljas (is_active = false). Kort byts
 * ut vid nyår och tidsbegränsade kort stängs av, och då ska inget märkas för
 * den som redan köpt: varken i dörren, i påminnelsen, vid en inställd kväll
 * eller när köpet ångras.
 */
const sent = vi.hoisted(() => ({ reminders: [] as Record<string, unknown>[], receipts: [] as Record<string, unknown>[] }));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  createElement: (_c: unknown, props: Record<string, unknown>) => (sent.reminders.push(props), {}),
}));
vi.mock("@/lib/email/render", () => ({ renderEmailToHtml: async () => "<p></p>" }));
vi.mock("@/lib/email/resend", () => ({ getFromEmail: () => "x@usha.se", getResend: () => ({ emails: { send: async () => ({ error: null }) } }) }));
vi.mock("@/lib/email/i18n", () => ({ getEmailIntl: async () => ({ t: (k: string) => k, locale: "sv" }), formatSek: (n: number) => String(n) }));
vi.mock("@/lib/i18n/recipient", () => ({ resolveRecipientLocale: async () => "sv" }));
vi.mock("@/lib/email/check-preferences", () => ({ shouldSendEmail: async () => true }));
vi.mock("@/components/emails/PassExpiryReminder", () => ({ default: () => null, getPassExpirySubject: () => "ämne" }));
vi.mock("@/lib/tickets/refund", () => ({ refundBookingCharge: vi.fn(async () => { throw new Error("ska inte anropas"); }) }));
vi.mock("@/lib/affiliate/rewards", () => ({ voidRewardsForBooking: async () => {} }));
vi.mock("@/lib/notifications/create", () => ({ createNotification: async () => {} }));
vi.mock("@/lib/email/send-withdrawal", () => ({
  sendWithdrawalReceipt: async (m: Record<string, unknown>) => (sent.receipts.push(m), true),
  sendWithdrawalSellerNotice: async () => true,
  sendWithdrawalSupportCase: async () => true,
}));

import { checkInSeriesPass, type CheckinBooking } from "@/lib/tickets/checkin";
import { sendPassExpiryReminders } from "../expiry-reminders";
import { extendPassesForCanceledEvening } from "../expiry-extension";
import { withdrawPurchase } from "@/lib/bookings/withdraw";

const SERIE = "serie-lab";
/** Torsdag 14 januari 2027 kl. 18, efter att kortet slutat säljas. */
const NOW = new Date("2027-01-14T17:00:00Z");
const kort = (over: Record<string, unknown> = {}) => ({
  id: "kort-1",
  listing_id: "annons-kort",
  creator_id: "arr",
  customer_id: null,
  guest_email: "gast@sandbox.test",
  guest_name: "Gäst",
  status: "confirmed",
  created_at: "2027-01-08T10:00:00Z",
  sessions_total: 10,
  sessions_redeemed: 2,
  pass_expires_at: "2027-11-08T10:00:00Z",
  amount_paid: 104000,
  payment_method: "epassi",
  booking_type: "ticket",
  checked_in_at: null,
  guest_count: 1,
  platform_fee_amount: 0,
  credit_applied_ore: 0,
  refunded_at: null,
  ...over,
});
const db = (k = kort()) => ({
  bookings: [k] as Record<string, unknown>[],
  listings: [
    { id: "annons-kort", title: "Julkort 10 kvällar", is_active: false, user_id: "arr", event_date: null, series_id: null, pass_series_id: SERIE, pass_series_ids: [SERIE] },
    { id: "kvall-14", title: "The Lab Torsdag", is_active: true, series_id: SERIE, event_date: "2027-01-14", event_time: "17:00:00", event_end_time: "23:00:00", event_location: null },
  ] as Record<string, unknown>[],
  pass_redemptions: [] as Record<string, unknown>[],
  pass_expiry_extensions: [] as Record<string, unknown>[],
  booking_withdrawals: [] as Record<string, unknown>[],
  profiles: [{ id: "arr", email: "arr@sandbox.test", full_name: "Arrangör" }] as Record<string, unknown>[],
});
const t = (k: string) => k;

describe("köpt kort vars annons inte längre är aktiv", () => {
  beforeEach(() => {
    sent.reminders.length = 0;
    sent.receipts.length = 0;
  });

  it("går att klippa i dörren", async () => {
    const tables = db();
    const r = await checkInSeriesPass({ admin: fakeAdmin({ tables }) as never, booking: tables.bookings[0] as unknown as CheckinBooking, actorId: "dorr", t, now: NOW });
    expect(r.body).toMatchObject({ success: true, title: "The Lab Torsdag", occurrenceId: "kvall-14" });
    expect(tables.pass_redemptions).toHaveLength(1);
  });

  it("men inte en kväll som själv är avpublicerad", async () => {
    const tables = db();
    tables.listings[1].is_active = false;
    const r = await checkInSeriesPass({ admin: fakeAdmin({ tables }) as never, booking: tables.bookings[0] as unknown as CheckinBooking, actorId: "dorr", t, now: NOW });
    expect(r.body).toEqual({ success: false, error: "passNoEventToday" });
  });

  it("påminnelsen om sista dagen går ut med kortets namn", async () => {
    const tables = db(kort({ pass_expires_at: "2027-01-19T10:00:00Z" }));
    expect(await sendPassExpiryReminders(fakeAdmin({ tables }) as never, NOW)).toBe(1);
    expect(sent.reminders[0]).toMatchObject({ passTitle: "Julkort 10 kvällar", remaining: 8 });
  });

  it("förlängs när en kväll ställs in", async () => {
    const tables = db();
    expect(await extendPassesForCanceledEvening(fakeAdmin({ tables }) as never, "kvall-14", NOW)).toBe(1);
    expect(tables.bookings[0].pass_expires_at).toBe("2027-11-15T10:00:00.000Z");
  });

  it("att kortet slutar säljas förlänger ingenting", async () => {
    const tables = db();
    expect(await extendPassesForCanceledEvening(fakeAdmin({ tables }) as never, "annons-kort", NOW)).toBe(0);
    expect(tables.pass_expiry_extensions).toEqual([]);
  });

  it("köpet går att ångra inom fristen, med kortets namn på beviset", async () => {
    const tables = db();
    const admin = { ...fakeAdmin({ tables }), rpc: async () => ({ error: null }) };
    const r = await withdrawPurchase(admin as never, { bookingId: "kort-1", name: "Gäst", email: "Gast@sandbox.test", now: NOW });
    expect(r).toMatchObject({ ok: true, refundMethod: "manual" });
    expect(tables.bookings[0].status).toBe("canceled");
    expect(sent.receipts[0]).toMatchObject({ serviceName: "Julkort 10 kvällar" });
  });
});
