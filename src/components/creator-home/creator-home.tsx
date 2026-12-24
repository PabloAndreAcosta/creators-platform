import type { ReactNode } from "react";
import Link from "next/link";
import { ScanLine } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { whenText } from "@/components/customer-home/when-text";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { ShareEventButton } from "@/components/share-event-button";
import { eveningDates } from "@/lib/app-start/dates";
import type { CreatorHome, EveningSummary, HomeTodo, NextEvening } from "@/lib/creator-home/home";
import { formatKrFromOre } from "@/lib/stripe/payout-example";

const H2 = "text-xl font-semibold tracking-[-0.01em]";
const LINK = `flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`;
const MUTED = "text-[var(--usha-muted)]";

/**
 * Kreatörens startsida: hur går nästa kväll, vad väntar på mig, vad kommer
 * sedan. `secondary` är tjänster, månaden och verktygen, som sällan brådskar.
 */
export async function CreatorHomeView({
  home,
  firstName,
  isNew,
  siteUrl,
  secondary,
}: {
  home: CreatorHome;
  firstName: string | null;
  /** Har aldrig lagt upp något och är inte medarrangör på något kommande. */
  isNew: boolean;
  siteUrl: string;
  secondary?: ReactNode;
}) {
  const t = await getTranslations("creatorHome");
  const w = await whenText();
  const { next } = home;
  const { day } = eveningDates(await getLocale());

  // Noll sålda är inget att ropa ut i rubriken: då står kvällen där i stället.
  const headingFor = (e: NextEvening) => {
    const named = e.when.kind === "weekday" || e.when.kind === "date";
    if (e.sold > 0) {
      return t("soldTo", { count: e.sold, when: named ? t("whenDay", { day: w.bare(e.when) }) : w.bare(e.when) });
    }
    if (e.when.kind === "tonight") return t("nextTonight");
    if (e.when.kind === "today") return t("nextToday");
    return t("nextIs", {
      when: named ? day(e.date, { weekday: "long", day: "numeric", month: "long" }) : w.bare(e.when),
    });
  };
  const heading = next
    ? headingFor(next)
    : isNew
      ? t("newTitle")
      : t("noneTitle");

  return (
    <HomeFrame
      eyebrow={firstName && t("hello", { name: firstName })}
      heading={heading}
      todos={home.todos.length > 0 ? <Todos todos={home.todos} /> : null}
      secondary={secondary}
      list={home.upcoming.length > 0 && <Upcoming evenings={home.upcoming} total={home.total} />}
    >
      {next ? <NextCard evening={next} siteUrl={siteUrl} /> : <CreateCard isNew={isNew} />}
    </HomeFrame>
  );
}

/** Ramen som kreatörens och lokalens startsidor delar: en spalt i mobilen, två på dator. */
export function HomeFrame({
  eyebrow,
  heading,
  children,
  todos,
  list,
  secondary,
}: {
  eyebrow: ReactNode;
  heading: string;
  children: ReactNode;
  todos: ReactNode;
  /** Kvällarna, efter det som väntar. */
  list?: ReactNode;
  secondary?: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-5 lg:px-8 lg:py-8">
      {eyebrow && <p className={`text-base ${MUTED}`}>{eyebrow}</p>}
      <h1 className="mt-1 text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.02em] lg:text-5xl">{heading}</h1>

      <div className="mt-5 grid gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-12">
        <div className="flex min-w-0 flex-col gap-8">
          {children}
          {/* I mobilen kommer det som väntar före listan, på dator bredvid. */}
          {todos && <div className="lg:hidden">{todos}</div>}
          {list}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          {todos && <div className="hidden lg:block">{todos}</div>}
          {secondary}
        </div>
      </div>
    </div>
  );
}

async function NextCard({ evening: e, siteUrl }: { evening: NextEvening; siteUrl: string }) {
  const t = await getTranslations("creatorHome");
  const ts = await getTranslations("appStart");
  const locale = await getLocale();
  const { full, clock } = eveningDates(locale);
  const kr = (ore: number) => formatKrFromOre(ore, locale);
  const when = e.time ? ts("when", { date: full(e.date), time: clock(e.time) }) : full(e.date);
  const left = e.capacity === null ? null : Math.max(0, e.capacity - e.sold);

  return (
    <section className={`${CARD} px-[18px] py-5 lg:p-7`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-xl font-semibold leading-snug lg:text-2xl">{e.name}</h2>
        {e.comanaged && <Badge>{t("comanaged")}</Badge>}
      </div>
      <p className={`mt-1 text-[15px] ${MUTED}`}>
        {when}
        {e.daysLeft >= 2 && `, ${t("inDays", { count: e.daysLeft })}`}
      </p>

      {e.capacity !== null && e.capacity > 0 && (
        <div className="mt-4">
          <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-[var(--usha-border)]">
            <div className="h-full bg-[var(--usha-gold)]" style={{ width: `${Math.min(100, (e.sold / e.capacity) * 100)}%` }} />
          </div>
          <p className={`mt-1.5 flex justify-between text-sm ${MUTED}`}>
            <span>{t("seats", { sold: e.sold, capacity: e.capacity })}</span>
            <span>{t("seatsLeft", { count: left ?? 0 })}</span>
          </p>
        </div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-4">
        {/* Antalet står redan i rubriken; här fyller det ut när nettot inte visas. */}
        {e.capacity === null && e.netOre === null && <Figure label={t("ticketsSold")} value={String(e.sold)} />}
        <Figure label={t("soldFor")} value={kr(e.soldOre)} />
        {e.netOre !== null && <Figure label={t("afterFee")} value={kr(e.netOre)} />}
      </dl>

      {(e.pendingSwish > 0 || e.passes || e.clips > 0) && (
        <div className="mt-4 space-y-1.5 border-t border-[var(--usha-border)] pt-3.5 text-[15px]">
          {e.pendingSwish > 0 && <p>{t("pendingSwish", { count: e.pendingSwish })}</p>}
          {e.clips > 0 && <p>{t("clips", { count: e.clips })}</p>}
          {e.passes && (
            <>
              <p>{t("passes", { count: e.passes.count, amount: kr(e.passes.ore) })}</p>
              {/* Annars ser det ut som att korten är gäster i kväll. */}
              <p className={`text-sm ${MUTED}`}>{t("passesNote")}</p>
            </>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
        {e.doorNow && (
          <Link href="/app/scan" className={`${PRIMARY} gap-2 sm:col-span-2`}>
            <ScanLine size={20} aria-hidden="true" />
            {t("openDoor")}
          </Link>
        )}
        <ShareEventButton
          url={`${siteUrl}/event/${e.shareSlug}`}
          title={e.title}
          label={t("share")}
          copiedLabel={t("copied")}
          className={`${e.doorNow ? SECONDARY : PRIMARY} gap-2`}
        />
        <Link href={`/app/events/${e.id}/bookings`} className={SECONDARY}>
          {t("guestList")}
        </Link>
      </div>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className={`text-sm ${MUTED}`}>{label}</dt>
      <dd className="mt-0.5 text-2xl font-bold tracking-[-0.02em]">{value}</dd>
    </div>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-[var(--usha-border)] ${GOLD_TEXT}`}>{children}</span>
  );
}

async function CreateCard({ isNew }: { isNew: boolean }) {
  const t = await getTranslations("creatorHome");
  return (
    <section className={`${CARD} flex flex-col gap-3 px-5 py-[22px] lg:p-7`}>
      <p className="text-base">{t(isNew ? "newBody" : "noneBody")}</p>
      <Link href="/app/events/new" className={`${PRIMARY} mt-1.5`}>
        {t(isNew ? "createFirst" : "newEvening")}
      </Link>
      {!isNew && (
        <Link href="/app/events" className={SECONDARY}>
          {t("allEvenings")}
        </Link>
      )}
    </section>
  );
}

/** `plural` tilltalar en lokal ("ni") i stället för en person. */
export async function Todos({ todos, plural = false }: { todos: HomeTodo[]; plural?: boolean }) {
  const t = await getTranslations("creatorHome");
  const { day } = eveningDates(await getLocale());
  const on = (e: EveningSummary) => `${e.name}, ${day(e.date, { day: "numeric", month: "long" })}`;

  const view = (x: HomeTodo): { text: string; sub: string | null; href: string } => {
    switch (x.kind) {
      case "swish":
        return { text: t("todo.swish", { count: x.count }), sub: on(x.evening), href: `/app/events/${x.evening.id}/entre` };
      case "volunteers":
        return { text: t("todo.volunteers", { count: x.count }), sub: on(x.evening), href: `/app/events/${x.evening.id}/taxi` };
      case "venueDeclined":
      case "venueWaiting":
      case "noImage":
        // En kväll: rakt till den. Flera: den närmaste, och hur många det gäller står i texten.
        return { text: t(`todo.${x.kind}`, { count: x.count }), sub: on(x.evening), href: `/app/events/${x.evening.id}/edit` };
      case "bookingRequests":
        return { text: t("todo.bookingRequests", { count: x.count }), sub: null, href: "/dashboard/bookings" };
      case "venueRequests":
        return { text: t("todo.venueRequests", { count: x.count }), sub: null, href: "/app/venue-requests" };
      case "gigApplications":
        return { text: t(plural ? "todo.gigApplicationsVenue" : "todo.gigApplications", { count: x.count }), sub: null, href: "/dashboard/gigs" };
      case "stripe":
        return { text: t(plural ? "todo.stripeVenue" : "todo.stripe"), sub: t(plural ? "todo.stripeSubVenue" : "todo.stripeSub"), href: "/dashboard/payouts" };
    }
  };

  return (
    <section>
      <h2 className={H2}>{t("todo.title")}</h2>
      <ul className="mt-3 border-b border-[var(--usha-border)]">
        {todos.map((x, i) => {
          const v = view(x);
          return (
            <li key={i} className="flex items-center gap-4 border-t border-[var(--usha-border)] py-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold leading-snug">{v.text}</p>
                {v.sub && <p className={`mt-0.5 text-sm ${MUTED}`}>{v.sub}</p>}
              </div>
              <Link href={v.href} className={`${SECONDARY} min-h-[44px] flex-none px-4 text-[15px]`} aria-label={`${t(`todo.action.${x.kind}`)}: ${v.text}`}>
                {t(`todo.action.${x.kind}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function Upcoming({ evenings, total }: { evenings: EveningSummary[]; total: number }) {
  const t = await getTranslations("creatorHome");
  const { clock } = eveningDates(await getLocale());
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-4">
        <h2 className={H2}>{t("upcoming")}</h2>
        <Link href="/app/events/new" className={LINK}>
          {t("newEvening")}
        </Link>
      </div>
      <ul className="border-b border-[var(--usha-border)]">
        {evenings.map((e) => (
          <EveningRow
            key={e.id}
            href={`/app/events/${e.id}/edit`}
            date={e.date}
            name={e.name}
            sub={[
              e.venue === "waiting" ? t("venueWaiting") : e.venue === "declined" ? t("venueDeclined") : e.time && clock(e.time),
              e.comanaged && t("comanaged"),
            ]
              .filter(Boolean)
              .join(" · ")}
            right={e.published ? t("sold", { count: e.sold }) : t("unpublished")}
          />
        ))}
      </ul>
      {/* "total" räknar även den stora kvällen ovanför. */}
      {total > evenings.length + 1 && (
        <Link href="/app/events" className={`${LINK} mt-1`}>
          {t("all", { count: total })}
        </Link>
      )}
    </section>
  );
}

export async function EveningRow({
  href,
  date,
  name,
  sub,
  right,
}: {
  href: string;
  date: string;
  name: string;
  sub: string;
  right: string | null;
}) {
  const { day } = eveningDates(await getLocale());
  return (
    <li className="border-t border-[var(--usha-border)]">
      <Link href={href} className="flex items-center gap-3.5 py-3">
        <span className="w-12 flex-none text-center">
          <span className="block text-[22px] font-bold leading-none">{day(date, { day: "numeric" })}</span>
          <span className={`mt-1 block text-[13px] ${MUTED}`}>{day(date, { month: "short" }).replace(".", "")}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold leading-snug">{name}</span>
          <span className={`mt-0.5 block text-sm ${MUTED}`}>{sub}</span>
        </span>
        {right && <span className="whitespace-nowrap text-right text-[15px] font-semibold">{right}</span>}
      </Link>
    </li>
  );
}
