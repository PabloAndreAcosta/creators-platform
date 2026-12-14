import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyCronAuth } from "@/lib/cron/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyScheduledActivation } from "@/lib/listings/scheduled-activation";

/**
 * Cron (var 15:e minut, vercel.json): slår om is_active för annonser vars
 * activate_at / deactivate_at har passerat. Se lib/listings/scheduled-activation.ts.
 * Första användningen: klippkortsbytet 2027-01-01 00:00 svensk tid
 * (= 2026-12-31 23:00 UTC, som kvartsschemat träffar på minuten).
 */
export async function GET(req: NextRequest) {
  if (!verifyCronAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await applyScheduledActivation(createAdminClient());
    if (result.activated.length || result.deactivated.length) {
      // Sidorna har ISR 60 s; töm direkt så att bytet syns på en gång.
      revalidatePath("/", "layout");
      console.log("listing-schedule:", JSON.stringify(result));
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("listing-schedule failed:", error);
    return NextResponse.json({ error: "schedule" }, { status: 500 });
  }
}
