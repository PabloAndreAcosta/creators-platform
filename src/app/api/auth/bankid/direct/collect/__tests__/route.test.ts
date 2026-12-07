import { describe, it, expect, beforeEach, vi } from "vitest";

vi.hoisted(() => {
  process.env.BANKID_COOKIE_SECRET = "test-hemlighet-for-bankid";
});

const collect = vi.hoisted(() => vi.fn());
const existing = vi.hoisted(() => ({ value: null as null | { id: string } }));
const update = vi.hoisted(() => vi.fn());
const getUser = vi.hoisted(() => vi.fn());
const findTarget = vi.hoisted(() => vi.fn());
const signIn = vi.hoisted(() => vi.fn());
const finishSignIn = vi.hoisted(() => vi.fn());

vi.mock("@/lib/bankid/direct/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/bankid/direct/client")>()),
  bankIdCollect: (...a: unknown[]) => collect(...a),
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ allowed: true }), getRateLimitKey: () => "k" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => {
        const q = { eq: () => q, neq: () => q, maybeSingle: async () => ({ data: existing.value }) };
        return q;
      },
      update: (fields: unknown) => {
        update(fields);
        return { eq: async () => ({ error: null }) };
      },
    }),
  }),
}));
vi.mock("@/lib/bankid/login", () => ({ findBankIdLoginTarget: (...a: unknown[]) => findTarget(...a) }));
vi.mock("@/lib/bankid/session", () => ({
  signInServerSide: (...a: unknown[]) => signIn(...a),
  finishSignIn: (...a: unknown[]) => finishSignIn(...a),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));

import { NextRequest } from "next/server";
import { signCookieValue } from "@/lib/signicat/crypto";
import { sealOrder, type DirectOrder } from "@/lib/bankid/direct/order";
import { BankIdApiError } from "@/lib/bankid/direct/client";
import { POST } from "../route";

const baseOrder: DirectOrder = {
  sid: "direct:s1",
  orderRef: "ref-fran-cookien",
  qrStartToken: "qt",
  qrStartSecret: "qs",
  autoStartToken: "at",
  startedAt: Date.now(),
  nonce: "n1",
  uid: null,
};

function req(opts: { mode?: string; order?: Partial<DirectOrder>; body?: object; session?: object } = {}) {
  const session = signCookieValue(
    opts.session ?? { sessionId: "direct:s1", role: "creator", subcategory: "general", mode: opts.mode ?? "signup", next: null },
  );
  const order = sealOrder({ ...baseOrder, ...opts.order });
  return new NextRequest("https://usha.se/api/auth/bankid/direct/collect", {
    method: "POST",
    headers: { cookie: `bankid_session=${session}; bankid_order=${order}`, "content-type": "application/json" },
    body: JSON.stringify(opts.body ?? { launch: "qr" }),
  });
}

const complete = {
  orderRef: "ref-fran-cookien",
  status: "complete",
  completionData: { user: { personalNumber: "199001011234", name: "A B", givenName: "A", surname: "B" } },
};

describe("direkt BankID, collect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    existing.value = null;
    process.env.NEXT_PUBLIC_APP_URL = "https://usha.se";
  });

  it("frågar BankID om ordern i cookien, aldrig om en från klienten", async () => {
    collect.mockResolvedValue({ orderRef: "x", status: "pending", hintCode: "outstandingTransaction" });
    const res = await POST(req({ body: { launch: "qr", orderRef: "nagon-annans" } }));
    expect(collect).toHaveBeenCalledWith("ref-fran-cookien");
    expect(await res.json()).toEqual({ status: "pending", hintKey: "hintScanQr" });
  });

  it("utan order-cookie finns inget att hämta", async () => {
    const r = new NextRequest("https://usha.se/api/auth/bankid/direct/collect", { method: "POST", body: "{}" });
    const body = await (await POST(r)).json();
    expect(body.status).toBe("failed");
    expect(collect).not.toHaveBeenCalled();
  });

  it("klar registrering ger samma bankid_verified som Signicat-vägen", async () => {
    collect.mockResolvedValue(complete);
    const res = await POST(req());
    const body = await res.json();
    expect(body).toMatchObject({ status: "complete", redirect: "https://usha.se/signup?bankid=success" });
    expect(res.cookies.get("bankid_verified")?.value).toBeTruthy();
    expect(res.cookies.get("bankid_session")?.value).toBe("");
    expect(res.cookies.get("bankid_order")?.value).toBe("");
    expect(JSON.stringify(body)).not.toContain("199001011234");
  });

  it("spärren: personnumret på ett annat konto ger ?bankid=duplicate", async () => {
    collect.mockResolvedValue(complete);
    existing.value = { id: "annat-konto" };
    const body = await (await POST(req())).json();
    expect(body.redirect).toBe("https://usha.se/signup?bankid=duplicate");
  });

  it("spärren gäller också när ett befintligt konto verifierar sig", async () => {
    collect.mockResolvedValue(complete);
    existing.value = { id: "annat-konto" };
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const body = await (await POST(req({ mode: "add", order: { uid: "u1" } }))).json();
    expect(body.redirect).toBe("https://usha.se/dashboard/profile?bankid=duplicate");
    expect(update).not.toHaveBeenCalled();
  });

  it("läget add skriver samma fält som förut", async () => {
    collect.mockResolvedValue(complete);
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const body = await (await POST(req({ mode: "add", order: { uid: "u1" } }))).json();
    expect(body.redirect).toBe("https://usha.se/dashboard/profile?bankid=success");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ bankid_personal_number: expect.any(String), bankid_verified_at: expect.any(String), bankid_name: "A B", bankid_birth_date: "1990-01-01" }),
    );
  });

  it("en annan inloggad användare kan inte hämta ordern", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "inkraktare" } } });
    const body = await (await POST(req({ mode: "add", order: { uid: "u1" } }))).json();
    expect(body.status).toBe("failed");
    expect(collect).not.toHaveBeenCalled();
  });

  it("fel nonce avbryter", async () => {
    const body = await (await POST(req({ body: { launch: "app", nonce: "fel" } }))).json();
    expect(body.status).toBe("failed");
    expect(collect).not.toHaveBeenCalled();
  });

  it("användaren avbröt i appen → ?bankid=aborted", async () => {
    collect.mockResolvedValue({ orderRef: "x", status: "failed", hintCode: "userCancel" });
    const body = await (await POST(req())).json();
    expect(body).toMatchObject({ status: "failed", hintKey: "failUserCancel", redirect: "https://usha.se/signup?bankid=aborted" });
  });

  it("tillfälligt fel hos BankID: fortsätt fråga", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    collect.mockRejectedValue(new BankIdApiError(503, "maintenance"));
    const res = await POST(req());
    expect(await res.json()).toEqual({ status: "pending", hintKey: "failInternal" });
    expect(res.cookies.get("bankid_order")).toBeUndefined();
  });

  it("ordern finns inte längre: slut", async () => {
    collect.mockRejectedValue(new BankIdApiError(404, "notFound"));
    const body = await (await POST(req())).json();
    expect(body).toMatchObject({ status: "failed", redirect: "https://usha.se/signup?bankid=failed" });
  });

  it("utan order i login-läget: tillbaka till /login", async () => {
    const session = signCookieValue({ sessionId: "direct:s1", role: "customer", mode: "login", next: null });
    const r = new NextRequest("https://usha.se/api/auth/bankid/direct/collect", {
      method: "POST",
      headers: { cookie: `bankid_session=${session}` },
      body: "{}",
    });
    const body = await (await POST(r)).json();
    expect(body.redirect).toBe("https://usha.se/login?bankid=error");
  });

  it("login-läget: befintligt konto loggas in och går till next", async () => {
    collect.mockResolvedValue(complete);
    findTarget.mockResolvedValue({ ok: true, userId: "u1", email: "a@b.se", emailProven: true });
    const res = await POST(
      req({ session: { sessionId: "direct:s1", role: "customer", subcategory: "general", mode: "login", next: "/app/events" } }),
    );
    const body = await res.json();
    expect(body).toMatchObject({ status: "complete", redirect: "https://usha.se/app/events" });
    expect(findTarget).toHaveBeenCalledWith(expect.anything(), expect.any(String));
    expect(signIn).toHaveBeenCalledWith(expect.anything(), "a@b.se");
    expect(finishSignIn).toHaveBeenCalled();
  });

  it("login-läget: inget konto → skapa konto med bankid_verified", async () => {
    collect.mockResolvedValue(complete);
    findTarget.mockResolvedValue({ ok: false, reason: "no_account" });
    const res = await POST(req({ session: { sessionId: "direct:s1", role: null, mode: "login", next: null } }));
    expect((await res.json()).redirect).toBe("https://usha.se/signup/bankid");
    expect(res.cookies.get("bankid_verified")?.value).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  describe("vuxenspelen", () => {
    const games = { sessionId: "direct:s1", mode: "games", ret: "/spel/?kod=ABCDE" };
    beforeEach(() => {
      process.env.GAMES_AGE_SECRET = "hemligt";
    });

    it("vuxen får ett bevis tillbaka till spelet, utan databas", async () => {
      collect.mockResolvedValue(complete);
      const body = await (await POST(req({ session: games }))).json();
      expect(body.redirect).toMatch(/^https:\/\/ushagames\.se\/spel\/\?kod=ABCDE#legitimering=[\w-]+\.[\w-]+$/);
      expect(update).not.toHaveBeenCalled();
    });

    it("under 18 får inget bevis", async () => {
      const year = new Date().getFullYear() - 10;
      collect.mockResolvedValue({
        ...complete,
        completionData: { user: { personalNumber: `${year}01011234`, name: "A B", givenName: "A", surname: "B" } },
      });
      const body = await (await POST(req({ session: games }))).json();
      expect(body.redirect).toBe("https://ushagames.se/spel/?kod=ABCDE#legitimering-fel=under18");
    });

    it("avbrutet i appen → fel=avbrutet", async () => {
      collect.mockResolvedValue({ orderRef: "x", status: "failed", hintCode: "userCancel" });
      const body = await (await POST(req({ session: games }))).json();
      expect(body.redirect).toBe("https://ushagames.se/spel/?kod=ABCDE#legitimering-fel=avbrutet");
    });
  });
});
