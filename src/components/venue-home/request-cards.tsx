"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { respondToVenueRequest } from "@/app/app/venue-requests/actions";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";

/** Färdiga texter från servern, så att inget språk behöver laddas i klienten. */
export interface RequestCard {
  id: string;
  when: string | null;
  title: string;
  from: string | null;
  /** Flera kvällar i en serie: svaren ges en kväll i taget på förfrågningssidan. */
  series: { text: string; href: string } | null;
}

export interface RequestLabels {
  yes: string;
  no: string;
  saidYes: string;
  saidNo: string;
  change: string;
  failed: string;
  answerSeries: string;
}

/**
 * Ja eller nej direkt från startsidan. Svaret går genom förfrågningssidans egen
 * åtgärd: samma behörighetskontroll, notis och mejl till arrangören.
 *
 * Sidan hämtas om efter svaret och förfrågan försvinner då ur `cards`. Kortet
 * hålls kvar här, så att man ser vad man svarade och kan ändra sig.
 */
export function RequestCards({ cards, labels }: { cards: RequestCard[]; labels: RequestLabels }) {
  const [answered, setAnswered] = useState<{ card: RequestCard; yes: boolean }[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [, start] = useTransition();

  function respond(card: RequestCard, yes: boolean) {
    setSaving(card.id);
    setFailed(null);
    start(async () => {
      const res = await respondToVenueRequest(card.id, yes).catch(() => ({ error: "nät" }));
      if (res?.error) setFailed(card.id);
      else setAnswered((prev) => [...prev, { card, yes }]);
      setSaving(null);
    });
  }

  const done = new Set(answered.map((a) => a.card.id));
  const open = cards.filter((c) => !done.has(c.id));
  if (open.length === 0 && answered.length === 0) return null;

  return (
    <ul className="space-y-3">
      {answered.map(({ card, yes }) => (
        <li key={card.id} role="status" className={`${CARD} px-[18px] py-4 lg:px-7`}>
          <p className="text-base font-semibold">{yes ? labels.saidYes : labels.saidNo}</p>
          <p className="mt-0.5 text-[15px] text-[var(--usha-muted)]">{[card.title, card.when].filter(Boolean).join(" · ")}</p>
          <Link href={`/app/venue-requests#${card.id}`} className={`flex min-h-[44px] w-fit items-center text-[15px] font-medium ${GOLD_TEXT}`}>
            {labels.change}
          </Link>
        </li>
      ))}
      {open.map((card) => (
        <li key={card.id} className={`${CARD} px-[18px] py-5 lg:p-7`}>
          {card.when && <p className={`text-[15px] font-semibold ${GOLD_TEXT}`}>{card.when}</p>}
          <h2 className="mt-1 text-xl font-semibold leading-snug">{card.title}</h2>
          {card.from && <p className="mt-1 text-[15px] text-[var(--usha-muted)]">{card.from}</p>}
          {card.series ? (
            <>
              <p className="mt-3 text-base">{card.series.text}</p>
              <Link href={card.series.href} className={`${PRIMARY} mt-4`}>
                {labels.answerSeries}
              </Link>
            </>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => respond(card, true)}
                aria-label={`${labels.yes}: ${card.title}`}
                className={`${PRIMARY} disabled:opacity-50`}
              >
                {labels.yes}
              </button>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => respond(card, false)}
                aria-label={`${labels.no}: ${card.title}`}
                className={`${SECONDARY} disabled:opacity-50`}
              >
                {labels.no}
              </button>
            </div>
          )}
          {failed === card.id && (
            <p role="alert" className="mt-3 text-[15px] font-medium text-red-500">
              {labels.failed}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
