import { describe, it, expect } from "vitest";
import { generateIcalFeed, occasionSummary, type BookingEvent } from "../ical";

const NOW = new Date("2026-12-01T12:00:00Z");
// Tisdag 1 dec 17:00 svensk tid = 16:00 UTC.
const START = "2026-12-01T16:00:00+00:00";

function b(over: Partial<BookingEvent> & { id: string }): BookingEvent {
  return {
    listing_id: "lst-zouk",
    scheduled_at: START,
    status: "confirmed",
    notes: null,
    listing_title: "Brazilian Zouk",
    duration_minutes: 60,
    creator_name: "Pablo",
    customer_name: null,
    is_creator: true,
    updated_at: "2026-11-30T10:00:00Z",
    ...over,
  };
}

function vevents(ics: string): string[] {
  return ics.split("BEGIN:VEVENT").slice(1).map((s) => s.split("END:VEVENT")[0]);
}

function field(ev: string, name: string): string | undefined {
  const line = ev.split("\r\n").find((l) => l.startsWith(`${name}:`));
  return line?.slice(name.length + 1);
}

describe("occasionSummary", () => {
  it("räknar bekräftade och väntande", () => {
    expect(occasionSummary("Zouk", 7, 3)).toBe("Zouk – 10 bokningar (7 bekräftade, 3 väntande)");
  });
  it("utelämnar väntande när de är noll", () => {
    expect(occasionSummary("Zouk", 4, 0)).toBe("Zouk – 4 bokningar (4 bekräftade)");
  });
  it("singular", () => {
    expect(occasionSummary("Zouk", 1, 0)).toBe("Zouk – 1 bokning (1 bekräftad)");
    expect(occasionSummary("Zouk", 0, 1)).toBe("Zouk – 1 bokning (0 bekräftade, 1 väntande)");
  });
});

describe("generateIcalFeed – kreatörens tillfällen", () => {
  it("tio bokningar på samma tillfälle blir en post", () => {
    const bookings = Array.from({ length: 10 }, (_, i) =>
      b({ id: `bk${i}`, status: i < 7 ? "confirmed" : "pending", customer_name: i === 0 ? "Anna" : null }),
    );
    const evs = vevents(generateIcalFeed(bookings, NOW));
    expect(evs).toHaveLength(1);
    expect(field(evs[0], "SUMMARY")).toBe("Brazilian Zouk – 10 bokningar (7 bekräftade\\, 3 väntande)");
    expect(field(evs[0], "STATUS")).toBe("CONFIRMED");
    expect(field(evs[0], "DTSTART")).toBe("20261201T160000Z");
    expect(field(evs[0], "DTEND")).toBe("20261201T170000Z");
    const desc = field(evs[0], "DESCRIPTION")!;
    expect(desc).toContain("• Anna – Bekräftad");
    expect(desc).toContain("• Kund – Väntande");
    expect(desc.split("\\n")).toHaveLength(10);
  });

  it("UID är stabilt och härlett från listing + start", () => {
    const a = vevents(generateIcalFeed([b({ id: "x1" })], NOW))[0];
    const c = vevents(generateIcalFeed([b({ id: "x2" }), b({ id: "x3", status: "pending" })], NOW))[0];
    expect(field(a, "UID")).toBe("occasion-lst-zouk-20261201T160000Z@usha.se");
    expect(field(c, "UID")).toBe(field(a, "UID"));
  });

  it("samma starttid i olika format grupperas ihop", () => {
    const evs = vevents(
      generateIcalFeed([b({ id: "a" }), b({ id: "b", scheduled_at: "2026-12-01T17:00:00+01:00" })], NOW),
    );
    expect(evs).toHaveLength(1);
  });

  it("olika tillfällen och olika listings blir egna poster, sorterade på start", () => {
    const evs = vevents(
      generateIcalFeed(
        [
          b({ id: "a", scheduled_at: "2026-12-08T16:00:00Z" }),
          b({ id: "b" }),
          b({ id: "c", listing_id: "lst-kiz", listing_title: "Kizomba" }),
        ],
        NOW,
      ),
    );
    expect(evs).toHaveLength(3);
    expect(evs.map((e) => field(e, "DTSTART"))).toEqual([
      "20261201T160000Z",
      "20261201T160000Z",
      "20261208T160000Z",
    ]);
  });

  it("bara väntande ger TENTATIVE", () => {
    const ev = vevents(generateIcalFeed([b({ id: "a", status: "pending" })], NOW))[0];
    expect(field(ev, "STATUS")).toBe("TENTATIVE");
  });

  it("avbokade räknas inte, och ett tillfälle med bara avbokade ger ingen post", () => {
    const one = vevents(
      generateIcalFeed([b({ id: "a" }), b({ id: "b", status: "canceled", customer_name: "Bo" })], NOW),
    );
    expect(one).toHaveLength(1);
    expect(field(one[0], "SUMMARY")).toContain("1 bokning (1 bekräftad)");
    expect(field(one[0], "DESCRIPTION")).not.toContain("Bo");

    expect(vevents(generateIcalFeed([b({ id: "c", status: "canceled" })], NOW))).toHaveLength(0);
  });

  it("LAST-MODIFIED och SEQUENCE följer senaste ändringen, även en avbokning", () => {
    const before = vevents(generateIcalFeed([b({ id: "a" }), b({ id: "b", status: "pending" })], NOW))[0];
    const after = vevents(
      generateIcalFeed(
        [b({ id: "a" }), b({ id: "b", status: "canceled", updated_at: "2026-12-01T09:00:00Z" })],
        NOW,
      ),
    )[0];
    expect(field(before, "LAST-MODIFIED")).toBe("20261130T100000Z");
    expect(field(after, "LAST-MODIFIED")).toBe("20261201T090000Z");
    expect(Number(field(after, "SEQUENCE"))).toBeGreaterThan(Number(field(before, "SEQUENCE")));
  });

  it("anteckningar tas med på en rad och escapas", () => {
    const ev = vevents(
      generateIcalFeed([b({ id: "a", status: "pending", notes: "Swish: 150 kr;\nbetalt" })], NOW),
    )[0];
    expect(field(ev, "DESCRIPTION")).toBe("• Kund – Väntande – Swish: 150 kr\\; betalt");
  });
});

describe("generateIcalFeed – kundens bokningar", () => {
  it("en post per egen bokning, som förut", () => {
    const evs = vevents(
      generateIcalFeed(
        [
          b({ id: "k1", is_creator: false, status: "pending" }),
          b({ id: "k2", is_creator: false, status: "canceled" }),
        ],
        NOW,
      ),
    );
    expect(evs).toHaveLength(1);
    expect(field(evs[0], "UID")).toBe("booking-k1@usha.se");
    expect(field(evs[0], "SUMMARY")).toBe("Brazilian Zouk – Pablo");
    expect(field(evs[0], "STATUS")).toBe("TENTATIVE");
  });
});

describe("generateIcalFeed – ramen", () => {
  it("tom lista ger giltig kalender", () => {
    const ics = generateIcalFeed([], NOW);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR")).toBe(true);
    expect(ics).not.toContain("VEVENT");
  });
});

describe("generateIcalFeed – kvällens tema", () => {
  const tema = { theme: "Dips, tricks; och flow", theme_description: "Fundamentala principer\nför dips" };

  it("kreatörens tillfälle: temat i SUMMARY och först i DESCRIPTION, escapat", () => {
    const ev = vevents(generateIcalFeed([b({ id: "a", customer_name: "Anna", ...tema })], NOW))[0];
    expect(field(ev, "SUMMARY")).toBe(
      "Brazilian Zouk – Dips\\, tricks\\; och flow – 1 bokning (1 bekräftad)",
    );
    expect(field(ev, "DESCRIPTION")).toBe(
      "Kvällens tema: Dips\\, tricks\\; och flow\\nFundamentala principer\\nför dips\\n\\n• Anna – Bekräftad",
    );
  });

  it("kundens bokning: temat i SUMMARY och först i DESCRIPTION", () => {
    const ev = vevents(
      generateIcalFeed([b({ id: "k", is_creator: false, theme: "Dips", theme_description: null })], NOW),
    )[0];
    expect(field(ev, "SUMMARY")).toBe("Brazilian Zouk – Dips – Pablo");
    expect(field(ev, "DESCRIPTION")).toBe("Kvällens tema: Dips\\n\\nStatus: Bekräftad");
  });

  it("utan tema är posten som förut", () => {
    const ev = vevents(generateIcalFeed([b({ id: "k", is_creator: false, theme: "  " })], NOW))[0];
    expect(field(ev, "SUMMARY")).toBe("Brazilian Zouk – Pablo");
    expect(field(ev, "DESCRIPTION")).toBe("Status: Bekräftad");
    expect(field(ev, "DESCRIPTION")).not.toContain("tema");
  });
});
