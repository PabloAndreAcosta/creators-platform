import crypto from "crypto";
import type { BankIdSubject } from "@/lib/bankid/finish";
import type { CompletionUser } from "./client";

/**
 * En pågående BankID-order, i en krypterad cookie (bankid_order).
 *
 * orderRef och qrStartSecret får inte nå webbläsaren i klartext: cookien är
 * httpOnly OCH krypterad (AES-256-GCM, nyckel härledd ur BANKID_COOKIE_SECRET).
 * Collect-routen tar aldrig emot orderRef från klienten, bara ur den här
 * cookien – ingen kan alltså hämta någon annans resultat.
 */

export const ORDER_COOKIE = "bankid_order";
export const ORDER_MAX_AGE_S = 600;
/** Bara API-routerna för det direkta flödet behöver ordern. */
export const ORDER_COOKIE_PATH = "/api/auth/bankid/direct";

export interface DirectOrder {
  /** Binder ordern till bankid_session-cookien (samma värde i sessionId). */
  sid: string;
  orderRef: string;
  qrStartToken: string;
  qrStartSecret: string;
  autoStartToken: string;
  /** ms, när /auth svarade – QR-tiden räknas härifrån. */
  startedAt: number;
  /** Kommer tillbaka i returnUrl när BankID-appen lämnar över till webbläsaren. */
  nonce: string;
  /** Inloggad användare när ordern startades (läget "add"). */
  uid?: string | null;
}

function key(): Buffer {
  const secret = process.env.BANKID_COOKIE_SECRET || "";
  if (!secret) throw new Error("BANKID_COOKIE_SECRET saknas");
  return Buffer.from(crypto.hkdfSync("sha256", secret, "usha-bankid-order", "aes-256-gcm", 32));
}

export function sealOrder(order: DirectOrder): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(order), "utf-8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function openOrder(value: string | undefined | null): DirectOrder | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const [iv, tag, enc] = parts.map((p) => Buffer.from(p, "base64url"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf-8");
    const order = JSON.parse(json) as DirectOrder;
    return typeof order.orderRef === "string" && typeof order.sid === "string" ? order : null;
  } catch {
    return null;
  }
}

export function randomToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

/** Jämför två strängar utan att läcka längd eller innehåll via tiden. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Födelsedatum ur personnumret (ÅÅÅÅMMDDNNNN). Samordningsnummer har dag + 60.
 */
export function birthDateFromPersonalNumber(pnr: string): string {
  const digits = pnr.replace(/\D/g, "");
  if (digits.length !== 12) return "";
  const y = digits.slice(0, 4);
  const m = digits.slice(4, 6);
  let d = Number(digits.slice(6, 8));
  if (d > 60) d -= 60;
  return `${y}-${m}-${String(d).padStart(2, "0")}`;
}

/**
 * BankID:s användare i samma form som Signicats subject, så att
 * identityKey() ger samma hash som förut: svenskt personnummer, 12 siffror.
 */
export function subjectFromCompletion(user: CompletionUser): BankIdSubject {
  const personalNumber = user.personalNumber.replace(/\D/g, "");
  return {
    firstName: user.givenName,
    lastName: user.surname,
    name: user.name,
    dateOfBirth: birthDateFromPersonalNumber(personalNumber),
    nin: { value: personalNumber, issuingCountry: "SE" },
  };
}

/** Klientens IP, som Vercel sätter den (samma regel som rate-limit). */
export function endUserIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  const xffLast = req.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .pop();
  return realIp || xffLast || "127.0.0.1";
}

/** Länken som öppnar BankID-appen på samma enhet. */
export function autoStartUrl(autoStartToken: string): string {
  return `https://app.bankid.com/?autostarttoken=${encodeURIComponent(autoStartToken)}&redirect=null`;
}
