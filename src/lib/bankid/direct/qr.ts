import crypto from "crypto";

/**
 * Animerad QR-kod för BankID (RP API v6).
 *
 * Varje sekund byts koden: "bankid.<qrStartToken>.<sekunder>.<qrAuthCode>",
 * där qrAuthCode = HMAC-SHA256(nyckel = qrStartSecret, meddelande = sekunder
 * sedan ordern startade) i hex. qrStartSecret lämnar aldrig servern.
 * https://developers.bankid.com/getting-started/frontend/qr-code
 */
export function qrAuthCode(qrStartSecret: string, seconds: number): string {
  return crypto.createHmac("sha256", qrStartSecret).update(String(seconds)).digest("hex");
}

export function qrData(qrStartToken: string, qrStartSecret: string, seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `bankid.${qrStartToken}.${s}.${qrAuthCode(qrStartSecret, s)}`;
}

/** Hela sekunder sedan ordern startade. */
export function qrSeconds(startedAtMs: number, nowMs: number = Date.now()): number {
  return Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
}
