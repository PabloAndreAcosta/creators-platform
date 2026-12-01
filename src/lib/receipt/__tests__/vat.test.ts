import { describe, it, expect } from "vitest";
import { receiptVat, formatVatPercent, formatOreAsSek } from "../vat";

describe("receiptVat — momsen ur ett belopp inklusive moms", () => {
  it("The Lab: 130 kr @ 6 % → 7,36 kr moms, 122,64 kr exkl.", () => {
    expect(receiptVat(13000, 0.06)).toEqual({ rate: 0.06, vatOre: 736, netOre: 12264 });
  });

  it("zouk utan egen sats: 120 kr @ standard 25 % → 24,00 kr moms", () => {
    expect(receiptVat(12000, null)).toEqual({ rate: 0.25, vatOre: 2400, netOre: 9600 });
  });

  it("läser satsen som text, så som numeric kommer från databasen", () => {
    expect(receiptVat(13000, "0.06")?.vatOre).toBe(736);
    expect(receiptVat(12000, "0.25")?.vatOre).toBe(2400);
  });

  it("tom eller trasig sats faller tillbaka på 25 %", () => {
    expect(receiptVat(12000, undefined)?.rate).toBe(0.25);
    expect(receiptVat(12000, "")?.rate).toBe(0.25);
    expect(receiptVat(12000, "abc")?.rate).toBe(0.25);
    expect(receiptVat(12000, 1.5)?.rate).toBe(0.25);
  });

  it("0 % ger en momsrad på noll, inte standardsatsen", () => {
    expect(receiptVat(10000, 0)).toEqual({ rate: 0, vatOre: 0, netOre: 10000 });
  });

  it("avrundar till närmaste öre", () => {
    // 100 kr @ 6 %: 10000 × 6/106 = 566,04 → 566
    expect(receiptVat(10000, 0.06)?.vatOre).toBe(566);
    // 1 kr @ 6 %: 100 × 6/106 = 5,66 → 6
    expect(receiptVat(100, 0.06)?.vatOre).toBe(6);
    // 99 kr @ 25 %: 9900 / 5 = 1980 exakt
    expect(receiptVat(9900, 0.25)?.vatOre).toBe(1980);
    // 12 kr @ 12 %: 1200 × 12/112 = 128,57 → 129
    expect(receiptVat(1200, 0.12)?.vatOre).toBe(129);
  });

  it("moms + exkl. moms är alltid exakt beloppet", () => {
    for (const ore of [100, 999, 13000, 12345, 260000]) {
      for (const rate of [0.06, 0.12, 0.25, null]) {
        const v = receiptVat(ore, rate)!;
        expect(v.vatOre + v.netOre).toBe(ore);
      }
    }
  });

  it("gratis, okänt eller negativt belopp: ingen momsrad", () => {
    expect(receiptVat(0, 0.06)).toBeNull();
    expect(receiptVat(null, 0.06)).toBeNull();
    expect(receiptVat(undefined, 0.25)).toBeNull();
    expect(receiptVat(-500, 0.25)).toBeNull();
    expect(receiptVat(Number.NaN, 0.25)).toBeNull();
  });
});

describe("formatering på kvittot", () => {
  it("satsen som procent", () => {
    expect(formatVatPercent(0.06)).toBe("6");
    expect(formatVatPercent(0.25)).toBe("25");
    expect(formatVatPercent(0.125)).toBe("12,5");
  });

  it("ören som kronor med två decimaler", () => {
    expect(formatOreAsSek(736)).toBe("7,36");
    expect(formatOreAsSek(2400)).toBe("24,00");
    expect(formatOreAsSek(12264).replace(/\s/g, " ")).toBe("122,64");
    expect(formatOreAsSek(123456).replace(/\s/g, " ")).toBe("1 234,56");
  });
});
