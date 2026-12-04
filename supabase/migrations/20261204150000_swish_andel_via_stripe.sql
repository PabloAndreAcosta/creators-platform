-- Partnerns andel av Swish-försäljningen förs över via Stripe (2026-12-04).
--
-- Additiv: en ny tabell, två nullbara kolumner, en sekvens och en funktion.
-- Inget befintligt ändras eller tas bort. Koden tål att migrationen saknas:
-- run-swish-payouts hoppar över körningen och månadsunderlaget visar Swish
-- "via bank" som förut när tabellen inte finns.
--
-- Funktionen är AV tills SWISH_PAYOUTS_ENABLED=true. Kvällar före
-- SWISH_PAYOUT_FROM betalas aldrig automatiskt.

CREATE TABLE IF NOT EXISTS public.event_settlement_swish_payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
    partner_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    seq integer NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    amount_ore integer NOT NULL,
    due_ore integer NOT NULL,
    previously_paid_ore integer DEFAULT 0 NOT NULL,
    -- Moms ovanpå andelen enligt partnerinställningen (ingår i due_ore/amount_ore).
    vat_on_top_ore integer DEFAULT 0 NOT NULL,
    tickets integer DEFAULT 0 NOT NULL,
    gross_ore integer NOT NULL,
    refunded_ore integer DEFAULT 0 NOT NULL,
    platform_fee_ore integer DEFAULT 0 NOT NULL,
    vat_ore integer NOT NULL,
    basis_ore integer NOT NULL,
    partner_percent numeric NOT NULL,
    vat_rate numeric NOT NULL,
    destination_account_id text,
    stripe_transfer_id text,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone,
    CONSTRAINT event_settlement_swish_payouts_amount_ore_check CHECK ((amount_ore > 0)),
    CONSTRAINT event_settlement_swish_payouts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'failed'::text, 'dry_run'::text]))),
    CONSTRAINT event_settlement_swish_payouts_listing_seq_key UNIQUE (listing_id, seq)
);

COMMENT ON TABLE public.event_settlement_swish_payouts IS
  'Partnerns andel av Swish-försäljningen per kväll, överförd från plattformens Stripe-saldo. seq 1 = första utbetalningen, högre = mellanskillnad. UNIQUE(listing_id, seq) är låset mot dubbelbetalning.';
COMMENT ON COLUMN public.event_settlement_swish_payouts.amount_ore IS
  'Det som förs över i just den här raden. Alltid > 0; en överbetalning rättas aldrig automatiskt.';

CREATE INDEX IF NOT EXISTS event_settlement_swish_payouts_status_idx
  ON public.event_settlement_swish_payouts (status);

-- Bara service-role (cron, admin) läser och skriver. Inga policies = ingen
-- åtkomst för anon/authenticated.
ALTER TABLE public.event_settlement_swish_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.event_settlement_swish_payouts FROM anon, authenticated;

-- Självfaktura (förberedd, bakom SWISH_SELF_INVOICE_ENABLED). Fälten följer
-- juristens lista (17 kap. 24 § ML 2023:200). Partnerns momsregnr, adress och
-- momshantering är konfiguration per partner, inte hårdkodade. Saknas raden
-- (eller momsregnr/adress) skapas ingen självfaktura.
CREATE TABLE IF NOT EXISTS public.partner_self_invoice_settings (
    partner_profile_id uuid NOT NULL PRIMARY KEY REFERENCES public.profiles(id) ON DELETE RESTRICT,
    -- Serieprefix, t.ex. 'SF-SYRE' → SF-SYRE-2026-0001.
    series_prefix text NOT NULL,
    -- Nästa löpnummer per kalenderår. Räknas upp i samma transaktion som
    -- numret sparas på underlaget, så serien får inga luckor.
    next_number integer DEFAULT 1 NOT NULL,
    series_year integer,
    vat_number text,
    legal_name text,
    address text,
    -- included = överfört belopp innehåller moms (dagens beteende, inget läggs ovanpå)
    -- on_top   = momsen läggs ovanpå andelen: överföringen blir andel × (1 + vat_rate).
    --            Gäller bara Swish-överföringen och bara med SWISH_PAYOUTS_ENABLED=true.
    -- exempt   = momsfri tjänst, hänvisning till 10 kap. 35 § ML
    vat_mode text DEFAULT 'included'::text NOT NULL,
    vat_rate numeric(4,3) DEFAULT 0.25 NOT NULL,
    service_description text,
    agreement_reference text,
    agreement_date date,
    objection_days integer DEFAULT 14 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT partner_self_invoice_settings_vat_mode_check CHECK ((vat_mode = ANY (ARRAY['included'::text, 'on_top'::text, 'exempt'::text]))),
    CONSTRAINT partner_self_invoice_settings_vat_rate_check CHECK (((vat_rate >= (0)::numeric) AND (vat_rate < (1)::numeric))),
    CONSTRAINT partner_self_invoice_settings_next_number_check CHECK ((next_number >= 1))
);

ALTER TABLE public.partner_self_invoice_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.partner_self_invoice_settings FROM anon, authenticated;

-- Numret och en ögonblicksbild av fakturan sparas på månadsunderlaget. Är
-- self_invoice satt ändras den aldrig (rättelse = kreditfaktura, inte omskrivning).
ALTER TABLE public.settlement_statements
  ADD COLUMN IF NOT EXISTS self_invoice_number text,
  ADD COLUMN IF NOT EXISTS self_invoice_date date,
  ADD COLUMN IF NOT EXISTS self_invoice jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS settlement_statements_self_invoice_number_key
  ON public.settlement_statements (self_invoice_number)
  WHERE self_invoice_number IS NOT NULL;

-- Tilldelar (eller återanvänder) underlagets självfakturanummer. Allt i en
-- transaktion med radlås på partnerns serie: inga luckor, inga dubbletter.
CREATE OR REPLACE FUNCTION public.assign_self_invoice_number(p_partner uuid, p_period text, p_date date, p_totals jsonb)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing text;
  v_settings public.partner_self_invoice_settings%ROWTYPE;
  v_year integer := extract(year from p_date)::integer;
  v_number integer;
  v_result text;
BEGIN
  SELECT self_invoice_number INTO v_existing
    FROM public.settlement_statements
   WHERE partner_profile_id = p_partner AND period = p_period
   FOR UPDATE;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_settings
    FROM public.partner_self_invoice_settings
   WHERE partner_profile_id = p_partner
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_settings.series_year IS DISTINCT FROM v_year THEN
    v_number := 1;
  ELSE
    v_number := v_settings.next_number;
  END IF;
  v_result := v_settings.series_prefix || '-' || v_year::text || '-' || lpad(v_number::text, 4, '0');

  UPDATE public.partner_self_invoice_settings
     SET next_number = v_number + 1, series_year = v_year, updated_at = now()
   WHERE partner_profile_id = p_partner;

  INSERT INTO public.settlement_statements (partner_profile_id, period, totals, self_invoice_number, self_invoice_date)
  VALUES (p_partner, p_period, p_totals, v_result, p_date)
  ON CONFLICT (partner_profile_id, period)
  DO UPDATE SET self_invoice_number = EXCLUDED.self_invoice_number, self_invoice_date = EXCLUDED.self_invoice_date;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_self_invoice_number(uuid, text, date, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_self_invoice_number(uuid, text, date, jsonb) TO service_role;

-- Beslut Pablo 2026-12-04: Syres (Bacchi) moms läggs OVANPÅ andelen, 25 %.
-- Partnern hittas på org.nr; finns den inte händer inget. Momsregnr härlett ur
-- org.nr (SE + nummer + 01). Adress okänd → självfakturan skapas inte förrän
-- den fyllts i.
INSERT INTO public.partner_self_invoice_settings (partner_profile_id, series_prefix, vat_number, legal_name, vat_mode, vat_rate)
SELECT p.id, 'SF-SYRE', 'SE559501173401', 'Syre bar och event AB', 'on_top', 0.25
  FROM public.profiles p
 WHERE regexp_replace(coalesce(p.org_number, ''), '[^0-9]', '', 'g') = '5595011734'
 ORDER BY p.created_at
 LIMIT 1
ON CONFLICT (partner_profile_id) DO NOTHING;
