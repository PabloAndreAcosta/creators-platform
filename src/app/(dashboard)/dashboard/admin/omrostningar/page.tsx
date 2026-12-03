import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/admin/guard";
import { AdminNav } from "@/components/admin/admin-nav";
import { adminDestinationsFor } from "@/lib/navigation/registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { approvalScopeKey } from "@/lib/taxi/approvals";
import { utcToStockholmLocal } from "@/lib/time";
import { loadAllPolls, type LoadedPoll } from "@/lib/polls/data";
import { canTransition, optionsEditable, optionsToText, pollPath, type PollStatus } from "@/lib/polls/polls";
import { createPoll, saveResultNote, setPollStatus, updatePoll } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Admin: omröstningarna på Tyck till. Skapa som utkast, öppna, stäng och
 * skriv "Så blev det". Alternativen låses när omröstningen öppnats, så att
 * ingen röst hamnar på ett alternativ som sedan byter innebörd.
 */

const input =
  "w-full rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] px-4 py-3 text-sm outline-none transition focus:border-[var(--usha-gold)]/40";
const label = "mb-1.5 block text-sm font-medium";
const primary =
  "rounded-xl bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] px-4 py-2.5 text-sm font-bold text-black";
const secondary =
  "rounded-xl border border-[var(--usha-border)] px-4 py-2.5 text-sm font-semibold transition hover:border-[var(--usha-gold)]/40";

/** Serierna som en omröstning kan knytas till (samma nyckel som DJ-önskemålen). */
async function loadSeriesChoices(): Promise<{ key: string; title: string }[]> {
  const { data } = await createAdminClient()
    .from("listings")
    .select("series_id, user_id, title, event_date")
    .not("series_id", "is", null)
    .eq("is_active", true)
    .order("event_date", { ascending: false })
    .limit(500);
  const seen = new Map<string, string>();
  for (const row of data ?? []) {
    const key = approvalScopeKey({ series_id: row.series_id, user_id: row.user_id });
    if (!seen.has(key)) seen.set(key, row.title);
  }
  return [...seen.entries()]
    .map(([key, title]) => ({ key, title }))
    .sort((a, b) => a.title.localeCompare(b.title, "sv"));
}

function PollFields({
  t,
  poll,
  series,
}: {
  t: Awaited<ReturnType<typeof getTranslations>>;
  poll?: LoadedPoll;
  series: { key: string; title: string }[];
}) {
  const editOptions = !poll || optionsEditable(poll.status);
  const scopeKnown = !poll?.scope_key || series.some((s) => s.key === poll.scope_key);
  return (
    <>
      <div>
        <label className={label}>{t("questionLabel")}</label>
        <input name="question" required minLength={3} maxLength={200} defaultValue={poll?.question} className={input} />
      </div>
      <div>
        <label className={label}>{t("descriptionLabel")}</label>
        <textarea name="description" rows={2} maxLength={2000} defaultValue={poll?.description ?? ""} className={input} />
      </div>
      <div>
        <label className={label}>{t("optionsLabel")}</label>
        {editOptions ? (
          <>
            <textarea
              name="options"
              rows={4}
              required
              defaultValue={poll ? optionsToText(poll.tally.options) : ""}
              placeholder={t("optionsPlaceholder")}
              className={`${input} font-mono`}
            />
            <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("optionsHint")}</p>
          </>
        ) : (
          <>
            <ul className="space-y-1 text-sm">
              {poll!.tally.options.map((o) => (
                <li key={o.id}>
                  <span className="font-medium">{o.label}</span>
                  {o.description && <span className="text-[var(--usha-muted)]"> – {o.description}</span>}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("optionsLocked")}</p>
          </>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>{t("slugLabel")}</label>
          <input name="slug" maxLength={60} defaultValue={poll?.slug} placeholder={t("slugPlaceholder")} className={input} />
          <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("slugHint")}</p>
        </div>
        <div>
          <label className={label}>{t("closesAtLabel")}</label>
          <input
            type="datetime-local"
            name="closes_at"
            defaultValue={utcToStockholmLocal(poll?.closes_at)}
            className={input}
          />
        </div>
      </div>
      <div>
        <label className={label}>{t("scopeLabel")}</label>
        <select name="scope_key" defaultValue={poll?.scope_key ?? ""} className={input}>
          <option value="">{t("scopeNone")}</option>
          {!scopeKnown && <option value={poll!.scope_key!}>{poll!.scope_key}</option>}
          {series.map((s) => (
            <option key={s.key} value={s.key}>
              {s.title}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("scopeHint")}</p>
      </div>
    </>
  );
}

export default async function AdminPollsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { saved, error } = await searchParams;
  const access = await requireAdmin("full");
  const t = await getTranslations("adminPolls");
  const [polls, series] = await Promise.all([loadAllPolls(), loadSeriesChoices()]);
  const knownErrors = ["question", "slug", "slugTaken", "options", "transition", "notFound", "save"];
  const knownSaved = ["created", "updated", "open", "closed", "note"];

  return (
    <>
      <AdminNav paths={adminDestinationsFor(access).map((d) => d.path)} />

      <div className="mb-8">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-[var(--usha-muted)]">{t("intro")}</p>
      </div>

      {error && knownErrors.includes(error) && (
        <p className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {t(`error_${error}`)}
        </p>
      )}
      {saved && knownSaved.includes(saved) && (
        <p className="mb-6 rounded-xl border border-green-500/20 bg-green-500/10 px-4 py-3 text-sm text-green-400">
          {t(`saved_${saved}`)}
        </p>
      )}

      <details className="mb-8 rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5" open={polls.length === 0}>
        <summary className="cursor-pointer font-semibold">{t("newHeading")}</summary>
        <form action={createPoll} className="mt-4 max-w-xl space-y-4">
          <PollFields t={t} series={series} />
          <p className="text-xs text-[var(--usha-muted)]">{t("createHint")}</p>
          <button className={primary}>{t("create")}</button>
        </form>
      </details>

      {polls.length === 0 ? (
        <p className="text-sm text-[var(--usha-muted)]">{t("empty")}</p>
      ) : (
        <div className="space-y-4">
          {polls.map((p) => (
            <div
              key={p.id}
              id={`poll-${p.id}`}
              className="scroll-mt-24 rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--usha-gold)]">
                    {t(`status_${p.effective}`)}
                    {p.effective !== p.status && <> · {t("closedByTime")}</>}
                  </p>
                  <p className="mt-1 font-semibold">{p.question}</p>
                  <Link href={pollPath(p.slug)} className="text-xs text-[var(--usha-muted)] underline underline-offset-2">
                    usha.se{pollPath(p.slug)}
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["open", "closed"] as PollStatus[])
                    .filter((to) => canTransition(p.status, to))
                    .map((to) => (
                      <form key={to} action={setPollStatus}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="to" value={to} />
                        <button className={to === "open" ? primary : secondary}>
                          {t(p.status === "closed" && to === "open" ? "reopen" : `to_${to}`)}
                        </button>
                      </form>
                    ))}
                </div>
              </div>

              <ul className="mt-4 space-y-1.5 text-sm">
                {p.tally.options.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">{o.label}</span>
                    <span className="shrink-0 tabular-nums text-[var(--usha-muted)]">
                      {t("optionResult", { votes: o.votes, percent: o.percent })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("totalVotes", { count: p.tally.total })}</p>

              <form action={saveResultNote} className="mt-5 space-y-2">
                <input type="hidden" name="id" value={p.id} />
                <label className={label}>{t("resultNoteLabel")}</label>
                <textarea
                  name="result_note"
                  rows={3}
                  maxLength={4000}
                  defaultValue={p.result_note ?? ""}
                  placeholder={t("resultNotePlaceholder")}
                  className={input}
                />
                <p className="text-xs text-[var(--usha-muted)]">{t("resultNoteHint")}</p>
                <button className={secondary}>{t("saveNote")}</button>
              </form>

              <details className="mt-5">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--usha-muted)]">{t("edit")}</summary>
                <form action={updatePoll} className="mt-4 max-w-xl space-y-4">
                  <input type="hidden" name="id" value={p.id} />
                  <PollFields t={t} poll={p} series={series} />
                  <button className={primary}>{t("save")}</button>
                </form>
              </details>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
