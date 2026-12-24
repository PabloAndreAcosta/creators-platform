"use client";

import { useRole } from "@/components/mobile/role-context";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import {
  Calendar,
  Star,
  Users,
  DollarSign,
  Clock,
  ChevronRight,
  Camera,
  Ticket,
  TrendingUp,
  Sparkles,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { OnboardingChecklist } from "./creator-onboarding";
import { PendingTodos } from "./pending-todos";
import { OwnListingRow, type OwnListing } from "./own-listing-row";
import { ReachOut } from "./reach-out";
import type { TodoItem } from "@/lib/todo/pending";
import { GatedAction } from "@/components/subscription/GatedAction";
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

  // Publikens startsida renderas av servern (customer-home-page.tsx). Hit kommer
  // rollen bara om den byttes i en annan flik: hämta om sidan.
  if (role === "customer") return <RoleRefresh rendered="creator" />;

  if (role === "creator") {
    return (
      <KreatorHome
        profile={profile}
        bookingsCount={bookingsCount}
        listings={listings}
        ownServices={ownServices}
        servicesCount={servicesCount}
        monthlyRevenue={monthlyRevenue}
        averageRating={averageRating}
        tier={profile?.tier || "gratis"}
        feedPosts={feedPosts}
        todos={todos}
      />
    );
  }

  return (
    <UpplevelseHome profile={profile} bookingsCount={bookingsCount} listings={listings} ownServices={ownServices} servicesCount={servicesCount} monthlyRevenue={monthlyRevenue} averageRating={averageRating} tier={profile?.tier || "gratis"} feedPosts={feedPosts} hostedEventsCount={hostedEventsCount} todos={todos} />
  );
}

/* ─── Kreatör (Creator) Home ─── */
function KreatorHome({
  profile,
  bookingsCount,
  listings,
  ownServices = [],
  servicesCount = 0,
  monthlyRevenue = 0,
  averageRating = null,
  tier = "gratis",
  feedPosts = [],
  todos = [],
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
  todos?: TodoItem[];
}) {
  const t = useTranslations("home");
  const tc = useTranslations("common");
  const tr = useTranslations("roles");
  // En nivå sedan 2026-11-13: alla får den fullaste vyn (den som förr hette
  // Premium) och betalar samma provision. Flaggorna ligger kvar tills de två
  // enklare layouterna städats bort; de nås inte längre.
  void tier;
  const isPremium = true;
  const isGuld = true;
  const commission = commissionLabel();

  // Egna listningar, de tre närmaste. Raden renderas av OwnListingRow — den
  // fick tidigare en tillplattad kopia utan bild, pris eller status, vilket var
  // hela anledningen till att listan såg ofullständig ut.
  // "Dina tjänster" visade även evenemangen, som redan har en egen flik.
  // Samma Lab-kväll dök upp på två ställen och rubriken blev meningslös.
  // Skiljs på datum, inte listing_type — se serviceListings på profilsidan.
  const todaysListings = ownServices.filter((l) => !l.event_date).slice(0, 3);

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
      role={profile?.role ?? "creator"}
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
      />
    </>
  );

  const servicesEmpty = (
    <Link
      href="/dashboard/listings/new"
      className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--usha-gold)]/40 bg-[var(--usha-gold)]/5 px-4 py-5 text-sm font-medium text-[var(--usha-gold)] transition hover:bg-[var(--usha-gold)]/10"
    >
      <Plus size={16} />
      {t("createFirstService")}
    </Link>
  );

  const postForm = (
    <CreatePostForm
      authorName={profile?.full_name || tr("creator")}
      authorAvatar={profile?.avatar_url || null}
      listings={userListings}
    />
  );

  /* ── Premium: command-center layout ── */
  if (isPremium) {
    return (
      <div className="px-4 py-6 space-y-6">
        {/* Header — minimal */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">{profile?.full_name || tr("creator")}</h1>
            <p className="text-[11px] text-[var(--usha-muted)]">{t("commission", { commission })}</p>
          </div>
          <Link
            href="/app/calendar"
            className="rounded-lg bg-[var(--usha-card)] border border-[var(--usha-border)] px-3 py-1.5 text-xs font-medium text-[var(--usha-muted)] transition hover:text-[var(--usha-white)]"
          >
            {t("calendar")}
          </Link>
        </div>

        {/* Create post */}
        {postForm}

        {onboarding}

        {/* KPI ribbon — single row */}
        <div className="flex gap-2">
          {[
            { label: t("revenue"), value: `${monthlyRevenue.toLocaleString("sv-SE")} kr` },
            { label: t("bookings"), value: String(bookingsCount) },
            { label: t("rating"), value: averageRating != null ? `${averageRating}/5` : "—" },
            { label: t("services"), value: String(servicesCount) },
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
            { label: t("newService"), href: "/app/courses", icon: Clock },
            { label: t("newEvent"), href: "/app/events/new", icon: Ticket },
            { label: t("bookings"), href: "/app/calendar", icon: Calendar },
            { label: tc("messages"), href: "/app/messages", icon: Users },
            { label: tc("profile"), href: "/app/profile", icon: Star },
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

        {/* Recent activity feed */}
        <section>
          <h2 className="mb-3 text-sm font-semibold text-[var(--usha-muted)]">{t("yourServices")}</h2>
          <div className="space-y-1.5">
            {todaysListings.length > 0 ? todaysListings.map((l) => (
              <OwnListingRow key={l.id} listing={l} />
            )) : (
              servicesEmpty
            )}
          </div>
        </section>

        {/* Bookings — compact */}
        <Link
          href="/app/calendar"
          className="flex items-center justify-between rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] px-4 py-3 transition hover:border-[var(--usha-gold)]/30"
        >
          <div className="flex items-center gap-2">
            <Calendar size={14} className="text-[var(--usha-muted)]" />
            <span className="text-sm">{t("activeBookings", { count: bookingsCount })}</span>
          </div>
          <span className="text-xs text-[var(--usha-gold)]">
            {tc("view")}
          </span>
        </Link>
      </div>
    );
  }

  /* ── Guld: functional, compact ── */
  if (isGuld) {
    return (
      <div className="px-4 py-6 space-y-6">
        {/* Header with commission badge */}
        <div>
          <h1 className="text-xl font-bold">
            {t("greeting", { name: profile?.full_name || tr("creator") })}
          </h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-xs text-[var(--usha-muted)]">{tr("creator")} · {profile?.category || "Kreativ"}</span>
            <span className="rounded-full bg-[var(--usha-gold)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--usha-gold)]">
              {t("commission", { commission })}
            </span>
          </div>
        </div>

        {onboarding}

        {/* Compact stat bar */}
        <div className="flex items-center gap-4 rounded-xl border border-[var(--usha-gold)]/20 bg-[var(--usha-gold)]/5 px-4 py-3">
          <div className="flex items-center gap-1.5">
            <DollarSign size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{monthlyRevenue.toLocaleString("sv-SE")} kr</span>
          </div>
          <div className="h-4 w-px bg-[var(--usha-border)]" />
          <div className="flex items-center gap-1.5">
            <Calendar size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{bookingsCount}</span>
          </div>
          <div className="h-4 w-px bg-[var(--usha-border)]" />
          <div className="flex items-center gap-1.5">
            <Star size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{averageRating != null ? `${averageRating}/5` : "—"}</span>
          </div>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: t("newService"), href: "/app/courses", icon: Clock },
            { label: t("bookings"), href: "/app/calendar", icon: Calendar },
            { label: tc("messages"), href: "/app/messages", icon: Users },
            { label: t("statistics"), href: "/dashboard", icon: TrendingUp },
          ].map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30"
            >
              <action.icon size={16} className="text-[var(--usha-gold)]" />
              {action.label}
            </Link>
          ))}
        </div>

        {/* Listings */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">{t("yourServices")}</h2>
            <Link href="/app/courses" className="text-xs text-[var(--usha-gold)]">{tc("all")}</Link>
          </div>
          <div className="space-y-2">
            {todaysListings.length > 0 ? todaysListings.map((l) => (
              <OwnListingRow key={l.id} listing={l} />
            )) : (
              servicesEmpty
            )}
          </div>
        </section>

        {/* Bookings */}
        <Link
          href="/app/calendar"
          className="flex items-center justify-between rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] px-4 py-3 transition hover:border-[var(--usha-gold)]/30"
        >
          <div className="flex items-center gap-3">
            <Calendar size={16} className="text-[var(--usha-gold)]" />
            <span className="text-sm">{t("activeBookings", { count: bookingsCount })}</span>
          </div>
          <span className="rounded-lg bg-[var(--usha-gold)]/10 px-3 py-1.5 text-xs font-medium text-[var(--usha-gold)]">
            {t("calendar")}
          </span>
        </Link>
      </div>
    );
  }

  /* ── Gratis: show all features, lock premium ones ── */
  return (
    <div className="px-4 py-6 space-y-6">
      {/* Greeting */}
      <div>
        <h1 className="text-2xl font-bold">
          {t("greeting", { name: profile?.full_name || tr("creator") })} 👋
        </h1>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-xs text-[var(--usha-muted)]">{tr("creator")} · {profile?.category || "Kreativ"}</span>
          <span className="rounded-full bg-[var(--usha-muted)]/10 px-2 py-0.5 text-[10px] font-medium text-[var(--usha-muted)]">
            {t("commission", { commission })}
          </span>
        </div>
      </div>

      {onboarding}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: t("bookings"), value: String(bookingsCount), icon: Calendar },
          { label: t("revenue"), value: `${monthlyRevenue.toLocaleString("sv-SE")} kr`, icon: DollarSign },
          { label: t("rating"), value: averageRating != null ? `${averageRating}/5` : "—", icon: Star },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[var(--usha-gold)]/20 bg-gradient-to-br from-[var(--usha-gold)]/10 to-transparent p-4"
          >
            <stat.icon size={18} className="mb-2 text-[var(--usha-gold)]" />
            <p className="text-xl font-bold">{stat.value}</p>
            <p className="text-[11px] text-[var(--usha-muted)]">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Det låsta KPI-bandet låg här och visade samma intäkter, bokningar och
          betyg som raden ovanför — dubbelt, och bakom ett hänglås. Borttaget. */}

      {/* Quick actions — scan locked for gratis */}
      <div className="grid grid-cols-2 gap-2">
        <Link href="/app/courses" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Clock size={16} className="text-[var(--usha-gold)]" />
          {t("newService")}
        </Link>
        <Link href="/app/calendar" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Calendar size={16} className="text-[var(--usha-gold)]" />
          {t("bookings")}
        </Link>
        <GatedAction requiredTier="guld" message={t("upgradeGoldScan")} showLock>
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium">
            <Camera size={16} className="text-[var(--usha-gold)]" />
            {t("scanTicket")}
          </div>
        </GatedAction>
        <Link href="/app/messages" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Users size={16} className="text-[var(--usha-gold)]" />
          {tc("messages")}
        </Link>
      </div>

      {/* Listings */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold">{t("yourServices")}</h2>
          <Link href="/app/courses" className="text-xs text-[var(--usha-gold)]">{tc("all")}</Link>
        </div>
        <div className="space-y-2">
          {todaysListings.length > 0 ? todaysListings.map((l) => (
            <OwnListingRow key={l.id} listing={l} />
          )) : (
            <p className="py-6 text-center text-sm text-[var(--usha-muted)]">{t("noServicesYet")}</p>
          )}
        </div>
      </section>

      {/* Bookings */}
      <Link
        href="/app/calendar"
        className="flex items-center justify-between rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] px-4 py-3 transition hover:border-[var(--usha-gold)]/30"
      >
        <div className="flex items-center gap-3">
          <Calendar size={16} className="text-[var(--usha-gold)]" />
          <span className="text-sm">{t("activeBookings", { count: bookingsCount })}</span>
        </div>
        <span className="rounded-lg bg-[var(--usha-gold)]/10 px-3 py-1.5 text-xs font-medium text-[var(--usha-gold)]">
          {t("calendar")}
        </span>
      </Link>

      {/* Uppmaningen gäller bara gratisnivån. Den som redan betalar för Guld
          eller Premium ligger på 5 respektive 3 procent, och skulle annars
          läsa att hen betalar 8. */}
      {!isGuld && !isPremium && (
        <Link
          href="/dashboard/billing"
          className="group block rounded-xl border border-[var(--usha-gold)]/20 bg-gradient-to-r from-[var(--usha-gold)]/5 to-transparent p-4 transition hover:border-[var(--usha-gold)]/40"
        >
          <div className="flex items-center gap-3">
            <Sparkles size={16} className="text-[var(--usha-gold)]" />
            <div className="flex-1">
              <p className="text-sm font-medium">{t("lowerCommission")}</p>
              <p className="text-[11px] text-[var(--usha-muted)]">{t("payingToday")}</p>
            </div>
            <ChevronRight size={14} className="text-[var(--usha-gold)]/60 transition group-hover:translate-x-1" />
          </div>
        </Link>
      )}
    </div>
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
  // En nivå sedan 2026-11-13: alla får den fullaste vyn (den som förr hette
  // Premium) och betalar samma provision. Flaggorna ligger kvar tills de två
  // enklare layouterna städats bort; de nås inte längre.
  void tier;
  const isPremium = true;
  const isGuld = true;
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

  /* ── Premium: ops-center ── */
  if (isPremium) {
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

  /* ── Guld: functional dashboard ── */
  if (isGuld) {
    return (
      <div className="px-4 py-6 space-y-6">
        <div>
          <h1 className="text-xl font-bold">{t("greeting", { name: profile?.full_name || t("greetingFallback") })}</h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-xs text-[var(--usha-muted)]">{tr("venue")} · {profile?.category || "Venue"}</span>
            <span className="rounded-full bg-[var(--usha-gold)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--usha-gold)]">
              {t("commission", { commission })}
            </span>
          </div>
        </div>

        {onboarding}

        {/* Compact stat bar */}
        <div className="flex items-center gap-4 rounded-xl border border-[var(--usha-gold)]/20 bg-[var(--usha-gold)]/5 px-4 py-3">
          <div className="flex items-center gap-1.5">
            <DollarSign size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{monthlyRevenue.toLocaleString("sv-SE")} kr</span>
          </div>
          <div className="h-4 w-px bg-[var(--usha-border)]" />
          <div className="flex items-center gap-1.5">
            <Ticket size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{activeEvents.length} events</span>
          </div>
          <div className="h-4 w-px bg-[var(--usha-border)]" />
          <div className="flex items-center gap-1.5">
            <Calendar size={14} className="text-[var(--usha-gold)]" />
            <span className="text-sm font-bold">{bookingsCount}</span>
          </div>
        </div>

        {/* Quick actions with scan button */}
        <div className="grid grid-cols-2 gap-2">
          <Link href="/app/scan" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-gold)]/30 bg-[var(--usha-gold)]/5 p-3 text-sm font-medium text-[var(--usha-gold)]">
            <Camera size={16} />
            {t("scanTicket")}
          </Link>
          <Link href="/app/events" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
            <Ticket size={16} className="text-[var(--usha-gold)]" />
            {t("upcomingEvents")}
          </Link>
        </div>

        {/* Events list */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">{t("upcomingEvents")}</h2>
            <Link href="/app/events" className="text-xs text-[var(--usha-gold)]">{tc("manage")}</Link>
          </div>
          <div className="space-y-2">
            {upcomingEvents.length > 0 ? upcomingEvents.slice(0, 4).map((event) => (
              <OwnListingRow key={event.id} listing={event} />
            )) : (
              eventsEmpty
            )}
          </div>
        </section>
      </div>
    );
  }

  /* ── Gratis: show all features, lock premium ones ── */
  return (
    <div className="px-4 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          {t("greeting", { name: profile?.full_name || t("greetingFallback") })} 👋
        </h1>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-xs text-[var(--usha-muted)]">{tr("venue")} · {profile?.category || "Venue"}</span>
          <span className="rounded-full bg-[var(--usha-muted)]/10 px-2 py-0.5 text-[10px] font-medium text-[var(--usha-muted)]">
            {t("commission", { commission })}
          </span>
        </div>
      </div>

      {onboarding}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: t("bookings"), value: String(bookingsCount), icon: Calendar },
          { label: t("rating"), value: averageRating != null ? `${averageRating}/5` : "—", icon: Star },
          { label: t("revenue"), value: `${monthlyRevenue.toLocaleString("sv-SE")} kr`, icon: DollarSign },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[var(--usha-gold)]/20 bg-gradient-to-br from-[var(--usha-gold)]/10 to-transparent p-4"
          >
            <stat.icon size={18} className="mb-2 text-[var(--usha-gold)]" />
            <p className="text-xl font-bold">{stat.value}</p>
            <p className="text-[11px] text-[var(--usha-muted)]">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Det låsta KPI-bandet låg här och visade samma intäkter, bokningar och
          betyg som raden ovanför — dubbelt, och bakom ett hänglås. Borttaget. */}

      {/* Quick actions — scan locked for gratis */}
      <div className="grid grid-cols-2 gap-2">
        <Link href="/app/events" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Ticket size={16} className="text-[var(--usha-gold)]" />
          {t("newEvent")}
        </Link>
        <GatedAction requiredTier="guld" message={t("upgradeGoldScan")} showLock>
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium">
            <Camera size={16} className="text-[var(--usha-gold)]" />
            {t("scanTicket")}
          </div>
        </GatedAction>
        <Link href="/app/messages" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Users size={16} className="text-[var(--usha-gold)]" />
          {tc("messages")}
        </Link>
        <Link href="/app/events" className="flex items-center gap-2.5 rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] p-3 text-sm font-medium transition hover:border-[var(--usha-gold)]/30">
          <Calendar size={16} className="text-[var(--usha-gold)]" />
          {t("upcomingEvents")}
        </Link>
      </div>

      {/* Event pipeline — locked for gratis */}
      <GatedAction requiredTier="premium" message={t("upgradePremiumPipeline")} showLock>
        <section>
          <h2 className="mb-3 text-sm font-semibold text-[var(--usha-muted)]">{t("eventPipeline")}</h2>
          <div className="space-y-1.5">
            {upcomingEvents.length > 0 ? upcomingEvents.slice(0, 3).map((event) => (
              <OwnListingRow key={event.id} listing={event} />
            )) : (
              eventsEmpty
            )}
          </div>
        </section>
      </GatedAction>

      {/* Upcoming Events */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold">{t("upcomingEvents")}</h2>
          <Link href="/app/events" className="text-xs text-[var(--usha-gold)]">{tc("manage")}</Link>
        </div>
        <div className="space-y-2">
          {upcomingEvents.length > 0 ? upcomingEvents.slice(0, 3).map((event) => (
              <OwnListingRow key={event.id} listing={event} />
            )) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--usha-border)] bg-[var(--usha-card)] py-12">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[var(--usha-gold)]/20 to-[var(--usha-accent)]/20">
                <Ticket size={24} className="text-[var(--usha-gold)]" />
              </div>
              <p className="text-sm font-medium">{t("createFirstEvent")}</p>
              <p className="mt-1 text-xs text-[var(--usha-muted)]">{t("startSellingTickets")}</p>
              <Link href="/app/events" className="mt-4 rounded-xl bg-gradient-to-r from-[var(--usha-gold)] to-[var(--usha-accent)] px-5 py-2 text-xs font-bold text-black">
                {t("createEvent")}
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Ingen uppgraderingsbanner för lokaler: venue-nivåerna är avvecklade,
          så det finns inget att uppgradera till. Lokalens villkor bor i
          avtalet, inte i en prisstege. Se docs/lokalmodeller.md. */}
    </div>
  );
}
