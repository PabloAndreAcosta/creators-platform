import type { Metadata } from "next";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { safeJsonLd } from "@/lib/json-ld";
import { getSocialLinks } from "@/lib/follows/social-links";
import { LandingInstall } from "@/components/landing-install";
import { InstallPrompt } from "@/components/install-prompt";
import { SiteNav } from "@/components/landing/site-nav";
import { HappeningNow } from "@/components/landing/happening-now";
import { Footer } from "@/components/landing/footer";
import { RedirectIfAuthed } from "@/components/landing/redirect-if-authed";
import { homeHeadLinksForRequest, homeOpenGraph } from "@/lib/seo/metadata";
import { commissionTextParts } from "@/lib/stripe/payout-example";

// Startsidan värvar: kreatörer, lokaler och publik till plattformen (beslut
// 2026-12-24). Den som bara vill till en kväll kommer in på kvällens egen sida.
// Title/description follow the visitor's
// resolved locale — an English body must not ship a Swedish <title>.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing.meta");
  const title = t("title");
  const description = t("description");
  const ogDescription = t("ogDescription");

  return {
    title,
    description,
    // Ingen `alternates` här: Nexts resolver stryker ?lang på rotsökvägen.
    // Canonical, hreflang och og:url renderas i Home() via
    // homeHeadLinksForRequest; openGraph här bär inget `url` (en enda og:url).
    openGraph: await homeOpenGraph({ title, description: ogDescription }),
    twitter: {
      card: "summary_large_image",
      title,
      description: ogDescription,
    },
  };
}

// Organization structured data (company Usha AB, product Usha Platform).
// Organisationen och sajten i ett graf-objekt. WebSite med SearchAction är det
// som kan ge en sökruta direkt i Googles resultat; utan den kan en sökande bara
// klicka in på startsidan och leta vidare själv.
function organizationJsonLd(sameAs: string[]) {
  return {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://usha.se/#organization",
      name: "Usha Platform",
      legalName: "Usha AB",
      url: "https://usha.se",
      logo: "https://usha.se/icon-192.png",
      description:
        "Kuraterad, BankID-verifierad marknadsplats som förenar kreatörer, platser och publik.",
      // Organisationsnumret är offentligt hos Bolagsverket och gör entiteten
      // entydig: en modell eller sökmotor kan knyta "Usha" till rätt bolag i
      // stället för att gissa bland likalydande namn.
      identifier: {
        "@type": "PropertyValue",
        // INTE schema.org/leiCode — en LEI är ett annat, 20 tecken långt
        // system. Svenskt organisationsnummer har ingen egen schema.org-term,
        // så propertyID är en ren etikett.
        propertyID: "SE-organisationsnummer",
        name: "Organisationsnummer",
        value: "559401-8326",
      },
      vatID: "SE559401832601",
      areaServed: { "@type": "Country", name: "SE" },
      // Läses ur app_config.social_links, samma källa som "Följ oss"-raden.
      // Hårdkodat här stod bara Facebook, så den dagen Instagram tändes i
      // databasen syntes den i sidfoten men inte för en sökmotor.
      sameAs,
    },
    {
      "@type": "WebSite",
      "@id": "https://usha.se/#website",
      url: "https://usha.se",
      name: "Usha Platform",
      publisher: { "@id": "https://usha.se/#organization" },
      inLanguage: ["sv", "en", "es"],
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: "https://usha.se/upplevelser?location={search_term_string}",
        },
        "query-input": "required name=search_term_string",
      },
    },
  ],
  };
}

const PRIMARY =
  "flex min-h-[50px] items-center justify-center rounded-xl bg-[var(--usha-gold)] px-6 text-center text-base font-semibold text-[#17120a] transition hover:opacity-90";
const SECONDARY =
  "flex min-h-[50px] items-center justify-center rounded-xl border border-[color:color-mix(in_srgb,var(--usha-white)_35%,transparent)] px-6 text-center text-base font-semibold text-[var(--usha-white)] transition hover:border-[var(--usha-gold)]";
// Guldet är för ljust som text på vit botten (ca 2,9:1). Inblandad
// förgrundsfärg gör det mörkare i ljust läge och ljusare i mörkt.
const GOLD_TEXT = "text-[color:color-mix(in_srgb,var(--usha-gold)_70%,var(--usha-white))]";

/* ─────────────── HERO: vad det är, tre vägar in, en bild ─────────────── */
/**
 * I mobilen kommer vägarna före bilden: den som är här för att arrangera ska
 * hitta sin dörr utan att skrolla. På dator står bilden bredvid rubriken och
 * vägarna ligger på en rad under.
 */
function Hero() {
  const t = useTranslations("homePage");
  const paths = [
    { href: "/for-kreatorer", title: t("paths.creatorTitle"), body: t("paths.creatorBody") },
    { href: "/for-platser", title: t("paths.venueTitle"), body: t("paths.venueBody") },
    // Publikens sida, inte listan med kvällar: dit går redan "Se kvällarna".
    { href: "/for-publik", title: t("paths.audienceTitle"), body: t("paths.audienceBody") },
  ];

  return (
    <section className="grid gap-8 lg:grid-cols-2 lg:items-center lg:gap-x-16 lg:gap-y-14">
      <div>
        <h1 className="text-balance text-[38px] font-bold leading-[1.05] tracking-[-0.025em] sm:text-5xl lg:text-6xl xl:text-7xl">
          {t("hero.title")}
        </h1>
        <p className="mt-3 text-pretty text-[17px] leading-normal text-[var(--usha-muted)] lg:mt-6 lg:max-w-lg lg:text-xl">
          {t("hero.lead")}
        </p>
        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row lg:mt-10">
          <a href="/signup" className={PRIMARY}>
            {t("signup")}
          </a>
          <a href="/upplevelser" className={SECONDARY}>
            {t("hero.evenings")}
          </a>
        </div>
      </div>

      <nav aria-label={t("paths.label")} className="lg:order-3 lg:col-span-2">
        <ul className="border-b border-[var(--usha-border)] lg:grid lg:grid-cols-3 lg:gap-6 lg:border-b-0">
          {paths.map((p) => (
            <li key={p.href} className="border-t border-[var(--usha-border)]">
              <a href={p.href} className="group flex items-center gap-3.5 py-[18px] lg:py-7">
                <span className="flex-1">
                  <span className="block text-xl font-semibold lg:text-2xl">{p.title}</span>
                  <span className="mt-0.5 block text-[15px] text-[var(--usha-muted)] lg:mt-1 lg:text-base">{p.body}</span>
                </span>
                <ArrowRight
                  size={22}
                  aria-hidden="true"
                  className={`flex-none transition group-hover:translate-x-1 ${GOLD_TEXT}`}
                />
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="relative h-[210px] overflow-hidden rounded-[18px] sm:h-[320px] lg:order-2 lg:h-[440px]">
        <Image
          src="/landing/bacchi-syre.jpg"
          alt={t("hero.imageAlt")}
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 560px"
          className="object-cover object-[55%_50%]"
        />
      </div>
    </section>
  );
}

/* ─────────────── SÅ BLIR EN KVÄLL TILL ─────────────── */
/**
 * Varje påstående ska stämma för den som skapar konto i dag. Swish nämns inte
 * här: det erbjuds bara på Ushas egna kvällar (lib/swish/availability.ts) och
 * aldrig för klippkort.
 */
function Steps() {
  const t = useTranslations("homePage.steps");
  const steps = ["venue", "tickets", "door", "split"] as const;

  return (
    <section>
      <h2 className="text-xl font-semibold tracking-[-0.01em] lg:text-3xl">{t("title")}</h2>
      <ol className="mt-5 lg:mt-10 lg:grid lg:grid-cols-4">
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          return (
            <li key={s} className="flex gap-4 lg:flex-col lg:gap-5">
              <div className="flex flex-none flex-col items-center lg:flex-row">
                <span
                  className={`flex h-9 w-9 flex-none items-center justify-center rounded-full border-2 border-[var(--usha-gold)] text-[17px] font-bold lg:h-12 lg:w-12 lg:text-xl ${GOLD_TEXT}`}
                >
                  {i + 1}
                </span>
                {!last && (
                  <span
                    aria-hidden="true"
                    className="w-0.5 flex-1 bg-[color-mix(in_srgb,var(--usha-gold)_45%,transparent)] lg:h-0.5 lg:w-auto"
                  />
                )}
              </div>
              <div className={`pt-1 lg:pb-0 lg:pr-8 lg:pt-0 ${last ? "" : "pb-6"}`}>
                <h3 className="text-[17px] font-semibold lg:text-xl">{t(`${s}Title`)}</h3>
                <p className="mt-0.5 text-[15px] text-[var(--usha-muted)] lg:mt-1.5 lg:text-base">{t(`${s}Body`)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ─────────────── PRISET, KONTOT OCH HEMSKÄRMEN ─────────────── */
function Price() {
  const t = useTranslations("homePage");
  // Satsen kommer ur koden som kassan räknar med, aldrig ur en översättning.
  const { rate, fixed } = commissionTextParts(useLocale());

  return (
    <section className="flex flex-col gap-[18px] rounded-[18px] bg-[var(--usha-card)] px-5 py-[22px] ring-1 ring-[var(--usha-border)] lg:flex-row lg:items-center lg:justify-between lg:gap-16 lg:p-12">
      <div className="lg:max-w-xl">
        <h2 className="text-[22px] font-semibold leading-tight lg:text-4xl">{t("price.title")}</h2>
        <p className="mt-3 text-base text-[var(--usha-muted)] lg:text-lg">{t("price.body", { rate, fixed })}</p>
      </div>
      <div className="flex flex-col gap-3 lg:w-80 lg:flex-none">
        <a href="/signup" className={PRIMARY}>
          {t("signup")}
        </a>
        <LandingInstall className={SECONDARY} />
      </div>
    </section>
  );
}

/* ─────────────── PAGE (Server Component) ─────────────── */
export default async function Home() {
  // Facebook-sidan låg hårdkodad här. Den ligger kvar som fallback eftersom
  // den är verifierad, men Instagram och TikTok hämtas nu ur databasen så de
  // syns för sökmotorer samma dag de tänds — utan deploy.
  const links = await getSocialLinks();
  const sameAs = [
    links.facebook ?? "https://www.facebook.com/438136616060981",
    links.instagram,
    links.tiktok,
  ].filter((u): u is string => !!u);
  const head = await homeHeadLinksForRequest();

  return (
    <main>
      {/* Canonical + hreflang + og:url. React 19 lyfter <link> och <meta> till <head>. */}
      {head.links.map((l) => (
        <link key={`${l.rel}-${l.hrefLang ?? ""}`} rel={l.rel} href={l.href} hrefLang={l.hrefLang} />
      ))}
      <meta property="og:url" content={head.ogUrl} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(organizationJsonLd(sameAs)) }}
      />
      {/* Non-blocking: logged-in users go to /app after render; anonymous
          visitors and crawlers always get the full landing HTML. */}
      <RedirectIfAuthed />
      <SiteNav />
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 pb-14 pt-[88px] sm:px-6 lg:gap-24 lg:pb-28 lg:pt-32">
        <Hero />
        <Steps />
        <HappeningNow />
        <Price />
      </div>
      <Footer />
      {/* Floating, opportunistic install nudge — only renders on installable
          browsers (Android/Chrome) when beforeinstallprompt fires, hidden in
          standalone mode, and dismissible. Complements the bottom-of-page CTA. */}
      <InstallPrompt />
    </main>
  );
}
