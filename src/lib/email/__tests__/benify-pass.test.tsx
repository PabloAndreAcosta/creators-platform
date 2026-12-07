import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import type { Translate } from "@/lib/i18n/server";
import type { Locale } from "@/i18n/config";
import { BenifyPassEmail, benifyPassText, getBenifyPassSubject } from "@/components/emails/BenifyPass";
import { WithdrawalReceipt, WithdrawalSellerNotice } from "@/components/emails/Withdrawal";

function translatorFor(locale: Locale): Translate {
  const messages = JSON.parse(readFileSync(join(process.cwd(), "src/i18n/messages", `${locale}.json`), "utf8"));
  const t = createTranslator({ locale, messages, namespace: "emails", onError: (e) => { throw e; } });
  const fn = ((key: string, params?: Record<string, string | number>) =>
    t(key as never, params as never) as unknown as string) as Translate;
  fn.has = (key: string) => messages.emails?.[key] != null;
  return fn;
}

const props = (locale: Locale) => ({
  name: "Anna",
  cardName: "The Lab 10-kort",
  sessions: 10,
  priceOre: 104000,
  purchasedAt: new Date("2026-12-03T11:00:00Z"),
  orderNo: "BEN-123",
  expiresAt: new Date("2027-10-03T11:00:00Z"),
  ticketUrl: "https://usha.se/biljett/abc",
  withdrawalLastDay: "2026-12-17",
  formUrl: "https://usha.se/angerblankett",
  t: translatorFor(locale),
  locale,
});

describe("Benify-bekräftelsen (2 kap. 4 §)", () => {
  it("svenska: juristens text med alla uppgifter ifyllda", () => {
    const p = props("sv");
    expect(getBenifyPassSubject(p.t)).toBe("Ditt klippkort till The Lab – köpt via Benify");
    const text = benifyPassText(p).replace(/[\u00a0\u202f]/g, " ");
    expect(text).toContain("Hej Anna!");
    expect(text).toContain("Kort: The Lab 10-kort, 10 kvällar");
    expect(text).toContain("Pris: 1 040 kr inkl. moms, betalt via Benify den 3 december 2026 (order BEN-123)");
    expect(text).toContain("Gäller till och med: 3 oktober 2027");
    expect(text).toContain("Säljare: Usha AB, org.nr 559401-8326");
    expect(text).toContain("Sista dag att ångra köpet är 17 december 2026.");
    expect(text).toContain("knappen Ångra köpet på kortet (https://usha.se/biljett/abc)");
    expect(text).toContain("Tryck Börja använda kortet nu på kortet.");
    expect(text).toContain("Villkor: usha.se/terms (punkt 5). Integritetspolicy: usha.se/privacy");
  });

  it("länkar kortet och standardformuläret i HTML", () => {
    const html = renderToStaticMarkup(createElement(BenifyPassEmail, props("sv")));
    expect(html).toContain('href="https://usha.se/angerblankett"');
    expect(html).toContain(">Konsumentverkets standardformulär för ånger</a>");
    expect(html).toContain('href="https://usha.se/biljett/abc"');
  });

  it("engelska och spanska renderar utan saknade nycklar, med formuläret länkat", () => {
    for (const loc of ["en", "es"] as const) {
      const html = renderToStaticMarkup(createElement(BenifyPassEmail, props(loc)));
      expect(html).toContain('href="https://usha.se/angerblankett"');
      expect(benifyPassText(props(loc))).toContain("BEN-123");
    }
    expect(benifyPassText(props("en"))).toContain("The last day to withdraw is 17 December 2026.");
  });
});

describe("ångermejlen för Benify", () => {
  const base = {
    recipientName: "Anna",
    serviceName: "The Lab 10-kort",
    bookingCode: "USH-11111111",
    receivedAt: new Date("2026-12-05T10:00:00Z"),
    refundOre: 104000,
    refundMethod: "manual" as const,
    paymentMethodLabel: "Benify",
    refundDueAt: new Date("2026-12-19T10:00:00Z"),
    benifyOrder: "BEN-123",
    locale: "sv" as const,
    t: translatorFor("sv"),
  };
  it("köparen får veta att pengarna går tillbaka via Benify", () => {
    const html = renderToStaticMarkup(createElement(WithdrawalReceipt, base));
    expect(html).toContain("Pengarna går tillbaka via Benify till samma förmånssaldo eller betalsätt som du använde, senast 19 december 2026.");
  });
  it("säljaren ska kreditera ordern i Benify", () => {
    const html = renderToStaticMarkup(createElement(WithdrawalSellerNotice, { ...base, buyerName: "Anna" }));
    expect(html).toContain("Kreditera ordern i Benify senast 19 december 2026.");
    expect(html).toContain("order BEN-123");
  });
});
