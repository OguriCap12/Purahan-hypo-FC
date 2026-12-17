-- Finished matches of a lobby's current competition (every round), so each device can work out the
-- league's player stats (goals, assists, saves, ratings...) by replaying the same match engine from the
-- stored seed and setups. Only the API calls this, after checking the club belongs to the lobby.
create or replace function public.lobby_history(p jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'round', t.round, 'home', t.home, 'away', t.away,
           'seed', t.seed, 'home_setup', t.home_setup, 'away_setup', t.away_setup, 'tl', t.tl, 'subs', t.subs,
           'result', t.result) order by t.round, t.home), '[]'::jsonb)
  from public.lobby_matches t
  where t.lobby_id = (p->>'lobby')::uuid and t.status = 'DONE'
$$;
revoke all on function public.lobby_history(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.lobby_history(jsonb) to service_role;
  end if;
end $$;
