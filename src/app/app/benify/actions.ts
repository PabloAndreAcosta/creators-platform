"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { issueBenifyPass } from "@/lib/benify/issue";
import { sendBenifyPassEmail } from "@/lib/email/send-benify";
import { locales, type Locale } from "@/i18n/config";

/**
 * Utfärda ett klippkort från en Benify-order. Bara kortets ägare eller en
 * admin. Det är en pengahandling (amount_paid), så medarrangörer får inte.
 */
export async function issueBenifyPassAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/app/benify");
  const admin = createAdminClient();
  const { data: prof } = await admin.from("profiles").select("is_admin").eq("id", user.id).maybeSingle();

  const str = (k: string) => String(formData.get(k) ?? "");
  const lang = str("locale");
  const result = await issueBenifyPass(
    admin,
    {
      listingId: str("listingId"),
      name: str("name"),
      email: str("email"),
      orderNo: str("orderNo"),
      amountKr: Number(str("amount").replace(/\s/g, "").replace(",", ".")),
      purchaseDay: str("purchaseDay"),
      locale: (locales as readonly string[]).includes(lang) ? (lang as Locale) : "sv",
    },
    {
      actorId: user.id,
      isAdmin: !!prof?.is_admin,
      appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://usha.se",
      sendMail: sendBenifyPassEmail,
    }
  );

  revalidatePath("/app/benify");
  if (!result.ok) redirect(`/app/benify?err=${result.error}`);
  const q = new URLSearchParams(
    result.mailed ? { ok: "1", email: str("email").trim() } : { ok: "nomail", url: result.ticketUrl }
  );
  redirect(`/app/benify?${q.toString()}`);
}
