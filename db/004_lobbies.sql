-- Version 4: HYPO MATCH online play. A manager creates a lobby, friends join with its code, everyone prepares
-- their own club in the tactical room, says READY, and the host starts. The match engine runs on the server
-- (api/lobby.js) and on every device from the same seed and the same locked setups, so all devices see the same match.
-- Browsers never touch these tables: every change goes through lobby_act() via /api/lobby with the server's secret key,
-- and lobby_act() checks the club code again on every call.

create table if not exists public.lobbies(
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host text not null references public.clubs(id),
  status text not null default 'OPEN'
    check (status in ('OPEN','PREPARING','READY_CHECK','STARTING','IN_MATCH','COMPLETED','CANCELLED')),
  format text not null default 'single' check (format in ('single','knockout','league')),
  max_players int not null default 2 check (max_players between 2 and 6),
  round int not null default 0 check (round between 0 and 30),
  -- [{r, a, b, st: pending|live|done|void|wo|bye, mid, ga, gb, pa, pb, w}]
  fixtures jsonb not null default '[]'::jsonb check (jsonb_typeof(fixtures) = 'array' and pg_column_size(fixtures) < 20000),
  ver bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());

create table if not exists public.lobby_members(
  lobby_id uuid not null references public.lobbies(id) on delete cascade,
  club text not null references public.clubs(id),
  status text not null default 'JOINED' check (status in ('JOINED','READY','LEFT','REMOVED')),
  active boolean not null default true,
  prep jsonb check (prep is null or (jsonb_typeof(prep) = 'object' and pg_column_size(prep) < 20000)),
  ready_at timestamptz,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (lobby_id, club),
  check (not active or status in ('JOINED','READY')));
-- a club can be in only one live lobby at a time (also stops double-clicks creating two lobbies)
do $$ begin -- 009 replaces this rule by one that leaves AI clubs out: do not bring the old one back on later runs
  if to_regclass('public.lobby_members_one_active_human') is null then
    create unique index if not exists lobby_members_one_active on public.lobby_members(club) where active;
  end if;
end $$;

create table if not exists public.lobby_chat(
  id bigint generated always as identity primary key,
  lobby_id uuid not null references public.lobbies(id) on delete cascade,
  club text not null references public.clubs(id),
  body text not null check (char_length(body) between 1 and 300),
  at timestamptz not null default now());
create index if not exists lobby_chat_lobby on public.lobby_chat(lobby_id, id);

create table if not exists public.lobby_matches(
  id uuid primary key default gen_random_uuid(),
  lobby_id uuid not null references public.lobbies(id) on delete cascade,
  round int not null,
  home text not null references public.clubs(id),
  away text not null references public.clubs(id),
  seed bigint not null check (seed between 0 and 4294967295),
  home_setup jsonb not null,
  away_setup jsonb not null,
  tl jsonb not null default '[[],[]]'::jsonb,     -- in-match team instructions per side: [[minute, instructions], ...]
  subs jsonb not null default '[[],[]]'::jsonb,   -- in-match substitutions per side: [[minute, slot, player], ...]
  start_at timestamptz not null,
  ms_min int not null check (ms_min between 200 and 10000),
  ht_ms int not null check (ht_ms between 0 and 120000),
  end_min int not null check (end_min between 90 and 100),
  status text not null default 'LIVE' check (status in ('LIVE','DONE')),
  result jsonb,
  ver int not null default 1,
  check (home <> away),
  unique (lobby_id, round, home),
  unique (lobby_id, round, away));

-- share of each cutscene's normal length (100 in real matches; smaller only in automated tests)
alter table public.lobby_matches add column if not exists cut_pct int not null default 100 check (cut_pct between 1 and 100);

alter table public.lobbies enable row level security;
alter table public.lobby_members enable row level security;
alter table public.lobby_chat enable row level security;
alter table public.lobby_matches enable row level security;
revoke all on public.lobbies, public.lobby_members, public.lobby_chat, public.lobby_matches from anon, authenticated;

-- match minute right now: 45 minutes, a half-time break, then the second half
create or replace function public.lobby_minute(m public.lobby_matches) returns numeric
language sql stable set search_path = '' as $$
  select case when w < 0 then 0
              when w < 45 * m.ms_min then w / m.ms_min
              when w < 45 * m.ms_min + m.ht_ms then 45
              else (w - m.ht_ms) / m.ms_min end
  from (select extract(epoch from (now() - m.start_at)) * 1000 as w) x
$$;

-- everything one manager may see about their lobby (the other clubs' preparation stays hidden until kick-off)
create or replace function public.lobby_view(p_lobby uuid, p_me text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ok', true,
    'now', round(extract(epoch from now()) * 1000),
    'me', p_me,
    'lobby', jsonb_build_object('id', l.id, 'code', l.code, 'host', l.host, 'status', l.status, 'format', l.format,
               'max', l.max_players, 'round', l.round, 'fixtures', l.fixtures, 'ver', l.ver),
    'members', coalesce((select jsonb_agg(jsonb_build_object('club', m.club, 'name', c.name, 'short', c.short, 'manager', c.manager,
                 'status', m.status, 'active', m.active, 'seen', round(extract(epoch from (now() - m.last_seen))),
                 'prepared', m.prep is not null) order by m.joined_at)
               from public.lobby_members m join public.clubs c on c.id = m.club where m.lobby_id = l.id), '[]'::jsonb),
    'chat', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'club', x.club, 'body', x.body,
                 'at', round(extract(epoch from x.at) * 1000)) order by x.id)
               from (select * from public.lobby_chat h where h.lobby_id = l.id order by h.id desc limit 60) x), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'round', t.round, 'home', t.home, 'away', t.away,
                 'seed', t.seed, 'home_setup', t.home_setup, 'away_setup', t.away_setup, 'tl', t.tl, 'subs', t.subs,
                 'start_at', round(extract(epoch from t.start_at) * 1000), 'ms_min', t.ms_min, 'ht_ms', t.ht_ms,
                 'end_min', t.end_min, 'cut_pct', t.cut_pct, 'status', t.status, 'result', t.result, 'ver', t.ver) order by t.home)
               from public.lobby_matches t where t.lobby_id = l.id and t.round = l.round), '[]'::jsonb),
    'prep', (select m.prep from public.lobby_members m where m.lobby_id = l.id and m.club = p_me))
  from public.lobbies l where l.id = p_lobby
$$;

-- after any ready change: READY_CHECK when everyone with a match this round is ready, else PREPARING
create or replace function public.lobby_recheck(p_lobby uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare st text; need int; rdy int;
begin
  select l.status into st from public.lobbies l where l.id = p_lobby;
  if st not in ('PREPARING','READY_CHECK') then return; end if;
  select count(*), count(*) filter (where m.status = 'READY' and m.active) into need, rdy
  from public.lobbies l, jsonb_array_elements(l.fixtures) f, lateral (values (f->>'a'), (f->>'b')) v(club)
  join public.lobby_members m on m.lobby_id = p_lobby and m.club = v.club
  where l.id = p_lobby and (f->>'r')::int = l.round and f->>'st' = 'pending';
  update public.lobbies set status = case when need > 0 and need = rdy then 'READY_CHECK' else 'PREPARING' end
  where id = p_lobby;
end $$;

create or replace function public.lobby_act(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me text := p->>'club';
  act text := p->>'action';
  chk jsonb;
  L public.lobbies%rowtype;
  X public.lobbies%rowtype;
  mt public.lobby_matches%rowtype;
  lid uuid;
  c text;
  n int;
  k int;
  side int;
  cur numeric;
  minute int;
  fj jsonb;
  ms text;
  alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;

  -- this club's live lobby, or (to look at a finished one) a lobby it was in
  select m.lobby_id into lid from public.lobby_members m where m.club = me and m.active;
  if lid is null and p ? 'lobby' and (p->>'lobby') ~ '^[0-9a-f-]{36}$' then
    select m.lobby_id into lid from public.lobby_members m where m.club = me and m.lobby_id = (p->>'lobby')::uuid;
  end if;
  if lid is not null then select * into L from public.lobbies where id = lid for update; end if;

  -- a lobby nobody has looked at for 3 hours is closed
  if L.id is not null and L.status in ('OPEN','PREPARING','READY_CHECK')
     and (select max(m.last_seen) from public.lobby_members m where m.lobby_id = L.id and m.active) < now() - interval '3 hours' then
    update public.lobbies set status = 'CANCELLED', ver = ver + 1, updated_at = now() where id = L.id;
    update public.lobby_members set active = false where lobby_id = L.id;
    if act <> 'state' then L := null; lid := null; else select * into L from public.lobbies where id = lid; end if;
  end if;

  if act = 'create' then
    if L.id is not null and L.status not in ('COMPLETED','CANCELLED') then
      return public.lobby_view(L.id, me) || '{"existing":true}'::jsonb; end if;
    for k in 1..8 loop
      c := '';
      for n in 1..6 loop c := c || substr(alpha, 1 + floor(random() * 32)::int, 1); end loop;
      begin
        insert into public.lobbies(code, host) values (c, me) returning * into L;
        insert into public.lobby_members(lobby_id, club) values (L.id, me);
        return public.lobby_view(L.id, me);
      exception when unique_violation then
        select m.lobby_id into lid from public.lobby_members m where m.club = me and m.active;
        if lid is not null then return public.lobby_view(lid, me) || '{"existing":true}'::jsonb; end if;
      end;
    end loop;
    return jsonb_build_object('ok', false, 'error', 'Could not make a lobby code. Try again');

  elsif act = 'join' then
    c := upper(btrim(coalesce(p->>'lobby_code', '')));
    select * into X from public.lobbies where code = c for update;
    if X.id is null then return jsonb_build_object('ok', false, 'error', 'There is no lobby with that code'); end if;
    if L.id is not null and L.status not in ('COMPLETED','CANCELLED') then
      if L.id = X.id then return public.lobby_view(L.id, me); end if;
      return jsonb_build_object('ok', false, 'error', 'Your club is already in lobby ' || L.code || '. Leave it first', 'lobby_code', L.code); end if;
    if X.status in ('COMPLETED','CANCELLED') then return jsonb_build_object('ok', false, 'error', 'This lobby is closed'); end if;
    if X.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'This match has already started'); end if;
    select m.status into ms from public.lobby_members m where m.lobby_id = X.id and m.club = me;
    if ms = 'REMOVED' then return jsonb_build_object('ok', false, 'error', 'The host removed your club from this lobby'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = X.id and m.active;
    if n >= X.max_players then return jsonb_build_object('ok', false, 'error', 'This lobby is full'); end if;
    begin
      insert into public.lobby_members(lobby_id, club) values (X.id, me)
        on conflict (lobby_id, club) do update set status = 'JOINED', active = true, ready_at = null, joined_at = now(), last_seen = now();
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'Your club is already in another lobby. Leave it first');
    end;
    update public.lobbies set ver = ver + 1, updated_at = now() where id = X.id;
    return public.lobby_view(X.id, me);
  end if;

  if L.id is null then
    if act = 'state' then return jsonb_build_object('ok', true, 'now', round(extract(epoch from now()) * 1000), 'me', me, 'lobby', null); end if;
    return jsonb_build_object('ok', false, 'error', 'You are not in a lobby');
  end if;

  if act = 'rematch' then
    -- play again with the same clubs: the finished lobby opens again (its old matches are cleared)
    if L.host <> me then return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;
    if L.status <> 'COMPLETED' then return jsonb_build_object('ok', false, 'error', 'This lobby is still going'); end if;
    if exists (select 1 from public.lobby_members m where m.club = me and m.active and m.lobby_id <> L.id) then
      return jsonb_build_object('ok', false, 'error', 'Your club is already in another lobby'); end if;
    begin
      update public.lobby_members m set active = true, status = 'JOINED', ready_at = null, last_seen = now()
      where m.lobby_id = L.id and (m.club = me or (m.status in ('JOINED','READY')
        and not exists (select 1 from public.lobby_members o where o.club = m.club and o.active)));
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'A club just joined another lobby. Try again');
    end;
    delete from public.lobby_matches where lobby_id = L.id;
    update public.lobbies set status = 'OPEN', round = 0, fixtures = '[]'::jsonb, ver = ver + 1, updated_at = now() where id = L.id;
    return public.lobby_view(L.id, me);
  end if;

  if act = 'state' then
    update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active;
    -- kick-off: STARTING becomes IN_MATCH once the countdown is over
    if L.status = 'STARTING' and not exists (select 1 from public.lobby_matches t where t.lobby_id = L.id and t.round = L.round and t.start_at > now()) then
      update public.lobbies set status = 'IN_MATCH', ver = ver + 1, updated_at = now() where id = L.id; end if;
    return public.lobby_view(L.id, me);

  elsif act = 'chat' then
    c := btrim(coalesce(p->>'text', ''));
    if c = '' or char_length(c) > 300 then return jsonb_build_object('ok', false, 'error', 'Messages are 1 to 300 characters'); end if;
    if not exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active) then
      return jsonb_build_object('ok', false, 'error', 'You are not in this lobby'); end if;
    if (select count(*) from public.lobby_chat h where h.club = me and h.at > now() - interval '10 seconds') >= 5 then
      return jsonb_build_object('ok', false, 'error', 'Slow down a little'); end if;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, c);
    update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
    return public.lobby_view(L.id, me);

  elsif act = 'leave' then
    if not exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active) then
      return jsonb_build_object('ok', true, 'lobby', null); end if;
    update public.lobby_members set status = 'LEFT', active = false, ready_at = null where lobby_id = L.id and club = me;
    if L.status in ('OPEN','PREPARING','READY_CHECK') then
      if L.status = 'OPEN' or L.format = 'single' then
        -- back to the lobby: a single match needs two clubs again
        update public.lobbies set status = 'OPEN', round = 0, fixtures = '[]'::jsonb where id = L.id;
        update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active;
      else
        -- league: their unplayed matches are void; knockout: the opponent goes through
        update public.lobbies set fixtures = (select coalesce(jsonb_agg(case
            when e.f->>'st' = 'pending' and (e.f->>'a' = me or e.f->>'b' = me) then
              case when L.format = 'knockout' then e.f || jsonb_build_object('st', 'wo', 'w', case when e.f->>'a' = me then e.f->>'b' else e.f->>'a' end)
                   else e.f || '{"st":"void"}'::jsonb end
            when e.f->>'st' = 'bye' and e.f->>'a' = me and (e.f->>'r')::int >= L.round then e.f || '{"st":"void"}'::jsonb
            else e.f end order by e.o), '[]'::jsonb)
          from jsonb_array_elements(L.fixtures) with ordinality e(f, o)) where id = L.id;
        perform public.lobby_recheck(L.id);
      end if;
    end if;
    -- the host's job passes to the club that joined first; an empty lobby closes
    select m.club into c from public.lobby_members m where m.lobby_id = L.id and m.active order by m.joined_at limit 1;
    if c is null then
      update public.lobbies set status = case when status in ('STARTING','IN_MATCH') then status else 'CANCELLED' end where id = L.id;
    elsif L.host = me then
      update public.lobbies set host = c where id = L.id;
    end if;
    update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, '(left the lobby)');
    return jsonb_build_object('ok', true, 'lobby', null, 'left', L.id);
  end if;

  -- everything below needs an active member (and any request shows they are still connected)
  update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'Your club is no longer in this lobby'); end if;

  if act in ('remove','settings','close','prepare','start') and L.host <> me then
    return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;

  if act = 'remove' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Clubs can only be removed before preparation starts'); end if;
    c := p->>'target';
    if c = me then return jsonb_build_object('ok', false, 'error', 'Use Leave to leave your own lobby'); end if;
    update public.lobby_members set status = 'REMOVED', active = false, ready_at = null where lobby_id = L.id and club = c and active;
    if not found then return jsonb_build_object('ok', false, 'error', 'That club is not in the lobby'); end if;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, c, '(removed by the host)');

  elsif act = 'settings' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Settings can only change before preparation starts'); end if;
    n := coalesce((p->>'max')::int, L.max_players);
    select count(*) into k from public.lobby_members m where m.lobby_id = L.id and m.active;
    if n < 2 or n > 6 then return jsonb_build_object('ok', false, 'error', 'A lobby holds 2 to 6 clubs'); end if;
    if n < k then return jsonb_build_object('ok', false, 'error', 'There are already ' || k || ' clubs in the lobby'); end if;
    c := coalesce(p->>'format', L.format);
    if c not in ('single','knockout','league') then return jsonb_build_object('ok', false, 'error', 'Unknown format'); end if;
    update public.lobbies set max_players = n, format = c where id = L.id;

  elsif act = 'close' then
    if L.status in ('STARTING','IN_MATCH') then return jsonb_build_object('ok', false, 'error', 'A match is being played. Close the lobby after it'); end if;
    update public.lobbies set status = 'CANCELLED' where id = L.id;
    update public.lobby_members set active = false where lobby_id = L.id;

  elsif act = 'prepare' then
    if L.status <> 'OPEN' then return public.lobby_view(L.id, me); end if;
    -- the server drew the fixtures for exactly these clubs; if someone joined or left meanwhile, try again
    if (select coalesce(jsonb_agg(m.club order by m.club), '[]'::jsonb) from public.lobby_members m where m.lobby_id = L.id and m.active)
       <> (select coalesce(jsonb_agg(v order by v), '[]'::jsonb) from jsonb_array_elements_text(p->'clubs') v) then
      return jsonb_build_object('ok', false, 'error', 'The clubs in the lobby just changed. Try again'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = L.id and m.active;
    if n < 2 then return jsonb_build_object('ok', false, 'error', 'You need at least one more club to play'); end if;
    if L.format = 'single' and n <> 2 then return jsonb_build_object('ok', false, 'error', 'A single match is for exactly two clubs. Choose knockout or mini league for more'); end if;
    if jsonb_typeof(p->'fixtures') <> 'array' or jsonb_array_length(p->'fixtures') = 0 then
      return jsonb_build_object('ok', false, 'error', 'No fixtures'); end if;
    update public.lobbies set status = 'PREPARING', round = 1, fixtures = p->'fixtures' where id = L.id;
    update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active;
    perform public.lobby_recheck(L.id);

  elsif act in ('prep','ready','unready') then
    if L.status not in ('PREPARING','READY_CHECK') then return jsonb_build_object('ok', false, 'error', 'The tactical room is not open'); end if;
    if act = 'ready' and not exists (select 1 from jsonb_array_elements(L.fixtures) e(f)
        where (f->>'r')::int = L.round and f->>'st' = 'pending' and (f->>'a' = me or f->>'b' = me)) then
      return jsonb_build_object('ok', false, 'error', 'Your club has no match this round'); end if;
    if act in ('prep','ready') then
      if jsonb_typeof(p->'data') <> 'object' then return jsonb_build_object('ok', false, 'error', 'Not a valid lineup'); end if;
      -- any change after READY takes the READY back, so an old setup can never be the one that plays
      update public.lobby_members set prep = p->'data',
        status = case when act = 'ready' then 'READY' when prep is distinct from p->'data' then 'JOINED' else status end,
        ready_at = case when act = 'ready' then now() when prep is distinct from p->'data' then null else ready_at end
      where lobby_id = L.id and club = me;
    else
      update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and club = me;
    end if;
    perform public.lobby_recheck(L.id);

  elsif act = 'start' then
    if L.status in ('STARTING','IN_MATCH') then return public.lobby_view(L.id, me); end if;   -- a second click changes nothing
    perform public.lobby_recheck(L.id);
    select * into X from public.lobbies where id = L.id;
    if X.status <> 'READY_CHECK' then return jsonb_build_object('ok', false, 'error', 'Not every manager is ready'); end if;
    -- every manager with a match must be connected right now, ready, and have a saved setup
    select string_agg(cl.name, ', ') into c
    from jsonb_array_elements(X.fixtures) e(f), lateral (values (f->>'a'), (f->>'b')) v(club)
    join public.lobby_members m on m.lobby_id = X.id and m.club = v.club
    join public.clubs cl on cl.id = m.club
    where (f->>'r')::int = X.round and f->>'st' = 'pending'
      and (not m.active or m.status <> 'READY' or m.prep is null or m.last_seen < now() - interval '20 seconds');
    if c is not null then return jsonb_build_object('ok', false, 'error', 'Waiting for ' || c || ' to reconnect'); end if;
    -- the server sent one seed per pending fixture of this round; they must match exactly
    if (select coalesce(jsonb_agg((f->>'a') || '|' || (f->>'b') order by f->>'a'), '[]'::jsonb) from jsonb_array_elements(X.fixtures) e(f)
          where (f->>'r')::int = X.round and f->>'st' = 'pending')
       <> (select coalesce(jsonb_agg((g->>'a') || '|' || (g->>'b') order by g->>'a'), '[]'::jsonb) from jsonb_array_elements(p->'matches') g) then
      return jsonb_build_object('ok', false, 'error', 'The fixtures changed. Try again'); end if;
    for fj in select * from jsonb_array_elements(p->'matches') loop
      insert into public.lobby_matches(lobby_id, round, home, away, seed, home_setup, away_setup, start_at, ms_min, ht_ms, end_min, cut_pct)
      values (X.id, X.round, fj->>'a', fj->>'b', (fj->>'seed')::bigint,
        (select m.prep from public.lobby_members m where m.lobby_id = X.id and m.club = fj->>'a'),
        (select m.prep from public.lobby_members m where m.lobby_id = X.id and m.club = fj->>'b'),
        now() + make_interval(secs => (p->>'delay_ms')::int / 1000.0), (p->>'ms_min')::int, (p->>'ht_ms')::int, (fj->>'end_min')::int, coalesce((p->>'cut_pct')::int, 100));
    end loop;
    update public.lobbies set status = 'STARTING', fixtures = (select jsonb_agg(case
        when (e.f->>'r')::int = X.round and e.f->>'st' = 'pending' then e.f || jsonb_build_object('st', 'live',
          'mid', (select t.id from public.lobby_matches t where t.lobby_id = X.id and t.round = X.round and t.home = e.f->>'a'))
        else e.f end order by e.o) from jsonb_array_elements(X.fixtures) with ordinality e(f, o))
    where id = X.id;

  elsif act = 'change' then
    select * into mt from public.lobby_matches t where t.id = (p->>'match')::uuid and t.lobby_id = L.id for update;
    if mt.id is null or mt.status <> 'LIVE' then return jsonb_build_object('ok', false, 'error', 'That match is over'); end if;
    side := case when mt.home = me then 0 when mt.away = me then 1 else null end;
    if side is null then return jsonb_build_object('ok', false, 'error', 'You can only change your own club'); end if;
    -- the server worked out the minute from the match clock (which stops for cutscenes); here only its range is checked
    minute := (p->>'minute')::int;
    if minute is null or minute < 2 or minute >= mt.end_min then
      return jsonb_build_object('ok', false, 'error', 'Too late for that change'); end if;
    if p->>'kind' = 'tx' and jsonb_typeof(p->'entry') = 'object' then
      if jsonb_array_length(mt.tl->side) >= 30 then return jsonb_build_object('ok', false, 'error', 'That is enough changes for one match'); end if;
      update public.lobby_matches set tl = jsonb_set(tl, array[side::text], (tl->side) || jsonb_build_array(jsonb_build_array(minute, p->'entry'))), ver = ver + 1 where id = mt.id;
    elsif p->>'kind' = 'sub' and jsonb_typeof(p->'entry') = 'array' and jsonb_array_length(p->'entry') = 2 then
      if jsonb_array_length(mt.subs->side) >= 3 then return jsonb_build_object('ok', false, 'error', 'No substitutions left'); end if;
      update public.lobby_matches set subs = jsonb_set(subs, array[side::text], (subs->side) || jsonb_build_array(jsonb_build_array(minute, (p->'entry'->>0)::int, (p->'entry'->>1)::int))), ver = ver + 1 where id = mt.id;
    else
      return jsonb_build_object('ok', false, 'error', 'Not a valid change');
    end if;

  elsif act = 'finish' then
    -- results worked out by the server's match engine, saved once the final whistle has gone
    for fj in select * from jsonb_array_elements(coalesce(p->'results', '[]'::jsonb)) loop
      update public.lobby_matches t set status = 'DONE', result = fj->'result'
      where t.id = (fj->>'match')::uuid and t.lobby_id = L.id and t.status = 'LIVE'
        and now() >= t.start_at + make_interval(secs => (t.end_min * t.ms_min + t.ht_ms) / 1000.0)
      returning * into mt;
      if mt.id is not null then
        update public.lobbies set fixtures = (select jsonb_agg(case when e.f->>'mid' = mt.id::text then
            e.f || jsonb_build_object('st', 'done', 'ga', mt.result->'ga', 'gb', mt.result->'gb', 'pa', mt.result->'pa', 'pb', mt.result->'pb', 'w', mt.result->'w')
            else e.f end order by e.o) from jsonb_array_elements(fixtures) with ordinality e(f, o))
        where id = L.id;
      end if;
      mt := null;
    end loop;

  elsif act = 'advance' then
    -- next round (or the end) once every match of this round is decided
    select * into X from public.lobbies where id = L.id;
    if X.round <> (p->>'round')::int or X.status in ('OPEN','COMPLETED','CANCELLED') then return public.lobby_view(L.id, me); end if;
    if exists (select 1 from jsonb_array_elements(X.fixtures) e(f) where (f->>'r')::int = X.round and f->>'st' in ('pending','live')) then
      return public.lobby_view(L.id, me); end if;
    if not exists (select 1 from jsonb_array_elements(X.fixtures) e(f) where (f->>'r')::int = X.round + 1)
       and jsonb_typeof(p->'next') = 'array' and jsonb_array_length(p->'next') > 0 then
      update public.lobbies set fixtures = fixtures || (p->'next') where id = L.id;
    end if;
    if exists (select 1 from public.lobbies lb, jsonb_array_elements(lb.fixtures) e(f) where lb.id = L.id and (f->>'r')::int = X.round + 1) then
      update public.lobbies set round = round + 1, status = 'PREPARING' where id = L.id;
      update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active;
      perform public.lobby_recheck(L.id);
    else
      update public.lobbies set status = 'COMPLETED' where id = L.id;
      update public.lobby_members set active = false, status = case when status = 'READY' then 'JOINED' else status end where lobby_id = L.id;
    end if;

  else
    return jsonb_build_object('ok', false, 'error', 'Unknown action');
  end if;

  update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
  return public.lobby_view(L.id, me);
end $$;

revoke all on function public.lobby_act(jsonb) from public, anon, authenticated;
revoke all on function public.lobby_view(uuid, text) from public, anon, authenticated;
revoke all on function public.lobby_recheck(uuid) from public, anon, authenticated;
revoke all on function public.lobby_minute(public.lobby_matches) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.lobby_act(jsonb) to service_role;
  end if;
end $$;
