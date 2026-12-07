import { describe, it, expect } from "vitest";
import { qrAuthCode, qrData, qrSeconds } from "../qr";

// Testvektorer ur BankID:s dokumentation (developers.bankid.com, QR-kod).
const token = "67df3917-fa0d-44e5-b327-edcc928297f8";
const secret = "d28db9a7-4cde-429e-a983-359be676944c";

describe("animerad QR-kod", () => {
  it("räknar qrAuthCode som HMAC-SHA256 av sekunderna", () => {
    expect(qrAuthCode(secret, 0)).toBe("dc69358e712458a66a7525beef148ae8526b1c71610eff2c16cdffb4cdac9bf8");
    expect(qrAuthCode(secret, 1)).toBe("949d559bf23403952a94d103e67743126381eda00f0b3cbddbf7c96b1adcbce2");
    expect(qrAuthCode(secret, 2)).toBe("a9e5ec59cb4eee4ef4117150abc58fad7a85439a6a96ccbecc3668b41795b3f3");
  });

  it("bygger hela QR-strängen", () => {
    expect(qrData(token, secret, 1)).toBe(
      `bankid.${token}.1.949d559bf23403952a94d103e67743126381eda00f0b3cbddbf7c96b1adcbce2`,
    );
  });

  it("avrundar nedåt och aldrig under noll", () => {
    expect(qrData(token, secret, 1.9)).toBe(qrData(token, secret, 1));
    expect(qrData(token, secret, -5)).toBe(qrData(token, secret, 0));
  });

  it("räknar sekunder sedan start", () => {
    expect(qrSeconds(1_000, 1_999)).toBe(0);
    expect(qrSeconds(1_000, 4_500)).toBe(3);
    expect(qrSeconds(5_000, 1_000)).toBe(0);
  });

  it("läcker aldrig qrStartSecret i QR-koden", () => {
    expect(qrData(token, secret, 7)).not.toContain(secret);
  });
});
