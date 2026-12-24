import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, Calendar, Ticket, User } from "lucide-react";
import UschjaLogo from "@/components/UschjaLogo";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { authUrlWithNext } from "@/lib/auth/next-path";
import { BROWSABLE_TYPES } from "@/lib/listings/browse";
import { todayStockholm } from "@/lib/listings/time-window";
import { pickStartEvenings, type EveningRow, type StartEvening } from "@/lib/app-start/evenings";

export const dynamic = "force-dynamic";

const DATE_LOCALES: Record<string, string> = { sv: "sv-SE", en: "en-GB", es: "es-ES" };

const PRIMARY =
  "flex min-h-[50px] items-center justify-center rounded-xl bg-[var(--usha-gold)] px-[18px] text-center text-base font-semibold text-[#17120a]";
const SECONDARY =
  "flex min-h-[50px] items-center justify-center rounded-xl border border-[color:color-mix(in_srgb,var(--usha-white)_35%,transparent)] px-[18px] text-center text-base font-semibold text-[var(--usha-white)]";
// Guldet är för ljust som text på vit botten (ca 2,9:1). Inblandad
// förgrundsfärg gör det mörkare i ljust läge och ljusare i mörkt.
const GOLD_TEXT = "text-[color:color-mix(in_srgb,var(--usha-gold)_70%,var(--usha-white))]";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appStart");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

async function loadEvenings(): Promise<EveningRow[]> {
  const supabase = await createClient();
  // Samma urval som "Vad händer" på webben: publika kvällar från i dag och
  // framåt, inga klippkort och inga tjänster utan datum.
  const { data } = await supabase
    .from("listings")
    .select(
      "id, slug, title, price, event_date, event_time, event_end_time, event_venue, event_city, event_location, image_url, series_id, series_slug, capacity, tickets_sold, early_bird_start, early_bird_end, early_bird_price, public_sale_at, ticket_types(price)",
    )
    .eq("is_active", true)
    .eq("is_public", true)
    .or(BROWSABLE_TYPES)
    .gte("event_date", todayStockholm())
    .order("event_date", { ascending: true })
    .limit(200);
  return (data as EveningRow[] | null) ?? [];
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
  const dateLocale = DATE_LOCALES[locale] ?? "en-GB";
  const { hero, rows, total } = pickStartEvenings(await loadEvenings(), new Date());

  // Klockslaget skrivs med punkt på svenska, kolon på de andra språken.
  const clock = (time: string) => (locale === "sv" ? time.replace(":", ".") : time);
  const day = (date: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString(dateLocale, { timeZone: "Europe/Stockholm", ...opts });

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
  const rowLabel = (e: StartEvening) => {
    if (e.status === "cancelled") return t("cancelled");
    if (e.status === "sold_out") return t("soldOut");
    if (e.price <= 0) return t("priceFree");
    return t(e.fromPrice ? "priceFrom" : "price", { price: e.price });
  };

  const tabs = [
    { href: "/start", label: t("navEvenings"), icon: Calendar, active: true },
    { href: authUrlWithNext("/login", "/app/tickets"), label: t("navTickets"), icon: Ticket, active: false },
    { href: authUrlWithNext("/login", "/app/profile"), label: t("navProfile"), icon: User, active: false },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col pt-[env(safe-area-inset-top,0px)]">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <UschjaLogo size={36} />
          <span className="text-[17px] font-bold">Usha Platform</span>
        </div>
        <Link href="/login" className="flex min-h-[44px] items-center pl-4 text-[15px] font-medium">
          {t("login")}
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-7 px-5 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] pt-1">
        <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("heading")}</h1>

        {hero ? (
          <section>
            <Link href={hero.href} className="block overflow-hidden rounded-[18px] bg-[var(--usha-card)] ring-1 ring-[var(--usha-border)]">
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
                  <li key={e.id} className="border-t border-[var(--usha-border)]">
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
                      <span className="whitespace-nowrap text-right text-[15px] font-semibold">{rowLabel(e)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {total > rows.length + 1 && (
              <Link
                href="/upplevelser"
                className={`flex min-h-[50px] items-center justify-between border-t border-[var(--usha-border)] text-base font-semibold ${GOLD_TEXT}`}
              >
                {t("more", { count: total })}
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-3 rounded-[18px] bg-[var(--usha-card)] px-5 py-[22px] ring-1 ring-[var(--usha-border)]">
            <h2 className="text-[22px] font-semibold leading-tight">{t("emptyTitle")}</h2>
            <p className="mb-1.5 text-base text-[var(--usha-muted)]">{t("emptyBody")}</p>
            <Link href="/upplevelser" className={SECONDARY}>
              {t("emptyCta")}
            </Link>
          </section>
        )}

        <section className="flex flex-col gap-3 rounded-[18px] bg-[var(--usha-card)] px-5 py-[22px] ring-1 ring-[var(--usha-border)]">
          <h2 className="text-[22px] font-semibold leading-tight">{t("haveTitle")}</h2>
          <p className="mb-1.5 text-base text-[var(--usha-muted)]">{t("haveBody")}</p>
          <Link href={authUrlWithNext("/login", "/app/tickets")} className={PRIMARY}>
            {t("login")}
          </Link>
          <Link href="/signup" className={SECONDARY}>
            {t("signup")}
          </Link>
        </section>
      </main>

      <nav
        aria-label={t("navLabel")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--usha-border)] bg-[var(--usha-black)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="mx-auto flex max-w-2xl px-1.5 pt-1.5">
          {tabs.map(({ href, label, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 text-xs ${
                active ? `font-medium ${GOLD_TEXT}` : "text-[var(--usha-muted)]"
              }`}
            >
              <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
