"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertAdmin } from "@/lib/admin/guard";
import { stockholmLocalToUtcISO } from "@/lib/time";
import {
  POLL_MIN_OPTIONS,
  canTransition,
  cleanLongText,
  cleanQuestion,
  cleanScopeKey,
  isValidPollSlug,
  optionsEditable,
  parseOptionsText,
  pollPath,
  slugifyPoll,
  type PollStatus,
} from "@/lib/polls/polls";

/**
 * Admin för omröstningarna. Bara hel admin: en omröstning publiceras på
 * usha.se i Ushas namn. Skrivs med service role efter grinden.
 * Inga utskick och inga notiser — omröstningen nås via länken och Tyck till.
 */

const PATH = "/dashboard/admin/omrostningar";

function back(params: Record<string, string>, anchor?: string): never {
  const sp = new URLSearchParams(params);
  redirect(`${PATH}?${sp.toString()}${anchor ? `#${anchor}` : ""}`);
}

function refresh(slug?: string) {
  revalidatePath(PATH);
  revalidatePath("/tyck-till");
  if (slug) revalidatePath(pollPath(slug));
}

async function adminUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function readFields(formData: FormData) {
  const question = cleanQuestion(formData.get("question"));
  const rawSlug = String(formData.get("slug") ?? "").trim();
  const slug = slugifyPoll(rawSlug || String(formData.get("question") ?? ""));
  return {
    question,
    slug,
    description: cleanLongText(formData.get("description"), 2000),
    scope_key: cleanScopeKey(formData.get("scope_key")),
    closes_at: stockholmLocalToUtcISO(String(formData.get("closes_at") ?? "")),
  };
}

export async function createPoll(formData: FormData) {
  await assertAdmin("full");
  const f = readFields(formData);
  if (!f.question) back({ error: "question" });
  if (!isValidPollSlug(f.slug)) back({ error: "slug" });
  const options = parseOptionsText(formData.get("options"));
  if (options.length < POLL_MIN_OPTIONS) back({ error: "options" });

  const db = createAdminClient();
  const { data: poll, error } = await db
    .from("polls")
    .insert({ ...f, status: "draft", created_by: await adminUserId() })
    .select("id")
    .single();
  if (error) back({ error: error.code === "23505" ? "slugTaken" : "save" });

  const { error: optError } = await db
    .from("poll_options")
    .insert(options.map((o, i) => ({ poll_id: poll!.id, label: o.label, description: o.description, position: i })));
  if (optError) {
    // Utan alternativ är utkastet oanvändbart; ta bort det hellre än att lämna ett halvt.
    await db.from("polls").delete().eq("id", poll!.id);
    back({ error: "save" });
  }
  refresh(f.slug);
  back({ saved: "created" }, `poll-${poll!.id}`);
}

export async function updatePoll(formData: FormData) {
  await assertAdmin("full");
  const id = String(formData.get("id") ?? "");
  const db = createAdminClient();
  const { data: current } = await db.from("polls").select("id, slug, status").eq("id", id).maybeSingle();
  if (!current) back({ error: "notFound" });

  const f = readFields(formData);
  if (!f.question) back({ error: "question" }, `poll-${id}`);
  if (!isValidPollSlug(f.slug)) back({ error: "slug" }, `poll-${id}`);

  const editOptions = optionsEditable(current!.status as PollStatus);
  const options = editOptions ? parseOptionsText(formData.get("options")) : [];
  if (editOptions && options.length < POLL_MIN_OPTIONS) back({ error: "options" }, `poll-${id}`);

  const { error } = await db
    .from("polls")
    .update({ ...f, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) back({ error: error.code === "23505" ? "slugTaken" : "save" }, `poll-${id}`);

  if (editOptions) {
    // Utkast har inga röster (det går inte att rösta i ett utkast och inte att
    // gå tillbaka till utkast), så alternativen kan läggas om helt.
    await db.from("poll_options").delete().eq("poll_id", id);
    const { error: optError } = await db
      .from("poll_options")
      .insert(options.map((o, i) => ({ poll_id: id, label: o.label, description: o.description, position: i })));
    if (optError) back({ error: "save" }, `poll-${id}`);
  }
  refresh(current!.slug);
  if (f.slug !== current!.slug) refresh(f.slug);
  back({ saved: "updated" }, `poll-${id}`);
}

export async function setPollStatus(formData: FormData) {
  await assertAdmin("full");
  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "") as PollStatus;
  const db = createAdminClient();
  const { data: current } = await db.from("polls").select("id, slug, status, closes_at").eq("id", id).maybeSingle();
  if (!current) back({ error: "notFound" });
  if (!canTransition(current!.status as PollStatus, to)) back({ error: "transition" }, `poll-${id}`);

  const patch: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
  if (to === "open") {
    const { count } = await db.from("poll_options").select("id", { count: "exact", head: true }).eq("poll_id", id);
    if ((count ?? 0) < POLL_MIN_OPTIONS) back({ error: "options" }, `poll-${id}`);
    // Öppnas den igen efter att sluttiden passerat skulle den stängas direkt.
    if (current!.closes_at && new Date(current!.closes_at).getTime() <= Date.now()) patch.closes_at = null;
  }
  const { error } = await db.from("polls").update(patch).eq("id", id);
  if (error) back({ error: "save" }, `poll-${id}`);
  refresh(current!.slug);
  back({ saved: to }, `poll-${id}`);
}

export async function saveResultNote(formData: FormData) {
  await assertAdmin("full");
  const id = String(formData.get("id") ?? "");
  const db = createAdminClient();
  const { data: current } = await db.from("polls").select("id, slug").eq("id", id).maybeSingle();
  if (!current) back({ error: "notFound" });
  const { error } = await db
    .from("polls")
    .update({ result_note: cleanLongText(formData.get("result_note"), 4000), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) back({ error: "save" }, `poll-${id}`);
  refresh(current!.slug);
  back({ saved: "note" }, `poll-${id}`);
}
