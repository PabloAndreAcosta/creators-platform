import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Check, Vote, Sparkles } from "lucide-react";
import { ShareEventButton } from "@/components/share-event-button";
import { votePoll } from "@/app/tyck-till/poll-actions";
import type { LoadedPoll } from "@/lib/polls/data";
import { pollPath, showResults } from "@/lib/polls/polls";

function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://usha.se";
}

/**
 * En omröstning som kort: frågan, en knapp per alternativ, och staplarna när
 * man röstat (eller när den är stängd). Serverkomponent med vanliga
 * formulär — rösten fungerar utan JavaScript, och inget namespace behöver
 * skickas till klienten.
 */
export async function PollCard({
  poll,
  viewerId,
  backPath,
  linkToPage = false,
}: {
  poll: LoadedPoll;
  viewerId: string | null;
  /** Sidan besökaren står på; dit kommer man tillbaka efter rösten. */
  backPath: string;
  /** På listor: frågan länkar till omröstningens egen sida. */
  linkToPage?: boolean;
}) {
  const t = await getTranslations("polls");
  const locale = await getLocale();
  const path = pollPath(poll.slug);
  const hasVoted = poll.myOptionId !== null;
  const isOpen = poll.effective === "open";
  const results = showResults(poll.effective, hasVoted);
  const anchor = `poll-${poll.slug}`;
  const closesLabel =
    isOpen && poll.closes_at
      ? new Intl.DateTimeFormat(locale, {
          timeZone: "Europe/Stockholm",
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(poll.closes_at))
      : null;

  return (
    <section
      id={anchor}
      className="scroll-mt-24 rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-5"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--usha-gold)]">
          <Vote size={15} />
          {t("badge")}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 font-medium ${
            poll.effective === "open"
              ? "bg-[var(--usha-gold)]/15 text-[var(--usha-gold)]"
              : "bg-[var(--usha-border)] text-[var(--usha-muted)]"
          }`}
        >
          {t(`status_${poll.effective}`)}
        </span>
        {closesLabel && <span className="text-[var(--usha-muted)]">{t("closesAt", { when: closesLabel })}</span>}
      </div>

      <h2 className="mt-3 text-xl font-bold leading-snug">
        {linkToPage ? (
          <Link href={path} className="hover:underline hover:underline-offset-4">
            {poll.question}
          </Link>
        ) : (
          poll.question
        )}
      </h2>
      {poll.description && (
        <p className="mt-2 whitespace-pre-line text-sm text-[var(--usha-muted)]">{poll.description}</p>
      )}

      {poll.effective === "closed" && poll.result_note && (
        <div className="mt-4 rounded-xl border border-[var(--usha-gold)]/40 bg-[var(--usha-gold)]/10 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--usha-gold)]">
            <Sparkles size={16} />
            {t("resultNoteTitle")}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm">{poll.result_note}</p>
        </div>
      )}

      <ul className="mt-4 space-y-2.5">
        {poll.tally.options.map((o) => {
          const mine = poll.myOptionId === o.id;
          if (!results) {
            // Före rösten: hela raden är knappen. Stor träffyta för tummen.
            const body = (
              <>
                <span className="block font-semibold">{o.label}</span>
                {o.description && (
                  <span className="mt-0.5 block text-sm text-[var(--usha-muted)]">{o.description}</span>
                )}
              </>
            );
            return (
              <li key={o.id}>
                {viewerId && isOpen ? (
                  <form action={votePoll}>
                    <input type="hidden" name="pollId" value={poll.id} />
                    <input type="hidden" name="optionId" value={o.id} />
                    <input type="hidden" name="back" value={backPath} />
                    <button className="w-full rounded-xl border border-[var(--usha-border)] px-4 py-3 text-left transition hover:border-[var(--usha-gold)]/60 active:scale-[0.99]">
                      {body}
                    </button>
                  </form>
                ) : (
                  <div className="rounded-xl border border-[var(--usha-border)] px-4 py-3">{body}</div>
                )}
              </li>
            );
          }
          return (
            <li
              key={o.id}
              className={`rounded-xl border px-4 py-3 ${
                mine ? "border-[var(--usha-gold)]/60" : "border-[var(--usha-border)]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold">
                    {o.label}
                    {mine && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--usha-gold)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--usha-gold)]">
                        <Check size={12} />
                        {t("yourVote")}
                      </span>
                    )}
                  </p>
                  {o.description && <p className="mt-0.5 text-sm text-[var(--usha-muted)]">{o.description}</p>}
                </div>
                <p className="shrink-0 text-right tabular-nums">
                  <span className="block text-lg font-bold">{o.percent} %</span>
                  <span className="block text-xs text-[var(--usha-muted)]">{t("votes", { count: o.votes })}</span>
                </p>
              </div>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--usha-border)]"
                role="img"
                aria-label={t("barLabel", { label: o.label, percent: o.percent })}
              >
                <div
                  className={`h-full rounded-full ${
                    o.leading
                      ? "bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)]"
                      : "bg-[var(--usha-muted)]/60"
                  }`}
                  style={{ width: `${o.percent}%` }}
                />
              </div>
              {isOpen && viewerId && !mine && (
                <form action={votePoll} className="mt-2">
                  <input type="hidden" name="pollId" value={poll.id} />
                  <input type="hidden" name="optionId" value={o.id} />
                  <input type="hidden" name="back" value={backPath} />
                  <button className="text-xs font-semibold text-[var(--usha-gold)] underline underline-offset-2">
                    {t("switchVote")}
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-[var(--usha-muted)]">
          {results
            ? t("totalVotes", { count: poll.tally.total })
            : isOpen
              ? t("resultsAfterVote")
              : null}
          {results && isOpen && hasVoted && <> · {t("canChange")}</>}
        </p>
        {!viewerId && isOpen && (
          <Link
            href={`/login?next=${encodeURIComponent(`${backPath}#${anchor}`)}`}
            className="w-full rounded-xl bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] px-4 py-3 text-center text-sm font-bold text-black sm:w-auto"
          >
            {t("loginToVote")}
          </Link>
        )}
      </div>

      {poll.effective !== "draft" && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ShareEventButton
            url={`${appUrl()}${path}`}
            title={poll.question}
            text={t("shareText")}
            label={t("share")}
            copiedLabel={t("copied")}
          />
          {linkToPage && (
            <Link href={path} className="text-sm font-semibold text-[var(--usha-gold)]">
              {t("openPoll")}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
