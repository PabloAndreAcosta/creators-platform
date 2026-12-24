import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { AppStartShell } from "@/components/app-start/shell";
import { EveningListItem } from "@/components/app-start/evening-list-item";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { authUrlWithNext } from "@/lib/auth/next-path";
import { ALL_EVENINGS_PATH } from "@/lib/cache/native-start";
import { eveningDates } from "@/lib/app-start/dates";
import { loadEvenings } from "@/lib/app-start/load";
import { pickStartEvenings, type StartEvening } from "@/lib/app-start/evenings";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appStart");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * Butiksappens startskärm för den som inte är inloggad.
 *
 * Skalet öppnar usha.se och skickas hit av middleware (lib/cache/native-start.ts).
 * Här finns kvällarna och inloggningen, ingen marknadsföring och ingen
 * installationsruta: den som är här har redan appen.
 */
export default async function AppStartPage() {
  if (await getCurrentUser()) redirect("/app");

  const t = await getTranslations("appStart");
  const locale = await getLocale();
  const { hero, rows, total } = pickStartEvenings(await loadEvenings(), new Date());
  const { clock, day } = eveningDates(locale);

  const heroWhen = (e: StartEvening) => {
    const raw = day(e.date, { weekday: "long", day: "numeric", month: "long" });
    const date = raw.charAt(0).toUpperCase() + raw.slice(1);
    return e.time ? t("when", { date, time: clock(e.time) }) : date;
  };
  const heroCta = (e: StartEvening) => {
    if (e.status === "buyable") return t(e.fromPrice ? "buyFrom" : "buy", { price: e.price });
    if (e.status === "free") return t("free");
    return t("view");
  };

  return (
    <AppStartShell>
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("heading")}</h1>

      {hero ? (
        <section>
          <Link href={hero.href} className={`${CARD} block overflow-hidden`}>
            {hero.image && (
              <div className="relative h-[190px] w-full sm:h-[300px]">
                <Image src={hero.image} alt="" fill priority sizes="(max-width: 672px) 100vw, 632px" className="object-cover" />
              </div>
            )}
            <div className="flex flex-col gap-3.5 px-[18px] pb-[18px] pt-4">
              <div>
                <p className={`text-[15px] font-semibold ${GOLD_TEXT}`}>{heroWhen(hero)}</p>
                <h2 className="mt-1 text-[21px] font-semibold leading-snug">{hero.name}</h2>
                {(hero.detail || hero.place) && (
                  <p className="mt-0.5 text-[15px] text-[var(--usha-muted)]">
                    {[hero.detail, hero.place].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <span className={PRIMARY}>{heroCta(hero)}</span>
            </div>
          </Link>

          {rows.length > 0 && (
            <ul className="mt-3">
              {rows.map((e) => (
                <EveningListItem key={e.id} evening={e} />
              ))}
            </ul>
          )}

          {total > rows.length + 1 && (
            <Link
              href={ALL_EVENINGS_PATH}
              className={`flex min-h-[50px] items-center justify-between border-t border-[var(--usha-border)] text-base font-semibold ${GOLD_TEXT}`}
            >
              {t("more", { count: total })}
              <ArrowRight size={20} aria-hidden="true" />
            </Link>
          )}
        </section>
      ) : (
        <section className={`${CARD} flex flex-col gap-3 px-5 py-[22px]`}>
          <h2 className="text-[22px] font-semibold leading-tight">{t("emptyTitle")}</h2>
          <p className="mb-1.5 text-base text-[var(--usha-muted)]">{t("emptyBody")}</p>
          <Link href="/upplevelser" className={SECONDARY}>
            {t("emptyCta")}
          </Link>
        </section>
      )}

      <section className={`${CARD} flex flex-col gap-3 px-5 py-[22px]`}>
        <h2 className="text-[22px] font-semibold leading-tight">{t("haveTitle")}</h2>
        <p className="mb-1.5 text-base text-[var(--usha-muted)]">{t("haveBody")}</p>
        <Link href={authUrlWithNext("/login", "/app/tickets")} className={PRIMARY}>
          {t("login")}
        </Link>
        <Link href="/signup" className={SECONDARY}>
          {t("signup")}
        </Link>
      </section>
    </AppStartShell>
  );
}
