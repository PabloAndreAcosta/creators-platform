import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import type { Translate } from "@/lib/i18n/server";
import { locales, type Locale } from "@/i18n/config";
import { EpassiPassEmail, epassiPassText, getEpassiPassSubject, type EpassiOutcome } from "@/components/emails/EpassiPass";

function translatorFor(locale: Locale): Translate {
  const messages = JSON.parse(readFileSync(join(process.cwd(), "src/i18n/messages", `${locale}.json`), "utf8"));
  const t = createTranslator({ locale, messages, namespace: "emails", onError: (e) => { throw e; } });
  const fn = ((key: string, params?: Record<string, string | number>) =>
    t(key as never, params as never) as unknown as string) as Translate;
  fn.has = (key: string) => messages.emails?.[key] != null;
  return fn;
}

const props = (locale: Locale, outcome: EpassiOutcome) => ({
  outcome,
  name: "Ana",
  cardName: "The Lab 10-kort",
  sessions: 10,
  expiresAt: outcome === "confirmed" ? new Date("2027-10-14T11:00:00Z") : null,
  ticketUrl: "https://usha.se/biljett/abc",
  t: translatorFor(locale),
  locale,
});

describe("Epassi-beskedet till köparen", () => {
  it("bekräftat: kort, giltighet och länk till biljetten", () => {
    const p = props("sv", "confirmed");
    expect(getEpassiPassSubject(p)).toBe("Ditt klippkort till The Lab är aktiverat");
    const text = epassiPassText(p);
    expect(text).toContain("Hej Ana!");
    expect(text).toContain("The Lab 10-kort");
    expect(text).toContain("14 oktober 2027");
    expect(text).toContain("https://usha.se/biljett/abc");
    expect(renderToStaticMarkup(createElement(EpassiPassEmail, p))).toContain('href="https://usha.se/biljett/abc"');
  });

  it("avvisat: ingen biljettlänk, ber köparen höra av sig", () => {
    const p = props("sv", "rejected");
    expect(getEpassiPassSubject(p)).toBe("Vi hittade ingen Epassi-betalning");
    const text = epassiPassText(p);
    expect(text).toContain("The Lab 10-kort");
    expect(text).not.toContain("/biljett/");
  });

  it.each(locales)("%s: alla nycklar finns", (locale) => {
    for (const outcome of ["confirmed", "rejected"] as const) {
      const p = props(locale, outcome);
      expect(getEpassiPassSubject(p)).toBeTruthy();
      expect(epassiPassText(p)).toContain("Ana");
    }
  });
});
