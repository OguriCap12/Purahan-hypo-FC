-- Optional AI opponent: with one human manager, the host can add a club managed by the server's AI. It plays with the
-- club's saved lineup and tactics, is always ready, and the AI makes its in-match decisions (the same ones it makes
-- for a manager who left). An AI-managed club never blocks that club's real manager: they can still play elsewhere,
-- and nothing in this lobby is "theirs" (every lookup of the asking club ignores AI rows).
alter table public.lobby_members add column if not exists ai boolean not null default false;
drop index if exists public.lobby_members_one_active;
create unique index if not exists lobby_members_one_active_human on public.lobby_members(club) where active and not ai;

create or replace function public.lobby_view(p_lobby uuid, p_me text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ok', true,
    'now', round(extract(epoch from now()) * 1000),
    'me', p_me,
    'lobby', jsonb_build_object('id', l.id, 'code', l.code, 'host', l.host, 'status', l.status, 'format', l.format,
               'max', l.max_players, 'round', l.round, 'fixtures', l.fixtures, 'ver', l.ver),
    'members', coalesce((select jsonb_agg(jsonb_build_object('club', m.club, 'name', c.name, 'short', c.short, 'manager', c.manager, 'ai', m.ai,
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
  tact boolean;
  tseen timestamptz;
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
    if X.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'This match has already started'); end if;
    select m.status into ms from public.lobby_members m where m.lobby_id = X.id and m.club = me;
    if ms = 'REMOVED' then return jsonb_build_object('ok', false, 'error', 'The host removed your club from this lobby'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = X.id and m.active;
    if n >= X.max_players then return jsonb_build_object('ok', false, 'error', 'This lobby is full'); end if;
    begin
      insert into public.lobby_members(lobby_id, club) values (X.id, me)
        on conflict (lobby_id, club) do update set status = 'JOINED', active = true, ready_at = null, joined_at = now(), last_seen = now(), ai = false;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'Your club is already in another lobby. Leave it first');
    end;
    update public.lobbies set ver = ver + 1, updated_at = now() where id = X.id;
    return public.lobby_view(X.id, me);
  end if;

  if L.id is null then
    if act = 'state' then return jsonb_build_object('ok', true, 'now', round(extract(epoch from now()) * 1000), 'me', me, 'lobby', null, 'invites', public.lobby_invites_for(me)); end if;
    return jsonb_build_object('ok', false, 'error', 'You are not in a lobby');
  end if;

  if act = 'rematch' then
    -- play again with the same clubs: the finished lobby opens again (its old matches are cleared)
    if L.host <> me then return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;
    if L.status <> 'COMPLETED' then return jsonb_build_object('ok', false, 'error', 'This lobby is still going'); end if;
    if exists (select 1 from public.lobby_members m where m.club = me and m.active and not m.ai and m.lobby_id <> L.id) then
      return jsonb_build_object('ok', false, 'error', 'Your club is already in another lobby'); end if;
    begin
      update public.lobby_members m set active = true, status = 'JOINED', ready_at = null, last_seen = now()
      where m.lobby_id = L.id and (m.club = me or (m.status in ('JOINED','READY')
        and not exists (select 1 from public.lobby_members o where o.club = m.club and o.active)));
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'A club just joined another lobby. Try again');
    end;
    update public.lobby_members m set active = true, status = 'READY', ready_at = now() where m.lobby_id = L.id and m.ai and m.status <> 'REMOVED';
    delete from public.lobby_matches where lobby_id = L.id;
    update public.lobbies set status = 'OPEN', round = 0, fixtures = '[]'::jsonb, ver = ver + 1, updated_at = now() where id = L.id;
    return public.lobby_view(L.id, me);
  end if;

  if act = 'state' then
    update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active and not ai;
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
    update public.lobby_matches t set ctrl = jsonb_set(t.ctrl, array[(case when t.home = me then 0 else 1 end)::text],
        jsonb_build_object('by', 'left', 'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb)), ver = ver + 1
      where t.lobby_id = L.id and t.status = 'LIVE' and (t.home = me or t.away = me) and t.ctrl -> (case when t.home = me then 0 else 1 end) = 'null'::jsonb;
    if found then insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, '(left the match: the AI manages this club until the final whistle)'); end if;
    update public.lobby_members set status = 'LEFT', active = false, ready_at = null where lobby_id = L.id and club = me;
    if L.status in ('OPEN','PREPARING','READY_CHECK') then
      if L.status = 'OPEN' or L.format = 'single' then
        -- back to the lobby: a single match needs two clubs again
        update public.lobbies set status = 'OPEN', round = 0, fixtures = '[]'::jsonb where id = L.id;
        update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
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
  update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active and not ai;
  if not found then return jsonb_build_object('ok', false, 'error', 'Your club is no longer in this lobby'); end if;

  if act in ('remove','settings','close','prepare','start','addai') and L.host <> me then
    return jsonb_build_object('ok', false, 'error', 'Only the host can do that'); end if;

  if act = 'remove' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Clubs can only be removed before preparation starts'); end if;
    c := p->>'target';
    if c = me then return jsonb_build_object('ok', false, 'error', 'Use Leave to leave your own lobby'); end if;
    update public.lobby_members set status = 'REMOVED', active = false, ready_at = null where lobby_id = L.id and club = c and active;
    if not found then return jsonb_build_object('ok', false, 'error', 'That club is not in the lobby'); end if;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, c, '(removed by the host)');

  elsif act = 'addai' then
    if L.status <> 'OPEN' then return jsonb_build_object('ok', false, 'error', 'Add an AI opponent before preparation starts'); end if;
    c := p->>'target';
    if c is null or c = me or not exists (select 1 from public.clubs cl0 where cl0.id = c) then return jsonb_build_object('ok', false, 'error', 'Pick a club for the AI'); end if;
    if exists (select 1 from public.lobby_members m where m.lobby_id = L.id and m.club = c and m.active) then return jsonb_build_object('ok', false, 'error', 'That club is already in this lobby'); end if;
    select count(*) into n from public.lobby_members m where m.lobby_id = L.id and m.active;
    if n >= L.max_players then return jsonb_build_object('ok', false, 'error', 'This lobby is full'); end if;
    if jsonb_typeof(p->'data') <> 'object' then return jsonb_build_object('ok', false, 'error', 'Not a valid lineup'); end if;
    insert into public.lobby_members(lobby_id, club, ai, status, prep, ready_at) values (L.id, c, true, 'READY', p->'data', now())
      on conflict (lobby_id, club) do update set ai = true, active = true, status = 'READY', prep = excluded.prep, ready_at = now(), joined_at = now(), last_seen = now();
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, c, '(the AI manages this club)');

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
    update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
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
      and (not m.active or m.status <> 'READY' or m.prep is null or (not m.ai and m.last_seen < now() - interval '20 seconds'));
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
    update public.lobby_matches t set ctrl = jsonb_build_array(
        case when exists (select 1 from public.lobby_members m where m.lobby_id = X.id and m.club = t.home and m.active and m.ai)
             then jsonb_build_object('by', 'ai', 'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb) else 'null'::jsonb end,
        case when exists (select 1 from public.lobby_members m where m.lobby_id = X.id and m.club = t.away and m.active and m.ai)
             then jsonb_build_object('by', 'ai', 'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb) else 'null'::jsonb end)
     where t.lobby_id = X.id and t.round = X.round;
    update public.lobbies set status = 'STARTING', fixtures = (select jsonb_agg(case
        when (e.f->>'r')::int = X.round and e.f->>'st' = 'pending' then e.f || jsonb_build_object('st', 'live',
          'mid', (select t.id from public.lobby_matches t where t.lobby_id = X.id and t.round = X.round and t.home = e.f->>'a'))
        else e.f end order by e.o) from jsonb_array_elements(X.fixtures) with ordinality e(f, o))
    where id = X.id;

  elsif act = 'claim' then
    -- this device takes over the club (the other one becomes a viewer)
    update public.lobby_members set sid = p->>'sid', sid_seen = now() where lobby_id = L.id and club = me and active and not ai;

  elsif act = 'aitake' then
    -- a manager has been gone for 30 seconds (the database checks the time itself) or has left: the AI takes the club
    select * into mt from public.lobby_matches t where t.id = (p->>'match')::uuid and t.lobby_id = L.id for update;
    if mt.id is null or mt.status <> 'LIVE' then return jsonb_build_object('ok', false, 'error', 'That match is over'); end if;
    side := (p->>'side')::int;
    if side is null or side not in (0,1) then return jsonb_build_object('ok', false, 'error', 'Not a valid side'); end if;
    if mt.ctrl -> side <> 'null'::jsonb then return public.lobby_view(L.id, me); end if;
    tclub := case when side = 0 then mt.home else mt.away end;
    select m.active, m.last_seen into tact, tseen from public.lobby_members m where m.lobby_id = L.id and m.club = tclub;
    if coalesce(tact, false) and tseen > now() - interval '30 seconds' then
      return jsonb_build_object('ok', false, 'error', 'That manager is still connected'); end if;
    update public.lobby_matches set ctrl = jsonb_set(ctrl, array[side::text], jsonb_build_object('by', case when coalesce(tact, false) then 'timeout' else 'left' end,
        'at', round(extract(epoch from now()) * 1000), 'done', '[]'::jsonb)), ver = ver + 1 where id = mt.id;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, tclub,
      case when coalesce(tact, false) then '(lost connection for 30 seconds: the AI manages this club until the manager is back)' else '(the AI manages this club until the final whistle)' end);

  elsif act = 'reclaim' then
    -- back after a lost connection: the manager takes the club back from the AI
    select * into mt from public.lobby_matches t where t.id = (p->>'match')::uuid and t.lobby_id = L.id for update;
    if mt.id is null or mt.status <> 'LIVE' then return jsonb_build_object('ok', false, 'error', 'That match is over'); end if;
    side := case when mt.home = me then 0 when mt.away = me then 1 else null end;
    if side is null then return jsonb_build_object('ok', false, 'error', 'This is not your match'); end if;
    if coalesce(mt.ctrl -> side ->> 'by', '') <> 'timeout' then return jsonb_build_object('ok', false, 'error', 'You are already in charge'); end if;
    update public.lobby_matches set ctrl = jsonb_set(ctrl, array[side::text], 'null'::jsonb), ver = ver + 1 where id = mt.id;
    insert into public.lobby_chat(lobby_id, club, body) values (L.id, me, '(is back in charge)');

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
      -- only the server's AI makes these, and only for a club the AI has taken over; each decision is made once
      side := (p->>'side')::int;
      if side is null or side not in (0,1) or mt.ctrl -> side = 'null'::jsonb then return jsonb_build_object('ok', false, 'error', 'The AI is not managing that club'); end if;
      if coalesce(mt.ctrl -> side -> 'done', '[]'::jsonb) ? (p->>'key') then return public.lobby_view(L.id, me); end if;
      update public.lobby_matches set ctrl = jsonb_set(ctrl, array[side::text, 'done'], coalesce(ctrl -> side -> 'done', '[]'::jsonb) || to_jsonb(p->>'key')) where id = mt.id;
    else
      side := case when mt.home = me then 0 when mt.away = me then 1 else null end;
      if side is null then return jsonb_build_object('ok', false, 'error', 'You can only change your own club'); end if;
      if mt.ctrl -> side <> 'null'::jsonb then return jsonb_build_object('ok', false, 'error', 'The AI is managing your club right now. Take back control first'); end if;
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
      update public.lobbies set round = round + 1, status = 'PREPARING' where id = L.id;
      update public.lobby_members set status = 'JOINED', ready_at = null where lobby_id = L.id and active and not ai;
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

create or replace function public.lobby_beat(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me text := p->>'club';
  chk jsonb;
  n int;
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;
  update public.lobby_members
     set last_seen = now(),
         sid_seen = case when sid is not null and sid = p->>'sid' then now() else sid_seen end
   where club = me and active and not ai;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'in_lobby', n > 0);
end $$;

revoke all on function public.lobby_act(jsonb) from public, anon, authenticated;
revoke all on function public.lobby_view(uuid, text) from public, anon, authenticated;
revoke all on function public.lobby_beat(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.lobby_act(jsonb), public.lobby_beat(jsonb) to service_role;
  end if;
end $$;
