import type { Metadata } from "next";
import Image from "next/image";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, ChevronDown } from "lucide-react";
import { SiteNav } from "@/components/landing/site-nav";
import { SalesHero, NumberedRows } from "@/components/landing/sales-parts";
import { CARD, GOLD_TEXT, H2, PAGE, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { Footer } from "@/components/landing/footer";
import { RedirectIfAuthed } from "@/components/landing/redirect-if-authed";
import { indexablePage } from "@/lib/seo/metadata";
import { commissionTextParts } from "@/lib/stripe/payout-example";

/**
 * Sidan för lokaler. Den ska svara på det en lokal undrar innan den hör av
 * sig: hur det går till, vad lokalen själv bestämmer över, vad det kostar och
 * vem som gjort det förut.
 *
 * Bara det som finns byggt står här. Bokning av tider, övernattning och
 * agenturen hör inte till det en lokal får, och nämns därför inte.
 *
 * KOSTNADEN finns i en enda version: profilen är gratis, den som säljer
 * betalar 3,5 % + 3,50 kr per biljett. Lokalens del i övrigt står i avtalet
 * med varje lokal (beslut Pablo 2026-11-24) — ingen standardandel.
 *
 * UTBETALNINGEN: settlement-payouts körs en gång per dygn med
 * payout_delay_days = 1, och överföringarna är skarpa (rader med status paid
 * i event_settlement_payouts). Ändras det ska svar 4 bland frågorna ändras med.
 *
 * HITTA LOKALEN: Usha letar inte upp arrangörer åt en ny lokal. Lokalen går att
 * välja i arrangörens formulär (lib/venues/list.ts) och syns på /platser först
 * när den har en kommande kväll (lib/venues/directory.ts). Lova inte mer.
 *
 * ANDELEN: lokalen ser inte arrangörens avräkning i appen
 * (lib/listings/settlement-access.ts). Underlaget mejlas en gång i månaden
 * (cron/settlement-statements), kväll för kväll.
 */

const CONTACT_EMAIL = "support@usha.se";
const FAQ_COUNT = 6;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("forVenues");
  const title = t("meta.title");
  const description = t("meta.description");
  return {
    title,
    description,
    ...(await indexablePage("/for-platser", { og: { title, description, type: "website", siteName: "Usha Platform" } })),
  };
}

export default async function ForVenuesPage() {
  const t = await getTranslations("forVenues");
  const { rate, fixed } = commissionTextParts(await getLocale());
  const mailto = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t("hero.mailSubject"))}`;

  return (
    <main>
      <RedirectIfAuthed />
      <SiteNav />
      <div className={PAGE}>
        {/* I mobilen kommer exemplet efter stegen. På dator står det bredvid rubriken. */}
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-x-16 lg:gap-y-24">
          <SalesHero title={t("hero.title")} lead={t("hero.lead")}>
            {/* Samtalet först: villkoren bestäms i ett avtal med varje lokal (Pablo 2026-12-24). */}
            <a href={mailto} className={PRIMARY}>
              {t("hero.talk")}
            </a>
            <a href="/signup?role=venue" className={SECONDARY}>
              {t("hero.signup")}
            </a>
            {/* Adressen i klartext: knappen gör ingenting på en dator utan mejlprogram. */}
            <p className="mt-1 w-full text-[15px] text-[var(--usha-muted)]">
              {t("hero.mailLabel")}{" "}
              <a href={mailto} className="inline-flex min-h-[44px] items-center text-[var(--usha-white)] underline underline-offset-4">
                {CONTACT_EMAIL}
              </a>
            </p>
          </SalesHero>
          <div className="lg:order-3 lg:col-span-2">
            <NumberedRows
              title={t("steps.title")}
              items={(["ask", "answer", "split"] as const).map((k) => ({
                title: t(`steps.${k}Title`),
                body: t(`steps.${k}Body`),
              }))}
            />
          </div>
          <a href="/creators/bacchisyre" className={`${CARD} group block overflow-hidden transition hover:ring-[var(--usha-gold)] lg:order-2`}>
            <span className="relative block h-[190px] sm:h-[300px]">
              <Image
                src="/landing/bacchi-syre.jpg"
                alt=""
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 560px"
                className="object-cover object-[55%_50%]"
              />
            </span>
            <span className="block px-[18px] pb-[18px] pt-4 lg:p-6">
              <span className="block text-xl font-semibold lg:text-2xl">{t("example.title")}</span>
              <span className="mt-1 block text-[15px] text-[var(--usha-muted)] lg:text-base">{t("example.body")}</span>
              <span className={`mt-3 flex items-center gap-1.5 text-[15px] font-semibold lg:text-base ${GOLD_TEXT}`}>
                {t("example.cta")}
                <ArrowRight size={18} aria-hidden="true" className="transition group-hover:translate-x-1" />
              </span>
            </span>
          </a>
        </div>

        <section className={`${CARD} px-5 py-[22px] lg:flex lg:items-center lg:justify-between lg:gap-16 lg:p-12`}>
          <div className="lg:max-w-2xl">
            <h2 className="text-[22px] font-semibold leading-tight lg:text-4xl">{t("cost.title")}</h2>
            <p className="mt-3 text-base text-[var(--usha-muted)] lg:text-lg">{t("cost.body", { rate, fixed })}</p>
          </div>
          <a href="/guide#lokaler" className={`${SECONDARY} mt-[18px] lg:mt-0 lg:flex-none`}>
            {t("more")}
          </a>
        </section>

        {/* Frågorna finns inte i /guide. <details> ligger i HTML:en även hopfällt
            och kräver ingen JS, så sidans klientpaket växer inte. */}
        <section>
          <h2 className={H2}>{t("faq.title")}</h2>
          <div className="mt-3 border-b border-[var(--usha-border)] lg:mt-8">
            {Array.from({ length: FAQ_COUNT }, (_, i) => (
              <details key={i} className="group border-t border-[var(--usha-border)]">
                <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 py-3 text-base font-medium lg:text-lg [&::-webkit-details-marker]:hidden">
                  {t(`faq.q${i + 1}`)}
                  <ChevronDown size={18} aria-hidden="true" className="flex-none text-[var(--usha-muted)] transition group-open:rotate-180" />
                </summary>
                <p className="max-w-3xl pb-4 text-[15px] text-[var(--usha-muted)] lg:text-base">{t(`faq.a${i + 1}`)}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
      <Footer />
    </main>
  );
}
