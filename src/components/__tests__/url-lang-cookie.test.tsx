// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

let pathname = "/kalender";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { UrlLangCookie } from "../url-lang-cookie";

function clearCookies() {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (name) document.cookie = `${name}=;path=/;max-age=0`;
  }
}

function localeCookie() {
  return document.cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith("usha-locale="))?.split("=")[1];
}

// happy-dom lägger cookie-accessorn någonstans i prototypkedjan; leta upp den.
function countCookieWrites() {
  let proto: object | null = document;
  let desc: PropertyDescriptor | undefined;
  while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, "cookie"))) proto = Object.getPrototypeOf(proto);
  const state = { count: 0, restore: () => {} };
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => desc!.get!.call(document),
    set: (v: string) => {
      state.count++;
      desc!.set!.call(document, v);
    },
  });
  state.restore = () => {
    delete (document as unknown as Record<string, unknown>).cookie;
  };
  return state;
}

describe("<UrlLangCookie />", () => {
  let root: Root;
  let container: HTMLElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    clearCookies();
    pathname = "/kalender";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.history.replaceState(null, "", "/");
  });

  function mountAt(url: string) {
    window.history.replaceState(null, "", url);
    act(() => root.render(<UrlLangCookie />));
  }

  it("sparar giltigt ?lang i cookien utan att röra adressen", () => {
    mountAt("/kalender?lang=en");
    expect(localeCookie()).toBe("en");
    expect(window.location.search).toBe("?lang=en");
    expect(container.innerHTML).toBe("");
  });

  it("byter ett annat sparat språk", () => {
    document.cookie = "usha-locale=sv;path=/";
    mountAt("/kalender?lang=es");
    expect(localeCookie()).toBe("es");
  });

  it("rör inte cookien för ogiltigt, versaler eller dubbelt lang", () => {
    document.cookie = "usha-locale=sv;path=/";
    mountAt("/kalender?lang=de");
    expect(localeCookie()).toBe("sv");
    act(() => root.unmount());
    root = createRoot(container);
    mountAt("/kalender?lang=EN");
    expect(localeCookie()).toBe("sv");
    act(() => root.unmount());
    root = createRoot(container);
    mountAt("/kalender?lang=en&lang=es");
    expect(localeCookie()).toBe("sv");
  });

  it("skriver bara när värdet skiljer sig", () => {
    document.cookie = "usha-locale=en;path=/";
    const writes = countCookieWrites();
    mountAt("/kalender?lang=en");
    expect(writes.count).toBe(0);
    writes.restore();
    // Kontroll att räknaren faktiskt ser skrivningar.
    const again = countCookieWrites();
    act(() => root.unmount());
    root = createRoot(container);
    mountAt("/kalender?lang=es");
    expect(again.count).toBe(1);
    again.restore();
  });

  it("kör igen när sidan byts", () => {
    mountAt("/kalender");
    expect(localeCookie() || undefined).toBeUndefined();
    window.history.replaceState(null, "", "/om?lang=es");
    pathname = "/om";
    act(() => root.render(<UrlLangCookie />));
    expect(localeCookie()).toBe("es");
  });
});
