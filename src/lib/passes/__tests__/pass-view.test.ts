import { describe, it, expect } from "vitest";
import { passView } from "../pass-view";

const NOW = new Date("2027-01-12T12:00:00Z");
const kort = (over = {}) => ({
  status: "confirmed",
  refunded_at: null,
  sessions_total: 10,
  sessions_redeemed: 4,
  pass_expires_at: "2027-10-14T10:00:00Z",
  ...over,
});

describe("passView", () => {
  it("ett köpt kort med klipp kvar är aktivt, långt efter köpdagen", () => {
    expect(passView(kort(), NOW)).toEqual({ usable: true, remaining: 6, total: 10, expiresAt: "2027-10-14T10:00:00Z" });
    expect(passView(kort({ pass_expires_at: null }), NOW)?.usable).toBe(true);
  });
  it("utgånget, slut, återbetalt och avbokat går inte att använda", () => {
    for (const over of [
      { pass_expires_at: "2027-01-12T11:59:00Z" },
      { sessions_redeemed: 10, status: "completed" },
      { refunded_at: "2027-01-01T00:00:00Z" },
      { status: "canceled" },
      { status: "pending" },
    ]) expect(passView(kort(over), NOW)?.usable, JSON.stringify(over)).toBe(false);
  });
  it("en vanlig biljett är inget kort", () => {
    expect(passView(kort({ sessions_total: null }), NOW)).toBeNull();
  });
});
