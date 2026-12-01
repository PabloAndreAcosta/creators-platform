import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { readFileSync } from "fs";
import { join } from "path";
import BookingConfirmation from "@/components/emails/BookingConfirmation";
import type { Translate } from "@/lib/i18n/server";
import type { Locale } from "@/i18n/config";
import { receiptVat, type ReceiptVat } from "@/lib/receipt/vat";

/**
 * Kvittot måste bära beloppet.
 *
 * Det gjorde det inte förrän 2026-10-01: bekräftelsen hade tjänst, datum,
 * säljare, org.nr och momsnotering — men ingenstans vad kunden betalat. Ett
 * kvitto utan summa går inte att lämna in till en arbetsgivare för
 * friskvårdsersättning, och duger inte som underlag vid en reklamation.
 */

const SELLER = { name: "Usha AB", orgNumber: "559401-8326", vatNote: "Moms ingår i priset." };

function t(locale: Locale): Translate {
  const messages = JSON.parse(readFileSync(join(process.cwd(), `src/i18n/messages/${locale}.json`), "utf8"));
  return createTranslator({ locale, messages, namespace: "emails" }) as unknown as Translate;
}

function render(amountOre: number | null | undefined, locale: Locale = "sv", vat?: ReceiptVat | null) {
  return renderToStaticMarkup(
    createElement(BookingConfirmation, {
      customerName: "Pau",
      serviceName: "The Lab",
      scheduledAt: new Date("2026-10-01T17:00:00Z"),
      creatorName: "Usha",
      seller: SELLER,
      amountOre,
      vat,
      t: t(locale),
      locale,
    })
  );
}

describe("beloppet på kvittot", () => {
  it("skrivs ut i kronor", () => {
    expect(render(20000)).toContain("200");
  });

  it("avrundar ören till hela kronor utan att tappa beloppet", () => {
    // 12 345 ören = 123,45 kr. Kvittot visar hela kronor, som Stripe-kvittot.
    expect(render(12345)).toContain("123");
  });

  it("säger uttryckligen Gratis vid noll — inte tom rad", () => {
    // "0 kr" och ingenting alls ser likadant ut för den som letar efter
    // summan. Ordet gör det entydigt att biljetten var gratis.
    const html = render(0);
    expect(html).toContain("Gratis");
  });

  it("utelämnar raden helt när beloppet är okänt", () => {
    // Hellre ingen rad än en påhittad nolla: en manuell bokning som inte vet
    // vad som betalats ska inte påstå att den var gratis.
    const html = render(undefined);
    expect(html).not.toContain("Betalat");
    expect(html).not.toContain("Gratis");
  });

  it("står kvar på engelska och spanska", () => {
    expect(render(20000, "en")).toContain("Paid");
    expect(render(20000, "es")).toContain("Pagado");
  });
});

describe("momsen på Swish-kvittot", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("The Lab, 130 kr @ 6 %: Varav moms 6 %: 7,36 kr och exkl. moms 122,64 kr", () => {
    const html = text(render(13000, "sv", receiptVat(13000, 0.06)));
    expect(html).toContain("Betalat: 130 kr");
    expect(html).toContain("Varav moms 6 %: 7,36 kr");
    expect(html).toContain("Belopp exkl. moms: 122,64 kr");
  });

  it("zouk utan egen sats, 120 kr @ 25 %: Varav moms 25 %: 24,00 kr", () => {
    const html = text(render(12000, "sv", receiptVat(12000, null)));
    expect(html).toContain("Varav moms 25 %: 24,00 kr");
    expect(html).toContain("Belopp exkl. moms: 96,00 kr");
  });

  it("gratis: ingen momsrad", () => {
    const html = render(0, "sv", receiptVat(0, 0.06));
    expect(html).toContain("Gratis");
    expect(html).not.toContain("moms 6");
    expect(html).not.toContain("exkl. moms");
  });

  it("utan vat (Stripe-vägen): ingen momsrad, mejlet som förut", () => {
    const html = render(13000);
    expect(html).not.toContain("Varav moms");
    expect(html).not.toContain("exkl. moms");
  });

  it("står på engelska och spanska", () => {
    expect(text(render(13000, "en", receiptVat(13000, 0.06)))).toContain("Of which VAT 6%: 7,36 SEK");
    expect(text(render(13000, "es", receiptVat(13000, 0.06)))).toContain("IVA 6 %: 7,36 SEK");
  });
});
