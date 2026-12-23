-- Läsrätt till kvällens avräkning, som ägaren ger en medarrangör.
--
-- can_manage ger administration men aldrig avräkningen: hur mycket ekonomi en
-- medarrangör ser är ägarens val per person. Default false, så ingen befintlig
-- medarrangör får mer insyn av att filen körs.
--
-- Rättigheten gäller bara läsning och bara tillsammans med can_manage (se
-- lib/listings/settlement-access.ts). Delning och utbetalning är ägarens.
--
-- Koden tål att kolumnen saknas: då syns varken växeln eller avräkningen för en
-- medarrangör. Filen kan därför köras före eller efter utrullningen.

alter table public.listing_collaborators
  add column if not exists can_view_settlement boolean not null default false;

comment on column public.listing_collaborators.can_view_settlement is
  'Medarrangören får läsa kvällens avräkning. Ägarens aktiva val, kräver även can_manage. Ger aldrig rätt att ändra delning eller utbetalning.';

alter table public.series_collaborators
  add column if not exists can_view_settlement boolean not null default false;

comment on column public.series_collaborators.can_view_settlement is
  'Ärvs till listing_collaborators när en ny kväll läggs in. Default false.';

-- Samma funktion som i baslinjen, med can_view_settlement tillagd i arvet.
create or replace function public.inherit_standing_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.event_date is not null and new.venue_profile_id is not null then
    insert into public.event_revenue_shares
      (listing_id, partner_profile_id, partner_percent, vat_rate, payout_delay_days)
    select new.id, d.venue_profile_id, d.partner_percent, coalesce(new.vat_rate, d.vat_rate), d.payout_delay_days
    from public.venue_revenue_share_defaults d
    where d.venue_profile_id = new.venue_profile_id
    on conflict (listing_id) do nothing;
  end if;

  if new.series_slug is not null then
    insert into public.event_access_codes
      (listing_id, code, label, max_uses, discount_price, is_active)
    select new.id, c.code, c.label, c.max_uses, c.discount_price, c.is_active
    from public.series_access_codes c
    where c.series_slug = new.series_slug and c.is_active
    on conflict (listing_id, code) do nothing;

    insert into public.listing_collaborators
      (listing_id, user_id, role, status, accepted_at, can_scan, can_manage, can_view_stats, can_view_settlement)
    select new.id, s.user_id, s.role, 'accepted', now(), s.can_scan, s.can_manage, s.can_view_stats, s.can_view_settlement
    from public.series_collaborators s
    where s.series_slug = new.series_slug
    on conflict (listing_id, user_id) do nothing;
  end if;

  return new;
end;
$$;
