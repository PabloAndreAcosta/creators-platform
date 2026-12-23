import { beforeEach, describe, expect, it, vi } from "vitest";
import { isMissingColumn, settlementAccess } from "../settlement-access";

/** Filtrerar på riktigt, så att ett bortfallet villkor märks. */
function db(rows: Record<string, unknown>[], error: unknown = null) {
  return {
    from: () => {
      let r = rows;
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => ((r = r.filter((x) => x[k] === v)), q),
        maybeSingle: async () => ({ data: error ? null : r[0] ?? null, error }),
      };
      return q;
    },
  } as any;
}
const row = (extra = {}) => ({
  listing_id: "t1", user_id: "co", status: "accepted", can_manage: true, can_view_settlement: true, ...extra,
});

describe("settlementAccess", () => {
  it("ägaren", async () => {
    expect(await settlementAccess(db([]), "o", "t1", "o")).toBe("owner");
  });
  it("medarrangör med insyn får läsa", async () => {
    expect(await settlementAccess(db([row()]), "co", "t1", "o")).toBe("read");
  });
  it.each([
    ["utan insyn", { can_view_settlement: false }],
    ["insyn men inte medarrangör", { can_manage: false }],
    ["borttagen", { status: "removed" }],
    ["ej accepterad", { status: "invited" }],
    ["annan kväll", { listing_id: "t2" }],
    ["annan person", { user_id: "x" }],
  ])("%s: ingenting", async (_n, extra) => {
    expect(await settlementAccess(db([row(extra)]), "co", "t1", "o")).toBe("none");
  });
  it("kolumnen saknas innan migrationen: ingenting för medarrangören, ägaren som förut", async () => {
    const d = db([row()], { code: "42703" });
    expect(await settlementAccess(d, "co", "t1", "o")).toBe("none");
    expect(await settlementAccess(d, "o", "t1", "o")).toBe("owner");
  });
  it("känner igen saknad kolumn", () => {
    expect(isMissingColumn({ code: "PGRST204" })).toBe(true);
    expect(isMissingColumn({ code: "42501" })).toBe(false);
    expect(isMissingColumn(null)).toBe(false);
  });
});

// ── PATCH: bara ägaren får ge insynen ──────────────────────────
let userId = "o";
let updateError: { code: string } | null = null;
const update = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { tier: "gratis" } }) }) }) }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from: (t: string) =>
      t === "listings"
        ? { select: () => ({ eq: () => ({ single: async () => ({ data: { user_id: "o" } }) }) }) }
        : {
            update: (u: unknown) => {
              update(u);
              const q: any = { eq: () => q, then: (ok: any) => ok({ error: updateError }) };
              return q;
            },
          },
  }),
}));
import { PATCH } from "@/app/api/listings/[id]/collaborators/[uid]/route";

const patch = (body: unknown) =>
  PATCH({ json: async () => body } as any, { params: Promise.resolve({ id: "t1", uid: "co" }) });

describe("PATCH can_view_settlement", () => {
  beforeEach(() => {
    userId = "o";
    updateError = null;
    update.mockClear();
  });
  it("ägaren kan ge insyn", async () => {
    expect((await patch({ can_view_settlement: true })).status).toBe(200);
    expect(update).toHaveBeenCalledWith({ can_view_settlement: true });
  });
  it("medarrangören kan inte ge sig själv insyn", async () => {
    userId = "co";
    expect((await patch({ can_view_settlement: true })).status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });
  it("innan migrationen: 503, inte ett tyst ja", async () => {
    updateError = { code: "PGRST204" };
    expect((await patch({ can_view_settlement: true })).status).toBe(503);
  });
});
