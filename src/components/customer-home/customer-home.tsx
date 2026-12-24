import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { CARD, GOLD_TEXT, PRIMARY, SECONDARY } from "@/components/landing/styles";
import { EveningHeroCard } from "@/components/app-start/evening-hero-card";
import { EveningListItem } from "@/components/app-start/evening-list-item";
import { eveningDates } from "@/lib/app-start/dates";
import { buildMapsHref } from "@/lib/listings/maps";
import type { CustomerHome, HomePass, HomeTicket, When } from "@/lib/customer-home/home";
import { stockholmDay } from "@/lib/tickets/event-day";

/** Fler klipp än så här ritas inte som prickar: de går inte att räkna med ögat. */
const MAX_DOTS = 10;
const H2 = "text-xl font-semibold tracking-[-0.01em]";

async function whenText() {
  const t = await getTranslations("customerHome.when");
  const { day } = eveningDates(await getLocale());
  const name = (w: When) =>
    w.kind === "weekday"
      ? day(w.date, { weekday: "long" })
      : w.kind === "date"
        ? day(w.date, { day: "numeric", month: "long" })
        : null;
  return {
    /** "i kväll", "på torsdag", "den 7 januari" */
    inSentence: (w: When) => {
      const n = name(w);
      return n === null ? t(w.kind) : t(w.kind, { day: n });
    },
    /** "i kväll", "torsdag", "7 januari" */
    bare: (w: When) => name(w) ?? t(w.kind),
  };
}

/**
 * Publikens startsida. Ordningen är frågornas: när dansar jag nästa gång, vad
 * har jag kvar på kortet, och vad mer finns att gå på. Det som väntar och
 * kom-igång-stegen (`extras`) kommer efter, eftersom de sällan brådskar.
 */
export async function CustomerHomeView({
  home,
  firstName,
  extras,
}: {
  home: CustomerHome;
  firstName: string | null;
  extras?: ReactNode;
}) {
  const t = await getTranslations("customerHome");
  const w = await whenText();
  const { hero } = home;

  const heading =
    hero.kind === "ticket"
      ? hero.ticket.isDance
        ? t("dancing", { when: w.inSentence(hero.ticket.when) })
        : t("nextUp", { when: w.bare(hero.ticket.when) })
      : hero.kind === "pass"
        ? t("passWorks", { when: w.inSentence(hero.evening.when) })
        : t("whatNext");

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-5 lg:px-8 lg:py-8">
      {firstName && <p className="text-base text-[var(--usha-muted)]">{t("hello", { name: firstName })}</p>}
      <h1 className="mt-1 text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.02em] lg:text-5xl">{heading}</h1>

      <div className="mt-5 grid gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-12">
        <div className="flex min-w-0 flex-col gap-8">
          {hero.kind === "ticket" && <TicketCard ticket={hero.ticket} />}
          {hero.kind === "pass" && <PassCard pass={hero.pass} evening={hero.evening} />}
          {hero.kind === "evening" && <EveningHeroCard evening={hero.evening} />}
          {hero.kind === "empty" && <NothingUp />}
          {home.moreTickets.length > 0 && <MoreTickets tickets={home.moreTickets} />}
        </div>

        <div className="flex min-w-0 flex-col gap-8">
          {home.passes.map((p) => (
            <PassBlock key={p.id} pass={p} isHero={hero.kind === "pass" && hero.pass.id === p.id} />
          ))}

          {home.moreEvenings.length > 0 && (
            <section>
              <div className="mb-1 flex items-center justify-between gap-4">
                <h2 className={H2}>{t("moreEvenings")}</h2>
                <Link href="/app/kvallar" className={`flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`}>
                  {t("seeAll")}
                </Link>
              </div>
              <ul className="border-b border-[var(--usha-border)]">
                {home.moreEvenings.map((e) => (
                  <EveningListItem key={e.id} evening={e} />
                ))}
              </ul>
            </section>
          )}

          {extras}
        </div>
      </div>
    </div>
  );
}

function HeroImage({ src }: { src: string | null }) {
  // Saknas bild visas ingen. En lånad bild ur ett bildarkiv säger fel sak om kvällen.
  if (!src) return null;
  return (
    <div className="relative h-[150px] w-full sm:h-[260px]">
      <Image src={src} alt="" fill priority sizes="(max-width: 1024px) 100vw, 520px" className="object-cover" />
    </div>
  );
}

async function TicketCard({ ticket: x }: { ticket: HomeTicket }) {
  const t = await getTranslations("customerHome");
  const ts = await getTranslations("appStart");
  const { full, clock } = eveningDates(await getLocale());
  const when = x.time ? ts("when", { date: full(x.date), time: clock(x.time) }) : full(x.date);
  const canNavigate = !!x.location || (x.lat !== null && x.lng !== null);

  return (
    <section className={`${CARD} overflow-hidden`}>
      <HeroImage src={x.image} />
      <div className="px-[18px] pt-4">
        <h2 className="text-[21px] font-semibold leading-snug">{x.name || t("untitled")}</h2>
        <p className="mt-1.5 text-base text-[var(--usha-muted)]">{when}</p>
        {x.location && <p className="text-base text-[var(--usha-muted)]">{x.location}</p>}
        {x.guests > 1 && <p className="text-base text-[var(--usha-muted)]">{t("guests", { count: x.guests })}</p>}
      </div>
      {/* Rivlinjen: det här är en biljett, inte en annons. */}
      <div aria-hidden="true" className="relative my-[18px] border-t-2 border-dashed border-[var(--usha-border)]">
        <span className="absolute -left-2.5 -top-[11px] h-5 w-5 rounded-full bg-[var(--usha-black)]" />
        <span className="absolute -right-2.5 -top-[11px] h-5 w-5 rounded-full bg-[var(--usha-black)]" />
      </div>
      <div className="flex flex-col gap-2.5 px-[18px] pb-[18px]">
        <Link href={x.href} className={PRIMARY}>
          {t("showTicket")}
        </Link>
        {canNavigate && (
          <a
            href={buildMapsHref({ location: x.location, city: x.city, placeId: x.placeId, lat: x.lat, lng: x.lng })}
            target="_blank"
            rel="noopener noreferrer"
            className={`${SECONDARY} gap-2`}
          >
            <MapPin size={18} aria-hidden="true" />
            {t("directions")}
          </a>
        )}
      </div>
    </section>
  );
}

async function PassCard({ pass, evening }: { pass: HomePass; evening: NonNullable<HomePass["next"]> }) {
  const t = await getTranslations("customerHome");
  const ts = await getTranslations("appStart");
  const { full, clock } = eveningDates(await getLocale());
  const when = evening.time ? ts("when", { date: full(evening.date), time: clock(evening.time) }) : full(evening.date);

  return (
    <section className={`${CARD} overflow-hidden`}>
      <HeroImage src={evening.image} />
      <div className="px-[18px] pb-[18px] pt-4">
        <h2 className="text-[21px] font-semibold leading-snug">{evening.name}</h2>
        <p className="mt-1.5 text-base text-[var(--usha-muted)]">{when}</p>
        {evening.place && <p className="text-base text-[var(--usha-muted)]">{evening.place}</p>}
        {/* Klippet dras i dörren (lib/tickets/checkin.ts). Det går inte att boka en kväll med ett klipp. */}
        <p className="mt-3 text-base">{t("clipAtDoor")}</p>
        <div className="mt-[18px] flex flex-col gap-2.5">
          <Link href={pass.href} className={PRIMARY}>
            {t("showPass")}
          </Link>
          <Link href={evening.href} className={SECONDARY}>
            {t("viewEvening")}
          </Link>
        </div>
      </div>
    </section>
  );
}

async function PassBlock({ pass: p, isHero }: { pass: HomePass; isHero: boolean }) {
  const t = await getTranslations("customerHome");
  const locale = await getLocale();
  const { day } = eveningDates(locale);
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(p.names);
  const expires = p.expiresAt ? stockholmDay(new Date(p.expiresAt)) : null;
  const until = expires ? day(expires, { day: "numeric", month: "long", year: "numeric" }) : null;

  return (
    <section>
      <h2 className={H2}>{t("clipsLeft", { count: p.remaining })}</h2>
      <p className="mt-0.5 text-[15px] text-[var(--usha-muted)]">
        {[names, until && t("validUntil", { date: until })].filter(Boolean).join(" · ")}
      </p>
      {p.total <= MAX_DOTS ? (
        <div aria-hidden="true" className="mt-3 flex flex-wrap gap-2.5">
          {Array.from({ length: p.total }, (_, i) => (
            <span
              key={i}
              className={`h-7 w-7 rounded-full ${
                i < p.remaining
                  ? "bg-[var(--usha-gold)]"
                  : "border-2 border-dashed border-[color:color-mix(in_srgb,var(--usha-white)_30%,transparent)]"
              }`}
            />
          ))}
        </div>
      ) : (
        <div aria-hidden="true" className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--usha-border)]">
          <div className="h-full rounded-full bg-[var(--usha-gold)]" style={{ width: `${(p.remaining / p.total) * 100}%` }} />
        </div>
      )}
      {!isHero && (
        <div className="mt-3 flex flex-col">
          {p.next ? (
            <Link
              href={p.next.href}
              className="flex min-h-[48px] items-center justify-between gap-4 border-b border-[var(--usha-border)] py-2 text-[15px]"
            >
              <span>
                <span className="text-[var(--usha-muted)]">{t("nextWithPass")}</span>{" "}
                <span className="font-semibold">
                  {p.next.name}, {day(p.next.date, { day: "numeric", month: "long" })}
                </span>
              </span>
              <ArrowRight size={18} aria-hidden="true" className={`flex-none ${GOLD_TEXT}`} />
            </Link>
          ) : (
            <p className="py-2 text-[15px] text-[var(--usha-muted)]">{t("noEveningForPass")}</p>
          )}
          <Link href={p.href} className={`${SECONDARY} mt-3`}>
            {t("showPass")}
          </Link>
        </div>
      )}
    </section>
  );
}

async function MoreTickets({ tickets }: { tickets: HomeTicket[] }) {
  const t = await getTranslations("customerHome");
  const { day, clock } = eveningDates(await getLocale());
  const shown = tickets.slice(0, 3);
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-4">
        <h2 className={H2}>{t("moreTickets")}</h2>
        {tickets.length > shown.length && (
          <Link href="/app/tickets" className={`flex min-h-[44px] items-center text-[15px] font-medium ${GOLD_TEXT}`}>
            {t("allTickets", { count: tickets.length + 1 })}
          </Link>
        )}
      </div>
      <ul className="border-b border-[var(--usha-border)]">
        {shown.map((x) => (
          <li key={x.id} className="border-t border-[var(--usha-border)]">
            <Link href={x.href} className="flex min-h-[56px] items-center gap-3.5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold leading-snug">{x.name || t("untitled")}</span>
                <span className="mt-0.5 block text-sm text-[var(--usha-muted)]">
                  {[day(x.date, { weekday: "short", day: "numeric", month: "short" }), x.time && clock(x.time)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {x.off ? (
                <span className="text-sm font-semibold">{t(x.off)}</span>
              ) : (
                <ArrowRight size={18} aria-hidden="true" className={`flex-none ${GOLD_TEXT}`} />
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function NothingUp() {
  const t = await getTranslations("appStart");
  const th = await getTranslations("customerHome");
  return (
    <section className={`${CARD} flex flex-col gap-3 px-5 py-[22px]`}>
      <h2 className="text-[22px] font-semibold leading-tight">{t("emptyTitle")}</h2>
      <p className="mb-1.5 text-base text-[var(--usha-muted)]">{t("emptyBody")}</p>
      <Link href="/marketplace" className={SECONDARY}>
        {th("findCreators")}
      </Link>
    </section>
  );
}
