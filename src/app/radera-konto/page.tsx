import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { indexablePage } from "@/lib/seo/metadata";

// Publik sida som Google Play kräver: steg för att radera kontot, vad som
// raderas och vad som sparas. Länkas från Play Console (Datasäkerhet).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("deleteAccountPage");
  return {
    ...(await indexablePage("/radera-konto")),
    title: `${t("heading")} | Usha Platform`,
    description: t("intro"),
  };
}

const STEP_KEYS = ["step1", "step2", "step3", "step4", "step5", "step6"] as const;
const DELETED_KEYS = ["deleted1", "deleted2", "deleted3", "deleted4"] as const;
const KEPT_KEYS = ["kept4", "kept1", "kept2", "kept3"] as const;

export default async function DeleteAccountPage() {
  const t = await getTranslations("deleteAccountPage");
  const h2 = "mb-2 text-lg font-semibold text-[var(--usha-white)]";
  const link = "text-[var(--usha-gold)] hover:underline";

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-[var(--usha-muted)] transition-colors hover:text-[var(--usha-white)]"
      >
        <ArrowLeft size={14} />
        {t("back")}
      </Link>

      <h1 className="text-3xl font-bold">{t("heading")}</h1>
      <p className="mt-2 text-sm text-[var(--usha-muted)]">{t("lastUpdated")}</p>

      <div className="mt-8 space-y-8 text-sm leading-relaxed text-[var(--usha-muted)]">
        <section>
          <p>{t("intro")}</p>
        </section>

        <section>
          <h2 className={h2}>{t("stepsTitle")}</h2>
          <ol className="ml-5 list-decimal space-y-2">
            {STEP_KEYS.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ol>
          <p className="mt-3">
            {t("directLinkLead")}{" "}
            <Link href="/app/settings/account" className={link}>
              usha.se/app/settings/account
            </Link>
          </p>
        </section>

        <section>
          <h2 className={h2}>{t("emailTitle")}</h2>
          <p>
            {t("emailBody1")}{" "}
            <a href="mailto:privacy@usha.se" className={link}>
              privacy@usha.se
            </a>{" "}
            {t("emailBody2")}
          </p>
        </section>

        <section>
          <h2 className={h2}>{t("deletedTitle")}</h2>
          <ul className="ml-5 list-disc space-y-2">
            {DELETED_KEYS.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className={h2}>{t("keptTitle")}</h2>
          <ul className="ml-5 list-disc space-y-2">
            {KEPT_KEYS.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ul>
          <p className="mt-3">{t("irreversible")}</p>
        </section>

        <section>
          <h2 className={h2}>{t("partialTitle")}</h2>
          <p>
            {t("partialBody1")}{" "}
            <a href="mailto:privacy@usha.se" className={link}>
              privacy@usha.se
            </a>
            {t("partialBody2")}
          </p>
        </section>

        <section>
          <p>
            {t("moreLead")}{" "}
            <Link href="/privacy" className={link}>
              {t("moreLink")}
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
