import { getLocale, getTranslations } from "next-intl/server";
import { CARD } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import type { EveningMonth } from "@/lib/app-start/evenings";
import { EveningListItem } from "./evening-list-item";

/** Alla kvällar månad för månad. `owned`: kvällar gästen har biljett till. */
export async function EveningMonths({ months, owned }: { months: EveningMonth[]; owned?: ReadonlySet<string> }) {
  const t = await getTranslations("appStart");
  const { month } = eveningDates(await getLocale());

  if (months.length === 0) {
    return (
      <section className={`${CARD} px-5 py-[22px]`}>
        <h2 className="text-[22px] font-semibold leading-tight">{t("emptyTitle")}</h2>
        <p className="mt-3 text-base text-[var(--usha-muted)]">{t("emptyBody")}</p>
      </section>
    );
  }
  return months.map((m) => (
    <section key={m.month}>
      <h2 className="mb-3 text-xl font-semibold tracking-[-0.01em]">{month(m.month)}</h2>
      <ul className="border-b border-[var(--usha-border)]">
        {m.evenings.map((e) => (
          <EveningListItem key={e.id} evening={e} owned={owned?.has(e.id)} />
        ))}
      </ul>
    </section>
  ));
}
