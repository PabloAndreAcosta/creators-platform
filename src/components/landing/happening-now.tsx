import Image from "next/image";
import Link from "next/link";
import { Calendar } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { BROWSABLE_TYPES } from "@/lib/listings/browse";
import { todayStockholm } from "@/lib/listings/time-window";
import { H2 } from "./styles";
import { groupHappenings, type Happening, type HappeningRow } from "@/lib/landing/happening";

const DATE_LOCALES: Record<string, string> = { sv: "sv-SE", en: "en-GB", es: "es-ES" };

/** Serierna som går just nu, som exempel på vad plattformen används till. Tomt utbud: inget avsnitt. */
export async function HappeningNow({ title }: { title?: string } = {}) {
  const t = await getTranslations("homePage.happening");
  const locale = await getLocale();
  const today = todayStockholm();
  const supabase = await createClient();
  const { data } = await supabase
    .from("listings")
    .select(
      "id, slug, title, event_date, event_venue, event_city, event_location, image_url, series_id, series_slug, organizer_name",
    )
    .eq("is_active", true)
    .eq("is_public", true)
    .or(BROWSABLE_TYPES)
    .gte("event_date", today)
    .order("event_date", { ascending: true })
    .limit(200);

  const items = groupHappenings((data as HappeningRow[] | null) ?? [], today);
  if (items.length === 0) return null;

  const date = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(DATE_LOCALES[locale] ?? "en-GB", {
      day: "numeric",
      month: "long",
      timeZone: "Europe/Stockholm",
    });
  const when = (h: Happening) => {
    if (h.weekdays.length === 0) return date(h.firstDate);
    const days =
      h.weekdays.length > 2
        ? t("manyDays")
        : new Intl.ListFormat(locale, { type: "conjunction" }).format(
            h.weekdays.map((d, i) => {
              const name = t(`weekdays.${d}`);
              // Engelska veckodagar har alltid versal; på svenska och spanska bara först på raden.
              return i > 0 && locale !== "en" ? name.toLowerCase() : name;
            }),
          );
    return h.startsLater ? t("daysFrom", { days, date: date(h.firstDate) }) : days;
  };

  return (
    <section>
      <h2 className={H2}>{title ?? t("title")}</h2>
      <ul className="mt-3 lg:mt-8 lg:grid lg:grid-cols-2 lg:gap-6">
        {items.map((h) => (
          <li key={h.key} className="border-t border-[var(--usha-border)] lg:border-t-0">
            <Link
              href={h.href}
              className="flex items-center gap-3.5 py-3 lg:gap-6 lg:rounded-[18px] lg:bg-[var(--usha-card)] lg:p-4 lg:ring-1 lg:ring-[var(--usha-border)] lg:transition lg:hover:ring-[var(--usha-gold)]"
            >
              {h.image ? (
                <Image
                  src={h.image}
                  alt=""
                  width={320}
                  height={320}
                  sizes="(max-width: 1024px) 64px, 144px"
                  className="h-16 w-16 flex-none rounded-[10px] object-cover lg:h-36 lg:w-36 lg:rounded-xl"
                />
              ) : (
                <span className="flex h-16 w-16 flex-none items-center justify-center rounded-[10px] bg-[var(--usha-card-hover)] text-[var(--usha-muted)] lg:h-36 lg:w-36 lg:rounded-xl">
                  <Calendar size={24} aria-hidden="true" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold lg:text-xl">{h.name}</span>
                <span className="mt-0.5 block text-sm text-[var(--usha-muted)] lg:mt-1 lg:text-base">
                  {[when(h), h.place].filter(Boolean).join(" · ")}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
