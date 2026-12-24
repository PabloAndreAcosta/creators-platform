"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

/**
 * Tillbaka-rad överst på en kväll i butiksappen, och på biljettsidan i appen
 * och för den som är inloggad. En iPhone har ingen tillbakaknapp, och sidorna
 * har ingen meny: utan raden var den lilla brickan på affischen enda vägen ut.
 *
 * Renderas av servern efter user agent eller inloggning. Det går eftersom de
 * två sidorna aldrig cachas (de läser inloggningen). Lägg den inte på en sida i
 * CACHEABLE_PATHS.
 */
export function NativeBackBar({ label, fallback }: { label: string; fallback: string }) {
  const router = useRouter();

  function goBack() {
    // Öppnades kvällen direkt ur en länk finns ingenting att gå tillbaka till.
    if (window.history.length <= 1) return router.replace(fallback);
    // Annars bakåt, så att listan står där man lämnade den. Historiken kan ha
    // fler steg fast alla ligger framåt; då händer inget, och reserven tar vid.
    const here = window.location.href;
    router.back();
    window.setTimeout(() => {
      if (window.location.href === here) router.replace(fallback);
    }, 500);
  }

  return (
    <div className="sticky top-0 z-30 border-b border-[var(--usha-border)] bg-[var(--usha-black)] pt-[env(safe-area-inset-top,0px)]">
      <button
        type="button"
        onClick={goBack}
        className="flex min-h-[48px] items-center gap-1 pl-3 pr-5 text-[15px] font-medium"
      >
        <ChevronLeft size={22} aria-hidden="true" />
        {label}
      </button>
    </div>
  );
}
