import { describe, it, expect } from "vitest";
import { isMobileUA, loadSwishContact, saveSwishContact, swishNextStep, SWISH_EMAIL_KEY, SWISH_NAME_KEY } from "../handoff";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("swishNextStep", () => {
  const ticketUrl = "/biljett/abc";
  it("mobil med appUrl: öppna Swish-appen direkt", () => {
    expect(swishNextStep({ ticketUrl, appUrl: "swish://x" }, true)).toEqual({ kind: "app", appUrl: "swish://x", ticketUrl });
  });
  it("dator med appUrl: biljettsidan med QR direkt", () => {
    expect(swishNextStep({ ticketUrl, appUrl: "swish://x" }, false)).toEqual({ kind: "page", url: "/biljett/abc?betala=1" });
  });
  it("utan appUrl (Företag eller misslyckad start): biljettsidan som förut, även på mobil", () => {
    expect(swishNextStep({ ticketUrl }, true)).toEqual({ kind: "page", url: ticketUrl });
    expect(swishNextStep({ ticketUrl, appUrl: null }, false)).toEqual({ kind: "page", url: ticketUrl });
  });
  it("ticketUrl med query får &", () => {
    expect(swishNextStep({ ticketUrl: "/biljett/abc?x=1", appUrl: "swish://x" }, false)).toEqual({ kind: "page", url: "/biljett/abc?x=1&betala=1" });
  });
});

describe("Swish-kontakt i localStorage", () => {
  it("sparar och läser e-post och namn", () => {
    const s = mem();
    saveSwishContact({ email: " gast@example.com ", name: " Ana " }, s);
    expect(s.m.get(SWISH_EMAIL_KEY)).toBe("gast@example.com");
    expect(s.m.get(SWISH_NAME_KEY)).toBe("Ana");
    expect(loadSwishContact(s)).toEqual({ email: "gast@example.com", name: "Ana" });
  });
  it("tom e-post sparas inte", () => {
    const s = mem();
    saveSwishContact({ email: "  ", name: "Ana" }, s);
    expect(s.m.size).toBe(0);
  });
  it("blockerad lagring kastar aldrig", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadSwishContact(broken)).toEqual({ email: "", name: "" });
    expect(() => saveSwishContact({ email: "a@b.se", name: "" }, broken)).not.toThrow();
    expect(loadSwishContact(null)).toEqual({ email: "", name: "" });
  });
});

describe("isMobileUA", () => {
  it("känner igen iPhone, Android och iPad som Mac", () => {
    expect(isMobileUA("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe(true);
    expect(isMobileUA("Mozilla/5.0 (Linux; Android 14; SM-S911B)")).toBe(true);
    expect(isMobileUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isMobileUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
  });
});
