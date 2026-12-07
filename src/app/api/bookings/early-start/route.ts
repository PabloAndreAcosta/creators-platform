import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit";
import { requestEarlyStart } from "@/lib/bookings/early-start";

/**
 * "Börja använda kortet nu" på biljettsidan (2 kap. 15 § p. 3).
 *
 * Samma åtkomstmodell som Ångra köpet: länken ensam räcker inte, köparens
 * e-postadress måste stämma (inloggad köpare slipper). Köparen måste
 * uttryckligen bekräfta (confirm: true).
 */
export async function POST(req: NextRequest) {
  const rl = rateLimit(getRateLimitKey(req, "early-start"), 5, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "rateLimited" }, { status: 429 });

  let body: { bookingId?: unknown; email?: unknown; confirm?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "badRequest" }, { status: 400 });
  }
  const bookingId = typeof body.bookingId === "string" ? body.bookingId : "";
  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || body.confirm !== true) {
    return NextResponse.json({ error: "badRequest" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.slice(0, 254) : null;
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  const result = await requestEarlyStart(createAdminClient(), { bookingId, email, viewerId: user?.id ?? null });
  if (!result.ok) {
    const status = result.error === "notFound" ? 404 : result.error === "failed" ? 500 : 409;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}
