import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { getTranslations } from "next-intl/server";
import { CreatorHomeView } from "@/components/creator-home/creator-home";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import { SECONDARY } from "@/components/landing/styles";
import { loadCreatorHome } from "@/lib/creator-home/load";
import { payoutsMissing, sellerOnboarding, SellerHomeExtras, type SellerProfile } from "./seller-home-extras";

export async function CreatorHomePage({ user, profile }: { user: User; profile: SellerProfile }) {
  const t = await getTranslations("creatorHome");

  const data = await loadCreatorHome({
    userId: user.id,
    payoutsMissing: payoutsMissing(profile),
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
  const onboarding = sellerOnboarding(profile, { role: "creator", servicesCount: ownCount });
  return (
    <>
      <RoleRefresh rendered="creator" />
      <CreatorHomeView
        home={home}
        firstName={profile.full_name?.trim().split(/\s+/)[0] || null}
        isNew={isNew}
        siteUrl={process.env.NEXT_PUBLIC_APP_URL ?? "https://usha.se"}
        secondary={
          <SellerHomeExtras profile={profile} onboarding={onboarding} services={home.services} month={month} isNew={isNew} />
        }
      />
    </>
  );
}
