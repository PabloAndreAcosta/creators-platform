"use client";

import { useState, useEffect, useRef } from "react";
import { Search, X, MapPin } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CATEGORY_LABELS } from "@/lib/categories";
import { organizerDisplayName } from "@/lib/listings/organizer";

interface SearchListing {
  id: string;
  title: string;
  category: string;
  price: number | null;
  user_id: string;
  organizer_name: string | null;
  profiles: { full_name: string | null } | null;
}

interface SearchCreator {
  id: string;
  full_name: string | null;
  category: string | null;
  location: string | null;
  avatar_url: string | null;
}

interface SearchPage {
  path: string;
  label: string;
  desc: string;
}

interface SearchBarProps {
  onSearch?: () => void;
}

export function SearchBar({ onSearch }: SearchBarProps) {
  const router = useRouter();
  const t = useTranslations("search");
  const ta = useTranslations("a11y");
  const [query, setQuery] = useState("");
  const [listings, setListings] = useState<SearchListing[]>([]);
  const [creators, setCreators] = useState<SearchCreator[]>([]);
  const [pages, setPages] = useState<SearchPage[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<NodeJS.Timeout>();

  useEffect(() => {
    if (query.length < 2) {
      setListings([]);
      setCreators([]);
      setPages([]);
      setOpen(false);
      return;
    }

    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data = await res.json();
        setListings(data.listings ?? []);
        setCreators(data.creators ?? []);
        setPages(data.pages ?? []);
        setOpen(true);
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(debounceRef.current);
  }, [query]);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const hasResults = listings.length > 0 || creators.length > 0 || pages.length > 0;

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && query.trim().length >= 2) {
      setOpen(false);
      onSearch?.();
      router.push(`/app/search?q=${encodeURIComponent(query.trim())}`);
    }
  }

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search
          size={16}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--usha-muted)]"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => query.length >= 2 && setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={t("placeholder")}
          className="w-full rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] pl-10 pr-10 py-3 text-sm text-[var(--usha-white)] placeholder:text-[var(--usha-muted)] focus:border-[var(--usha-gold)]/50 focus:outline-none"
        />
        {query && (
          <button
            onClick={() => { setQuery(""); setOpen(false); }}
            aria-label={ta("clearSearch")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--usha-muted)] hover:text-[var(--usha-white)]"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Dropdown */}
      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-[var(--usha-border)] bg-[var(--usha-card)] shadow-2xl">
          {loading && (
            <div className="px-4 py-3 text-center text-xs text-[var(--usha-muted)]">
              {t("searching")}
            </div>
          )}

          {!loading && !hasResults && query.length >= 2 && (
            <div className="px-4 py-6 text-center text-sm text-[var(--usha-muted)]">
              {t("noResults", { query })}
            </div>
          )}

          {/* Appens sidor */}
          {pages.length > 0 && (
            <div>
              <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--usha-muted)]">
                {t("pages")}
              </p>
              {pages.map((p) => (
                <Link
                  key={p.path}
                  href={p.path}
                  onClick={() => { setOpen(false); onSearch?.(); }}
                  className="block px-4 py-2.5 transition-colors hover:bg-[var(--usha-card-hover)]"
                >
                  <p className="truncate text-sm font-medium">{p.label}</p>
                  {p.desc && <p className="truncate text-[11px] text-[var(--usha-muted)]">{p.desc}</p>}
                </Link>
              ))}
            </div>
          )}

          {/* Creators */}
          {creators.length > 0 && (
            <div>
              <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--usha-muted)]">
                {t("creators")}
              </p>
              {creators.map((c) => (
                <Link
                  key={c.id}
                  href={`/creators/${c.id}`}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--usha-card-hover)]"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--usha-border)]">
                    <span className="text-xs font-bold text-[var(--usha-muted)]">
                      {(c.full_name || "?")[0]?.toUpperCase()}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {c.full_name || t("creator")}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-[var(--usha-muted)]">
                      {c.category && <span>{CATEGORY_LABELS[c.category] || c.category}</span>}
                      {c.location && (
                        <span className="flex items-center gap-0.5">
                          <MapPin size={9} />
                          {c.location}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {/* Listings */}
          {listings.length > 0 && (
            <div>
              <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--usha-muted)]">
                {t("eventsAndServices")}
              </p>
              {listings.map((l) => {
                return (
                  <Link
                    key={l.id}
                    href={`/creators/${l.user_id}?listing=${l.id}`}
                    onClick={() => setOpen(false)}
                    className="flex items-center justify-between px-4 py-2.5 transition-colors hover:bg-[var(--usha-card-hover)]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.title}</p>
                      <p className="text-[11px] text-[var(--usha-muted)]">
                        {organizerDisplayName(l, t("creator"))} · {CATEGORY_LABELS[l.category] || l.category}
                      </p>
                    </div>
                    {l.price != null && (
                      <span className="ml-3 shrink-0 text-xs font-semibold text-[var(--usha-gold)]">
                        {l.price} kr
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}

          {/* Link to full search */}
          {hasResults && (
            <Link
              href={`/app/search?q=${encodeURIComponent(query)}`}
              onClick={() => { setOpen(false); onSearch?.(); }}
              className="block border-t border-[var(--usha-border)] px-4 py-3 text-center text-xs font-medium text-[var(--usha-gold)] transition-colors hover:bg-[var(--usha-card-hover)]"
            >
              {t("viewAll")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
