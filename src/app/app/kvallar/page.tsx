import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EveningMonths } from "@/components/app-start/evening-months";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { loadEvenings } from "@/lib/app-start/load";
import { eveningsByMonth } from "@/lib/app-start/evenings";
import { loadOwnBookings } from "@/lib/customer-home/load";
import { ticketListingIds, type OwnBooking } from "@/lib/customer-home/home";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appStart");
  return { title: t("allTitle") };
}

/**
 * Publikens flik "Evenemang": alla kommande kvällar inne i appen, i samma form
 * som den utloggades lista (/start/kvallar). Webbens lista (/upplevelser) har
 * webbens meny och leder ut ur appen.
 */
export default async function AppEveningsPage() {
  const t = await getTranslations("appStart");
  const user = await getCurrentUser();
  const [evenings, bookings] = await Promise.all([
    loadEvenings(),
    // Märkningen är ett tillägg och får aldrig fälla listan.
    user ? loadOwnBookings(user).catch(() => [] as OwnBooking[]) : Promise.resolve([] as OwnBooking[]),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-5 py-6">
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.02em]">{t("allTitle")}</h1>
      <EveningMonths months={eveningsByMonth(evenings, new Date())} owned={ticketListingIds(bookings)} />
    </div>
  );
}
