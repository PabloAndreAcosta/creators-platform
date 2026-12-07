import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.BANKID_COOKIE_SECRET = "test-hemlighet-for-bankid";
});

import { NextRequest } from "next/server";
import { signCookieValue } from "@/lib/signicat/crypto";
import { identityKey } from "@/lib/bankid/identity";
import { birthDateFromPersonalNumber, openOrder, sealOrder, subjectFromCompletion, type DirectOrder } from "../order";
import { interpretCollect, loadDirect, nonceMatches } from "../collect";

const order: DirectOrder = {
  sid: "direct:abc",
  orderRef: "ref-1",
  qrStartToken: "qt",
  qrStartSecret: "qs",
  autoStartToken: "at",
  startedAt: 1,
  nonce: "n1",
  uid: null,
};

function req(cookies: Record<string, string>) {
  return new NextRequest("https://usha.se/api/auth/bankid/direct/collect", {
    method: "POST",
    headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
  });
}

describe("ordern i krypterad cookie", () => {
  it("går att öppna igen och visar inget i klartext", () => {
    const sealed = sealOrder(order);
    expect(sealed).not.toContain("ref-1");
    expect(sealed).not.toContain("qs");
    expect(Buffer.from(sealed.split(".")[2], "base64url").toString()).not.toContain("orderRef");
    expect(openOrder(sealed)).toEqual(order);
  });

  it("en ändrad cookie avvisas", () => {
    const sealed = sealOrder(order);
    const [iv, tag, enc] = sealed.split(".");
    const flipped = Buffer.from(enc, "base64url");
    flipped[0] ^= 1;
    expect(openOrder(`${iv}.${tag}.${flipped.toString("base64url")}`)).toBeNull();
    expect(openOrder("skräp")).toBeNull();
    expect(openOrder(undefined)).toBeNull();
  });

  it("ordern måste höra till samma bankid_session", () => {
    const session = signCookieValue({ sessionId: "direct:abc", role: "creator", mode: "signup" });
    const other = signCookieValue({ sessionId: "direct:annan", role: "creator", mode: "signup" });
    const sealed = sealOrder(order);
    expect(loadDirect(req({ bankid_session: session, bankid_order: sealed }))?.order.orderRef).toBe("ref-1");
    expect(loadDirect(req({ bankid_session: other, bankid_order: sealed }))).toBeNull();
    expect(loadDirect(req({ bankid_order: sealed }))).toBeNull();
    expect(loadDirect(req({ bankid_session: session }))).toBeNull();
  });

  it("nonce från returnUrl måste stämma", () => {
    expect(nonceMatches(order, undefined)).toBe(true);
    expect(nonceMatches(order, "n1")).toBe(true);
    expect(nonceMatches(order, "n2")).toBe(false);
    expect(nonceMatches(order, 5)).toBe(false);
  });
});

describe("personen från BankID", () => {
  it("födelsedatum ur personnummer och samordningsnummer", () => {
    expect(birthDateFromPersonalNumber("199001151234")).toBe("1990-01-15");
    expect(birthDateFromPersonalNumber("199001751234")).toBe("1990-01-15");
    expect(birthDateFromPersonalNumber("9001151234")).toBe("");
  });

  it("ger samma hash som Signicat för samma personnummer", () => {
    const direct = subjectFromCompletion({ personalNumber: "199001011234", name: "A B", givenName: "A", surname: "B" });
    const signicat = { firstName: "A", lastName: "B", name: "A B", dateOfBirth: "1990-01-01", nin: { value: "199001011234" } };
    expect(identityKey(direct, "sbid")).toBe(identityKey(signicat, "sbid"));
    expect(direct).toMatchObject({ firstName: "A", lastName: "B", name: "A B", dateOfBirth: "1990-01-01" });
  });
});

describe("collect-tillstånd", () => {
  it("pending ger en text", () => {
    expect(interpretCollect({ orderRef: "r", status: "pending", hintCode: "outstandingTransaction" }, "qr")).toEqual({
      state: "pending",
      hintKey: "hintScanQr",
    });
  });

  it("failed ger text och utfall", () => {
    expect(interpretCollect({ orderRef: "r", status: "failed", hintCode: "userCancel" }, "app")).toEqual({
      state: "failed",
      hintKey: "failUserCancel",
      finish: "abort",
    });
    expect(interpretCollect({ orderRef: "r", status: "failed", hintCode: "expiredTransaction" }, "qr")).toMatchObject({
      finish: "error",
    });
  });

  it("complete ger personen", () => {
    const view = interpretCollect(
      {
        orderRef: "r",
        status: "complete",
        completionData: { user: { personalNumber: "199001011234", name: "A B", givenName: "A", surname: "B" } },
      },
      "qr",
    );
    expect(view).toMatchObject({ state: "complete", subject: { name: "A B", nin: { value: "199001011234", issuingCountry: "SE" } } });
  });

  it("complete utan personnummer räknas som fel", () => {
    expect(interpretCollect({ orderRef: "r", status: "complete" }, "qr")).toMatchObject({ state: "failed", finish: "error" });
  });
});
