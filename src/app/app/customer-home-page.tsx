import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CustomerHomeView } from "@/components/customer-home/customer-home";
import { RoleRefresh } from "@/components/customer-home/role-refresh";
import { loadEvenings } from "@/lib/app-start/load";
import type { EveningRow } from "@/lib/app-start/evenings";
import { buildCustomerHome, type OwnBooking } from "@/lib/customer-home/home";
import { loadOwnBookings } from "@/lib/customer-home/load";
import { pendingTodos } from "@/lib/todo/pending";
import { venuesUserHasCapability } from "@/lib/venues/members";
import { OnboardingChecklist } from "./creator-onboarding";
import { PendingTodos } from "./pending-todos";

/** Förfrågningar till lokaler där den här personen sköter sidan (lokalteam). Oftast inga. */
async function pendingVenueRequests(userId: string): Promise<number> {
  const venues = await venuesUserHasCapability(userId, "page");
  if (venues.length === 0) return 0;
  const supabase = await createClient();
  const { count } = await supabase
    .from("listings")
    .select("id", { count: "exact", head: true })
    .in("venue_profile_id", venues)
    .neq("user_id", userId)
    .is("venue_confirmed_at", null)
    .is("venue_declined_at", null)
    .eq("is_active", true);
  return count ?? 0;
}

/**
 * Publikens startsida. Hämtar bara det den visar, i en omgång: kvällarna, de
 * egna bokningarna, preferenserna och lokalteamets förfrågningar. Faller en
 * av dem visas resten ändå.
 */
export async function CustomerHomePage({
  user,
  profile,
}: {
  user: User;
  profile: { full_name: string | null; customer_location?: string | null } | null;
}) {
  const supabase = await createClient();
  const [evenings, bookings, prefs, venueRequests] = await Promise.all([
    loadEvenings().catch(() => [] as EveningRow[]),
    loadOwnBookings(user).catch(() => [] as OwnBooking[]),
    supabase.from("profile_preferences").select("onboarding_completed_at").eq("profile_id", user.id).maybeSingle(),
    pendingVenueRequests(user.id).catch(() => 0),
  ]);

  return (
    <>
      <RoleRefresh rendered="customer" />
      <CustomerHomeView
        home={buildCustomerHome(bookings, evenings, new Date())}
        firstName={profile?.full_name?.trim().split(/\s+/)[0] || null}
        extras={
          <>
            <PendingTodos
              items={pendingTodos({
                venueRequestsPending: venueRequests,
                listingsVenueDeclined: 0,
                listingsAwaitingVenue: 0,
              })}
            />
            <OnboardingChecklist
              role="customer"
              customerLocation={profile?.customer_location ?? null}
              hasPreferences={!!prefs.data?.onboarding_completed_at}
            />
          </>
        }
      />
    </>
  );
}
