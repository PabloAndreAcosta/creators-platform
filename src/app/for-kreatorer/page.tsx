import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { SiteNav } from "@/components/landing/site-nav";
import { SalesHero, NumberedRows } from "@/components/landing/sales-parts";
import { HappeningNow } from "@/components/landing/happening-now";
import { CARD, PAGE, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { Footer } from "@/components/landing/footer";
import { RedirectIfAuthed } from "@/components/landing/redirect-if-authed";
import { indexablePage } from "@/lib/seo/metadata";
import { platformCommissionOre } from "@/lib/stripe/commission";
import { commissionTextParts, formatKrFromOre } from "@/lib/stripe/payout-example";

/**
 * Säljsidan för den som arrangerar: vad som ingår, vad det kostar, vem som
 * redan säljer. Resten står på /salj-biljetter, som "Läs mer" leder till.
 *
 * Bara det som gäller den som skapar konto i dag står här. Swish nämns inte:
 * det erbjuds bara på Ushas egna kvällar (lib/swish/availability.ts).
 */

/** Räkneexemplet: en biljett för 130 kr, som kvällarna på sajten. */
const EXAMPLE_ORE = 13_000;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("forCreators");
  const title = t("meta.title");
  const description = t("meta.description");
  return {
    title,
    description,
    ...(await indexablePage("/for-kreatorer", { og: { title, description, type: "website", siteName: "Usha Platform" } })),
  };
}

export default async function ForCreatorsPage() {
  const t = await getTranslations("forCreators");
  const locale = await getLocale();
  const { rate, fixed } = commissionTextParts(locale);

  return (
    <main>
      <RedirectIfAuthed />
      <SiteNav />
      <div className={PAGE}>
        {/* I mobilen kommer priset efter "Det här ingår". På dator står det bredvid rubriken. */}
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-x-16 lg:gap-y-24">
          <SalesHero title={t("hero.title")} lead={t("hero.lead")}>
            <a href="/signup?role=creator" className={PRIMARY}>
              {t("hero.cta")}
            </a>
          </SalesHero>
          <div className="lg:order-3 lg:col-span-2">
            <NumberedRows
              title={t("included.title")}
              items={(["tickets", "door", "split"] as const).map((k) => ({
                title: t(`included.${k}Title`),
                body: t(`included.${k}Body`),
              }))}
            />
          </div>
          <section className={`${CARD} px-5 py-[22px] lg:order-2 lg:p-10`}>
            <h2 className="text-base font-medium text-[var(--usha-muted)] lg:text-lg">{t("price.title")}</h2>
            <p className="mt-1 text-[34px] font-bold leading-tight tracking-[-0.02em] lg:mt-2 lg:text-5xl">
              {rate} + {fixed}
            </p>
            <p className="mt-2 text-base text-[var(--usha-muted)] lg:mt-4 lg:text-lg">
              {t("price.body", {
                price: formatKrFromOre(EXAMPLE_ORE, locale),
                fee: formatKrFromOre(platformCommissionOre(EXAMPLE_ORE), locale),
              })}
            </p>
          </section>
        </div>
        <HappeningNow title={t("selling")} />
        {/* /salj-biljetter och inte /guide: den visar allt som ingår och har en
            räknare. Guiden förklarar hur man gör när kontot redan finns. */}
        <a href="/salj-biljetter" className={`${SECONDARY} lg:self-start`}>
          {t("more")}
        </a>
      </div>
      <Footer />
    </main>
  );
}
