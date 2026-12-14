-- HYPO FC database, version 1: accounts, permanent club ownership, lineups and tactics.
-- Runs on every deploy (scripts/migrate.mjs); every statement is safe to run again.

create table if not exists public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now());

create table if not exists public.clubs(
  id text primary key check (id ~ '^[a-z0-9-]{2,24}$'),
  name text not null check (char_length(name) between 2 and 40),
  short text not null check (short ~ '^[A-Z0-9]{2,4}$'),
  manager text check (char_length(manager) <= 30),
  owner uuid unique references auth.users(id) on delete set null,   -- one club per account, one owner per club
  claimed_at timestamptz,
  created_at timestamptz not null default now());

-- claim codes are stored only as SHA-256 fingerprints and are never readable by any client
create table if not exists public.club_claim_codes(
  club_id text primary key references public.clubs(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'));

create table if not exists public.claim_attempts(
  id bigint generated always as identity primary key,
  user_id uuid not null,
  at timestamptz not null default now());
create index if not exists claim_attempts_user_at on public.claim_attempts(user_id, at);

-- a club's lineup, formation and team instructions: the same on every device
create table if not exists public.club_setups(
  club_id text primary key references public.clubs(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid);

alter table public.profiles enable row level security;
alter table public.clubs enable row level security;
alter table public.club_claim_codes enable row level security;
alter table public.claim_attempts enable row level security;
alter table public.club_setups enable row level security;
revoke all on public.club_claim_codes, public.claim_attempts from anon, authenticated;
revoke insert, update, delete on public.clubs from anon, authenticated;

drop policy if exists "profiles are visible to signed-in managers" on public.profiles;
create policy "profiles are visible to signed-in managers" on public.profiles for select to authenticated using (true);
drop policy if exists "clubs are public" on public.clubs;
create policy "clubs are public" on public.clubs for select to anon, authenticated using (true);
drop policy if exists "setups are public" on public.club_setups;
create policy "setups are public" on public.club_setups for select to anon, authenticated using (true);
drop policy if exists "owners insert their setup" on public.club_setups;
create policy "owners insert their setup" on public.club_setups for insert to authenticated
  with check (exists (select 1 from public.clubs c where c.id = club_id and c.owner = (select auth.uid())));
drop policy if exists "owners update their setup" on public.club_setups;
create policy "owners update their setup" on public.club_setups for update to authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.owner = (select auth.uid())))
  with check (exists (select 1 from public.clubs c where c.id = club_id and c.owner = (select auth.uid())));

-- stamp who changed a setup and when; the client cannot fake either
create or replace function public.stamp_setup() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists stamp_setup on public.club_setups;
create trigger stamp_setup before insert or update on public.club_setups for each row execute function public.stamp_setup();

-- every new account gets a profile with the username chosen at sign-up (or a safe fallback)
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare u text := new.raw_user_meta_data->>'username';
begin
  if u is null or u !~ '^[A-Za-z0-9_]{3,20}$' or exists (select 1 from public.profiles p where lower(p.username) = lower(u)) then
    u := 'manager_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  insert into public.profiles(id, username) values (new.id, u) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- claim a club with its secret code: signed in, at most one club, at most 10 tries an hour
drop function if exists public.claim_club(text, text);
create or replace function public.claim_club(p_club text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); h text;
begin
  -- answers {ok, error} instead of raising, so the recorded attempt is kept and counted
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first'); end if;
  if (select count(*) from public.claim_attempts a where a.user_id = uid and a.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait an hour and try again'); end if;
  insert into public.claim_attempts(user_id) values (uid);
  if exists (select 1 from public.clubs c where c.owner = uid) then return jsonb_build_object('ok', false, 'error', 'Your account already has a club'); end if;
  select k.code_hash into h from public.club_claim_codes k where k.club_id = p_club;
  if h is null or h <> encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'That code is not right for this club'); end if;
  update public.clubs set owner = uid, claimed_at = now() where id = p_club and owner is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'This club already has a manager'); end if;
  return jsonb_build_object('ok', true, 'club', p_club);
end $$;
revoke all on function public.claim_club(text, text) from public, anon;
grant execute on function public.claim_club(text, text) to authenticated;

-- the existing clubs (players and ratings stay in the game code)
insert into public.clubs(id, name, short, manager) values
  ('purahan','Purahan Hypo FC','PUR','Namz'),
  ('atharv','Atharv Hypothesis FC','ATH','Maneesh'),
  ('aarav','Aarav Hypothesis FC','AAR','Veshali'),
  ('devesh','Devesh Hypothesis FC','DEV','Saransh'),
  ('siddhant','Siddhant Hypothesis FC','SID','Nevil'),
  ('alman','Alman Hypothesis FC','ALM','Nyons')
on conflict (id) do update set name = excluded.name, short = excluded.short, manager = excluded.manager;
insert into public.club_claim_codes(club_id, code_hash) values
  ('purahan','9353a49bd6b0114037e2f602539d3d3a5a60c317001337b570ba4185173897f7'),
  ('atharv','a851cd4008d5f8e38560ddb4127c22bf1fdf6f86b6c8f563075e45bdf78c1575'),
  ('aarav','e0d38d1e7799e5a81153977af8235f10ca6da363719660feb6cba4b13083da80'),
  ('devesh','1f5d9165cbafb562c3139160822e9d9ec0e762642c995eaf5996c708f40f46c2'),
  ('siddhant','7394dccff59a27c84afd80134a1db8d7b0dc34f7f6f2a7e08801368429a25b81'),
  ('alman','489d7a5f82986a951ce9c2d83c16d37a16167258bbfd6a576920284c75f298b2')
on conflict (club_id) do nothing;
