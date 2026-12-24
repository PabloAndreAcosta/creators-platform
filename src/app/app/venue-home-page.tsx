import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { getTranslations } from "next-intl/server";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import { SECONDARY } from "@/components/landing/styles";
import { VenueHomeView } from "@/components/venue-home/venue-home";
import { createClient } from "@/lib/supabase/server";
import { loadVenueHome } from "@/lib/venue-home/load";
import { payoutsMissing, sellerOnboarding, SellerHomeExtras, type SellerProfile } from "./seller-home-extras";

export async function VenueHomePage({ user, profile }: { user: User; profile: SellerProfile }) {
  const t = await getTranslations("venueHome");

  const data = await loadVenueHome({
    supabase: await createClient(),
    userId: user.id,
    payoutsMissing: payoutsMissing(profile),
  }).catch((e) => {
    console.error("Lokalens startsida kunde inte hämtas:", e);
    return null;
  });

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-5">
        <RoleRefresh rendered="venue" />
        <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("errorTitle")}</h1>
        <p className="mt-3 text-base text-[var(--usha-muted)]">{t("errorBody")}</p>
        <Link href="/app/venue-requests" className={`${SECONDARY} mt-6`}>
          {t("showRequests")}
        </Link>
      </div>
    );
  }

  const { home, ownCount, hostedCount } = data;
  const empty = ownCount === 0 && hostedCount === 0 && home.requestsTotal === 0;
  // Utan kvällar men med ifylld och publik sida finns inget kvar att fylla i.
  const isNew = empty && !(profile.bio && profile.avatar_url && profile.is_public);

  return (
    <>
      <RoleRefresh rendered="venue" />
      <VenueHomeView
        home={home}
        todos={data.todos}
        venueName={profile.full_name?.trim() || null}
        isNew={isNew}
        secondary={
          <SellerHomeExtras
            profile={profile}
            onboarding={sellerOnboarding(profile, { role: "venue", servicesCount: ownCount, hostedEventsCount: hostedCount })}
            services={data.services}
            month={data.month}
            isNew={isNew}
          />
        }
      />
    </>
  );
}
