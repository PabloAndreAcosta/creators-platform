-- Tidsstyrd aktivering och avaktivering av annonser (Pablo 2026-12-14).
--
-- Behov: klippkortsbytet vid nyår. 8/15-korten ska sluta säljas och 5/10-korten
-- börja säljas exakt 2027-01-01 00:00 svensk tid, utan att någon är vaken.
--
-- is_active är redan den enda strömbrytaren som alla köpvägar respekterar
-- (Stripe-kassorna, Swish, Epassi, Benify, sidorna). I stället för att lära
-- varje yta ett försäljningsfönster sätter vi en tidpunkt då strömbrytaren
-- slås om:
--   • activate_at   – när tiden passerat sätts is_active = true.
--   • deactivate_at – när tiden passerat sätts is_active = false.
-- Cron-jobbet /api/cron/listing-schedule (var 15:e minut) gör omslaget och
-- nollar kolumnen efteråt, så att en senare manuell ändring av is_active inte
-- skrivs över. Engångs per sättning; idempotent.

alter table public.listings
  add column if not exists activate_at timestamptz,
  add column if not exists deactivate_at timestamptz;

comment on column public.listings.activate_at is
  'Sätt is_active = true när tiden passerat (cron listing-schedule). Nollas efter omslaget.';
comment on column public.listings.deactivate_at is
  'Sätt is_active = false när tiden passerat (cron listing-schedule). Nollas efter omslaget.';

create index if not exists listings_activate_at_idx
  on public.listings (activate_at) where activate_at is not null;
create index if not exists listings_deactivate_at_idx
  on public.listings (deactivate_at) where deactivate_at is not null;
