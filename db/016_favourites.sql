-- Matches a manager saved to watch again: one more thing an account keeps (key 'fav'). Everything a match needs to be
-- played again is inside, so it stays even when its lobby is gone or a squad changes.
do $$ declare c record; begin
  if not exists (select 1 from pg_constraint where conname = 'account_data_key_ok') then
    for c in select conname from pg_constraint where conrelid = 'public.account_data'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%key%' and pg_get_constraintdef(oid) like '%tour%' loop
      execute format('alter table public.account_data drop constraint %I', c.conname);
    end loop;
    alter table public.account_data add constraint account_data_key_ok check (key in ('tour', 'fav'));
  end if;
end $$;

create or replace function public.acct_data(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aid uuid := public.acct_from_token(p->>'token');
  k text := p->>'key';
  d record;
begin
  if aid is null then return jsonb_build_object('ok', false, 'relogin', true, 'error', 'Not logged in'); end if;
  if k is null or k not in ('tour', 'fav') then return jsonb_build_object('ok', false, 'error', 'Unknown data'); end if;
  if p ? 'data' then
    if jsonb_typeof(p->'data') <> 'object' or pg_column_size(p->'data') >= 250000 then
      return jsonb_build_object('ok', false, 'error', 'Too large'); end if;
    insert into public.account_data(account_id, key, data) values (aid, k, p->'data')
    on conflict (account_id, key) do update set data = excluded.data, rev = public.account_data.rev + 1, updated_at = now();
  end if;
  select a.data, a.rev, a.updated_at into d from public.account_data a where a.account_id = aid and a.key = k;
  return jsonb_build_object('ok', true, 'data', d.data, 'rev', d.rev, 'updated_at', d.updated_at);
end $$;

revoke all on function public.acct_data(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.acct_data(jsonb) to service_role;
  end if;
end $$;
