import { ilikeMatches } from "@/lib/tickets/__tests__/like";

/**
 * Minnesdatabas som svarar på de PostgREST-anrop åtkomstkoden gör, med riktig
 * filtrering. En stubb som bara lämnar ett fast svar hade inte märkt om ett
 * filter föll bort, och det är filtren som är åtkomstgränsen.
 */
type Row = Record<string, any>;

const read = (row: Row, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], row);

export function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let head = false;
    let write: (() => void) | null = null;
    const api: any = {
      select: (_c?: string, opts?: { head?: boolean }) => ((head = !!opts?.head), api),
      eq: (p: string, v: unknown) => ((rows = rows.filter((r) => read(r, p) === v)), api),
      neq: (p: string, v: unknown) => ((rows = rows.filter((r) => read(r, p) !== v)), api),
      in: (p: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(read(r, p)))), api),
      gte: (p: string, v: string) => ((rows = rows.filter((r) => read(r, p) >= v)), api),
      ilike: (p: string, v: string) =>
        ((rows = rows.filter((r) => ilikeMatches(read(r, p), v))), api),
      order: () => api,
      limit: (n: number) => ((rows = rows.slice(0, n)), api),
      range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), api),
      single: async () => ({ data: rows[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      upsert: (input: Row | Row[]) => {
        write = () => {
          for (const r of [input].flat()) {
            const t = (tables[table] ??= []);
            const same = (x: Row) =>
              table === "student_notes"
                ? x.owner_id === r.owner_id && x.student_key === r.student_key
                : x.listing_id === r.listing_id && x.user_id === r.user_id;
            if (!t.some(same)) t.push(r);
          }
        };
        return api;
      },
      then: (ok: any, bad: any) => {
        write?.();
        return Promise.resolve({ data: head ? null : rows, count: rows.length, error: null }).then(ok, bad);
      },
    };
    return api;
  };
  return { from, tables } as any;
}

export const OWNER = "agaren";
export const CO = "medarrangoren";
export const REMOVED = "borttagen";
export const INVITED = "inbjuden";
export const STATS_ONLY = "bara-statistik";

const booking = (id: string, listing_id: string, email: string, extra: Row = {}) => ({
  id,
  listing_id,
  creator_id: OWNER,
  customer_id: null,
  guest_name: email.split("@")[0],
  guest_email: email,
  checked_in_at: null,
  created_at: "2026-12-01T10:00:00Z",
  scheduled_at: "2026-12-08T18:00:00Z",
  status: "confirmed",
  amount_paid: 10000,
  ...extra,
});
const collab = (user_id: string, listing_id: string, extra: Row = {}) => ({
  user_id,
  listing_id,
  role: "co_host",
  status: "accepted",
  can_manage: true,
  can_scan: true,
  can_view_stats: false,
  ...extra,
});

/** Ägaren har två serier. Medarrangören har bara den ena: kväll t1, t2 och kortet. */
export function scenario() {
  const clip = (id: string, listing_id: string, email: string) => ({
    id,
    listing_id,
    redeemed_at: "2026-12-08T18:05:00Z",
    amount_paid_ore: 5000,
    booking: { creator_id: OWNER, customer_id: null, guest_name: email, guest_email: email },
  });
  const signup = (id: string, listing_id: string) => ({
    id,
    dancer_id: `dansare-${listing_id}`,
    status: "booked",
    checked_in_at: null,
    created_at: "2026-12-01T10:00:00Z",
    shift: { listing_id, starts_at: "2026-12-08T18:00:00Z", role: "taxi", role_label: null, listing: { user_id: OWNER } },
  });
  return fakeDb({
    listings: ["t1", "t2", "kort", "annan"].map((id) => ({
      id,
      title: `Titel ${id}`,
      user_id: OWNER,
      event_date: "2026-12-08",
      event_end_time: null,
      max_guests: null,
    })),
    bookings: [
      booking("b1", "t1", "anna@x.se"),
      booking("b2", "t2", "bo@x.se"),
      booking("b3", "kort", "anna@x.se", { amount_paid: 50000, sessions_total: 5, sessions_redeemed: 1 }),
      booking("b4", "annan", "bo@x.se"),
      booking("b5", "annan", "hemlig@x.se"),
    ],
    pass_redemptions: [clip("k1", "t1", "klipp@x.se"), clip("k2", "annan", "hemligtklipp@x.se")],
    taxi_signups: [signup("s1", "t1"), signup("s2", "annan")],
    listing_collaborators: [
      ...["t1", "t2", "kort"].flatMap((l) => [
        collab(CO, l),
        collab(REMOVED, l, { status: "removed" }),
        collab(INVITED, l, { status: "invited" }),
        collab(STATS_ONLY, l, { can_manage: false, can_view_stats: true }),
      ]),
    ],
    profiles: [],
    venue_members: [],
    student_notes: [],
  });
}
