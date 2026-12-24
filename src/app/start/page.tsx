import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { AppStartShell } from "@/components/app-start/shell";
import { EveningHeroCard } from "@/components/app-start/evening-hero-card";
import { EveningListItem } from "@/components/app-start/evening-list-item";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { authUrlWithNext } from "@/lib/auth/next-path";
import { ALL_EVENINGS_PATH } from "@/lib/cache/native-start";
import { loadEvenings } from "@/lib/app-start/load";
import { pickStartEvenings } from "@/lib/app-start/evenings";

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
  const { hero, rows, total } = pickStartEvenings(await loadEvenings(), new Date());

  return (
    <AppStartShell>
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("heading")}</h1>

      {hero ? (
        <section>
          <EveningHeroCard evening={hero} />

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
