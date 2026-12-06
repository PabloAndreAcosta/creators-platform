import { describe, it, expect } from "vitest";
import { localeCookieToWrite, readLocaleCookie, urlLangFromSearch, LOCALE_COOKIE_MAX_AGE } from "../url-lang-cookie";

describe("urlLangFromSearch", () => {
  it("tar ett giltigt, ensamt lang", () => {
    expect(urlLangFromSearch("?lang=en")).toBe("en");
    expect(urlLangFromSearch("?lang=es&x=1")).toBe("es");
    expect(urlLangFromSearch("?fbclid=abc&lang=sv")).toBe("sv");
  });
  it("avvisar ogiltigt, versaler, tomt och dubbelt (samma regel som decidePublicCache)", () => {
    expect(urlLangFromSearch("")).toBeNull();
    expect(urlLangFromSearch("?lang=de")).toBeNull();
    expect(urlLangFromSearch("?lang=EN")).toBeNull();
    expect(urlLangFromSearch("?lang=")).toBeNull();
    expect(urlLangFromSearch("?lang=en&lang=es")).toBeNull();
    expect(urlLangFromSearch("?lang=en&lang=en")).toBeNull();
  });
});

describe("readLocaleCookie", () => {
  it("hittar usha-locale bland andra cookies", () => {
    expect(readLocaleCookie("a=1; usha-locale=es; b=2")).toBe("es");
    expect(readLocaleCookie("usha-locale-x=en; a=1")).toBeNull();
    expect(readLocaleCookie("")).toBeNull();
  });
});

describe("localeCookieToWrite", () => {
  const line = (l: string) => `usha-locale=${l};path=/;max-age=${LOCALE_COOKIE_MAX_AGE};samesite=lax`;

  it("skriver när cookien saknas eller skiljer sig, med serverns attribut", () => {
    expect(localeCookieToWrite("?lang=en", "")).toBe(line("en"));
    expect(localeCookieToWrite("?lang=en", "usha-locale=sv")).toBe(line("en"));
    expect(LOCALE_COOKIE_MAX_AGE).toBe(60 * 60 * 24 * 365);
  });
  it("skriver inget när cookien redan stämmer", () => {
    expect(localeCookieToWrite("?lang=en", "usha-locale=en")).toBeNull();
  });
  it("skriver inget för ogiltigt eller dubbelt lang, eller utan lang", () => {
    expect(localeCookieToWrite("?lang=de", "usha-locale=sv")).toBeNull();
    expect(localeCookieToWrite("?lang=en&lang=es", "")).toBeNull();
    expect(localeCookieToWrite("?x=1", "")).toBeNull();
  });
});
