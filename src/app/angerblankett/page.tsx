import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { indexablePage } from "@/lib/seo/metadata";

/**
 * Standardformuläret för ånger (2 kap. 2 a § distansavtalslagen).
 *
 * Texten är mallen för ångerblankett i bilaga I B till direktiv 2011/83/EU,
 * ordagrant på respektive språk, med Ushas namn och adresser ifyllda där mallen
 * ber näringsidkaren skriva in dem. Länkas från villkoren punkt 5 och från
 * bekräftelsemejlet för Benify-kort.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("withdrawalForm");
  return {
    ...(await indexablePage("/angerblankett")),
    title: `${t("title")} | Usha Platform`,
    description: t("intro"),
  };
}

export default async function WithdrawalFormPage() {
  const t = await getTranslations("withdrawalForm");
  return (
    <main className="min-h-screen bg-[var(--usha-black)] text-[var(--usha-white)]">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <Link
          href="/terms"
          className="mb-8 inline-flex items-center gap-1.5 text-sm text-[var(--usha-muted)] transition-colors hover:text-[var(--usha-white)] print:hidden"
        >
          <ArrowLeft size={14} />
          {t("back")}
        </Link>
        <h1 className="mb-4 text-3xl font-bold">{t("title")}</h1>
        <p className="mb-8 text-sm leading-relaxed text-[var(--usha-muted)] print:hidden">{t("intro")}</p>

        <section className="rounded-2xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-6 text-sm leading-relaxed">
          <h2 className="mb-1 text-lg font-semibold">{t("heading")}</h2>
          <p className="mb-4 text-[var(--usha-muted)]">{t("note")}</p>
          <ul className="space-y-4">
            <li>— {t("to")}</li>
            {t("lines")
              .split("\n")
              .filter(Boolean)
              .map((line) => (
                <li key={line}>
                  — {line}
                  <span className="mt-2 block border-b border-dashed border-[var(--usha-border)] pb-4" aria-hidden />
                </li>
              ))}
          </ul>
          <p className="mt-6 text-xs text-[var(--usha-muted)]">{t("footnote")}</p>
        </section>
        <p className="mt-4 text-xs text-[var(--usha-muted)]">{t("source")}</p>
      </div>
    </main>
  );
}
