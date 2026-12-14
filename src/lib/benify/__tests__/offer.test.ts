import { describe, expect, it } from "vitest";
import { BENIFEX_OFFER_URL, showBenifex } from "../offer";

describe("Benifex-erbjudandet", () => {
  it("länkar till erbjudande 47921 i Benifex", () => {
    expect(BENIFEX_OFFER_URL).toBe("https://www.benify.com/fps/goTo/global?goToPage=*benefit***47921");
  });

  it("visas för friskvårdsflaggade klippkort med pris", () => {
    expect(showBenifex({ wellness: true, price: 650 })).toBe(true);
  });

  it("visas inte för vanliga klippkort, gratiskort eller enstaka kvällar", () => {
    expect(showBenifex({ wellness: false, price: 650 })).toBe(false);
    expect(showBenifex({ wellness: true, price: 0 })).toBe(false);
    expect(showBenifex(null)).toBe(false);
    expect(showBenifex(undefined)).toBe(false);
  });
});
