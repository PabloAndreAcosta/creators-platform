import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: vi.fn(async () => ({ response: NextResponse.next(), clearHostOnly: [] })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: vi.fn() }) }));

import { middleware } from "@/middleware";
import { AUTH_COOKIE_NAME } from "@/lib/supabase/cookie-options";
import { CACHEABLE_PATHS, decidePublicCache } from "../public-pages";
import { ALL_EVENINGS_PATH, NATIVE_START_PATH } from "../native-start";

const WEBB = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const APP = `${WEBB} UshaPlatformApp`;

const anrop = (path: string, ua: string, cookie?: string, method = "GET") =>
  middleware(
    new NextRequest(`https://usha.se${path}`, {
      method,
      headers: { "user-agent": ua, "accept-language": "sv", ...(cookie ? { cookie } : {}) },
    }),
  );

describe("startsidan: appen och webben får aldrig varandras sida", () => {
  beforeEach(() => vi.clearAllMocks());

  it("appen skickas till /start, aldrig till den cachade värvningssidan", async () => {
    for (const cookie of [undefined, `${AUTH_COOKIE_NAME}=x`, "usha-theme=dark"]) {
      const res = await anrop("/", APP, cookie);
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://usha.se/start");
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    }
  });

  it("omdirigeringen får inte sparas i någon cache", async () => {
    const res = await anrop("/", APP);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cdn-cache-control")).toBe("no-store");
    expect(res.headers.get("vercel-cdn-cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("webbläsaren får startsidan ur samma cachenyckel som förut", async () => {
    const res = await anrop("/", WEBB);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://usha.se/?_anon=sv");
  });

  it("inga anrop från appen når någonsin cachenyckeln för startsidan", async () => {
    for (const q of ["", "?lang=en", "?_anon=sv", "?lang=de", "?fbclid=1", "?ref=PABLO", "?utm_source=ig"]) {
      const res = await anrop(`/${q}`, APP);
      expect(new URL(res.headers.get("location")!).pathname, q).toBe("/start");
      expect(res.headers.get("x-middleware-rewrite"), q).toBeNull();
    }
  });

  it("språk och partnerkod följer med, _anon gör det inte", async () => {
    const res = await anrop("/?lang=en&ref=PABLO&_anon=sv", APP);
    expect(res.headers.get("location")).toBe("https://usha.se/start?lang=en&ref=PABLO");
  });

  it("appens övriga sidor rörs inte", async () => {
    expect((await anrop("/upplevelser", APP)).headers.get("x-middleware-rewrite")).toContain("/upplevelser?_anon=sv");
    expect((await anrop("/start", APP)).status).toBe(200);
    expect((await anrop("/", APP, undefined, "POST")).headers.get("location")).toBeNull();
  });

  it("/start cachas aldrig", async () => {
    expect(CACHEABLE_PATHS.has(NATIVE_START_PATH)).toBe(false);
    expect(
      decidePublicCache({ method: "GET", pathname: "/start", searchParams: new URLSearchParams(), cookieNames: [], locale: "sv" }),
    ).toMatchObject({ cacheable: false });
    expect((await anrop("/start", WEBB)).headers.get("vercel-cdn-cache-control")).toBeNull();
  });

  it("appens lista har egen adress som aldrig cachas", async () => {
    expect(CACHEABLE_PATHS.has(ALL_EVENINGS_PATH)).toBe(false);
    for (const ua of [APP, WEBB]) {
      const res = await anrop(ALL_EVENINGS_PATH, ua);
      expect(res.status).toBe(200);
      expect(res.headers.get("vercel-cdn-cache-control")).toBeNull();
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    }
  });

  it("webbens /upplevelser ger samma cachenyckel för app och webbläsare", async () => {
    const [app, webb] = await Promise.all([anrop("/upplevelser", APP), anrop("/upplevelser", WEBB)]);
    expect(app.headers.get("x-middleware-rewrite")).toBe(webb.headers.get("x-middleware-rewrite"));
  });

  it("kvällens sida cachas inte, så den får anpassas efter appen", () => {
    // Tillbaka-raden (native-back-bar.tsx) renderas efter user agent på servern.
    // Läggs /event till i cachen måste raden bort först.
    for (const p of ["/event/the-lab-torsdag", "/event/x"]) {
      expect(
        decidePublicCache({ method: "GET", pathname: p, searchParams: new URLSearchParams(), cookieNames: [], locale: "sv" }),
      ).toMatchObject({ cacheable: false, reason: "path" });
    }
    expect([...CACHEABLE_PATHS].some((p) => p.startsWith("/event"))).toBe(false);
  });
});
