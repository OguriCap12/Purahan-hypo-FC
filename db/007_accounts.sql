-- HYPO accounts: a username and a password (no email). A club's Manager Access Code is entered once per account;
-- from then on that account manages the club on every device where it logs in (phone, laptop, any browser).
-- Passwords are stored only as bcrypt hashes. A login is a random session token kept in an HttpOnly cookie that the
-- page's JavaScript cannot read; only its SHA-256 hash is stored here. The access code itself is never stored
-- (only its hash, as before) and never returned by any function.

create table if not exists public.accounts(
  id uuid primary key default gen_random_uuid(),
  username text unique check (username is null or username ~ '^[a-z0-9_]{3,20}$'),  -- null: verified on one device, no username yet
  pass_hash text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz);

create table if not exists public.account_clubs(
  account_id uuid not null references public.accounts(id) on delete cascade,
  club text not null references public.clubs(id),
  verified_at timestamptz not null default now(),
  revoked_at timestamptz,                    -- set by the administrator; the code cannot undo it, only the administrator
  revoked_by uuid references public.accounts(id) on delete set null,
  primary key (account_id, club));

create table if not exists public.account_sessions(
  token_hash text primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz,
  agent text);
create index if not exists account_sessions_account on public.account_sessions(account_id);

create table if not exists public.account_attempts(
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('login','signup')),
  username text,
  ip text,
  ok boolean not null,
  at timestamptz not null default now());
create index if not exists account_attempts_user on public.account_attempts(username, at);
create index if not exists account_attempts_ip on public.account_attempts(ip, at);

alter table public.accounts enable row level security;
alter table public.account_clubs enable row level security;
alter table public.account_sessions enable row level security;
alter table public.account_attempts enable row level security;
revoke all on public.accounts, public.account_clubs, public.account_sessions, public.account_attempts from anon, authenticated;

-- a new login for an account: returns the token (to be put in the cookie); only its hash is kept
create or replace function public.acct_new_session(p_account uuid, p_agent text) returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
begin
  insert into public.account_sessions(token_hash, account_id, agent)
  values (encode(extensions.digest(tok, 'sha256'), 'hex'), p_account, left(coalesce(p_agent, ''), 200));
  return tok;
end $$;

-- the account behind a login token (null when it is unknown, logged out or unused for 180 days)
create or replace function public.acct_from_token(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h text; aid uuid; used timestamptz;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,60}$' then return null; end if;
  h := encode(extensions.digest(p_token, 'sha256'), 'hex');
  select s.account_id, s.last_used_at into aid, used from public.account_sessions s
   where s.token_hash = h and s.revoked_at is null and s.last_used_at > now() - interval '180 days';
  if aid is not null and used < now() - interval '10 minutes' then
    update public.account_sessions set last_used_at = now() where token_hash = h; end if;
  return aid;
end $$;

-- what the page may know about its own account: the username and the clubs it manages (never any code)
create or replace function public.acct_view(p_account uuid) returns jsonb
language sql security definer set search_path = '' stable as $$
  select jsonb_build_object('ok', true,
    'account', jsonb_build_object('username', a.username, 'admin', a.is_admin),
    'clubs', coalesce((select jsonb_agg(c.club order by c.verified_at) from public.account_clubs c
                        where c.account_id = a.id and c.revoked_at is null), '[]'::jsonb),
    'removed', coalesce((select jsonb_agg(c.club order by c.verified_at) from public.account_clubs c
                          where c.account_id = a.id and c.revoked_at is not null), '[]'::jsonb))
  from public.accounts a where a.id = p_account;
$$;

-- the site is Atharv's: while there is no administrator, the first account with a username that is verified for
-- Atharv Hypothesis FC becomes the administrator (it can remove or restore other accounts' access to clubs)
create or replace function public.acct_maybe_admin(p_account uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.accounts where is_admin) then
    update public.accounts a set is_admin = true
     where a.id = p_account and a.username is not null
       and exists (select 1 from public.account_clubs c where c.account_id = a.id and c.club = 'atharv' and c.revoked_at is null);
  end if;
end $$;

-- clubs verified on a device before it had a username go with the account that logs in or signs up there
create or replace function public.acct_merge_device(p_from uuid, p_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_from = p_to then return; end if;
  if not exists (select 1 from public.accounts a where a.id = p_from and a.username is null) then return; end if;
  insert into public.account_clubs(account_id, club, verified_at)
    select p_to, c.club, c.verified_at from public.account_clubs c where c.account_id = p_from and c.revoked_at is null
  on conflict (account_id, club) do nothing;
  delete from public.accounts where id = p_from;
end $$;

create or replace function public.acct_signup(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u text := lower(btrim(coalesce(p->>'username', '')));
  pw text := coalesce(p->>'password', '');
  cur uuid := public.acct_from_token(p->>'token');
  aid uuid;
  tok text;
begin
  if u !~ '^[a-z0-9_]{3,20}$' then return jsonb_build_object('ok', false, 'error', 'Usernames are 3 to 20 letters, numbers or _'); end if;
  if length(pw) < 8 or octet_length(pw) > 72 then return jsonb_build_object('ok', false, 'error', 'Passwords need 8 to 72 characters'); end if;
  if (select count(*) from public.account_attempts t where t.kind = 'signup' and t.ip = p->>'ip' and t.at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'Too many new accounts from this connection. Try again in an hour'); end if;
  insert into public.account_attempts(kind, username, ip, ok) values ('signup', u, p->>'ip', true);
  if exists (select 1 from public.accounts a where a.username = u) then
    return jsonb_build_object('ok', false, 'error', 'That username is taken'); end if;
  -- this device was verified with a club code but has no username yet: it simply gets one (same login, same clubs)
  if cur is not null and exists (select 1 from public.accounts a where a.id = cur and a.username is null) then
    update public.accounts set username = u, pass_hash = extensions.crypt(pw, extensions.gen_salt('bf', 10)), last_login_at = now() where id = cur;
    perform public.acct_maybe_admin(cur);
    return public.acct_view(cur);
  end if;
  insert into public.accounts(username, pass_hash, last_login_at)
  values (u, extensions.crypt(pw, extensions.gen_salt('bf', 10)), now()) returning id into aid;
  if p->>'token' is not null then
    update public.account_sessions set revoked_at = now() where token_hash = encode(extensions.digest(p->>'token', 'sha256'), 'hex') and revoked_at is null; end if;
  tok := public.acct_new_session(aid, p->>'agent');
  return public.acct_view(aid) || jsonb_build_object('token', tok);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'That username is taken');
end $$;

create or replace function public.acct_login(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u text := lower(btrim(coalesce(p->>'username', '')));
  pw text := coalesce(p->>'password', '');
  cur uuid := public.acct_from_token(p->>'token');
  a record;
  tok text;
begin
  if (select count(*) from public.account_attempts t where t.kind = 'login' and not t.ok and t.username = u and t.at > now() - interval '15 minutes') >= 10
     or (select count(*) from public.account_attempts t where t.kind = 'login' and not t.ok and t.ip = p->>'ip' and t.at > now() - interval '15 minutes') >= 40 then
    return jsonb_build_object('ok', false, 'error', 'Too many wrong passwords. Wait 15 minutes and try again'); end if;
  select * into a from public.accounts x where x.username = u;
  if a.id is null or a.pass_hash is null or a.pass_hash <> extensions.crypt(pw, a.pass_hash) then
    insert into public.account_attempts(kind, username, ip, ok) values ('login', u, p->>'ip', false);
    return jsonb_build_object('ok', false, 'error', 'Wrong username or password'); end if;
  insert into public.account_attempts(kind, username, ip, ok) values ('login', u, p->>'ip', true);
  update public.accounts set last_login_at = now() where id = a.id;
  perform public.acct_merge_device(cur, a.id);
  if p->>'token' is not null then
    update public.account_sessions set revoked_at = now() where token_hash = encode(extensions.digest(p->>'token', 'sha256'), 'hex') and revoked_at is null; end if;
  perform public.acct_maybe_admin(a.id);
  tok := public.acct_new_session(a.id, p->>'agent');
  return public.acct_view(a.id) || jsonb_build_object('token', tok);
end $$;

create or replace function public.acct_me(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare aid uuid := public.acct_from_token(p->>'token');
begin
  if aid is null then return jsonb_build_object('ok', false, 'relogin', true, 'error', 'Not logged in'); end if;
  return public.acct_view(aid);
end $$;

-- enter a club's Manager Access Code once: the account (or, without one, a new account for this device) manages the club
create or replace function public.acct_verify(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_club text := p->>'club';
  aid uuid := public.acct_from_token(p->>'token');
  h text;
  tok text;
  was timestamptz;
begin
  if not exists (select 1 from public.clubs c where c.id = v_club) then return jsonb_build_object('ok', false, 'error', 'Pick your club'); end if;
  select k.code_hash into h from public.club_claim_codes k where k.club_id = v_club;
  if h is null or h <> encode(extensions.digest(upper(btrim(coalesce(p->>'code', ''))), 'sha256'), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'That code is not right for this club'); end if;
  if aid is not null then
    select c.revoked_at into was from public.account_clubs c where c.account_id = aid and c.club = v_club;
    if was is not null then
      return jsonb_build_object('ok', false, 'error', 'The administrator removed this account''s access to this club. Ask them to restore it'); end if;
  else
    insert into public.accounts default values returning id into aid;
    tok := public.acct_new_session(aid, p->>'agent');
  end if;
  insert into public.account_clubs(account_id, club) values (aid, v_club) on conflict (account_id, club) do nothing;
  perform public.acct_maybe_admin(aid);
  return public.acct_view(aid) || case when tok is null then '{}'::jsonb else jsonb_build_object('token', tok) end;
end $$;

create or replace function public.acct_logout(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.account_sessions set revoked_at = now()
   where token_hash = encode(extensions.digest(coalesce(p->>'token', ''), 'sha256'), 'hex') and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- the administrator sees which accounts manage which clubs, and can remove or restore an account's access
create or replace function public.acct_admin(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aid uuid := public.acct_from_token(p->>'token');
  op text := coalesce(p->>'op', 'list');
  tid uuid;
begin
  if aid is null or not exists (select 1 from public.accounts a where a.id = aid and a.is_admin) then
    return jsonb_build_object('ok', false, 'error', 'Only the administrator can do this'); end if;
  if op in ('revoke', 'restore') then
    if coalesce(p->>'account', '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'error', 'Unknown account'); end if;
    tid := (p->>'account')::uuid;
    if op = 'revoke' and tid = aid then return jsonb_build_object('ok', false, 'error', 'You cannot remove your own access'); end if;
    update public.account_clubs
       set revoked_at = case when op = 'revoke' then now() end, revoked_by = case when op = 'revoke' then aid end
     where account_id = tid and club = p->>'club';
    if not found then return jsonb_build_object('ok', false, 'error', 'That account does not manage that club'); end if;
  elsif op <> 'list' then
    return jsonb_build_object('ok', false, 'error', 'Unknown action');
  end if;
  return jsonb_build_object('ok', true, 'verified', coalesce((select jsonb_agg(jsonb_build_object(
      'account', c.account_id, 'username', a.username, 'club', c.club, 'verified_at', c.verified_at, 'revoked_at', c.revoked_at,
      'last_seen', (select max(s.last_used_at) from public.account_sessions s where s.account_id = a.id and s.revoked_at is null))
      order by c.club, c.verified_at)
    from public.account_clubs c join public.accounts a on a.id = c.account_id), '[]'::jsonb));
end $$;

-- every online action checks who is asking. A logged-in account arrives as 'S:<token>' (the server reads the token from
-- the HttpOnly cookie); pages from before accounts still send the club's code itself.
create or replace function public.code_check(p_club text, p_code text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h text; aid uuid;
begin
  if left(coalesce(p_code, ''), 2) = 'S:' then
    aid := public.acct_from_token(substr(p_code, 3));
    if aid is null then return jsonb_build_object('ok', false, 'relogin', true, 'error', 'You are logged out. Log in again on the Manager page'); end if;
    if not exists (select 1 from public.account_clubs c where c.account_id = aid and c.club = p_club and c.revoked_at is null) then
      return jsonb_build_object('ok', false, 'relogin', true, 'error', 'Your account does not manage this club'); end if;
    return jsonb_build_object('ok', true, 'club', p_club);
  end if;
  select k.code_hash into h from public.club_claim_codes k where k.club_id = p_club;
  if h is null or h <> encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'That code is not right for this club'); end if;
  return jsonb_build_object('ok', true, 'club', p_club);
end $$;

revoke all on function public.acct_new_session(uuid, text) from public, anon, authenticated;
revoke all on function public.acct_from_token(text) from public, anon, authenticated;
revoke all on function public.acct_view(uuid) from public, anon, authenticated;
revoke all on function public.acct_maybe_admin(uuid) from public, anon, authenticated;
revoke all on function public.acct_merge_device(uuid, uuid) from public, anon, authenticated;
revoke all on function public.acct_signup(jsonb) from public, anon, authenticated;
revoke all on function public.acct_login(jsonb) from public, anon, authenticated;
revoke all on function public.acct_me(jsonb) from public, anon, authenticated;
revoke all on function public.acct_verify(jsonb) from public, anon, authenticated;
revoke all on function public.acct_logout(jsonb) from public, anon, authenticated;
revoke all on function public.acct_admin(jsonb) from public, anon, authenticated;
revoke all on function public.code_check(text, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.acct_signup(jsonb), public.acct_login(jsonb), public.acct_me(jsonb), public.acct_verify(jsonb),
      public.acct_logout(jsonb), public.acct_admin(jsonb), public.code_check(text, text, text) to service_role;
  end if;
end $$;
