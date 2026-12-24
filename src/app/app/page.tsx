import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeRole } from "@/lib/roles";
import { CreatorHomePage } from "./creator-home-page";
import { CustomerHomePage } from "./customer-home-page";
import { VenueHomePage } from "./venue-home-page";

interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
  category: string | null;
  location: string | null;
  hourly_rate: number | null;
  is_public: boolean;
  tier: string | null;
  stripe_account_id: string | null;
  role?: string | null;
  customer_location?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Rollen avgör vilken startsida som hämtas. Publiken, kreatören och lokalen har
 * var sin, med sina egna frågor.
 */
export default async function AppHomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let profile: Profile | null = null;
  try {
    // Egen rad via service-role: känsliga kolumner (bl.a. stripe_account_id)
    // är kolumn-låsta för authenticated, så select("*") skulle nekas.
    const { data } = await createAdminClient().from("profiles").select("*").eq("id", user.id).single();
    // Den hemliga kalenderadressen ska aldrig ut till klienten, inte ens till ägaren.
    if (data) delete (data as Record<string, unknown>).external_calendar_ics_url;
    profile = data as Profile | null;
  } catch {
    // Utan profil visas publikens sida, som layouten gör med menyn.
  }

  const role = normalizeRole(profile?.role) ?? "customer";
  if (profile && role === "creator") return <CreatorHomePage user={user} profile={profile} />;
  if (profile && role === "venue") return <VenueHomePage user={user} profile={profile} />;
  return <CustomerHomePage user={user} profile={profile} />;
}
