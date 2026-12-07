-- Betalsättet 'benify': klippkort köpta med friskvårdsbidrag i Benify
-- (Benifex). Underlag: juristen 2026-12-07 (benify-texter, del D).
--
-- 1. payment_method får värdet 'benify'. Kortet utfärdas av ägaren eller en
--    admin från Benify-ordern på /app/benify, som en gästbokning.
-- 2. external_order_ref: ordernumret i Benify. Behövs för att kreditera ordern
--    i Benify när köpet ångras. Unikt per betalsätt, så att samma order aldrig
--    ger två kort.
--
-- Köpdagen i Benify sparas i created_at (och scheduled_at). Ångerfristen och
-- giltighetstiden räknas från den dagen, inte från utfärdandet
-- (2 kap. 12 § distansavtalslagen: avtalet ingås när köparen köper i Benify).
--
-- Additiv. Rör inga befintliga rader.

alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings
  add constraint bookings_payment_method_check
  check (payment_method is null or payment_method = any (array['epassi'::text, 'swish'::text, 'benify'::text]));

alter table public.bookings
  add column if not exists external_order_ref text;

comment on column public.bookings.external_order_ref is
  'Ordernummer i en extern förmånsportal (Benify). Används för kreditering vid ånger.';

comment on column public.bookings.payment_method is
  'Externt betalsätt. null = Stripe/gratis. ''epassi'' = friskvårdsbidrag via Epassi, bekräftas manuellt. ''swish'' = Swish Företag i dörren, registreras av entrévärden. ''benify'' = friskvårdsbidrag via Benify, kortet utfärdas från Benify-ordern.';

create unique index if not exists bookings_external_order_ref_uidx
  on public.bookings (payment_method, external_order_ref)
  where external_order_ref is not null;
