import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/signicat/client", () => ({ createBankIdSession: vi.fn() }));

import { bankIdProvider } from "../provider";
import { directConfigured, tlsOptions } from "../direct/client";

const KEYS = ["BANKID_PROVIDER", "BANKID_CERT_P12_BASE64", "BANKID_CERT_PASSPHRASE", "BANKID_CERT_PEM", "BANKID_KEY_PEM", "BANKID_CA_PEM"];
const saved: Record<string, string | undefined> = {};

describe("BANKID_PROVIDER", () => {
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    vi.restoreAllMocks();
  });

  it("standard är signicat", () => {
    expect(bankIdProvider()).toBe("signicat");
    process.env.BANKID_PROVIDER = "nagot-annat";
    expect(bankIdProvider()).toBe("signicat");
  });

  it("direct utan certifikat faller tillbaka till signicat och loggar", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.BANKID_PROVIDER = "direct";
    process.env.BANKID_CA_PEM = "-----BEGIN CERTIFICATE-----x";
    expect(bankIdProvider()).toBe("signicat");
    expect(err).toHaveBeenCalled();
  });

  it("direct med .p12 eller PEM", () => {
    process.env.BANKID_PROVIDER = "direct";
    process.env.BANKID_CA_PEM = "-----BEGIN CERTIFICATE-----x";
    process.env.BANKID_CERT_P12_BASE64 = "AAAA";
    process.env.BANKID_CERT_PASSPHRASE = "p";
    expect(bankIdProvider()).toBe("direct");
    delete process.env.BANKID_CERT_P12_BASE64;
    expect(bankIdProvider()).toBe("signicat");
    process.env.BANKID_CERT_PEM = "-----BEGIN CERTIFICATE-----c";
    process.env.BANKID_KEY_PEM = "-----BEGIN PRIVATE KEY-----k";
    expect(bankIdProvider()).toBe("direct");
  });
});

describe("certifikatet ur env", () => {
  it("kräver rotcertifikatet", () => {
    expect(directConfigured({ BANKID_CERT_PEM: "c", BANKID_KEY_PEM: "k" })).toBe(false);
    expect(() => tlsOptions({})).toThrow();
  });

  it("PEM går före .p12 och tål \\n-kodade radbrytningar", () => {
    const opts = tlsOptions({
      BANKID_CA_PEM: "-----BEGIN CERTIFICATE-----\\nca",
      BANKID_CERT_PEM: "-----BEGIN CERTIFICATE-----\\nc",
      BANKID_KEY_PEM: "-----BEGIN PRIVATE KEY-----\\nk",
      BANKID_CERT_P12_BASE64: "AAAA",
      BANKID_CERT_PASSPHRASE: "p",
    });
    expect(opts.pfx).toBeUndefined();
    expect(opts.cert).toBe("-----BEGIN CERTIFICATE-----\nc");
    expect(opts.key).toBe("-----BEGIN PRIVATE KEY-----\nk");
    expect(opts.ca).toBe("-----BEGIN CERTIFICATE-----\nca");
  });

  it(".p12 som base64, CA även som base64", () => {
    const caB64 = Buffer.from("-----BEGIN CERTIFICATE-----\nca").toString("base64");
    const opts = tlsOptions({ BANKID_CA_PEM: caB64, BANKID_CERT_P12_BASE64: "AAAA", BANKID_CERT_PASSPHRASE: "p" });
    expect(Buffer.isBuffer(opts.pfx)).toBe(true);
    expect(opts.passphrase).toBe("p");
    expect(opts.ca).toBe("-----BEGIN CERTIFICATE-----\nca");
  });
});
