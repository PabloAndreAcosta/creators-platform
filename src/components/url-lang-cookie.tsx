"use client";

import { useEffect, useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { localeCookieToWrite } from "@/lib/i18n/url-lang-cookie";

// useLayoutEffect körs före Link-komponenternas förhämtning (passiva effekter),
// så cookien finns redan när de första RSC-anropen för nästa sida går iväg.
// På servern finns ingen layout-fas; React 18 varnar då, så vi byter dit.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Sparar ?lang=sv|en|es som språkval i webbläsaren, så att nästa sida utan
 * ?lang får samma språk. Ingen omladdning, ingen serveranrop: cookien läses
 * först vid nästa navigering. Logiken och varför den ligger i klienten:
 * lib/i18n/url-lang-cookie.ts.
 */
export function UrlLangCookie() {
  const pathname = usePathname();
  useIsoLayoutEffect(() => {
    const line = localeCookieToWrite(window.location.search, document.cookie);
    if (line) document.cookie = line;
  }, [pathname]);
  return null;
}
