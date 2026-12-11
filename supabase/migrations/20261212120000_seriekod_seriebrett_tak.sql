-- Seriebrett tak för stående seriekoder (Pablo 2026-12-12).
--
-- Problem: series_access_codes kopieras av inherit_standing_rules /
-- materialize_series_access_codes ner till event_access_codes för varje kväll,
-- och max_uses räknas per kväll. En "en gång gratis"-kod (max_uses = 1) gick
-- därför att använda en gång PER KVÄLL i hela serien.
--
-- Lösning: kolumnen series_access_codes.max_uses_total.
--   • null  = som i dag (stående fribiljett, t.ex. NICOLAS-A7K2, YERKO-DB16:
--             max_uses gäller per kväll, inget tak över serien).
--   • N     = koden får lösas in högst N gånger totalt över alla kvällar i
--             serien. max_uses per kväll gäller fortfarande ovanpå.
--
-- Atomiskt: redeem_access_code och consume_access_code låser seriens rad
-- (FOR UPDATE) innan de summerar used_count över seriens kvällar. Två
-- samtidiga inlösningar på två olika kvällar köas därmed bakom samma lås, och
-- den andra ser den förstas ökning (READ COMMITTED tar ny snapshot per sats).
-- release_access_code behöver ingen ändring: minskad used_count frigör
-- automatiskt en plats i serietaket.
--
-- Sätter max_uses_total = 1 för GRATTIS HANEN och SHEIDA-K4M9 på
-- the-lab-torsdag. Kontroll före körning (ska ge 2 rader, båda anvant = 0):
--   select s.code, s.max_uses, (select coalesce(sum(e.used_count),0)
--     from event_access_codes e join listings l on l.id = e.listing_id
--     where l.series_slug = s.series_slug and e.code = s.code) as anvant
--   from series_access_codes s
--   where s.series_slug = 'the-lab-torsdag' and s.code in ('GRATTIS HANEN','SHEIDA-K4M9');

alter table public.series_access_codes
  add column if not exists max_uses_total integer;

alter table public.series_access_codes
  drop constraint if exists series_access_codes_max_uses_total_check;
alter table public.series_access_codes
  add constraint series_access_codes_max_uses_total_check
  check (max_uses_total is null or max_uses_total >= 1);

comment on column public.series_access_codes.max_uses_total is
  'Tak för antal inlösningar summerat över alla kvällar i serien. null = inget serietak (max_uses gäller per kväll).';

-- ── Hjälpare: är serietaket nått för (kväll, kod)? Låser seriens rad. ──
-- Returnerar true om koden har ett serietak och det är nått. Måste anropas
-- inne i samma transaktion som ökningen av used_count (låset släpps vid commit).
create or replace function public.series_code_cap_reached(p_listing uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_slug text;
  v_code text := upper(btrim(p_code));
  v_cap integer;
  v_used integer;
begin
  select c.series_slug, c.max_uses_total
    into v_slug, v_cap
  from public.listings l
  join public.series_access_codes c
    on c.series_slug = l.series_slug
   and upper(btrim(c.code)) = v_code
  where l.id = p_listing
  for update of c;

  if v_slug is null or v_cap is null then
    return false;
  end if;

  select coalesce(sum(e.used_count), 0)
    into v_used
  from public.event_access_codes e
  join public.listings l on l.id = e.listing_id
  where l.series_slug = v_slug
    and e.code = v_code;

  return v_used >= v_cap;
end;
$$;

revoke all on function public.series_code_cap_reached(uuid, text) from public, anon, authenticated;
grant execute on function public.series_code_cap_reached(uuid, text) to service_role;

-- ── Inlösning: som förut, plus serietaket. ──
create or replace function public.redeem_access_code(p_listing uuid, p_code text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
begin
  if not exists (
    select 1 from public.event_access_codes
    where listing_id = p_listing and code = upper(btrim(p_code))
  ) then
    perform public.materialize_series_access_codes(p_listing, p_code);
  end if;

  if public.series_code_cap_reached(p_listing, p_code) then
    return null;
  end if;

  update public.event_access_codes
  set used_count = used_count + 1
  where listing_id = p_listing
    and code = upper(btrim(p_code))
    and is_active = true
    and (max_uses is null or used_count < max_uses)
  returning id into v_id;

  return v_id;
end;
$$;

-- ── Förbrukning efter betalning (webhook, ej reserverad väg): samma tak. ──
create or replace function public.consume_access_code(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_listing uuid;
  v_code text;
begin
  select listing_id, code into v_listing, v_code
  from public.event_access_codes
  where id = p_id;

  if v_listing is null then
    return;
  end if;

  if public.series_code_cap_reached(v_listing, v_code) then
    return;
  end if;

  update public.event_access_codes
  set used_count = used_count + 1
  where id = p_id
    and is_active = true
    and (max_uses is null or used_count < max_uses);
end;
$$;

-- ── Läsning: seriens koder med tak och summerad användning för en kväll. ──
-- Används av inlösningen (tydligt felmeddelande) och kodlistan ("1/1 i serien").
create or replace function public.series_code_usage(p_listing uuid, p_code text default null)
returns table (code text, max_uses_total integer, used_total integer)
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.code,
         c.max_uses_total,
         coalesce((
           select sum(e.used_count)::integer
           from public.event_access_codes e
           join public.listings l2 on l2.id = e.listing_id
           where l2.series_slug = c.series_slug
             and e.code = upper(btrim(c.code))
         ), 0) as used_total
  from public.listings l
  join public.series_access_codes c on c.series_slug = l.series_slug
  where l.id = p_listing
    and (p_code is null or upper(btrim(c.code)) = upper(btrim(p_code)));
$$;

revoke all on function public.series_code_usage(uuid, text) from public, anon, authenticated;
grant execute on function public.series_code_usage(uuid, text) to service_role;

-- Funktionerna ovan ersätts med create or replace; behörigheterna från
-- baslinjen (service_role) ligger kvar. Säkerställ ändå att anon inte kan nå dem.
revoke all on function public.redeem_access_code(uuid, text) from public, anon, authenticated;
revoke all on function public.consume_access_code(uuid) from public, anon, authenticated;
grant execute on function public.redeem_access_code(uuid, text) to service_role;
grant execute on function public.consume_access_code(uuid) to service_role;

-- ── Pablos beslut 2026-12-12: en valfri kväll totalt. ──
update public.series_access_codes
set max_uses_total = 1
where series_slug = 'the-lab-torsdag'
  and code in ('GRATTIS HANEN', 'SHEIDA-K4M9');
