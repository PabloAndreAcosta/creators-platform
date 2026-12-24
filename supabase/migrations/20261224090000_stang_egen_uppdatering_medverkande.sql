-- Medverkande ändrar aldrig sin egen rad direkt i databasen. Inbjudningar och
-- "Jag är med" går via servern, som bara skriver de fält som hör dit.
-- Körd i produktion 2026-12-24.
drop policy if exists collab_update_self_accept_decline on public.listing_collaborators;
