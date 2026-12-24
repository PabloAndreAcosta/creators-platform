import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft } from "lucide-react";
import { AppStartShell } from "@/components/app-start/shell";
import { EveningMonths } from "@/components/app-start/evening-months";
import { GOLD_TEXT } from "@/components/landing/styles";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { NATIVE_START_PATH } from "@/lib/cache/native-start";
import { loadEvenings } from "@/lib/app-start/load";
import { eveningsByMonth } from "@/lib/app-start/evenings";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appStart");
  return { title: t("allTitle"), robots: { index: false, follow: false } };
}

/**
 * Alla kommande kvällar i butiksappen, för den som inte är inloggad.
 *
 * Webbens lista (/upplevelser) har webbens meny och sidfot och cachas för alla
 * utloggade, så appen kan inte få en egen variant på den adressen. Därför en
 * egen sida, som startskärmen (lib/cache/native-start.ts).
 */
export default async function AllEveningsPage() {
  if (await getCurrentUser()) redirect("/app");

  const t = await getTranslations("appStart");
  const months = eveningsByMonth(await loadEvenings(), new Date());

  return (
    <AppStartShell>
      <div>
        {/* replace: annars leder telefonens tillbakaknapp från startskärmen hit igen. */}
        <Link
          href={NATIVE_START_PATH}
          replace
          className={`-ml-1.5 inline-flex min-h-[44px] items-center gap-0.5 pr-3 text-[15px] font-medium ${GOLD_TEXT}`}
        >
          <ChevronLeft size={20} aria-hidden="true" />
          {t("toStart")}
        </Link>
        <h1 className="mt-1 text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("allTitle")}</h1>
      </div>

      <EveningMonths months={months} />
    </AppStartShell>
  );
}
