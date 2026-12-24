import { describe, it, expect, vi, beforeEach } from "vitest";
import type { User } from "@supabase/supabase-js";

type Call = [string, ...unknown[]];
const queries: Call[][] = [];
let results: unknown[][] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const calls: Call[] = [["from", table]];
      const index = queries.push(calls) - 1;
      const q: Record<string, unknown> = new Proxy(
        {},
        {
          get: (_t, prop: string) =>
            prop === "then"
              ? (ok: (v: unknown) => void) => ok({ data: results[index] ?? [] })
              : (...args: unknown[]) => {
                  calls.push([prop, ...args]);
                  return q;
                },
        },
      );
      return q;
    },
  }),
}));

import { loadOwnBookings } from "../load";

const user = (proven: boolean) =>
  ({ id: "jag", email: "A_b@sandbox.test", app_metadata: proven ? { email_proven: "a_b@sandbox.test" } : {}, identities: [] }) as unknown as User;

describe("loadOwnBookings: bara den inloggades egna", () => {
  beforeEach(() => {
    queries.length = 0;
    results = [];
  });

  it("filtrerar alltid på den inloggades id", async () => {
    await loadOwnBookings(user(false));
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContainEqual(["eq", "customer_id", "jag"]);
  });

  it("läser gästköp bara när adressen är bevisad, och bara köp utan konto", async () => {
    await loadOwnBookings(user(true));
    expect(queries).toHaveLength(2);
    expect(queries[1]).toContainEqual(["is", "customer_id", null]);
    expect(queries[1]).toContainEqual(["ilike", "guest_email", "a\\_b@sandbox.test"]);
  });

  it("släpper aldrig igenom ett gästköp på en annan adress", async () => {
    results = [[{ id: "min" }], [{ id: "gast", guest_email: "a_B@sandbox.test" }, { id: "annans", guest_email: "axb@sandbox.test" }]];
    expect((await loadOwnBookings(user(true))).map((b) => b.id)).toEqual(["min", "gast"]);
  });
});
