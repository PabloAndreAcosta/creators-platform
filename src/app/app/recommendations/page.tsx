"use client";

import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { Loader2, MapPin, Calendar, Sparkles } from "lucide-react";
import Link from "next/link";
import { MatchingOnboardingModal } from "@/components/matching/onboarding-modal";
import { FavoriteButton } from "@/components/favorite-button";

interface RecommendedEvent {
  id: string;
  title: string;
  category: string;
  price: number | null;
  event_date: string | null;
  event_location: string | null;
  image_url: string | null;
  creator_id: string;
  profiles: { full_name: string | null } | null;
}

export default function RecommendationsPage() {
  const t = useTranslations("recommendationsPage");
  const [events, setEvents] = useState<RecommendedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState<ComponentProps<typeof MatchingOnboardingModal>["initial"]>(null);
  const tRec = useTranslations("recommendations");

  const load = useCallback(() => {
    fetch("/api/recommendations?limit=20")
      .then((r) => r.json())
      .then((data) => setEvents(data.recommendations ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => load(), [load]);

  // Preferenserna styr förslagen här. Rutan låg förut på startsidan.
  async function openPrefs() {
    try {
      const res = await fetch("/api/preferences");
      if (res.ok) setPrefs((await res.json()).preferences ?? null);
    } catch {
      // Rutan öppnas tom.
    }
    setPrefsOpen(true);
  }

  return (
    <div className="px-4 py-6 space-y-6 md:max-w-3xl md:mx-auto">
      <div className="flex items-center gap-3">
        <Sparkles size={24} className="text-[var(--usha-gold)]" />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-xs text-[var(--usha-muted)]">
            {t("subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={openPrefs}
          className="ml-auto min-h-[44px] rounded-xl border border-[var(--usha-border)] px-4 text-sm font-medium transition hover:border-[var(--usha-gold)]"
        >
          {tRec("editPrefs")}
        </button>
      </div>
      <MatchingOnboardingModal open={prefsOpen} onClose={() => setPrefsOpen(false)} onSaved={load} initial={prefs} />

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={24} className="animate-spin text-[var(--usha-muted)]" />
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--usha-border)] py-16 text-center">
          <Sparkles size={32} className="mx-auto mb-3 text-[var(--usha-muted)]" />
          <p className="text-sm text-[var(--usha-muted)]">
            {t("emptyState")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {events.map((event) => (
            <div
              key={event.id}
              className="group overflow-hidden rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] transition hover:border-[var(--usha-gold)]/20"
            >
              {/* Image */}
              <div className="relative h-36 bg-gradient-to-br from-[var(--usha-gold)]/10 to-[var(--usha-accent)]/10">
                {event.image_url ? (
                  <img
                    src={event.image_url}
                    alt={event.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <Calendar size={24} className="text-[var(--usha-muted)]" />
                  </div>
                )}
                <div className="absolute right-2 top-2">
                  <FavoriteButton listingId={event.id} isLoggedIn />
                </div>
              </div>

              {/* Info */}
              <Link href={`/creators/${event.creator_id}`} className="block p-4">
                <h3 className="mb-1 truncate text-sm font-semibold group-hover:text-[var(--usha-gold)]">
                  {event.title}
                </h3>
                <div className="flex items-center gap-2 text-xs text-[var(--usha-muted)]">
                  {event.profiles?.full_name && (
                    <span>{event.profiles.full_name}</span>
                  )}
                  <span>{event.category}</span>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  {event.price != null ? (
                    <span className="text-xs font-semibold text-[var(--usha-gold)]">
                      {event.price} SEK
                    </span>
                  ) : (
                    <span className="text-xs text-green-400">{t("free")}</span>
                  )}
                  {event.event_location && (
                    <span className="flex items-center gap-0.5 text-[10px] text-[var(--usha-muted)]">
                      <MapPin size={10} />
                      {event.event_location}
                    </span>
                  )}
                </div>
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
