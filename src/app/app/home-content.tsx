"use client";

// Lokalens tidigare startsida. Används inte sedan venue-home-page.tsx tog över;
// sparad för att kunna gå tillbaka till delarna som togs bort från sidan.

import { useRole } from "@/components/mobile/role-context";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import {
  Calendar,
  Star,
  Users,
  DollarSign,
  Camera,
  Ticket,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { OnboardingChecklist } from "./creator-onboarding";
import { PendingTodos } from "./pending-todos";
import { OwnListingRow, type OwnListing } from "./own-listing-row";
import { ReachOut } from "./reach-out";
import type { TodoItem } from "@/lib/todo/pending";
import { commissionLabel } from "@/lib/stripe/commission";
import { CreatePostForm } from "@/components/feed/create-post-form";
import { useTranslations } from "next-intl";
import type { FeedPost } from "@/types/database";

interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
  category: string | null;
  location: string | null;
  hourly_rate: number | null;
  is_public: boolean;
  tier: string | null;
  stripe_account_id: string | null;
  created_at: string;
  updated_at: string;
  // Onboarding/seller-state (present via profiles.select("*")).
  role?: string | null;
  bankid_verified_at?: string | null;
  is_company?: boolean | null;
  company_verified_at?: string | null;
  terms_url?: string | null;
  slug?: string | null;
  whitelabel_enabled?: boolean | null;
  stripe_card_payments_enabled?: boolean | null;
  customer_location?: string | null;
}

interface Listing {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string;
  price: number | null;
  duration_minutes: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  event_date?: string | null;
  event_time?: string | null;
  image_url?: string | null;
  slug?: string | null;
}

interface HomeContentProps {
  profile: Profile | null;
  listings: Listing[];
  ownServices?: OwnListing[];
  /**
   * Antal egna listningar, räknat i databasen. Listan ovan är kapad till tio
   * poster, så dess längd är en visningsgräns och inte ett antal — KPI-rutan
   * visade "10" för den som hade sjutton.
   */
  ownServicesCount?: number;
  bookingsCount: number;
  monthlyRevenue?: number;
  averageRating?: number | null;
  feedPosts?: FeedPost[];
  hostedEventsCount?: number;
  /** Sådant som väntar på ett svar. Tomt = panelen visas inte alls. */
  todos?: TodoItem[];
}

export function HomeContent({
  profile,
  listings,
  ownServices = [],
  ownServicesCount,
  bookingsCount,
  monthlyRevenue = 0,
  averageRating = null,
  feedPosts = [],
  hostedEventsCount = 0,
  todos = [],
}: HomeContentProps) {
  const { role } = useRole();
  const servicesCount = ownServicesCount ?? ownServices.length;

  // Publikens och kreatörens startsidor renderas av servern. Hit kommer en annan
  // roll bara om den byttes i en annan flik: hämta om sidan.
  if (role !== "venue") return <RoleRefresh rendered="venue" />;

  return (
    <UpplevelseHome profile={profile} bookingsCount={bookingsCount} listings={listings} ownServices={ownServices} servicesCount={servicesCount} monthlyRevenue={monthlyRevenue} averageRating={averageRating} tier={profile?.tier || "gratis"} feedPosts={feedPosts} hostedEventsCount={hostedEventsCount} todos={todos} />
  );
}

/* ─── Upplevelse (Venue/Experience) Home ─── */
function UpplevelseHome({
  hostedEventsCount = 0,
  todos = [],
  profile,
  bookingsCount,
  listings,
  ownServices = [],
  servicesCount = 0,
  monthlyRevenue = 0,
  averageRating = null,
  tier = "gratis",
  feedPosts = [],
}: {
  profile: Profile | null;
  bookingsCount: number;
  listings: Listing[];
  ownServices?: OwnListing[];
  /** Räknat i databasen — ownServices är kapad och duger inte att räkna på. */
  servicesCount?: number;
  monthlyRevenue?: number;
  averageRating?: number | null;
  tier?: string;
  feedPosts?: FeedPost[];
  hostedEventsCount?: number;
  todos?: TodoItem[];
}) {
  const t = useTranslations("home");
  const tc = useTranslations("common");
  const tr = useTranslations("roles");
  const commission = commissionLabel();

  // The venue's OWN events (dedicated query), not the global feed.
  const activeEvents = ownServices.filter((l) => l.is_active);
  const draftEvents = ownServices.filter((l) => !l.is_active);

  // Kommande evenemang, renderade av samma rad som kreatörsvyn: affisch, datum,
  // pris, status och en väg till hur sidan ser ut publikt.
  const upcomingEvents = ownServices.slice(0, 5);

  const userListings = ownServices.map((l) => ({ id: l.id, title: l.title }));

  const onboarding = (
    <>
      <PendingTodos items={todos} />
      {profile && (
        <ReachOut
          profileId={profile.id}
          slug={profile.slug ?? null}
          isPublic={!!profile.is_public}
          whitelabelEnabled={!!profile.whitelabel_enabled}
          shareToken={(profile as { share_token?: string | null }).share_token ?? null}
        />
      )}
      <OnboardingChecklist
      role={profile?.role ?? "venue"}
      isCompany={!!profile?.is_company}
      bio={profile?.bio}
      avatarUrl={profile?.avatar_url}
      bankidVerifiedAt={profile?.bankid_verified_at ?? null}
      companyVerifiedAt={profile?.company_verified_at ?? null}
      termsUrl={profile?.terms_url ?? null}
      servicesCount={servicesCount}
      stripeAccountId={profile?.stripe_account_id}
      stripeCardPaymentsEnabled={!!profile?.stripe_card_payments_enabled}
      isPublic={profile?.is_public}
      hostedEventsCount={hostedEventsCount}
      />
    </>
  );

  const eventsEmpty = (
    <Link
      href="/app/events/new"
      className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--usha-gold)]/40 bg-[var(--usha-gold)]/5 px-4 py-5 text-sm font-medium text-[var(--usha-gold)] transition hover:bg-[var(--usha-gold)]/10"
    >
      <Plus size={16} />
      {t("createFirstEvent")}
    </Link>
  );

  const postForm = (
    <CreatePostForm
      authorName={profile?.full_name || tr("venue")}
      authorAvatar={profile?.avatar_url || null}
      listings={userListings}
    />
  );

  return (
    <div className="px-4 py-6 space-y-6">
      {/* Header — minimal */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold">{profile?.full_name || tr("venue")}</h1>
          <p className="text-[11px] text-[var(--usha-muted)]">{t("commission", { commission })}</p>
        </div>
        <Link
          href="/app/scan"
          className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] px-3 py-1.5 text-xs font-bold text-black"
        >
          <Camera size={12} />
          {t("scanTicket")}
        </Link>
      </div>

      {/* Create post */}
      {postForm}

      {onboarding}

      {/* KPI ribbon */}
      <div className="flex gap-2">
        {[
          { label: t("revenue"), value: `${monthlyRevenue.toLocaleString("sv-SE")} kr` },
          { label: t("bookings"), value: String(bookingsCount) },
          { label: "Events", value: String(activeEvents.length) },
          { label: "Utkast", value: String(draftEvents.length) },
        ].map((kpi) => (
          <div key={kpi.label} className="flex-1 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] px-3 py-3 text-center">
            <p className="text-base font-bold leading-none">{kpi.value}</p>
            <p className="mt-1 text-[10px] text-[var(--usha-muted)]">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: t("newEvent"), href: "/app/events", icon: Ticket },
          { label: t("scanTicket"), href: "/app/scan", icon: Camera },
          { label: tc("messages"), href: "/app/messages", icon: Users },
          { label: t("upcomingEvents"), href: "/app/events", icon: Calendar },
        ].map((action) => (
          <Link
            key={action.label}
            href={action.href}
            className="flex items-center gap-3 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30"
          >
            <action.icon size={16} className="text-[var(--usha-muted)]" />
            {action.label}
          </Link>
        ))}
      </div>

      {/* Event pipeline */}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-[var(--usha-muted)]">{t("eventPipeline")}</h2>
        <div className="space-y-1.5">
          {upcomingEvents.length > 0 ? upcomingEvents.map((event) => (
            <OwnListingRow key={event.id} listing={event} />
          )) : (
            eventsEmpty
          )}
        </div>
      </section>
    </div>
  );
}
