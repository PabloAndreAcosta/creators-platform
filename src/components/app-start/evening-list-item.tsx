import Link from "next/link";
import { Check } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { GOLD_TEXT } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import type { StartEvening } from "@/lib/app-start/evenings";

/** En kväll som rad: dag, namn, tid och plats, pris. `owned`: gästen har redan biljett. */
export async function EveningListItem({ evening: e, owned = false }: { evening: StartEvening; owned?: boolean }) {
  const t = await getTranslations("appStart");
  const { day, clock } = eveningDates(await getLocale());

  const label =
    e.status === "cancelled"
      ? t("cancelled")
      : e.status === "sold_out"
        ? t("soldOut")
        : e.price <= 0
          ? t("priceFree")
          : t(e.fromPrice ? "priceFrom" : "price", { price: e.price });

  return (
    <li className="border-t border-[var(--usha-border)]">
      <Link href={e.href} className="flex items-center gap-3.5 py-3">
        <span className="w-12 flex-none text-center">
          <span className="block text-[22px] font-bold leading-none">{day(e.date, { day: "numeric" })}</span>
          <span className="mt-1 block text-[13px] text-[var(--usha-muted)]">
            {day(e.date, { month: "short" }).replace(".", "")}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold leading-snug">{e.name}</span>
          <span className="mt-0.5 block text-sm text-[var(--usha-muted)]">
            {[e.time && clock(e.time), e.place].filter(Boolean).join(" · ")}
          </span>
        </span>
        {owned ? (
          <span className={`flex items-center gap-1 whitespace-nowrap text-right text-sm font-semibold ${GOLD_TEXT}`}>
            <Check size={16} aria-hidden="true" />
            {t("owned")}
          </span>
        ) : (
          <span className="whitespace-nowrap text-right text-[15px] font-semibold">{label}</span>
        )}
      </Link>
    </li>
  );
}
