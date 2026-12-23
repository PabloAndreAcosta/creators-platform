import { beforeEach, describe, expect, it, vi } from "vitest";
import { CO, INVITED, OWNER, REMOVED, scenario, STATS_ONLY } from "./fake-db";

let db: any;
let userId: string;

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db }));
// Användarklienten: RLS släpper bara igenom bokningar där man är säljare.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from: (t: string) => (t === "bookings" ? db.from(t).eq("creator_id", userId) : db.from(t)),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { GET as insights } from "@/app/api/events/insights/route";
import { GET as stats } from "@/app/api/events/[id]/stats/route";
import { saveStudentNote } from "@/app/app/students/actions";

const getInsights = async (u: string) => ((userId = u), (await insights()).json());
const getStats = async (u: string, id: string) => {
  userId = u;
  const res = await stats({} as any, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
};
const note = async (u: string, key: string, text: string) => {
  userId = u;
  const f = new FormData();
  f.set("studentKey", key);
  f.set("note", text);
  await saveStudentNote(f);
};

beforeEach(() => {
  db = scenario();
});

describe("GET /api/events/insights", () => {
  it("medarrangören ser sina kvällar och kortet, inget från ägarens övriga", async () => {
    const r = await getInsights(CO);
    expect(r.perEvent.map((e: any) => e.id).sort()).toEqual(["kort", "t1", "t2"]);
    expect(r.totalRevenue).toBe(70000);
    expect(r.managedEventCount).toBe(3);
    expect(JSON.stringify(r)).not.toMatch(/hemlig|annan/);
  });
  it("återkommande räknas bara inom medarrangörens annonser", async () => {
    // bo@x.se har t2 och ägarens andra kväll. För medarrangören är det ett besök.
    const emails = (await getInsights(CO)).topReturning.map((a: any) => a.email);
    expect(emails).toEqual(["anna@x.se"]);
  });
  it.each([REMOVED, INVITED, STATS_ONLY])("%s ser inget", async (u) => {
    const r = await getInsights(u);
    expect(r.totalBookings).toBe(0);
    expect(r.perEvent).toEqual([]);
  });
  it("ägaren ser allt, som förut", async () => {
    const r = await getInsights(OWNER);
    expect(r.eventCount).toBe(4);
    expect(r.totalBookings).toBe(9);
    expect(r.managedEventCount).toBe(0);
    expect(r.topReturning.map((a: any) => a.email).sort()).toEqual(["anna@x.se", "bo@x.se"]);
  });
});

describe("GET /api/events/[id]/stats", () => {
  const bo = (r: any) => r.body.list.find((a: any) => a.email === "bo@x.se");
  it("eventsCount räknar inte ägarens andra kvällar för medarrangören", async () => {
    expect(bo(await getStats(CO, "t2")).eventsCount).toBe(1);
  });
  it("ägaren ser hela historiken", async () => {
    expect(bo(await getStats(OWNER, "t2")).eventsCount).toBe(2);
  });
  it("bara statistikrätt: siffror inom de egna kvällarna, ingen lista", async () => {
    const r = await getStats(STATS_ONLY, "t2");
    expect(r.body.list).toEqual([]);
    expect(r.body.returning).toBe(0);
  });
  it("lokalens team med stats ser hela historiken", async () => {
    db.tables.venue_members.push({
      venue_profile_id: OWNER, user_id: "team", capabilities: ["stats"], accepted_at: "2026-01-01", removed_at: null,
    });
    expect(bo(await getStats("team", "t2")).eventsCount).toBe(2);
  });
  it("ägarens andra kväll och borttagen medarrangör ger 404", async () => {
    expect((await getStats(CO, "annan")).status).toBe(404);
    expect((await getStats(REMOVED, "t1")).status).toBe(404);
  });
});

describe("saveStudentNote", () => {
  it("medarrangören får en egen anteckning, skild från ägarens", async () => {
    await note(OWNER, "guest:anna@x.se", "ägarens");
    await note(CO, "guest:anna@x.se", "medarrangörens");
    expect(db.tables.student_notes.map((n: any) => [n.owner_id, n.note])).toEqual([
      [OWNER, "ägarens"],
      [CO, "medarrangörens"],
    ]);
  });
  it("inte om någon som bara köpt av ägaren", async () => {
    await note(CO, "guest:hemlig@x.se", "x");
    expect(db.tables.student_notes).toEqual([]);
  });
  it("borttagen medarrangör kan inte anteckna", async () => {
    await note(REMOVED, "guest:anna@x.se", "x");
    expect(db.tables.student_notes).toEqual([]);
  });
});
