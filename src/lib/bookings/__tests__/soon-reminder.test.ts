import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import {
  SOON_HORIZON_MINUTES,
  canSelfCheckinBooking,
  checkinLink,
  soonReminderChannels,
  soonReminderDecision,
  soonReminderRange,
} from "../soon-reminder";
import BookingReminder from "@/components/emails/BookingReminder";
import type { Translate } from "@/lib/i18n/server";

// Kväll 2026-12-03 kl. 19:00 svensk tid = 18:00 UTC. Incheckningen öppnar 18:30 (17:30 UTC).
const EV = { event_date: "2026-12-03", event_time: "19:00:00", event_end_time: "23:00:00" };
const START = "2026-12-03T18:00:00.000Z";
const at = (iso: string) => new Date(iso);
const paid = { scheduled_at: START, status: "confirmed", refunded_at: null, checked_in_at: null, sessions_total: null };

describe("soonReminderDecision — biljett som kan checkas in själv", () => {
  it("går inte 18:00 (två timmar före fönstret skulle det förr ha gått)", () => {
    expect(soonReminderDecision(paid, EV, at("2026-12-03T17:00:00Z"))).toBeNull();
    expect(soonReminderDecision(paid, EV, at("2026-12-03T17:15:00Z"))).toBeNull();
  });
  it("går när incheckningen öppnar 18:30, med Checka in", () => {
    expect(soonReminderDecision(paid, EV, at("2026-12-03T17:30:00Z"))).toBe("checkin");
  });
  it("tål att klockan går några sekunder före", () => {
    expect(soonReminderDecision(paid, EV, at("2026-12-03T17:29:30Z"))).toBe("checkin");
  });
  it("en sen körning skickar fortfarande, upp till en timme efter start", () => {
    expect(soonReminderDecision(paid, EV, at("2026-12-03T18:45:00Z"))).toBe("checkin");
    expect(soonReminderDecision(paid, EV, at("2026-12-03T19:01:00Z"))).toBeNull();
  });
  it("aldrig till den som redan är incheckad", () => {
    expect(soonReminderDecision({ ...paid, checked_in_at: "2026-12-03T17:31:00Z" }, EV, at("2026-12-03T17:45:00Z"))).toBeNull();
  });
});

describe("soonReminderDecision — allt annat som förr (inom två timmar)", () => {
  const service = { ...paid };
  it("tjänst utan kvällsdatum: vanlig påminnelse inom två timmar", () => {
    expect(soonReminderDecision(service, { event_date: null }, at("2026-12-03T16:30:00Z"))).toBe("plain");
    expect(soonReminderDecision(service, null, at("2026-12-03T15:30:00Z"))).toBeNull();
    expect(soonReminderDecision(service, null, at("2026-12-03T18:01:00Z"))).toBeNull();
  });
  it("klippkort: vanlig påminnelse, ingen Checka in", () => {
    expect(soonReminderDecision({ ...paid, sessions_total: 10 }, EV, at("2026-12-03T16:30:00Z"))).toBe("plain");
  });
  it("återbetald biljett: ingen Checka in", () => {
    expect(canSelfCheckinBooking({ ...paid, refunded_at: "2026-12-01T10:00:00Z" }, EV)).toBe(false);
    expect(canSelfCheckinBooking({ ...paid, status: "pending" }, EV)).toBe(false);
    expect(canSelfCheckinBooking(paid, EV)).toBe(true);
  });
});

describe("soonReminderRange", () => {
  it("täcker en timme bakåt och två framåt", () => {
    const now = at("2026-12-03T17:30:00Z");
    const r = soonReminderRange(now);
    expect(r.from).toBe("2026-12-03T16:30:00.000Z");
    expect(Date.parse(r.to) - now.getTime()).toBe(SOON_HORIZON_MINUTES * 60_000);
  });
});

describe("Checka in nu-länken", () => {
  it("leder till biljetten med ?checkin=1", () => {
    expect(checkinLink("abc")).toBe("/biljett/abc?checkin=1");
  });

  const t = ((k: string) => k) as Translate;
  t.has = () => true;
  const render = (checkinPath?: string) =>
    renderToStaticMarkup(
      createElement(BookingReminder, {
        customerName: "Pau", serviceName: "Salsa", scheduledAt: new Date(START), creatorName: "Joy",
        variant: "soon", checkinPath, t, locale: "sv",
      })
    );

  it("mejlet bär Checka in nu som stor knapp och länkar till biljetten", () => {
    const html = render("/biljett/abc?checkin=1");
    expect(html).toContain("reminderCheckinNow");
    expect(html).toContain("/biljett/abc?checkin=1");
    expect(html).toContain('href="https://usha.se/biljett/abc"');
  });
  it("utan öppen incheckning: ingen Checka in", () => {
    const html = render();
    expect(html).not.toContain("reminderCheckinNow");
    expect(html).not.toContain("checkin=1");
  });
});

describe("soonReminderChannels", () => {
  const base = { decision: "checkin" as const, hasAccount: true, hasEmail: true, prefAllows: true };
  it("konto med inställningen på: mejl och push", () => {
    expect(soonReminderChannels(base)).toEqual({ email: true, push: true });
  });
  it("avstängda bokningsmejl stänger också pushen", () => {
    expect(soonReminderChannels({ ...base, prefAllows: false })).toEqual({ email: false, push: false });
  });
  it("gäst utan konto: bara mejl", () => {
    expect(soonReminderChannels({ ...base, hasAccount: false })).toEqual({ email: true, push: false });
  });
  it("vanlig påminnelse: ingen push", () => {
    expect(soonReminderChannels({ ...base, decision: "plain" })).toEqual({ email: true, push: false });
  });
  it("konto utan adress: bara push", () => {
    expect(soonReminderChannels({ ...base, hasEmail: false })).toEqual({ email: false, push: true });
  });
});
