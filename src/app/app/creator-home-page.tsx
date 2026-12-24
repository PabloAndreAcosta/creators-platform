import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { ChevronDown } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { CreatorHomeView } from "@/components/creator-home/creator-home";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import { CARD, GOLD_TEXT, SECONDARY } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import { loadCreatorHome } from "@/lib/creator-home/load";
import { buildOnboardingSteps, onboardingProgress, type OnboardingContext } from "@/lib/onboarding/checklist";
import { formatKrFromOre } from "@/lib/stripe/payout-example";
import { OnboardingChecklist } from "./creator-onboarding";
import { OwnListingRow } from "./own-listing-row";
import { ReachOut } from "./reach-out";

/** Fälten ur den egna profilraden som sidan läser (page.tsx hämtar hela raden). */
export interface CreatorProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  is_public: boolean;
  stripe_account_id: string | null;
  role?: string | null;
  slug?: string | null;
  bankid_verified_at?: string | null;
  is_company?: boolean | null;
  company_verified_at?: string | null;
  terms_url?: string | null;
  whitelabel_enabled?: boolean | null;
  stripe_card_payments_enabled?: boolean | null;
  stripe_charges_enabled?: boolean | null;
  is_usha_owned_seller?: boolean | null;
  share_token?: string | null;
}

export async function CreatorHomePage({ user, profile }: { user: User; profile: CreatorProfile }) {
  const t = await getTranslations("creatorHome");
  const locale = await getLocale();

  const data = await loadCreatorHome({
    userId: user.id,
    // Usha äger kontot: pengarna går inte via ett eget Stripe-konto.
    payoutsMissing: !profile.is_usha_owned_seller && !(profile.stripe_account_id && profile.stripe_charges_enabled),
  }).catch((e) => {
    console.error("Kreatörens startsida kunde inte hämtas:", e);
    return null;
  });

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-5">
        <RoleRefresh rendered="creator" />
        <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("errorTitle")}</h1>
        <p className="mt-3 text-base text-[var(--usha-muted)]">{t("errorBody")}</p>
        <Link href="/app/events" className={`${SECONDARY} mt-6`}>
          {t("allEvenings")}
        </Link>
      </div>
    );
  }

  const { home, month, ownCount } = data;
  const isNew = ownCount === 0 && home.total === 0;
  const onboarding: OnboardingContext = {
    role: "creator",
    isCompany: !!profile.is_company,
    bio: profile.bio,
    avatarUrl: profile.avatar_url,
    bankidVerifiedAt: profile.bankid_verified_at ?? null,
    companyVerifiedAt: profile.company_verified_at ?? null,
    termsUrl: profile.terms_url ?? null,
    servicesCount: ownCount,
    stripeAccountId: profile.stripe_account_id,
    stripeCardPaymentsEnabled: !!profile.stripe_card_payments_enabled,
    isPublic: profile.is_public,
  };
  const { done, total } = onboardingProgress(buildOnboardingSteps(onboarding));
  const monthName = month && eveningDates(locale).day(month.date, { month: "long" });

  const secondary = (
    <>
      {home.services.length > 0 && (
        <section>
          <div className="mb-1 flex items-center justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-[-0.01em]">{t("services")}</h2>
            <Link href="/dashboard/listings" className={`flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`}>
              {t("allServices")}
            </Link>
          </div>
          <div className="space-y-2">
            {home.services.map((l) => (
              <OwnListingRow key={l.id} listing={{ ...l, is_active: l.is_active === true }} />
            ))}
          </div>
        </section>
      )}

      {month && !isNew && (
        <section className={`${CARD} flex items-baseline justify-between gap-4 px-5 py-4`}>
          <h2 className="text-base text-[var(--usha-muted)]">{t("monthSold", { month: monthName ?? "" })}</h2>
          <p className="text-xl font-bold">{formatKrFromOre(month.ore, locale)}</p>
        </section>
      )}

      {/* Den nya ser stegen direkt. Den som redan har kvällar kan fälla ut dem:
          en medarrangör behöver varken egen tjänst eller Stripe. */}
      {done < total &&
        (isNew ? (
          <OnboardingChecklist {...onboarding} />
        ) : (
          <details className="group">
            <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 border-y border-[var(--usha-border)] text-base font-medium group-open:border-b-0 [&::-webkit-details-marker]:hidden">
              {t("setup", { done, total })}
              <ChevronDown size={18} aria-hidden="true" className="flex-none text-[var(--usha-muted)] transition group-open:rotate-180" />
            </summary>
            <OnboardingChecklist {...onboarding} />
          </details>
        ))}

      {!isNew && (
        <ReachOut
          profileId={profile.id}
          slug={profile.slug ?? null}
          isPublic={!!profile.is_public}
          whitelabelEnabled={!!profile.whitelabel_enabled}
          shareToken={profile.share_token ?? null}
        />
      )}
    </>
  );

  return (
    <>
      <RoleRefresh rendered="creator" />
      <CreatorHomeView
        home={home}
        firstName={profile.full_name?.trim().split(/\s+/)[0] || null}
        isNew={isNew}
        siteUrl={process.env.NEXT_PUBLIC_APP_URL ?? "https://usha.se"}
        secondary={secondary}
      />
    </>
  );
}
