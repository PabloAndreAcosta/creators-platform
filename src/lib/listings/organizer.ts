// Arrangörsnamnet som visas för ett evenemang. listings.organizer_name går
// först: ägarens profil kan vara dold (is_public=false) och då döljer RLS
// raden för utloggade, så embeddet profiles!user_id(full_name) blir null.
// Samma regel som eventsidorna: organizer_name || ägarens namn || reserv.
export function organizerDisplayName(
  listing: {
    organizer_name?: string | null;
    profiles?: { full_name?: string | null } | null;
  },
  fallback: string,
): string {
  return (
    listing.organizer_name?.trim() ||
    listing.profiles?.full_name?.trim() ||
    fallback
  );
}
