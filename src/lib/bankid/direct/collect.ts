import { NextResponse, type NextRequest } from "next/server";
import { verifyCookieValue } from "@/lib/signicat/crypto";
import { gamesReturnUrl } from "@/lib/bankid/games-token";
import type { BankIdSessionData, BankIdSubject } from "@/lib/bankid/finish";
import type { CollectResponse } from "./client";
import { failedFinishStatus, failedHintKey, pendingHintKey, type FinishStatus, type LaunchMode } from "./hints";
import { ORDER_COOKIE, ORDER_COOKIE_PATH, openOrder, safeEqual, subjectFromCompletion, type DirectOrder } from "./order";

/** Vad ett collect-svar betyder för oss. */
export type CollectView =
  | { state: "pending"; hintKey: string }
  | { state: "failed"; hintKey: string; finish: FinishStatus }
  | { state: "complete"; subject: BankIdSubject };

export function interpretCollect(res: CollectResponse, mode: LaunchMode): CollectView {
  if (res.status === "complete") {
    const user = res.completionData?.user;
    if (!user?.personalNumber) return { state: "failed", hintKey: "failUnknown", finish: "error" };
    return { state: "complete", subject: subjectFromCompletion(user) };
  }
  if (res.status === "failed") {
    return { state: "failed", hintKey: failedHintKey(res.hintCode, mode), finish: failedFinishStatus(res.hintCode) };
  }
  return { state: "pending", hintKey: pendingHintKey(res.hintCode, mode) };
}

export function parseLaunchMode(value: unknown): LaunchMode {
  return value === "app" ? "app" : "qr";
}

export interface LoadedDirect {
  order: DirectOrder;
  session: BankIdSessionData;
}

/**
 * Läser bankid_session (signerad) och bankid_order (krypterad) och kräver att
 * de hör ihop. Utan båda finns ingen order att fråga om.
 */
export function loadDirect(req: NextRequest): LoadedDirect | null {
  const session = verifyCookieValue<BankIdSessionData>(req.cookies.get("bankid_session")?.value ?? "");
  const order = openOrder(req.cookies.get(ORDER_COOKIE)?.value);
  if (!session || !order) return null;
  if (!safeEqual(session.sessionId, order.sid)) return null;
  return { order, session };
}

/** Nonce från returnUrl måste vara samma som när ordern startade. */
export function nonceMatches(order: DirectOrder, nonce: unknown): boolean {
  if (nonce == null || nonce === "") return true;
  return typeof nonce === "string" && safeEqual(nonce, order.nonce);
}

/**
 * Vart en collect utan giltig order skickar: login-läget tillbaka till /login,
 * spelen tillbaka till spelen, annars /signup (som callbacken).
 */
export function noOrderRedirect(req: NextRequest, baseUrl: string): string {
  const session = verifyCookieValue<BankIdSessionData>(req.cookies.get("bankid_session")?.value ?? "");
  if (session?.mode === "login") return `${baseUrl}/login?bankid=error`;
  if (session?.mode === "add") return `${baseUrl}/dashboard/profile?bankid=error`;
  if (session?.mode === "games") return gamesReturnUrl(session.ret ?? "", { fel: "fel" });
  return `${baseUrl}/signup?bankid=error`;
}

export function clearOrder(response: NextResponse): NextResponse {
  response.cookies.set(ORDER_COOKIE, "", { path: ORDER_COOKIE_PATH, maxAge: 0 });
  return response;
}

export function appBaseUrl(req: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
}
