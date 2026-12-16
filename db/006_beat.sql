-- A small "I am still here" signal for online lobbies and matches.
-- The page sends it every few seconds from a background thread (a Web Worker), so a phone that is busy drawing
-- cutscenes still counts as connected. It only records when this club was last seen; it changes nothing else.
-- A manager who really leaves the page (switches app, closes the tab, loses the network) stops sending it,
-- and the 30-second AI takeover works exactly as before.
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
   where club = me and active;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'in_lobby', n > 0);
end $$;

revoke all on function public.lobby_beat(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.lobby_beat(jsonb) to service_role;
  end if;
end $$;
