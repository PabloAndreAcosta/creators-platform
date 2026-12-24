import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fakeAdmin } from "@/lib/tickets/__tests__/fake-db";

const tables = {
  listings: [
    { id: "kort", title: "Julkort", is_active: false },
    { id: "annan", title: "Någon annans", is_active: false },
  ] as Record<string, unknown>[],
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin({ tables }) }));
import { listingsForBookings, withListings } from "../booked-listings";

describe("annonserna bakom egna bokningar", () => {
  it("ett kort som slutat säljas behåller sitt namn", async () => {
    const [b] = await withListings([{ id: "b1", listing_id: "kort" }], "title");
    expect(b.listings).toMatchObject({ title: "Julkort" });
  });

  it("läser bara annonser som hör till bokningarna", async () => {
    expect([...(await listingsForBookings([{ listing_id: "kort" }, { listing_id: null }], "title")).keys()]).toEqual(["kort"]);
    expect((await listingsForBookings([], "title")).size).toBe(0);
  });

  it("en bokning utan annons ger null, inte ett fel", async () => {
    expect((await withListings([{ listing_id: "borta" }], "title"))[0].listings).toBeNull();
  });
});

describe("köparens ytor bäddar inte in annonsen genom RLS", () => {
  // En inbäddad annons blir null så fort den slutat säljas.
  it.each([
    "src/app/app/tickets/page.tsx",
    "src/app/app/calendar/page.tsx",
    "src/app/api/calendar/export/route.ts",
  ])("%s", (fil) => {
    const kod = readFileSync(path.join(process.cwd(), fil), "utf8");
    expect(kod).toContain("withListings(");
    expect(kod).not.toMatch(/listings\(title/);
  });
});
