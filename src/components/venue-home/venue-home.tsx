import type { ReactNode } from "react";
import Link from "next/link";
import { ScanLine } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { EveningRow, HomeFrame, Todos } from "@/components/creator-home/creator-home";
import { whenText } from "@/components/customer-home/when-text";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { eveningDates } from "@/lib/app-start/dates";
import type { HomeTodo } from "@/lib/creator-home/home";
import type { VenueEvening, VenueHome, VenueNext, VenueRequest, WeekDay } from "@/lib/venue-home/home";
import { RequestCards, type RequestCard } from "./request-cards";

const H2 = "text-xl font-semibold tracking-[-0.01em]";
const LINK = `flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`;
const MUTED = "text-[var(--usha-muted)]";

/** Lokalens startsida: vad väntar på vårt svar, och vad händer hos oss? */
export async function VenueHomeView({
  home,
  todos,
  venueName,
  isNew,
  secondary,
}: {
  home: VenueHome;
  todos: HomeTodo[];
  venueName: string | null;
  /** Sidan är inte ifylld och inget har hänt på den än. */
  isNew: boolean;
  secondary?: ReactNode;
}) {
  const t = await getTranslations("venueHome");
  const { next } = home;

  return (
    <HomeFrame
      eyebrow={venueName}
      heading={await headingFor(home, isNew)}
      todos={todos.length > 0 ? <Todos todos={todos} plural /> : null}
      secondary={secondary}
      list={
        <>
          {home.week && <Week days={home.week} />}
          {home.upcoming.length > 0 && <Upcoming home={home} />}
        </>
      }
    >
      {next?.doorNow && <NextCard evening={next} />}
      <Requests home={home} />
      {next && home.showNext && !next.doorNow && <NextCard evening={next} />}
      {!next && home.requestsTotal === 0 && (
        <section className={`${CARD} flex flex-col gap-3 px-5 py-[22px] lg:p-7`}>
          <p className="text-base">{t(isNew ? "newBody" : "noneBody")}</p>
          {isNew && (
            <Link href="/dashboard/profile" className={`${PRIMARY} mt-1.5`}>
              {t("fillPage")}
            </Link>
          )}
          <Link href="/app/events/new" className={isNew ? SECONDARY : `${PRIMARY} mt-1.5`}>
            {t("createOwn")}
          </Link>
        </section>
      )}
    </HomeFrame>
  );
}

async function headingFor(home: VenueHome, isNew: boolean): Promise<string> {
  const t = await getTranslations("venueHome");
  if (home.organisersWaiting > 0) return t("waiting", { count: home.organisersWaiting });
  const { next } = home;
  if (!next) return t(isNew ? "newTitle" : "noneTitle");
  if (next.when.kind === "tonight") return t("tonight", { name: next.name });
  if (next.when.kind === "today") return t("today", { name: next.name });
  const { day } = eveningDates(await getLocale());
  return t("nextIs", {
    when:
      next.when.kind === "tomorrow"
        ? (await whenText()).bare(next.when)
        : day(next.date, { weekday: "long", day: "numeric", month: "long" }),
  });
}

/** "18.00–23.00", eller bara starttiden. */
async function hours(e: { time: string | null; endTime: string | null }): Promise<string | null> {
  const { clock } = eveningDates(await getLocale());
  if (!e.time) return null;
  return e.endTime ? `${clock(e.time)}–${clock(e.endTime)}` : clock(e.time);
}

async function Requests({ home }: { home: VenueHome }) {
  const t = await getTranslations("venueHome");
  const { full, day } = eveningDates(await getLocale());

  const card = async (r: VenueRequest): Promise<RequestCard> => {
    const from = r.organiser ? t("from", { name: r.organiser }) : null;
    return {
      id: r.id,
      when: r.date ? [full(r.date), await hours(r)].filter(Boolean).join(", ") : null,
      title: r.title,
      from:
        [
          from && r.previous > 0 ? `${from}, ${t("previous", { count: r.previous })}` : from,
          r.venueName && t("toVenue", { name: r.venueName }),
        ]
          .filter(Boolean)
          .join(" · ") || null,
      series:
        r.evenings > 1 && r.lastDate
          ? {
              text: t("series", { count: r.evenings, last: day(r.lastDate, { day: "numeric", month: "long" }) }),
              href: `/app/venue-requests#${r.id}`,
            }
          : null,
    };
  };

  // Alltid i trädet: korten man just svarat på ska stå kvar när listan blir tom.
  return (
    <div className="empty:hidden">
      <RequestCards
        cards={await Promise.all(home.requests.map(card))}
        labels={{
          yes: t("yes"),
          no: t("no"),
          saidYes: t("saidYes"),
          saidNo: t("saidNo"),
          change: t("change"),
          failed: t("failed"),
          answerSeries: t("answerSeries"),
        }}
      />
      {home.requestsTotal > home.requests.length && (
        <Link href="/app/venue-requests" className={`${LINK} mt-1`}>
          {t("allRequests", { count: home.requestsTotal })}
        </Link>
      )}
    </div>
  );
}

async function NextCard({ evening: e }: { evening: VenueNext }) {
  const t = await getTranslations("venueHome");
  const { full } = eveningDates(await getLocale());
  return (
    <section className={`${CARD} px-[18px] py-5 lg:p-7`}>
      <h2 className="text-xl font-semibold leading-snug lg:text-2xl">{e.name}</h2>
      <p className={`mt-1 text-[15px] ${MUTED}`}>{[full(e.date), await hours(e)].filter(Boolean).join(", ")}</p>
      <p className="mt-3 text-base">
        {[e.own ? t("ownEvening") : e.organiser && t("from", { name: e.organiser }), e.sold !== null && t("sold", { count: e.sold })]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="mt-5 grid gap-2.5">
        {e.doorNow && (
          <Link href="/app/scan" className={`${PRIMARY} gap-2`}>
            <ScanLine size={20} aria-hidden="true" />
            {t("openDoor")}
          </Link>
        )}
        <Link href={e.href} className={SECONDARY}>
          {t("showEvening")}
        </Link>
      </div>
    </section>
  );
}

async function Week({ days }: { days: WeekDay[] }) {
  const t = await getTranslations("venueHome");
  const { day, full } = eveningDates(await getLocale());
  return (
    <section>
      <h2 className={H2}>{t("week")}</h2>
      <ul className="mt-3 grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <li
            key={d.date}
            aria-current={d.today ? "date" : undefined}
            className={`flex min-h-[64px] flex-col items-center justify-center rounded-[10px] ${
              d.booked
                ? "bg-[var(--usha-gold)] text-[#17120a]"
                : "border border-dashed border-[color:color-mix(in_srgb,var(--usha-white)_30%,transparent)]"
            } ${d.today ? "outline outline-2 outline-offset-2 outline-[var(--usha-white)]" : d.past ? "opacity-60" : ""}`}
          >
            <span className="sr-only">
              {full(d.date)}: {t(d.booked ? "dayBooked" : "dayFree")}
            </span>
            <span aria-hidden="true" className="text-[13px] capitalize">
              {day(d.date, { weekday: "short" }).replace(".", "")}
            </span>
            <span aria-hidden="true" className="mt-0.5 text-lg font-bold leading-none">
              {day(d.date, { day: "numeric" })}
            </span>
          </li>
        ))}
      </ul>
      {/* Lokalen kan vara uthyrd utanför Usha. Säg bara det vi vet. */}
      {days.some((d) => !d.booked) && <p className={`mt-2.5 text-sm ${MUTED}`}>{t("weekNote")}</p>}
    </section>
  );
}

async function Upcoming({ home }: { home: VenueHome }) {
  const t = await getTranslations("venueHome");
  const sub = async (e: VenueEvening) =>
    [
      e.venue === "waiting" ? t("venueWaiting") : e.venue === "declined" ? t("venueDeclined") : await hours(e),
      e.own ? null : e.organiser,
    ]
      .filter(Boolean)
      .join(" · ");
  const rows = await Promise.all(home.upcoming.map(async (e) => ({ e, sub: await sub(e) })));
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-4">
        <h2 className={H2}>{t("upcoming")}</h2>
        <Link href="/app/events/new" className={LINK}>
          {t("newEvening")}
        </Link>
      </div>
      <ul className="border-b border-[var(--usha-border)]">
        {rows.map(({ e, sub }) => (
          <EveningRow
            key={e.id}
            href={e.href}
            date={e.date}
            name={e.name}
            sub={sub}
            right={!e.published ? t("unpublished") : e.sold === null ? null : t("sold", { count: e.sold })}
          />
        ))}
      </ul>
      {home.total > home.upcoming.length + (home.showNext ? 1 : 0) && (
        <Link href={home.hasHosted ? "/app/venue-requests" : "/app/events"} className={`${LINK} mt-1`}>
          {t("all", { count: home.total })}
        </Link>
      )}
    </section>
  );
}
