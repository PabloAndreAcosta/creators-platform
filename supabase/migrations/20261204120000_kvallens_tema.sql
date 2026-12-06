-- Kvällens tema: ett tema per evenemang (per datum i en serie).
--
-- KÖRS INTE UTAN PABLOS JA. Migrationer körs inte vid merge; den här körs för
-- hand i prod. Appen tål att kolumnerna saknas (src/lib/listings/theme.ts
-- läser och skriver temat i egna frågor som ger tomt tema vid fel), så
-- ordningen merge/migration spelar ingen roll för att sidorna ska fungera.
--
-- Rättigheter: listings har tabell-grants (anon/authenticated/service_role) och
-- RLS. "Active listings are viewable" gör aktiva rader läsbara för alla, och
-- "Cleared sellers manage own listings" låter bara ägaren skriva. Nya kolumner
-- ärver det, så inga kolumn-grants behövs (jfr reference_column_revoke_noop).
-- Medarrangörer skriver via service role efter behörighetskontroll i appen.
--
-- Additivt och nullbart: inga befintliga rader ändras.
--
-- Kontroll efter körning:
--   select column_name, data_type, is_nullable from information_schema.columns
--    where table_schema = 'public' and table_name = 'listings'
--      and column_name in ('theme', 'theme_description');
--   -- ska ge två rader, text, YES

begin;

alter table public.listings
  add column if not exists theme text,
  add column if not exists theme_description text;

alter table public.listings
  add constraint listings_theme_length
  check (theme is null or char_length(theme) between 1 and 120);

alter table public.listings
  add constraint listings_theme_description_length
  check (theme_description is null or char_length(theme_description) <= 500);

comment on column public.listings.theme is
  'Kvällens tema, t.ex. teknikträningen på The Lab. Visas överst på eventsidan, i seriens datumlista, i delningskortet och i påminnelsen. Max 120 tecken, null = inget tema.';
comment on column public.listings.theme_description is
  'Kort beskrivning av kvällens tema. Max 500 tecken. Sparas bara tillsammans med ett tema.';

commit;
