import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { isSupabaseAuthCookie } from "@/lib/supabase/auth-cookies";
import { AUTH_COOKIE_NAME } from "@/lib/supabase/cookie-options";
import { CACHEABLE_PATHS, decidePublicCache } from "../public-pages";

/**
 * next.config.js sätter CDN-direktivet på funktionens svar och måste därför
 * spegla middlewarens regel. Om de glider isär kan en personlig rendering
 * cachas (direktiv utan omskrivning) eller en cachebar sida aldrig träffa.
 */
const require = createRequire(import.meta.url);

type Rule = { source: string; missing?: { type: string; key: string }[]; headers: { key: string; value: string }[] };

async function anonRules(): Promise<Rule[]> {
  const cfg = require("../../../../next.config.js");
  const rules: Rule[] = await cfg.headers();
  return rules.filter((r) => r.missing);
}

describe("next.config: CDN-direktiv för anonyma", () => {
  it("villkoren täcker allt som gör ett svar personligt", async () => {
    const rules = await anonRules();
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      const cookies = r.missing!.filter((m) => m.type === "cookie").map((m) => m.key);
      const queries = r.missing!.filter((m) => m.type === "query").map((m) => m.key);
      // Auth-cookien, chunkar och PKCE-verifierare — samma mönster som isSupabaseAuthCookie.
      const auth = cookies.filter(isSupabaseAuthCookie);
      expect(auth).toContain(AUTH_COOKIE_NAME);
      expect(auth).toContain(`${AUTH_COOKIE_NAME}.0`);
      expect(auth).toContain(`${AUTH_COOKIE_NAME}-code-verifier`);
      expect(cookies).toContain("usha-theme");
      for (const q of ["ref", "utm_source", "utm_medium", "utm_campaign"]) expect(queries).toContain(q);
      // ?lang=sv|en|es cachas; ogiltiga skickas vidare av middleware (testet nedan).
      expect(queries).not.toContain("lang");
      expect(r.headers.map((h) => h.key)).toContain("Vercel-CDN-Cache-Control");
      // Vercels gräns — deploy #531 föll på 21 villkor.
      expect(r.missing!.length).toBeLessThanOrEqual(16);
    }
  });

  it("källorna matchar exakt CACHEABLE_PATHS", async () => {
    const rules = await anonRules();
    const covered = new Set<string>();
    for (const r of rules) {
      if (r.source === "/") covered.add("/");
      const m = r.source.match(/^\/\((.+)\)$/);
      if (m) for (const p of m[1].split("|")) covered.add(`/${p}`);
    }
    expect([...covered].sort()).toEqual([...CACHEABLE_PATHS].sort());
  });

  it("direktiv bara där middleware skriver om eller skickar vidare, och omvänt", async () => {
    const queries = [
      "", "lang=sv", "lang=en", "lang=es", "lang=de", "lang=EN", "lang=", "lang=en&lang=es",
      "location=Stockholm", "lang=en&location=Stockholm", "ref=PABLO", "lang=en&ref=PABLO",
      "lang=de&ref=PABLO", "utm_source=ig", "lang=es&utm_campaign=x", "fbclid=abc&lang=en",
    ];
    const cookieSets = [
      [], ["usha-locale"], ["usha-theme"], [AUTH_COOKIE_NAME], [`${AUTH_COOKIE_NAME}.0`], ["usha-locale", "usha_consent"],
    ];
    const rules = await anonRules();
    for (const rule of rules) {
      // Inga värde-regex i villkoren: bara nyckelns närvaro avgör.
      for (const m of rule.missing!) expect(m).not.toHaveProperty("value");
    }
    const applies = (sp: URLSearchParams, cookies: string[]) =>
      !rules[0].missing!.some((m) => (m.type === "cookie" ? cookies.includes(m.key) : sp.has(m.key)));
    for (const pathname of CACHEABLE_PATHS) {
      for (const q of queries) {
        for (const cookieNames of cookieSets) {
          const sp = new URLSearchParams(q);
          const d = decidePublicCache({ method: "GET", pathname, searchParams: sp, cookieNames, locale: "sv" });
          const ctx = `${pathname}?${q} [${cookieNames.join(",")}]`;
          // Direktiv utan omskrivning vore en delad rendering med cookie-/Accept-Language-språk.
          if (applies(sp, cookieNames)) {
            expect(d.cacheable || (!d.cacheable && d.reason === "param:lang"), ctx).toBe(true);
          }
          if (d.cacheable) expect(applies(sp, cookieNames), ctx).toBe(true);
        }
      }
    }
  });

  it("språkversionerna får direktivet och adressens språk i nyckeln", async () => {
    const rules = await anonRules();
    for (const l of ["sv", "en", "es"]) {
      const sp = new URLSearchParams(`lang=${l}`);
      expect(rules[0].missing!.some((m) => (m.type === "cookie" ? m.key === "usha-locale" : sp.has(m.key)))).toBe(false);
      expect(decidePublicCache({ method: "GET", pathname: "/kalender", searchParams: sp, cookieNames: ["usha-locale"], locale: "en" })).toEqual({ cacheable: true, locale: l });
    }
  });

  it("varje väg som konfigurationen ger direktiv för är cachebar i middleware", async () => {
    for (const p of CACHEABLE_PATHS) {
      expect(decidePublicCache({ method: "GET", pathname: p, searchParams: new URLSearchParams(), cookieNames: ["usha-locale"], locale: "sv" })).toMatchObject({ cacheable: true });
    }
  });
});
