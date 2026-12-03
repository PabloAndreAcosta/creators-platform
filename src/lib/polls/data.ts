import { createAdminClient } from "@/lib/supabase/admin";
import { effectiveStatus, tallyVotes, type PollStatus, type Tally } from "./polls";

/**
 * Läsningen av omröstningarna. Service role som DJ-önskemålen: rösterna (vem
 * som röstat på vad) är inte läsbara via RLS, och här lämnar bara antalen och
 * besökarens egen röst funktionen.
 */

export interface PollRow {
  id: string;
  slug: string;
  question: string;
  description: string | null;
  scope_key: string | null;
  status: PollStatus;
  closes_at: string | null;
  result_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoadedPoll extends PollRow {
  /** Status med sluttiden inräknad. */
  effective: PollStatus;
  tally: Tally;
  /** Alternativet besökaren röstat på, eller null. */
  myOptionId: string | null;
}

const POLL_COLUMNS = "id, slug, question, description, scope_key, status, closes_at, result_note, created_at, updated_at";

async function withTallies(rows: PollRow[], viewerId: string | null, now: Date): Promise<LoadedPoll[]> {
  if (rows.length === 0) return [];
  const db = createAdminClient();
  const ids = rows.map((p) => p.id);
  const [{ data: options }, { data: votes }] = await Promise.all([
    db.from("poll_options").select("id, poll_id, label, description, position").in("poll_id", ids),
    db.from("poll_votes").select("poll_id, option_id, voter_id").in("poll_id", ids),
  ]);
  return rows.map((p) => {
    const mine = (votes ?? []).find((v) => v.poll_id === p.id && viewerId && v.voter_id === viewerId);
    return {
      ...p,
      effective: effectiveStatus(p, now),
      tally: tallyVotes(
        (options ?? []).filter((o) => o.poll_id === p.id),
        (votes ?? []).filter((v) => v.poll_id === p.id)
      ),
      myOptionId: mine?.option_id ?? null,
    };
  });
}

/** En omröstning via sin slug. Utkast bara när includeDraft (admin). */
export async function loadPollBySlug(
  slug: string,
  viewerId: string | null,
  opts: { includeDraft?: boolean; now?: Date } = {}
): Promise<LoadedPoll | null> {
  const { data } = await createAdminClient().from("polls").select(POLL_COLUMNS).eq("slug", slug).maybeSingle();
  const row = data as PollRow | null;
  if (!row || (row.status === "draft" && !opts.includeDraft)) return null;
  const [poll] = await withTallies([row], viewerId, opts.now ?? new Date());
  return poll;
}

/**
 * Omröstningarna för Tyck till: öppna först (nyast först), sedan de senast
 * avgjorda som har ett "Så blev det" — det är där inflytandet syns.
 * Med scopeKey bara de som hör till den serien (seriesidan).
 */
export async function loadPublicPolls(
  viewerId: string | null,
  opts: { scopeKey?: string; closedLimit?: number; now?: Date } = {}
): Promise<{ open: LoadedPoll[]; decided: LoadedPoll[] }> {
  const now = opts.now ?? new Date();
  let q = createAdminClient()
    .from("polls")
    .select(POLL_COLUMNS)
    .in("status", ["open", "closed"])
    .order("created_at", { ascending: false })
    .limit(30);
  if (opts.scopeKey) q = q.eq("scope_key", opts.scopeKey);
  const { data } = await q;
  const rows = (data ?? []) as PollRow[];
  const open = rows.filter((p) => effectiveStatus(p, now) === "open");
  const decided = rows
    .filter((p) => effectiveStatus(p, now) === "closed" && p.result_note)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, opts.closedLimit ?? 3);
  const loaded = await withTallies([...open, ...decided], viewerId, now);
  return {
    open: loaded.filter((p) => p.effective === "open"),
    decided: loaded.filter((p) => p.effective === "closed"),
  };
}

/** Allt för admin, utkast inräknade. */
export async function loadAllPolls(now: Date = new Date()): Promise<LoadedPoll[]> {
  const { data } = await createAdminClient()
    .from("polls")
    .select(POLL_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(100);
  return withTallies((data ?? []) as PollRow[], null, now);
}
