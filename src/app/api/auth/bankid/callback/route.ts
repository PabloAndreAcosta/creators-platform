import { NextRequest, NextResponse } from "next/server";
import { getBankIdSessionResult } from "@/lib/signicat/client";
import { verifyCookieValue } from "@/lib/signicat/crypto";
import { finishBankId, type BankIdSessionData } from "@/lib/bankid/finish";

/**
 * Signicat skickar tillbaka hit när legitimeringen är klar. Själva utfallet
 * (konto, inloggning, spärren "ett personnummer per konto") ligger i
 * lib/bankid/finish.ts och delas med den direkta BankID-kopplingen.
 */
export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url);
  const status = searchParams.get("status");
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || origin;

  const sessionCookie = req.cookies.get("bankid_session")?.value;
  if (!sessionCookie) {
    return NextResponse.redirect(`${baseUrl}/signup?bankid=error`);
  }

  // Verify the signed cookie — it carries server-trusted role/mode/next.
  const sessionData = verifyCookieValue<BankIdSessionData>(sessionCookie);
  if (!sessionData) {
    return NextResponse.redirect(`${baseUrl}/signup?bankid=error`);
  }

  return finishBankId(
    sessionData,
    status,
    async () => {
      const result = await getBankIdSessionResult(sessionData.sessionId);
      return result.status === "SUCCESS" && result.subject ? result.subject : null;
    },
    baseUrl,
    (url) => NextResponse.redirect(url),
  );
}
