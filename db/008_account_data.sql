-- Things an account keeps across devices that are not a club's lineup. For now: the Hypo League (tournament
-- statistics, fixtures and results), which used to live only in one browser.
create table if not exists public.account_data(
  account_id uuid not null references public.accounts(id) on delete cascade,
  key text not null check (key in ('tour')),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 250000),
  rev int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (account_id, key));
alter table public.account_data enable row level security;
revoke all on public.account_data from anon, authenticated;

create or replace function public.acct_data(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aid uuid := public.acct_from_token(p->>'token');
  k text := p->>'key';
  d record;
begin
  if aid is null then return jsonb_build_object('ok', false, 'relogin', true, 'error', 'Not logged in'); end if;
  if k is distinct from 'tour' then return jsonb_build_object('ok', false, 'error', 'Unknown data'); end if;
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
