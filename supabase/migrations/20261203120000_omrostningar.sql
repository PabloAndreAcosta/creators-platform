-- Omröstningar: en plats där publiken får inflytande. Första omröstningen
-- gäller musikschemat på en klubbkväll (fast schema eller DJ:n efter golvet).
--
-- KÖRS INTE MOT PRODUKTIONEN UTAN PABLOS JA. Bara nya tabeller; inget
-- befintligt ändras, så migrationen är inte destruktiv.
--
-- Skrivningar sker bara via serveråtgärder med service role (som DJ-önskemålen):
-- röstning kräver inloggning och kontrolleras i appen (src/app/tyck-till/
-- poll-actions.ts), admin skapar och stänger (src/app/(dashboard)/dashboard/
-- admin/omrostningar). RLS nedan är försvar på djupet: alla får läsa öppna och
-- stängda omröstningar, utkast syns bara för admin, och rösterna (vem som
-- röstat på vad) går inte att läsa direkt alls.

begin;

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  question text not null check (char_length(question) between 3 and 200),
  description text check (description is null or char_length(description) <= 2000),
  -- Samma nyckel som dj_wishes: 'series:<uuid>' eller 'host:<uuid>'. Tom = fristående.
  scope_key text check (scope_key is null or scope_key ~ '^(series|host):[0-9a-f-]{36}$'),
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  closes_at timestamptz,
  -- "Så blev det": arrangörens beslut efter omröstningen.
  result_note text check (result_note is null or char_length(result_note) <= 4000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index polls_scope_open on public.polls (scope_key) where status = 'open';

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  description text check (description is null or char_length(description) <= 500),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  -- För den sammansatta främmande nyckeln från poll_votes.
  unique (id, poll_id)
);
create index poll_options_poll on public.poll_options (poll_id, position);

-- En röst per person och omröstning. Att byta röst är en uppdatering av raden.
-- Den sammansatta nyckeln gör att en röst aldrig kan peka på ett alternativ i
-- en annan omröstning.
create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null,
  voter_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, voter_id),
  foreign key (option_id, poll_id) references public.poll_options (id, poll_id) on delete cascade
);
create index poll_votes_option on public.poll_votes (option_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

-- Standardrättigheterna i schemat public ger anon/authenticated allt. Bara läsning
-- av omröstningarna och alternativen; rösterna inte alls.
revoke all on public.polls, public.poll_options, public.poll_votes from anon, authenticated;
grant select on public.polls, public.poll_options to anon, authenticated;

-- Två policyer per tabell: is_current_user_admin() är inte beviljad anon, och
-- en policy som nämner den skulle ge anon "permission denied" i stället för rader.
create policy polls_read_public on public.polls
  for select to anon
  using (status in ('open', 'closed'));

create policy polls_read_authenticated on public.polls
  for select to authenticated
  using (status in ('open', 'closed') or (select public.is_current_user_admin()));

create policy poll_options_read_public on public.poll_options
  for select to anon
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_options.poll_id and p.status in ('open', 'closed')
    )
  );

create policy poll_options_read_authenticated on public.poll_options
  for select to authenticated
  using (
    exists (
      select 1 from public.polls p
      where p.id = poll_options.poll_id
        and (p.status in ('open', 'closed') or (select public.is_current_user_admin()))
    )
  );

commit;
