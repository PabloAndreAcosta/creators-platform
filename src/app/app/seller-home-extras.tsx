import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { CARD, GOLD_TEXT } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import type { HomeListing } from "@/lib/creator-home/home";
import { buildOnboardingSteps, onboardingProgress, type OnboardingContext } from "@/lib/onboarding/checklist";
import { formatKrFromOre } from "@/lib/stripe/payout-example";
import { OnboardingChecklist } from "./creator-onboarding";
import { OwnListingRow } from "./own-listing-row";
import { ReachOut } from "./reach-out";

/** Fälten ur den egna profilraden som kreatörens och lokalens startsidor läser (page.tsx hämtar hela raden). */
export interface SellerProfile {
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

/** Usha äger kontot: då går pengarna inte via ett eget Stripe-konto. */
export const payoutsMissing = (p: SellerProfile) =>
  !p.is_usha_owned_seller && !(p.stripe_account_id && p.stripe_charges_enabled);

export function sellerOnboarding(
  profile: SellerProfile,
  extra: Pick<OnboardingContext, "role" | "servicesCount" | "hostedEventsCount">,
): OnboardingContext {
  return {
    ...extra,
    isCompany: !!profile.is_company,
    bio: profile.bio,
    avatarUrl: profile.avatar_url,
    bankidVerifiedAt: profile.bankid_verified_at ?? null,
    companyVerifiedAt: profile.company_verified_at ?? null,
    termsUrl: profile.terms_url ?? null,
    stripeAccountId: profile.stripe_account_id,
    stripeCardPaymentsEnabled: !!profile.stripe_card_payments_enabled,
    isPublic: profile.is_public,
  };
}

/** Nederdelen på kreatörens och lokalens startsidor: tjänster, månaden, kom igång och nå ut. */
export async function SellerHomeExtras({
  profile,
  onboarding,
  services,
  month,
  isNew,
}: {
  profile: SellerProfile;
  onboarding: OnboardingContext;
  services: HomeListing[];
  month: { ore: number; date: string } | null;
  isNew: boolean;
}) {
  const t = await getTranslations("creatorHome");
  const locale = await getLocale();
  const venue = onboarding.role === "venue";
  const { done, total } = onboardingProgress(buildOnboardingSteps(onboarding));
  const monthName = month && eveningDates(locale).day(month.date, { month: "long" });

  return (
    <>
      {services.length > 0 && (
        <section>
          <div className="mb-1 flex items-center justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-[-0.01em]">{t(venue ? "servicesVenue" : "services")}</h2>
            <Link href="/dashboard/listings" className={`flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`}>
              {t("allServices")}
            </Link>
          </div>
          <div className="space-y-2">
            {services.map((l) => (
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
          <OnboardingChecklist {...onboarding} roomy />
        ) : (
          <details className="group">
            <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 border-y border-[var(--usha-border)] text-base font-medium group-open:border-b-0 [&::-webkit-details-marker]:hidden">
              {t("setup", { done, total })}
              <ChevronDown size={18} aria-hidden="true" className="flex-none text-[var(--usha-muted)] transition group-open:rotate-180" />
            </summary>
            <OnboardingChecklist {...onboarding} roomy />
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
}
