import Image from "next/image";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CARD, GOLD_TEXT, PRIMARY } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import type { StartEvening } from "@/lib/app-start/evenings";

/** Den närmaste kvällen stort, med köpknapp: på appens startskärm och på publikens startsida. */
export async function EveningHeroCard({ evening: e }: { evening: StartEvening }) {
  const t = await getTranslations("appStart");
  const { full, clock } = eveningDates(await getLocale());
  const when = full(e.date);
  const cta =
    e.status === "buyable"
      ? t(e.fromPrice ? "buyFrom" : "buy", { price: e.price })
      : e.status === "free"
        ? t("free")
        : t("view");

  return (
    <Link href={e.href} className={`${CARD} block overflow-hidden`}>
      {e.image && (
        <div className="relative h-[190px] w-full sm:h-[300px]">
          <Image src={e.image} alt="" fill priority sizes="(max-width: 672px) 100vw, 632px" className="object-cover" />
        </div>
      )}
      <div className="flex flex-col gap-3.5 px-[18px] pb-[18px] pt-4">
        <div>
          <p className={`text-[15px] font-semibold ${GOLD_TEXT}`}>
            {e.time ? t("when", { date: when, time: clock(e.time) }) : when}
          </p>
          <h2 className="mt-1 text-[21px] font-semibold leading-snug">{e.name}</h2>
          {(e.detail || e.place) && (
            <p className="mt-0.5 text-[15px] text-[var(--usha-muted)]">{[e.detail, e.place].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <span className={PRIMARY}>{cta}</span>
      </div>
    </Link>
  );
}
