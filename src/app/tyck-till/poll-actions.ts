"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";
import { canVote, pollPath, safeBackPath, type PollStatus } from "@/lib/polls/polls";

/**
 * Rösta, eller byta sin röst, i en öppen omröstning. En rad per person och
 * omröstning (primärnyckeln), så en ny röst ersätter den gamla. Kräver
 * inloggning; utloggad skickas till inloggningen och tillbaka hit.
 */
export async function votePoll(formData: FormData) {
  const pollId = String(formData.get("pollId") ?? "");
  const optionId = String(formData.get("optionId") ?? "");
  const db = createAdminClient();
  const { data: poll } = await db
    .from("polls")
    .select("id, slug, status, closes_at")
    .eq("id", pollId)
    .maybeSingle();
  if (!poll) redirect("/tyck-till");
  const back = safeBackPath(formData.get("back"), pollPath(poll!.slug));

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`${back}#poll-${poll!.slug}`)}`);

  if (!canVote({ status: poll!.status as PollStatus, closes_at: poll!.closes_at })) {
    redirect(`${back}#poll-${poll!.slug}`);
  }
  if (!rateLimit(`poll:${user!.id}`, 20, 10 * 60_000).allowed) {
    redirect(`${back}#poll-${poll!.slug}`);
  }

  const { data: option } = await db
    .from("poll_options")
    .select("id")
    .eq("id", optionId)
    .eq("poll_id", poll!.id)
    .maybeSingle();
  if (!option) redirect(`${back}#poll-${poll!.slug}`);

  const { error } = await db
    .from("poll_votes")
    .upsert(
      { poll_id: poll!.id, option_id: option!.id, voter_id: user!.id, updated_at: new Date().toISOString() },
      { onConflict: "poll_id,voter_id" }
    );
  if (error) throw error;

  revalidatePath(pollPath(poll!.slug));
  revalidatePath("/tyck-till");
  redirect(`${back}#poll-${poll!.slug}`);
}
