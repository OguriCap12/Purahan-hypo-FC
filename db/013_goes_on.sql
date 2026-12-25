-- 013: a lobby goes on without its host, and without anybody else who has gone away.
--  * The server keeps one countdown per round (prep_until). When it runs out the round kicks off by itself: a manager who
--    has not pressed READY plays with the lineup as it is. One who is away (not seen for 30 seconds) plays with their last
--    lineup. The AI only ever plays clubs that were added as computer opponents: it never takes over from a manager, who
--    is away or has left. His club plays on with his last orders.
--  * The first match of a lobby is the host's: it has no countdown, and only the host can press START (everybody, while the
--    host is away). Every game after it is anybody's: the later rounds, and the lobby that follows by "play again".
--  * START kicks off at once when nobody who is here still has to press READY; if somebody has to, it begins or shortens the
--    countdown (to a minute in round 1, to half a minute later on).
--  * After "play again" everybody can start the preparation too: at once when the host is away, else the host has 15 seconds to say wait.
--  * Removing a club and closing the lobby stay with the host. After two minutes away another manager is the host until the
--    first one is back.
--  * A club that leaves during a match no longer blocks the rounds after it, and an AI club can never become the host.
--  * A friend who comes after the start, or when the lobby is full, comes in to watch and gets the next free place.
--  * The managers can vote somebody out at any time, the host too: more than half of the others who are here must agree, and
--    at least two of them as long as he is here himself.
--  * Everybody can press "Play again". It opens a new lobby with the same code; the finished one stays as it was.
-- Only adds columns and replaces functions: accounts, clubs, lineups, statistics and history are not touched.
alter table public.lobbies add column if not exists prep_until timestamptz;  -- this round kicks off at this moment at the latest
alter table public.lobbies add column if not exists go_at timestamptz;       -- a nearer moment: everybody is ready, or somebody asked to start
alter table public.lobbies add column if not exists go_by text;              -- the club that asked, or made the countdown shorter
alter table public.lobbies add column if not exists host0 text;              -- the lobby's own host while another manager stands in

alter table public.lobbies add column if not exists next_id uuid;            -- "play again": the lobby that follows this one
alter table public.lobby_members add column if not exists watch boolean not null default false;  -- here to watch, without a place
alter table public.lobbies add column if not exists vote jsonb;              -- the last vote to remove a manager: {club, by, yes, no, till}

-- An auction before the matches (015_auction.sql): everybody buys a squad for this lobby only. Clubs, their players and saved lineups stay as they are.
alter table public.lobbies add column if not exists auc jsonb;               -- null: the clubs' own squads; else what the auction is played with: {tok, fast}
create table if not exists public.lobby_auctions(
  lobby_id uuid primary key references public.lobbies(id) on delete cascade,
  ver bigint not null default 1,
  d jsonb not null check (jsonb_typeof(d) = 'object' and pg_column_size(d) < 60000),   -- the whole auction; d.sec (secret highest bids) never leaves the server
  sq jsonb,                                                                 -- club -> the squad it bought, once the auction is over
  updated_at timestamptz not null default now());
alter table public.lobby_auctions enable row level security;
revoke all on public.lobby_auctions from anon, authenticated;

-- 004 runs again on every deploy and would bring back its old rule "one active row per club". That fails, and stops the
-- deploy, while an AI plays a club that is active in a second lobby. So its index name is taken here by the rule of 009.
create unique index if not exists lobby_members_one_active on public.lobby_members(club) where active and not ai;

-- is this club's manager in the lobby and seen in the last p_s seconds? (never true for an AI club)
create or replace function public.lobby_here(p_lobby uuid, p_club text, p_s int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lobby_members m where m.lobby_id = p_lobby and m.club = p_club and m.active and not m.ai
                   and m.last_seen > now() - make_interval(secs => p_s))
$$;

-- does this lobby still wait for somebody to start its first match? (no countdown until then; go_by: who started it)
create or replace function public.lobby_waits(p_lobby uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select l.round <= 1 and (l.status = 'OPEN' or l.status in ('PREPARING','READY_CHECK') and l.go_by is null)
    and not exists (select 1 from public.lobbies o where o.next_id = l.id)
  from public.lobbies l where l.id = p_lobby
$$;

-- the clubs with a match this round that are not ready, and whether their manager is here
create or replace function public.lobby_late(p_lobby uuid) returns table(club text, here boolean)
language sql stable security definer set search_path = '' as $$
  select v.club, public.lobby_here(p_lobby, v.club, 30)
  from public.lobbies l cross join lateral jsonb_array_elements(l.fixtures) e(f) cross join lateral (values (e.f->>'a'), (e.f->>'b')) v(club)
  left join public.lobby_members m on m.lobby_id = l.id and m.club = v.club
  where l.id = p_lobby and (e.f->>'r')::int = l.round and e.f->>'st' = 'pending'
    and (m.club is null or not m.active or m.status <> 'READY' or m.prep is null)
$$;

-- clubs that have left: a league match they still had to play is void, in a knockout the opponent goes through
create or replace function public.lobby_gone(p_lobby uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare inn text[];
begin
  select coalesce(array_agg(m.club), '{}') into inn from public.lobby_members m where m.lobby_id = p_lobby and m.active;
  update public.lobbies l set fixtures = (select coalesce(jsonb_agg(case
      when (e.f->>'r')::int < l.round or e.f->>'st' not in ('pending','bye') then e.f
      when e.f->>'a' = any(inn) and (e.f->>'st' = 'bye' or e.f->>'b' = any(inn)) then e.f
      when l.format = 'knockout' and e.f->>'st' = 'pending' and (e.f->>'a' = any(inn) or e.f->>'b' = any(inn))
        then e.f || jsonb_build_object('st', 'wo', 'w', case when e.f->>'a' = any(inn) then e.f->>'a' else e.f->>'b' end)
      else e.f || '{"st":"void"}'::jsonb end order by e.o), '[]'::jsonb)
    from jsonb_array_elements(l.fixtures) with ordinality e(f, o)) where l.id = p_lobby;
end $$;

-- after any ready change: READY_CHECK when everyone with a match this round is ready (kick-off in 6 seconds), else PREPARING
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
  if need > 0 and need = rdy then
    update public.lobbies set status = 'READY_CHECK', go_at = case when st = 'READY_CHECK' and go_at is not null then go_at else now() + interval '6 seconds' end where id = p_lobby;
  else
    update public.lobbies set status = 'PREPARING', go_at = null where id = p_lobby;
  end if;
end $$;

-- a manager leaves or is voted out (the caller holds the lobby's row): what he still had to play must never hold up the others
create or replace function public.lobby_out(p_lobby uuid, p_club text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare L public.lobbies%rowtype; c text;
begin
  select * into L from public.lobbies where id = p_lobby;
  update public.lobby_members set status = p_status, active = false, ready_at = null where lobby_id = L.id and club = p_club;
  if L.status = 'OPEN' or (L.format = 'single' and L.status in ('PREPARING','READY_CHECK')
      and exists (select 1 from jsonb_array_elements(L.fixtures) e(f) where p_club in (f->>'a', f->>'b'))) then
    -- back to the lobby: a single match needs two clubs again
    update public.lobbies set status = 'OPEN', round = 0, fixtures = '[]'::jsonb, prep_until = null, go_at = null, go_by = null where id = L.id;
    update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
  else
    -- also while a match is running
    perform public.lobby_gone(L.id);
    perform public.lobby_recheck(L.id);
  end if;
  -- the host's job passes to a manager who is here (never to an AI club); a lobby without managers closes
  select m.club into c from public.lobby_members m where m.lobby_id = L.id and m.active and not m.ai
    order by (m.last_seen > now() - interval '30 seconds') desc, m.watch, m.joined_at limit 1;
  if c is null then
    update public.lobbies set status = case when status in ('STARTING','IN_MATCH') then status else 'CANCELLED' end where id = L.id;
    update public.lobby_members set active = false where lobby_id = L.id;
  else
    update public.lobbies set host = case when host <> p_club then host when host0 is not null then host0 else c end, host0 = null
     where id = L.id and p_club in (host, host0);
  end if;
  update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
end $$;

-- the vote about a manager while it runs. Who decides are the other managers with a place who are here now (may: is p_me one of them):
-- more than half of them, and never one alone while the manager it is about is here himself
create or replace function public.lobby_vote(p_lobby uuid, p_me text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select l.vote || jsonb_build_object('of', cardinality(v.w), 'may', p_me = any(v.w),
    'need', greatest(cardinality(v.w) / 2 + 1, case when public.lobby_here(l.id, l.vote->>'club', 30) then 2 else 1 end))
  from public.lobbies l cross join lateral (select coalesce(array_agg(m.club), '{}') w from public.lobby_members m
    where m.lobby_id = l.id and m.club <> l.vote->>'club' and not m.watch and public.lobby_here(l.id, m.club, 30)) v
  where l.id = p_lobby and (l.vote->>'till')::numeric > extract(epoch from now()) * 1000
$$;

-- is the vote decided? (the caller holds the lobby's row)
create or replace function public.lobby_count(p_lobby uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.lobby_vote(p_lobby, null); c text := v->>'club';
begin
  if v is null then return; end if;
  if not exists (select 1 from public.lobby_members m where m.lobby_id = p_lobby and m.club = c and m.active and not m.ai) then
    update public.lobbies set vote = null where id = p_lobby;
  elsif jsonb_array_length(v->'yes') >= (v->>'need')::int then
    -- who was away and comes back may watch; who was here does not come in again
    perform public.lobby_out(p_lobby, c, case when public.lobby_here(p_lobby, c, 30) then 'REMOVED' else 'LEFT' end);
    update public.lobbies set vote = null where id = p_lobby;
    insert into public.lobby_chat(lobby_id, club, body) values (p_lobby, c, '(was voted out, ' || jsonb_array_length(v->'yes') || ' of ' || (v->>'of') || ')');
  elsif jsonb_array_length(v->'no') > (v->>'of')::int - (v->>'need')::int then
    update public.lobbies set vote = vote || jsonb_build_object('till', floor(extract(epoch from now()) * 1000)), ver = ver + 1, updated_at = now() where id = p_lobby;
    insert into public.lobby_chat(lobby_id, club, body) values (p_lobby, c, '(stays, the vote is over)');
  end if;
end $$;

-- what a lobby does for itself whenever somebody looks at it (the caller holds its row)
create or replace function public.lobby_tend(p_lobby uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lobbies%rowtype; c text;
begin
  perform public.lobby_count(p_lobby);
  select * into l from public.lobbies where id = p_lobby;
  if l.id is null or l.status in ('COMPLETED','CANCELLED') then return; end if;
  if l.host0 is not null and public.lobby_here(l.id, l.host0, 10) then
    -- the lobby's own host is back
    update public.lobbies set host = l.host0, host0 = null, ver = ver + 1, updated_at = now() where id = l.id;
    insert into public.lobby_chat(lobby_id, club, body) values (l.id, l.host0, '(is back as the host)');
  elsif not public.lobby_here(l.id, l.host, 120) then
    -- away for two minutes: the manager who joined first of those who are here stands in
    select m.club into c from public.lobby_members m where m.lobby_id = l.id and public.lobby_here(l.id, m.club, 20) order by m.watch, m.joined_at limit 1;
    if c is not null then
      update public.lobbies set host = c, host0 = coalesce(l.host0, l.host), ver = ver + 1, updated_at = now() where id = l.id;
      insert into public.lobby_chat(lobby_id, club, body) values (l.id, c, '(is the host until the host is back)');
    end if;
  end if;
  if l.status = 'OPEN' then
    if l.go_at < now() - interval '20 seconds' then update public.lobbies set go_at = null, go_by = null where id = l.id; end if;
    -- free places go to those who are watching, first come first served (not once the auction has begun: they have no squad)
    update public.lobby_members m set watch = false where m.lobby_id = l.id and m.active and m.watch
      and not exists (select 1 from public.lobby_auctions a where a.lobby_id = l.id)
      and (select count(*) from public.lobby_members o where o.lobby_id = l.id and o.active and (not o.watch or o.joined_at < m.joined_at)) < l.max_players;
  elsif l.status in ('PREPARING','READY_CHECK') then
    if public.lobby_waits(l.id) then
      update public.lobbies set prep_until = null, go_at = null where id = l.id and (prep_until is not null or go_at is not null);
    elsif l.prep_until is null or least(l.go_at, l.prep_until) < now() - interval '20 seconds' then
      -- nobody was here when the countdown ran out: whoever is back sees a new one
      update public.lobbies set prep_until = now() + interval '1 minute', go_by = null,
        go_at = case when l.status = 'READY_CHECK' then now() + interval '6 seconds' end where id = l.id;
    elsif l.prep_until > now() + interval '30 seconds' and exists (select 1 from public.lobby_late(l.id)) and not exists (select 1 from public.lobby_late(l.id) x where x.here) then
      -- everybody who is here is ready: nobody waits longer than half a minute for somebody who is away
      update public.lobbies set prep_until = now() + interval '30 seconds', go_by = null where id = l.id;
    end if;
  end if;
end $$;

-- what happens next in a lobby, when, and what START does right now (the page shows exactly this)
create or replace function public.lobby_flow(p_lobby uuid, p_me text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.lobbies%rowtype; here jsonb; gone jsonb; j jsonb := '{}'::jsonb; seen timestamptz; n int; w boolean := public.lobby_waits(p_lobby);
begin
  select * into l from public.lobbies where id = p_lobby;
  if l.status in ('COMPLETED','CANCELLED') then return j; end if;
  if l.status = 'OPEN' then
    j := case when w then '{}'::jsonb else jsonb_build_object('at', round(extract(epoch from l.go_at) * 1000), 'by', l.go_by) end;
  elsif l.status in ('PREPARING','READY_CHECK') then
    select coalesce(jsonb_agg(x.club) filter (where x.here), '[]'::jsonb), coalesce(jsonb_agg(x.club) filter (where not x.here), '[]'::jsonb)
      into here, gone from public.lobby_late(l.id) x;
    n := case when l.round <= 1 then 60 else 30 end;
    j := jsonb_build_object('at', case when not w then round(extract(epoch from least(l.go_at, l.prep_until)) * 1000) end, 'by', l.go_by,
      'here', here,    -- still have to press READY
      'gone', gone,    -- away: they play with their last lineup
      'cut', case when here <> '[]'::jsonb and (w or l.prep_until > now() + make_interval(secs => n + 5)) then n end); -- START leaves this many seconds
  end if;
  if w then j := j || '{"waits":true}'::jsonb; end if;   -- the first match: the host starts it
  if not public.lobby_here(l.id, l.host, 30) then
    select m.last_seen into seen from public.lobby_members m where m.lobby_id = l.id and m.club = l.host;
    j := j || jsonb_build_object('host_away', true, 'host_at', round(extract(epoch from seen + interval '2 minutes') * 1000),
      'host_to', (select m.club from public.lobby_members m where m.lobby_id = l.id and public.lobby_here(l.id, m.club, 20) order by m.watch, m.joined_at limit 1));
  end if;
  return j;
end $$;

create or replace function public.lobby_view(p_lobby uuid, p_me text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ok', true,
    'now', round(extract(epoch from now()) * 1000),
    'me', p_me,
    'lobby', jsonb_build_object('id', l.id, 'code', l.code, 'host', l.host, 'host0', l.host0, 'status', l.status, 'format', l.format,
               'max', l.max_players, 'round', l.round, 'fixtures', l.fixtures, 'ver', l.ver, 'auc', l.auc),
    'auction', (select a.d - 'sec' || jsonb_build_object('ver', a.ver, 'sq', a.sq, 'mine', a.d #> array['sec', 'auto', (select (e.o - 1)::text from jsonb_array_elements_text(a.d->'cl') with ordinality e(c, o) where e.c = p_me)])
               from public.lobby_auctions a where a.lobby_id = l.id),
    'flow', public.lobby_flow(l.id, p_me),
    'vote', public.lobby_vote(l.id, p_me),
    'members', coalesce((select jsonb_agg(jsonb_build_object('club', m.club, 'name', c.name, 'short', c.short, 'manager', c.manager, 'ai', m.ai, 'watch', m.watch,
                 'status', m.status, 'active', m.active, 'seen', round(extract(epoch from (now() - m.last_seen))),
                 'prepared', m.prep is not null) order by m.joined_at)
               from public.lobby_members m join public.clubs c on c.id = m.club where m.lobby_id = l.id), '[]'::jsonb),
    'chat', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'club', x.club, 'body', x.body,
                 'at', round(extract(epoch from x.at) * 1000)) order by x.id)
               from (select * from public.lobby_chat h where h.lobby_id = l.id order by h.id desc limit 60) x), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'round', t.round, 'home', t.home, 'away', t.away,
                 'seed', t.seed, 'home_setup', t.home_setup, 'away_setup', t.away_setup, 'tl', t.tl, 'subs', t.subs,
                 'start_at', round(extract(epoch from t.start_at) * 1000), 'ms_min', t.ms_min, 'ht_ms', t.ht_ms,
                 'end_min', t.end_min, 'cut_pct', t.cut_pct, 'status', t.status, 'result', t.result, 'ver', t.ver, 'ctrl', t.ctrl) order by t.home)
               from public.lobby_matches t where t.lobby_id = l.id and t.round = l.round), '[]'::jsonb),
    'prep', (select m.prep from public.lobby_members m where m.lobby_id = l.id and m.club = p_me))
  from public.lobbies l where l.id = p_lobby
$$;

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
  other_dev boolean := false;
  msid text;
  mseen timestamptz;
  tclub text;
  cobj jsonb;
  fj jsonb;
  ms text;
  alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;

  -- this club's live lobby, or (to look at a finished one) a lobby it was in
  select m.lobby_id into lid from public.lobby_members m where m.club = me and m.active and not m.ai;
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

  if L.id is not null and p ? 'sid' and act not in ('state','chat','claim') then
    select m.sid, m.sid_seen into msid, mseen from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active and not m.ai;
    if msid is not null and msid <> p->>'sid' and mseen > now() - interval '30 seconds' then
      return jsonb_build_object('ok', false, 'other_device', true, 'error', 'Your club is open on another device. Tap "Use this device" to manage it here'); end if;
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
        select m.lobby_id into lid from public.lobby_members m where m.club = me and m.active and not m.ai;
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
    select m.status into ms from public.lobby_members m where m.lobby_id = X.id and m.club = me;
    if ms = 'REMOVED' then return jsonb_build_object('ok', false, 'error', 'Your club was removed from this lobby'); end if;
    -- too late for a place, or the lobby is full: in to watch. A manager whose club the AI plays here takes it over instead
    select count(*) into n from public.lobby_members m where m.lobby_id = X.id and m.active and not m.watch and m.club <> me;
    side := case when X.status = 'OPEN' then case when n >= X.max_players or exists (select 1 from public.lobby_auctions a where a.lobby_id = X.id) then 1 else 0 end
      when exists (select 1 from jsonb_array_elements(X.fixtures) e(f) where f->>'st' in ('pending','live') and me in (f->>'a', f->>'b')
        and exists (select 1 from public.lobby_members m where m.lobby_id = X.id and m.club = me and m.active)) then 0 else 1 end;
    begin
      insert into public.lobby_members(lobby_id, club, watch) values (X.id, me, side = 1)
        on conflict (lobby_id, club) do update set status = 'JOINED', active = true, ready_at = null, joined_at = now(), last_seen = now(), ai = false, watch = excluded.watch;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'Your club is already in another lobby. Leave it first');
    end;
    if side = 1 then insert into public.lobby_chat(lobby_id, club, body) values (X.id, me, '(came in to watch)'); end if;
    update public.lobbies set ver = ver + 1, updated_at = now() where id = X.id;
    return public.lobby_view(X.id, me);
  end if;

  if L.id is null then
    if act = 'state' then return jsonb_build_object('ok', true, 'now', round(extract(epoch from now()) * 1000), 'me', me, 'lobby', null, 'invites', public.lobby_invites_for(me)); end if;
    return jsonb_build_object('ok', false, 'error', 'You are not in a lobby');
  end if;

  if act = 'rematch' then
    -- play again: a new lobby with the same code for everybody who still looks at the finished one, which stays as it was
    if L.status <> 'COMPLETED' then return public.lobby_view(L.id, me); end if;   -- somebody was quicker
    select * into X from public.lobbies where id = L.next_id for update;
    if X.id is null or X.status in ('COMPLETED','CANCELLED') then
      for k in 1..8 loop
        c := '';
        for n in 1..6 loop c := c || substr(alpha, 1 + floor(random() * 32)::int, 1); end loop;
        exit when not exists (select 1 from public.lobbies o where o.code = c);
      end loop;
      update public.lobbies set code = c where id = L.id;
      tclub := coalesce(L.host0, L.host);
      insert into public.lobbies(code, host, format, max_players, auc) values (L.code, case when exists (select 1 from public.lobby_members m
          where m.lobby_id = L.id and m.club = tclub and not m.ai and m.last_seen > now() - interval '45 seconds') then tclub else me end, L.format, L.max_players, L.auc) returning * into X;
      update public.lobbies set next_id = X.id where id = L.id;
      insert into public.lobby_members(lobby_id, club, ai, watch, status, prep, ready_at, joined_at, last_seen)
        select X.id, m.club, m.ai, m.watch, case when m.ai then 'READY' else 'JOINED' end, case when L.auc is null then m.prep end, case when m.ai then now() end, m.joined_at, m.last_seen
        from public.lobby_members m where m.lobby_id = L.id and m.club <> me and m.status in ('JOINED','READY') and (m.ai or (m.last_seen > now() - interval '2 minutes'
          and not exists (select 1 from public.lobby_members o where o.club = m.club and o.active and not o.ai)));
      insert into public.lobby_chat(lobby_id, club, body, at) select X.id, h.club, h.body, h.at from (select * from public.lobby_chat h0 where h0.lobby_id = L.id order by h0.id desc limit 30) h order by h.id;
      -- the others find an invitation when they come back
      insert into public.lobby_invites(lobby_id, club, by_club) select X.id, m.club, me from public.lobby_members m
        where m.lobby_id = L.id and m.club <> me and not m.ai and m.status in ('JOINED','READY') and not exists (select 1 from public.lobby_members o where o.lobby_id = X.id and o.club = m.club)
        on conflict (lobby_id, club) do nothing;
      side := 0;
    else
      select case when X.status = 'OPEN' and count(*) < X.max_players then 0 else 1 end into side from public.lobby_members m where m.lobby_id = X.id and m.active and not m.watch and m.club <> me;
    end if;
    insert into public.lobby_members(lobby_id, club, watch, prep, joined_at) select X.id, me, side = 1 or (m.watch and L.next_id is null), case when L.auc is null then m.prep end, m.joined_at from public.lobby_members m where m.lobby_id = L.id and m.club = me
      on conflict (lobby_id, club) do update set status = 'JOINED', active = true, last_seen = now();
    perform public.lobby_tend(X.id);
    return public.lobby_view(X.id, me);
  end if;

  if act = 'state' then
    update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and not ai and (active or L.status = 'COMPLETED');
    if p ? 'sid' then
      select m.sid, m.sid_seen into msid, mseen from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active and not m.ai;
      if found then
        if msid is null or msid = p->>'sid' or mseen is null or mseen < now() - interval '30 seconds' then
          update public.lobby_members set sid = p->>'sid', sid_seen = now() where lobby_id = L.id and club = me and active and not ai;
        else other_dev := true; end if;
      end if;
    end if;
    -- kick-off: STARTING becomes IN_MATCH once the countdown is over
    if L.status = 'STARTING' and not exists (select 1 from public.lobby_matches t where t.lobby_id = L.id and t.round = L.round and t.start_at > now()) then
      update public.lobbies set status = 'IN_MATCH', ver = ver + 1, updated_at = now() where id = L.id; end if;
    perform public.lobby_tend(L.id);
    return public.lobby_view(L.id, me) || jsonb_build_object('other_device', other_dev);

  elsif act = 'chat' then
    c := btrim(coalesce(p->>'text', ''));
    if c = '' or char_length(c) > 300 then return jsonb_build_object('ok', false, 'error', 'Messages are 1 to 300 characters'); end if;
    if not exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active and not m.ai) then
      return jsonb_build_object('ok', false, 'error', 'You are not in this lobby'); end if;
    if (select count(*) from public.lobby_chat h where h.club = me and h.at > now() - interval '10 seconds') >= 5 then
      return jsonb_build_object('ok', false, 'error', 'Slow down a little'); end if;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, c);
    update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
    return public.lobby_view(L.id, me);

  elsif act = 'leave' then
    if not exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.active and not m.ai) then
      return jsonb_build_object('ok', true, 'lobby', null); end if;
    perform public.lobby_out(L.id, me, 'LEFT');
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, '(left the lobby)');
    return jsonb_build_object('ok', true, 'lobby', null, 'left', L.id);
  end if;

  -- everything below needs an active member (and any request shows they are still connected)
  update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active and not ai;
  if not found then return jsonb_build_object('ok', false, 'error', 'Your club is no longer in this lobby'); end if;

  -- removing a club and closing the lobby are the host's; the format and an AI club can also be set by anybody here while the
  -- host is away. Who may start: see lobby_waits, prepare and start.
  if L.host <> me and (act in ('remove','close') or (act in ('settings','addai') and public.lobby_here(L.id, L.host, 30))) then
    return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;

  if act in ('remove','addai','settings') and exists (select 1 from public.lobby_auctions a where a.lobby_id = L.id) then
    return jsonb_build_object('ok', false, 'error', 'The auction has begun: nothing can change here now'); end if;

  if act = 'remove' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Clubs can only be removed before preparation starts'); end if;
    c := p->>'target';
    if c = me then return jsonb_build_object('ok', false, 'error', 'Use Leave to leave your own lobby'); end if;
    update public.lobby_members set status = case when ai or public.lobby_here(L.id, c, 30) then 'REMOVED' else 'LEFT' end, active = false, ready_at = null
     where lobby_id = L.id and club = c and active;
    if not found then return jsonb_build_object('ok', false, 'error', 'That club is not in the lobby'); end if;
    update public.lobbies set go_at = null, go_by = null, host0 = nullif(host0, c) where id = L.id;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, c, '(removed by the host)');

  elsif act = 'addai' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Add an AI opponent before preparation starts'); end if;
    c := p->>'target';
    if c is null or c = me or not exists (select 1 from public.clubs cl0 where cl0.id = c) then return jsonb_build_object('ok', false, 'error', 'Pick a club for the AI'); end if;
    if exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = c and m.active) then return jsonb_build_object('ok', false, 'error', 'That club is already in this lobby'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = L.id and m.active and not m.watch;
    if n >= L.max_players then return jsonb_build_object('ok', false, 'error', 'This lobby is full'); end if;
    if jsonb_typeof(p->'data') <> 'object' then return jsonb_build_object('ok', false, 'error', 'Not a valid lineup'); end if;
    insert into public.lobby_members(lobby_id, club, ai, status, prep, ready_at) values (L.id, c, true, 'READY', p->'data', now())
      on conflict (lobby_id, club) do update set ai = true, active = true, status = 'READY', prep = excluded.prep, ready_at = now(), joined_at = now(), last_seen = now();
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, c, '(the AI manages this club)');

  elsif act = 'settings' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Settings can only change before preparation starts'); end if;
    n := coalesce((p->>'max')::int, L.max_players);
    select count(*) into k from public.lobby_members m where m.lobby_id = L.id and m.active and not m.watch;
    if n < 2 or n > 6 then return jsonb_build_object('ok', false, 'error', 'A lobby holds 2 to 6 clubs'); end if;
    if n < k then return jsonb_build_object('ok', false, 'error', 'There are already ' || k || ' clubs in the lobby'); end if;
    c := coalesce(p->>'format', L.format);
    if c not in ('single','knockout','league') then return jsonb_build_object('ok', false, 'error', 'Unknown format'); end if;
    if c = 'single' and n > 2 then
      if p->>'max' is not null then c := 'league';
      elsif k > 2 then return jsonb_build_object('ok', false, 'error', 'A single match is for two clubs. Choose mini league or knockout');
      else n := 2; end if;
    end if;
    update public.lobbies set max_players = n, format = c, auc = case when p ? 'auc' then nullif(p->'auc', 'null'::jsonb) else auc end where id = L.id;

  elsif act = 'close' then
    if L.status in ('STARTING','IN_MATCH') then return jsonb_build_object('ok', false, 'error', 'A match is being played. Close the lobby after it'); end if;
    update public.lobbies set status = 'CANCELLED' where id = L.id;
    update public.lobby_members set active = false where lobby_id = L.id;

  elsif act = 'prepare' then
    if L.status <> 'OPEN' then return public.lobby_view(L.id, me); end if;
    -- the server drew the fixtures for exactly these clubs; if someone joined or left meanwhile, try again
    if (select coalesce(jsonb_agg(m.club order by m.club), '[]'::jsonb) from public.lobby_members m where m.lobby_id = L.id and m.active and not m.watch)
       <> (select coalesce(jsonb_agg(v order by v), '[]'::jsonb) from jsonb_array_elements_text(p->'clubs') v) then
      return jsonb_build_object('ok', false, 'error', 'The clubs in the lobby just changed. Try again'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = L.id and m.active and not m.watch;
    if n < 2 then return jsonb_build_object('ok', false, 'error', 'You need at least one more club to play'); end if;
    -- somebody else than the host, who is here. After an auction the line-ups open by themselves, whoever looks first
    if L.host <> me and public.lobby_here(L.id, L.host, 30) and not exists (select 1 from public.lobby_auctions a where a.lobby_id = L.id and a.sq is not null) then
      if public.lobby_waits(L.id) then return jsonb_build_object('ok', false, 'error', 'The host starts the first match'); end if;
      if L.go_at is null or L.go_at > now() then   -- the host has 15 seconds to say wait
        if L.go_at is null then update public.lobbies set go_at = now() + interval '15 seconds', go_by = me, ver = ver + 1, updated_at = now() where id = L.id; end if;
        return public.lobby_view(L.id, me);
      end if;
    end if;
    if L.auc is not null and not exists (select 1 from public.lobby_auctions a where a.lobby_id = L.id and a.sq is not null) then
      return jsonb_build_object('ok', false, 'error', 'The auction comes first'); end if;
    if jsonb_typeof(p->'fixtures') <> 'array' or jsonb_array_length(p->'fixtures') = 0 then
      return jsonb_build_object('ok', false, 'error', 'No fixtures'); end if;
    update public.lobbies set status = 'PREPARING', round = 1, fixtures = p->'fixtures', format = case when format = 'single' and n > 2 then 'league' else format end,
      prep_until = now() + make_interval(secs => coalesce((p->>'prep_s')::int, 180)), go_at = null, go_by = null where id = L.id;
    update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
    perform public.lobby_recheck(L.id);

  elsif act in ('prep','ready','unready') then
    if L.status in ('STARTING','IN_MATCH') then return public.lobby_view(L.id, me); end if;
    if L.status not in ('PREPARING','READY_CHECK') then return jsonb_build_object('ok', false, 'error', 'The tactical room is not open'); end if;
    if act = 'ready' and not exists (select 1 from jsonb_array_elements(L.fixtures) e(f)
        where (f->>'r')::int = L.round and f->>'st' = 'pending' and (f->>'a' = me or f->>'b' = me)) then
      return jsonb_build_object('ok', false, 'error', 'Your club has no match this round'); end if;
    if act in ('prep','ready') then
      if jsonb_typeof(p->'data') <> 'object' then return jsonb_build_object('ok', false, 'error', 'Not a valid lineup'); end if;
      -- after an auction only the players a club bought can play, and never without one
      if p->'data'->'sq' is distinct from (select a.sq->me from public.lobby_auctions a where a.lobby_id = L.id) then
        return jsonb_build_object('ok', false, 'error', 'Only the players you bought in the auction can play here'); end if;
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
    -- a second press, or one that arrives late for a round that is over, changes nothing
    if L.status in ('STARTING','IN_MATCH') or (p ? 'round' and (p->>'round')::int <> L.round) then return public.lobby_view(L.id, me); end if;
    if L.status not in ('PREPARING','READY_CHECK') then return jsonb_build_object('ok', false, 'error', 'Start the preparation first'); end if;
    if L.host <> me and public.lobby_waits(L.id) and public.lobby_here(L.id, L.host, 30) then return jsonb_build_object('ok', false, 'error', 'The host starts the first match'); end if;
    -- a manager who is here and has not pressed READY is never overrun: the countdown only gets shorter
    if coalesce(L.prep_until > now(), true) and exists (select 1 from public.lobby_late(L.id) w where w.here) then
      n := case when L.round <= 1 then 60 else 30 end;
      if coalesce(L.prep_until > now() + make_interval(secs => n), true) then
        update public.lobbies set prep_until = now() + make_interval(secs => n), go_by = me, ver = ver + 1, updated_at = now() where id = L.id; end if;
      return public.lobby_view(L.id, me);
    end if;
    -- whoever is not ready now (away, or the time is up) plays with the lineup they last had here, or else their club's own saved one
    update public.lobby_members m set prep = coalesce(m.prep, p->'fill'->m.club), status = 'READY', ready_at = now()
     where m.lobby_id = L.id and m.active and coalesce(m.prep, p->'fill'->m.club) is not null and m.club in (select w.club from public.lobby_late(L.id) w);
    select string_agg(cl.name, ', ') into c from public.lobby_late(L.id) w join public.clubs cl on cl.id = w.club;
    if c is not null then return jsonb_build_object('ok', false, 'error', 'There is no lineup for ' || c || ' yet'); end if;
    select * into X from public.lobbies where id = L.id;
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
    update public.lobby_matches t set ctrl = jsonb_build_array(
        case when exists (select 1 from public.lobby_members m where m.lobby_id = X.id and m.club = t.home and m.active and m.ai)
             then jsonb_build_object('by', 'ai', 'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb) else 'null'::jsonb end,
        case when exists (select 1 from public.lobby_members m where m.lobby_id = X.id and m.club = t.away and m.active and m.ai)
             then jsonb_build_object('by', 'ai', 'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb) else 'null'::jsonb end)
     where t.lobby_id = X.id and t.round = X.round;
    update public.lobbies set status = 'STARTING', prep_until = null, go_at = null, go_by = null, fixtures = (select jsonb_agg(case
        when (e.f->>'r')::int = X.round and e.f->>'st' = 'pending' then e.f || jsonb_build_object('st', 'live',
          'mid', (select t.id from public.lobby_matches t where t.lobby_id = X.id and t.round = X.round and t.home = e.f->>'a'))
        else e.f end order by e.o) from jsonb_array_elements(X.fixtures) with ordinality e(f, o))
    where id = X.id;

  elsif act = 'vote' then
    -- yes or no about the manager the running vote is about, or the start of a new one
    c := p->>'target';
    if public.lobby_vote(L.id, me) is null then
      if L.vote->>'by' = me and (L.vote->>'till')::numeric > extract(epoch from now() - interval '1 minute') * 1000 then
        return jsonb_build_object('ok', false, 'error', 'Your last vote has just ended. Wait a minute before the next one'); end if;
      if c = me or not exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = c and m.active and not m.ai) then
        return jsonb_build_object('ok', false, 'error', 'That manager is not in the lobby any more'); end if;
      update public.lobbies set vote = jsonb_build_object('club', c, 'by', me, 'yes', '[]'::jsonb, 'no', '[]'::jsonb, 'till', round(extract(epoch from now() + interval '45 seconds') * 1000)) where id = L.id;
      if not coalesce((public.lobby_vote(L.id, me)->>'may')::boolean, false) or (public.lobby_vote(L.id, me)->>'need')::int > (public.lobby_vote(L.id, me)->>'of')::int then
        update public.lobbies set vote = L.vote where id = L.id;
        return jsonb_build_object('ok', false, 'error', case when exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = me and m.watch)
          then 'Only managers who play can vote' else 'A vote needs one more manager who is here' end); end if;
      p := p || '{"yes":true}'::jsonb;
      insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, '(wants to vote out ' || (select k.name from public.clubs k where k.id = c) || ')');
    end if;
    cobj := public.lobby_vote(L.id, me);
    if cobj->>'club' <> c then return jsonb_build_object('ok', false, 'error', 'Another vote is running. Finish that one first'); end if;
    if not (cobj->>'may')::boolean then return jsonb_build_object('ok', false, 'error', 'You cannot vote on this'); end if;
    ms := case when coalesce((p->>'yes')::boolean, false) then 'yes' else 'no' end;
    update public.lobbies set vote = vote || jsonb_build_object('yes', (vote->'yes') - me, 'no', (vote->'no') - me) where id = L.id;
    update public.lobbies set vote = jsonb_set(vote, array[ms], (vote->ms) || to_jsonb(me)) where id = L.id;
    perform public.lobby_count(L.id);

  elsif act = 'hold' then
    if L.status <> 'OPEN' then return public.lobby_view(L.id, me); end if;
    if L.host <> me and L.go_by is distinct from me then return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;
    update public.lobbies set go_at = null, go_by = null where id = L.id;

  elsif act = 'claim' then
    -- this device takes over the club (the other one becomes a viewer)
    update public.lobby_members set sid = p->>'sid', sid_seen = now() where lobby_id = L.id and club = me and active and not ai;

  elsif act = 'invite' then
    c := p->>'target';
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Invitations can only be sent before the match is prepared'); end if;
    if c is null or c = me or not exists (select 1 from public.clubs cl0 where cl0.id = c) then return jsonb_build_object('ok', false, 'error', 'Choose a club to invite'); end if;
    if exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = c and m.active) then
      return jsonb_build_object('ok', false, 'error', 'That club is already in the lobby'); end if;
    if (select count(*) from public.lobby_invites i where i.lobby_id = L.id) >= 20 then return jsonb_build_object('ok', false, 'error', 'Too many invitations'); end if;
    insert into public.lobby_invites(lobby_id, club, by_club) values (L.id, c, me) on conflict (lobby_id, club) do update set at = now(), by_club = excluded.by_club;

  elsif act in ('change','aichange') then
    select * into mt from public.lobby_matches t where t.id = (p->>'match')::uuid and t.lobby_id = L.id for update;
    if mt.id is null or mt.status <> 'LIVE' then return jsonb_build_object('ok', false, 'error', 'That match is over'); end if;
    if act = 'aichange' then
      -- only the server's AI makes these, and only for a computer opponent; each decision is made once
      side := (p->>'side')::int;
      if side is null or side not in (0,1) or mt.ctrl -> side = 'null'::jsonb then return jsonb_build_object('ok', false, 'error', 'The AI is not managing that club'); end if;
      if coalesce(mt.ctrl -> side -> 'done', '[]'::jsonb) ? (p->>'key') then return public.lobby_view(L.id, me); end if;
      update public.lobby_matches set ctrl = jsonb_set(ctrl, array[side::text, 'done'], coalesce(ctrl -> side -> 'done', '[]'::jsonb) || to_jsonb(p->>'key')) where id = mt.id;
    else
      side := case when mt.home = me then 0 when mt.away = me then 1 else null end;
      if side is null then return jsonb_build_object('ok', false, 'error', 'You can only change your own club'); end if;
      if mt.ctrl -> side <> 'null'::jsonb then return jsonb_build_object('ok', false, 'error', 'The AI is managing your club in this match'); end if;
    end if;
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
    elsif act = 'aichange' and p->>'kind' = 'none' then
      null;  -- the AI looked at the match and kept its plan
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
      update public.lobbies set round = round + 1, status = 'PREPARING',
        prep_until = now() + make_interval(secs => coalesce((p->>'prep_s')::int, 60)), go_at = null, go_by = null where id = L.id;
      update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
      perform public.lobby_gone(L.id);
      perform public.lobby_recheck(L.id);
    else
      update public.lobbies set status = 'COMPLETED', prep_until = null, go_at = null, go_by = null where id = L.id;
      update public.lobby_members set active = false, status = case when status = 'READY' then 'JOINED' else status end where lobby_id = L.id;
    end if;

  else
    return jsonb_build_object('ok', false, 'error', 'Unknown action');
  end if;

  update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
  perform public.lobby_tend(L.id);
  return public.lobby_view(L.id, me);
end $$;

revoke all on function public.lobby_here(uuid, text, int) from public, anon, authenticated;
revoke all on function public.lobby_waits(uuid) from public, anon, authenticated;
revoke all on function public.lobby_late(uuid) from public, anon, authenticated;
revoke all on function public.lobby_gone(uuid) from public, anon, authenticated;
revoke all on function public.lobby_recheck(uuid) from public, anon, authenticated;
revoke all on function public.lobby_out(uuid, text, text) from public, anon, authenticated;
revoke all on function public.lobby_vote(uuid, text) from public, anon, authenticated;
revoke all on function public.lobby_count(uuid) from public, anon, authenticated;
revoke all on function public.lobby_tend(uuid) from public, anon, authenticated;
revoke all on function public.lobby_flow(uuid, text) from public, anon, authenticated;
revoke all on function public.lobby_view(uuid, text) from public, anon, authenticated;
revoke all on function public.lobby_act(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.lobby_act(jsonb) to service_role;
  end if;
end $$;
