import { describe, it, expect } from "vitest";
import { applyScheduledActivation } from "../scheduled-activation";

/**
 * Fejkad klient som utför uppdateringen mot en lista i minnet, så att testet
 * kontrollerar själva beslutet: vilka rader slås om, i vilken ordning, och att
 * tidpunkten nollas.
 */
type Row = { id: string; is_active: boolean; activate_at: string | null; deactivate_at: string | null };

function fakeAdmin(rows: Row[], fail?: "deactivate" | "activate") {
  const order: string[] = [];
  const client = {
    order,
    from() {
      let patch: Partial<Row> = {};
      let col: "activate_at" | "deactivate_at" = "activate_at";
      let lte = "";
      const chain = {
        update(p: Partial<Row>) {
          patch = p;
          return chain;
        },
        not(c: "activate_at" | "deactivate_at") {
          col = c;
          return chain;
        },
        lte(_c: string, v: string) {
          lte = v;
          return chain;
        },
        async select() {
          order.push(col);
          if ((fail === "deactivate" && col === "deactivate_at") || (fail === "activate" && col === "activate_at")) {
            return { data: null, error: { message: "boom" } };
          }
          const hit = rows.filter((r) => r[col] !== null && new Date(r[col] as string) <= new Date(lte));
          hit.forEach((r) => Object.assign(r, patch));
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        },
      };
      return chain;
    },
  };
  return client;
}

// 2027-01-01 00:00 svensk tid = 2026-12-31 23:00 UTC.
const BYTET = "2026-12-31T23:00:00Z";

function rader(): Row[] {
  return [
    { id: "kort-8", is_active: true, activate_at: null, deactivate_at: BYTET },
    { id: "kort-15", is_active: true, activate_at: null, deactivate_at: BYTET },
    { id: "kort-10", is_active: false, activate_at: BYTET, deactivate_at: null },
    { id: "kort-5", is_active: false, activate_at: BYTET, deactivate_at: null },
    { id: "annan", is_active: true, activate_at: null, deactivate_at: null },
  ];
}

describe("applyScheduledActivation", () => {
  it("rör ingenting före tolvslaget", async () => {
    const rows = rader();
    const res = await applyScheduledActivation(fakeAdmin(rows) as never, new Date("2026-12-31T22:59:59Z"));
    expect(res).toEqual({ deactivated: [], activated: [] });
    expect(rows.map((r) => r.is_active)).toEqual([true, true, false, false, true]);
  });

  it("byter korten exakt på minuten och nollar tidpunkten", async () => {
    const rows = rader();
    const res = await applyScheduledActivation(fakeAdmin(rows) as never, new Date(BYTET));
    expect(res.deactivated).toEqual(["kort-8", "kort-15"]);
    expect(res.activated).toEqual(["kort-10", "kort-5"]);
    expect(rows.map((r) => r.is_active)).toEqual([false, false, true, true, true]);
    expect(rows.every((r) => r.activate_at === null && r.deactivate_at === null)).toBe(true);
  });

  it("avaktiverar före aktivering, så att gamla och nya aldrig säljs samtidigt", async () => {
    const admin = fakeAdmin(rader());
    await applyScheduledActivation(admin as never, new Date(BYTET));
    expect(admin.order).toEqual(["deactivate_at", "activate_at"]);
  });

  it("är idempotent: andra körningen gör inget och skriver inte över en manuell ändring", async () => {
    const rows = rader();
    await applyScheduledActivation(fakeAdmin(rows) as never, new Date(BYTET));
    rows[0].is_active = true; // Pablo slår på 8-kortet igen för hand
    const res = await applyScheduledActivation(fakeAdmin(rows) as never, new Date("2027-01-01T00:15:00Z"));
    expect(res).toEqual({ deactivated: [], activated: [] });
    expect(rows[0].is_active).toBe(true);
  });

  it("kastar om avaktiveringen misslyckas och aktiverar då inget", async () => {
    const rows = rader();
    const admin = fakeAdmin(rows, "deactivate");
    await expect(applyScheduledActivation(admin as never, new Date(BYTET))).rejects.toThrow("deactivate");
    expect(admin.order).toEqual(["deactivate_at"]);
    expect(rows[2].is_active).toBe(false);
  });
});
