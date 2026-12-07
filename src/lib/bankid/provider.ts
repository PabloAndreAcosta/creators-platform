import type { NextRequest, NextResponse } from "next/server";
import { createBankIdSession } from "@/lib/signicat/client";
import type { IdMethod } from "@/lib/bankid/identity";
import { bankIdAuth, directConfigured } from "@/lib/bankid/direct/client";
import { ORDER_COOKIE, ORDER_COOKIE_PATH, ORDER_MAX_AGE_S, endUserIp, randomToken, sealOrder } from "@/lib/bankid/direct/order";

/**
 * Vem som legitimerar: Signicat (som förut) eller Ushas egen koppling mot
 * BankID. Styrs av BANKID_PROVIDER=signicat|direct, standard signicat.
 */
export type BankIdProvider = "signicat" | "direct";

let warned = false;

/**
 * Felsäker: står flaggan på direct men certifikat eller rotcertifikat saknas
 * används Signicat, och felet loggas, hellre än att varje start ger 500.
 */
export function bankIdProvider(): BankIdProvider {
  if (process.env.BANKID_PROVIDER !== "direct") return "signicat";
  if (!directConfigured()) {
    if (!warned) {
      console.error("BANKID_PROVIDER=direct men BankID-certifikatet är inte konfigurerat – använder Signicat.");
      warned = true;
    }
    return "signicat";
  }
  return "direct";
}

/** Sidan som visar QR-koden / öppnar BankID-appen i det direkta flödet. */
export const DIRECT_PAGE = "/legitimera";

export interface StartedIdentification {
  /** Läggs i bankid_session.sessionId. */
  sessionId: string;
  /** Dit webbläsaren skickas. */
  authenticationUrl: string;
  /** Bara direkt: den krypterade ordern som ska ligga i bankid_order. */
  orderCookie?: string;
}

export async function startIdentification(
  req: NextRequest,
  baseUrl: string,
  method: IdMethod,
  opts: { uid?: string | null } = {},
): Promise<StartedIdentification> {
  if (bankIdProvider() === "signicat") {
    const session = await createBankIdSession(baseUrl, method);
    return { sessionId: session.id, authenticationUrl: session.authenticationUrl };
  }

  if (method !== "sbid") throw new Error("BankID direct: bara Mobilt BankID stöds");

  const sid = `direct:${randomToken()}`;
  const nonce = randomToken();
  const order = await bankIdAuth({
    endUserIp: endUserIp(req),
    returnUrl: `${baseUrl}${DIRECT_PAGE}?n=${nonce}`,
    web: {
      referringDomain: new URL(baseUrl).hostname,
      userAgent: req.headers.get("user-agent")?.slice(0, 256) || undefined,
    },
  });

  return {
    sessionId: sid,
    authenticationUrl: `${baseUrl}${DIRECT_PAGE}`,
    orderCookie: sealOrder({
      sid,
      orderRef: order.orderRef,
      qrStartToken: order.qrStartToken,
      qrStartSecret: order.qrStartSecret,
      autoStartToken: order.autoStartToken,
      startedAt: Date.now(),
      nonce,
      uid: opts.uid ?? null,
    }),
  };
}

/** Lägger den krypterade ordern i webbläsaren (bara direkt). */
export function setOrderCookie(response: NextResponse, started: StartedIdentification): void {
  if (!started.orderCookie) return;
  response.cookies.set(ORDER_COOKIE, started.orderCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: ORDER_COOKIE_PATH,
    maxAge: ORDER_MAX_AGE_S,
  });
}
