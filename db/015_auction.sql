-- The auction of a lobby: the page's server (api/lobby.js) works out what happens with the rules of the match engine (AUC in public/index.html);
-- here are only the lock and the proof of who is asking. ver makes sure that of two bids at the same moment the first one counts and the second
-- one is looked at again with the new price.
create or replace function public.auction_load(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := p->>'club'; chk jsonb; L public.lobbies%rowtype; a public.lobby_auctions%rowtype;
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;
  select o.* into L from public.lobbies o join public.lobby_members m on m.lobby_id = o.id where m.club = me and m.active and not m.ai;
  if L.id is null then return jsonb_build_object('ok', false, 'error', 'You are not in a lobby'); end if;
  update public.lobby_members set last_seen = now() where lobby_id = L.id and club = me and active and not ai;
  select * into a from public.lobby_auctions where lobby_id = L.id;
  return jsonb_build_object('ok', true, 'now', round(extract(epoch from clock_timestamp()) * 1000), 'id', L.id, 'status', L.status, 'host', L.host, 'auc', L.auc, 'ver', a.ver, 'd', a.d,
    'host_here', public.lobby_here(L.id, L.host, 30),
    'members', (select jsonb_agg(jsonb_build_object('club', m.club, 'ai', m.ai, 'active', m.active, 'seen', round(extract(epoch from (now() - m.last_seen)))) order by m.joined_at, m.club)
                from public.lobby_members m where m.lobby_id = L.id and not m.watch and m.status in ('JOINED','READY','LEFT')));
end $$;

-- ver: the version the new state was worked out from (none: the auction begins). done: the squads, and the line-ups of the computer's clubs
create or replace function public.auction_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := p->>'club'; chk jsonb; L public.lobbies%rowtype; n int; body text;
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;
  select * into L from public.lobbies o where o.id = (p->>'id')::uuid and exists (select 1 from public.lobby_members m where m.lobby_id = o.id and m.club = me and m.active and not m.ai) for update;
  if L.id is null then return jsonb_build_object('ok', false, 'error', 'You are not in this lobby'); end if;
  if L.status <> 'OPEN' then return public.lobby_view(L.id, me); end if;
  if p->>'ver' is null then
    if L.auc is null then return jsonb_build_object('ok', false, 'error', 'This lobby has no auction'); end if;
    -- exactly the clubs that are here now take part; nobody can be added after this
    if (select coalesce(jsonb_agg(m.club order by m.club), '[]'::jsonb) from public.lobby_members m where m.lobby_id = L.id and m.active and not m.watch)
       <> (select jsonb_agg(v order by v) from jsonb_array_elements_text(p->'d'->'cl') v) then return jsonb_build_object('ok', false, 'again', true); end if;
    insert into public.lobby_auctions(lobby_id, d) values (L.id, p->'d') on conflict (lobby_id) do nothing;
    get diagnostics n = row_count;
    if n = 0 then return jsonb_build_object('ok', false, 'again', true); end if;
    update public.lobbies set go_at = null, go_by = null where id = L.id;
  else
    update public.lobby_auctions set d = p->'d', ver = ver + 1, updated_at = now(), sq = nullif(p->'sq', 'null'::jsonb)
     where lobby_id = L.id and ver = (p->>'ver')::bigint and sq is null;
    get diagnostics n = row_count;
    if n = 0 then return jsonb_build_object('ok', false, 'again', true); end if;
  end if;
  if jsonb_typeof(p->'sq') = 'object' then
    -- the line-ups from before the auction are of no use now; the computer's clubs have theirs already
    update public.lobby_members m set prep = p->'prep'->m.club, status = case when m.ai then 'READY' else 'JOINED' end, ready_at = case when m.ai then now() end
     where m.lobby_id = L.id and m.active;
  end if;
  update public.lobbies set ver = ver + 1, updated_at = now() where id = L.id;
  return public.lobby_view(L.id, me);
end $$;
-- the auctions a club took part in, newest first: what everybody bought, and the matches after it (also when the lobby is long closed)
create or replace function public.auction_list(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := p->>'club'; chk jsonb;
begin
  chk := public.code_check(me, p->>'code', p->>'ip');
  if not coalesce((chk->>'ok')::boolean, false) then return chk; end if;
  return jsonb_build_object('ok', true, 'list', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
    select a.updated_at as at, jsonb_build_object('id', l.id, 'at', round(extract(epoch from a.updated_at) * 1000), 'format', l.format, 'over', l.status = 'COMPLETED', 'fixtures', l.fixtures,
      'd', (select jsonb_object_agg(e.k, e.v) from jsonb_each(a.d) e(k, v) where e.k in ('cl','tok','n','full','t','lots','r'))) as j
    from public.lobby_auctions a join public.lobbies l on l.id = a.lobby_id where a.sq is not null and a.d->'cl' ? me order by a.updated_at desc limit 12) x));
end $$;
revoke all on function public.auction_load(jsonb), public.auction_save(jsonb), public.auction_list(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.auction_load(jsonb), public.auction_save(jsonb), public.auction_list(jsonb) to service_role;
  end if;
end $$;
