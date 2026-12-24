import { describe, it, expect } from "vitest";
import { ticketStatus } from "../ticket-status";

const kvall = { event_date: "2026-12-24", event_time: "17:00:00", event_end_time: "23:00:00" };
const b = (over = {}) => ({ status: "confirmed", refunded_at: null, scheduled_at: "2026-12-24T16:00:00Z", listing: kvall, ...over });
const at = (iso: string, over = {}) => ticketStatus(b(over), new Date(iso));

describe("ticketStatus", () => {
  it("kvällens biljett är aktiv tills kvällen är slut, inte tills den börjar", () => {
    expect(at("2026-12-20T12:00:00Z")).toBe("upcoming");
    expect(at("2026-12-24T12:00:00Z")).toBe("active");
    expect(at("2026-12-24T16:01:00Z")).toBe("active");
    expect(at("2026-12-24T23:30:00Z")).toBe("active"); // 00.30 i Stockholm
    expect(at("2026-12-25T01:00:00Z")).toBe("used"); // 02.00
  });
  it("en kväll som slutar efter kl. 02 är aktiv till sluttiden", () => {
    const listing = { event_date: "2026-12-24", event_time: "22:00:00", event_end_time: "04:00:00" };
    expect(at("2026-12-25T02:30:00Z", { listing })).toBe("active");
    expect(at("2026-12-25T03:00:00Z", { listing })).toBe("used");
  });
  it("den som checkat in har biljetten kvar resten av kvällen", () => {
    expect(at("2026-12-24T18:00:00Z", { status: "completed" })).toBe("active");
  });
  it("avbokad och återbetald är aldrig aktiv", () => {
    expect(at("2026-12-24T18:00:00Z", { status: "canceled" })).toBe("used");
    expect(at("2026-12-24T18:00:00Z", { refunded_at: "2026-12-20T00:00:00Z" })).toBe("used");
  });
  it("en tjänst utan eventdatum går på bokad tid", () => {
    expect(at("2026-12-24T15:59:00Z", { listing: null })).toBe("active");
    expect(at("2026-12-24T16:01:00Z", { listing: { event_date: null } })).toBe("used");
  });
});
