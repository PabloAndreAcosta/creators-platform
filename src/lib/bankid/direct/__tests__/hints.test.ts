import { describe, it, expect } from "vitest";
import sv from "@/i18n/messages/sv.json";
import en from "@/i18n/messages/en.json";
import es from "@/i18n/messages/es.json";
import { HINT_KEYS, failedFinishStatus, failedHintKey, pendingHintKey } from "../hints";

describe("hintCode → text", () => {
  it("pending: QR och samma enhet får olika text", () => {
    expect(pendingHintKey("outstandingTransaction", "qr")).toBe("hintScanQr");
    expect(pendingHintKey("outstandingTransaction", "app")).toBe("hintStartingApp");
    expect(pendingHintKey("noClient", "qr")).toBe("hintScanQr");
    expect(pendingHintKey("started", "qr")).toBe("hintSearching");
    expect(pendingHintKey("userSign", "app")).toBe("hintUserSign");
    expect(pendingHintKey("userMrtd", "qr")).toBe("hintUserMrtd");
    expect(pendingHintKey("userCallConfirm", "qr")).toBe("hintUserCallConfirm");
    expect(pendingHintKey("nyKodSomInteFinns", "qr")).toBe("hintInProgress");
    expect(pendingHintKey(undefined, "qr")).toBe("hintInProgress");
  });

  it("failed: varje känd kod har en egen text", () => {
    expect(failedHintKey("userCancel", "qr")).toBe("failUserCancel");
    expect(failedHintKey("cancelled", "qr")).toBe("failCancelled");
    expect(failedHintKey("expiredTransaction", "qr")).toBe("failExpired");
    expect(failedHintKey("certificateErr", "qr")).toBe("failCertificate");
    expect(failedHintKey("startFailed", "qr")).toBe("failStartQr");
    expect(failedHintKey("startFailed", "app")).toBe("failStartApp");
    expect(failedHintKey("userDeclinedCall", "qr")).toBe("failDeclinedCall");
    expect(failedHintKey("notSupportedByUserApp", "qr")).toBe("failUpdateApp");
    expect(failedHintKey("transactionRiskBlocked", "qr")).toBe("failRiskBlocked");
    expect(failedHintKey("okänd", "qr")).toBe("failUnknown");
  });

  it("avbrutet av användaren blir aborted, resten misslyckat", () => {
    expect(failedFinishStatus("userCancel")).toBe("abort");
    expect(failedFinishStatus("cancelled")).toBe("abort");
    expect(failedFinishStatus("userDeclinedCall")).toBe("abort");
    expect(failedFinishStatus("expiredTransaction")).toBe("error");
    expect(failedFinishStatus("certificateErr")).toBe("error");
    expect(failedFinishStatus(undefined)).toBe("error");
  });

  it.each([["sv", sv], ["en", en], ["es", es]])("alla texter finns på %s", (_lang, messages) => {
    const ns = (messages as unknown as Record<string, Record<string, string>>).bankidDirect;
    for (const key of [...HINT_KEYS, "title", "openApp", "useOtherDevice", "openOnThisDevice", "cancel", "back", "expired", "startOver", "qrAlt", "loading"]) {
      expect(ns?.[key], key).toBeTruthy();
    }
  });
});
