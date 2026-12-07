import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { TERMS_S7_BUSINESS_EFFECTIVE_DATE } from "@/lib/legal/terms-effective";
import { indexablePage } from "@/lib/seo/metadata";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("terms");
  return {
    title: `${t("title")} – Usha Platform`,
    description: "Användarvillkor för Usha Platform (usha.se).",
    ...(await indexablePage("/terms", {
      og: {
        title: `${t("title")} – Usha Platform`,
        description: "Användarvillkor för Usha Platform (usha.se).",
        type: "website",
      },
    })),
  };
}

export default async function TermsPage() {
  const t = await getTranslations("terms");
  const locale = await getLocale();
  const disclaimer = locale !== "sv" ? t("disclaimer") : "";

  // Punkt 7 har ett ikraftträdandedatum för näringsidkare (P2B art. 3.2).
  const sections = Array.from({ length: 10 }, (_, i) => ({
    title: t(`s${i + 1}Title`),
    body:
      i === 6
        ? t("s7Body", { date: TERMS_S7_BUSINESS_EFFECTIVE_DATE })
        : t(`s${i + 1}Body`),
  }));

  return (
    <main className="min-h-screen bg-[var(--usha-black)] text-[var(--usha-white)]">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-1.5 text-sm text-[var(--usha-muted)] transition-colors hover:text-[var(--usha-white)]"
        >
          <ArrowLeft size={14} />
          {t("back")}
        </Link>

        <h1 className="mb-2 text-4xl font-bold">{t("title")}</h1>
        <p className="mb-4 text-sm text-[var(--usha-muted)]">{t("lastUpdated")}</p>

        {disclaimer && (
          <p className="mb-10 rounded-xl border border-[var(--usha-gold)]/30 bg-[var(--usha-gold)]/10 px-4 py-3 text-sm text-[var(--usha-gold)]">
            {disclaimer}
          </p>
        )}

        <div className="space-y-8 text-sm leading-relaxed text-[var(--usha-muted)]">
          {sections.map((s, i) => (
            <section key={s.title}>
              <h2 className="mb-3 text-lg font-semibold text-[var(--usha-white)]">{s.title}</h2>
              <p className="whitespace-pre-line">{s.body}</p>
              {/* Punkt 5 (avbokning) länkar till den praktiska förklaringen. */}
              {i === 4 && (
                <p className="mt-3">
                  {t("refundLinkPre")}
                  <Link href="/refund-policy" className="text-[var(--usha-gold)] hover:underline">
                    {t("refundLinkLabel")}
                  </Link>
                  .
                </p>
              )}
              {/* Konsumentverkets standardformulär (2 kap. 2 a § distansavtalslagen). */}
              {i === 4 && (
                <p className="mt-2">
                  <Link href="/angerblankett" className="text-[var(--usha-gold)] hover:underline">
                    {t("withdrawalFormLink")}
                  </Link>
                </p>
              )}
            </section>
          ))}

          <section>
            <h2 className="mb-3 text-lg font-semibold text-[var(--usha-white)]">{t("s11Title")}</h2>
            <p>
              {t("s11BodyPre")}
              <a href={`mailto:${t("s11Email")}`} className="text-[var(--usha-gold)] hover:underline">
                {t("s11Email")}
              </a>
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
