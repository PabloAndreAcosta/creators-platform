import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { escapeLike } from "../match";
import { ilikeMatches } from "@/lib/tickets/__tests__/like";
import { fakeAdmin } from "@/lib/tickets/__tests__/fake-db";
import { adoptGuestBookings } from "@/lib/bookings/adopt-guest";
import { wasThereGate } from "@/lib/tickets/was-there";

const hit = (stored: string, searched: string) => ilikeMatches(stored, escapeLike(searched));

describe("escapeLike: exakt adress, oavsett stora och små bokstäver", () => {
  it("samma adress träffar oavsett skiftläge", () => {
    expect(hit("a_b@x.se", "A_B@x.se")).toBe(true);
    expect(hit("Anna.Ek+dans@X.se", "anna.ek+dans@x.se")).toBe(true);
    expect(hit("a%b@x.se", "a%b@x.se")).toBe(true);
    expect(hit("a\\b@x.se", "a\\b@x.se")).toBe(true);
  });

  it("en annan adress träffar aldrig", () => {
    expect(hit("axb@x.se", "a_b@x.se")).toBe(false);
    expect(hit("anna@x.se", "a%@x.se")).toBe(false);
    expect(hit("anna@x.se", "a*@x.se")).toBe(false);
    expect(hit("anna@x.se", "%")).toBe(false);
    expect(hit("xa_b@x.se", "a_b@x.se")).toBe(false);
  });

  it("jämförelsen i testerna tolkar mönster som databasen gör", () => {
    expect(ilikeMatches("axb@x.se", "a_b@x.se")).toBe(true);
    expect(ilikeMatches("anna@x.se", "a%@x.se")).toBe(true);
  });
});

describe("där adressen används", () => {
  it("gästköp kopplas bara till exakt samma adress", async () => {
    const tables = {
      bookings: [
        { id: "min", customer_id: null, guest_email: "A_b@x.se" },
        { id: "annan", customer_id: null, guest_email: "axb@x.se" },
      ] as Record<string, unknown>[],
    };
    const n = await adoptGuestBookings(fakeAdmin({ tables }) as never, "konto", "a_B@x.se", { emailProven: true });
    expect(n).toBe(1);
    expect(tables.bookings.map((b) => b.customer_id)).toEqual(["konto", null]);
  });

  it("\"redan betalt\" gäller bara den egna adressen", async () => {
    const listing = { id: "l", event_date: "2026-11-26", event_time: "17:00", event_end_time: "23:00" };
    const run = (email: string) =>
      wasThereGate({
        admin: fakeAdmin({ tables: { bookings: [{ id: "b", listing_id: "l", guest_email: "axb@x.se", status: "confirmed" }] } }) as never,
        listing: listing as never,
        now: new Date("2026-11-27T10:00:00Z"),
        requested: true,
        isPass: false,
        userId: null,
        email,
      });
    expect(await run("a_b@x.se")).toEqual({ kind: "ok" });
    expect(await run("AXB@x.se")).toMatchObject({ kind: "error", code: "wasThereAlreadyPaid" });
  });
});

describe("vakt", () => {
  it("varje ilike på en mejlkolumn går genom escapeLike", () => {
    const src = path.join(process.cwd(), "src");
    const fel: string[] = [];
    for (const f of readdirSync(src, { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(f) || f.includes("__tests__")) continue;
      const kod = readFileSync(path.join(src, f), "utf8");
      for (const m of kod.matchAll(/\.i?like\(\s*["'`][^"'`]*email["'`]\s*,\s*([^)]*)/g)) {
        if (!m[1].startsWith("escapeLike(")) fel.push(`${f}: ${m[0]}`);
      }
      // Och aldrig inbakad i ett .or()-uttryck, där adressen dessutom kan dela uttrycket.
      if (/email\.(i?like|eq)\./.test(kod)) fel.push(`${f}: mejladress i ett filteruttryck`);
    }
    expect(fel).toEqual([]);
  });
});
