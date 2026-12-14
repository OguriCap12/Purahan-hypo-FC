-- Version 2: managers log in with their club's code only (no email or password).
-- The browser never writes to the database directly: it sends the code with each save to /api/club,
-- which calls these functions with the server's secret key. Each call checks the code again.

create table if not exists public.code_attempts(
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now());
create index if not exists code_attempts_ip_at on public.code_attempts(ip, at);
alter table public.code_attempts enable row level security;
revoke all on public.code_attempts from anon, authenticated;

-- is this the right code for this club? at most 10 wrong tries per connection per hour
create or replace function public.code_check(p_club text, p_code text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  if (select count(*) from public.code_attempts a where a.ip = coalesce(p_ip, '?') and a.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many wrong codes. Wait an hour and try again'); end if;
  select k.code_hash into h from public.club_claim_codes k where k.club_id = p_club;
  if h is null or h <> encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex') then
    insert into public.code_attempts(ip) values (coalesce(p_ip, '?'));
    return jsonb_build_object('ok', false, 'error', 'That code is not right for this club'); end if;
  return jsonb_build_object('ok', true, 'club', p_club);
end $$;

-- save a club's lineup and tactics, only with the right code
create or replace function public.code_save(p_club text, p_code text, p_ip text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := public.code_check(p_club, p_code, p_ip);
begin
  if not (r->>'ok')::boolean then return r; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'xi') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'Not a valid lineup'); end if;
  insert into public.club_setups(club_id, data) values (p_club, p_data)
    on conflict (club_id) do update set data = excluded.data;
  return jsonb_build_object('ok', true, 'club', p_club);
end $$;

revoke all on function public.code_check(text, text, text) from public, anon, authenticated;
revoke all on function public.code_save(text, text, text, jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.code_check(text, text, text) to service_role;
    grant execute on function public.code_save(text, text, text, jsonb) to service_role;
  end if;
end $$;
-- the email-account claim from version 1 is no longer used
revoke all on function public.claim_club(text, text) from authenticated;
