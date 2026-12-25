-- How well the 3D matches run on real phones: the device, the quality level and numbers. No names, clubs or addresses.
create table if not exists public.speed_reports(
  id bigserial primary key,
  at timestamptz not null default now(),
  phone text not null check (length(phone) between 1 and 60),
  gpu text not null check (length(gpu) <= 80),
  tier text not null check (tier in ('low','balanced','high','ultra')),
  d jsonb not null check (jsonb_typeof(d) = 'object' and pg_column_size(d) < 2000));
create index if not exists speed_reports_at on public.speed_reports(at desc);
alter table public.speed_reports enable row level security;
revoke all on public.speed_reports from anon, authenticated;

-- anybody can send a report, so there is a limit for all of them together and old ones go
create or replace function public.speed_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.speed_reports where at > now() - interval '1 day') >= 400 then return jsonb_build_object('ok', false); end if;
  delete from public.speed_reports where at < now() - interval '120 days';
  insert into public.speed_reports(phone, gpu, tier, d) values (p->>'phone', p->>'gpu', p->>'tier', p->'d');
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.speed_list(p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', t.at, 'phone', t.phone, 'gpu', t.gpu, 'tier', t.tier, 'd', t.d) order by t.at desc), '[]'::jsonb)
  from (select * from public.speed_reports order by at desc limit 400) t
$$;
revoke all on function public.speed_add(jsonb), public.speed_list(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.speed_add(jsonb), public.speed_list(jsonb) to service_role;
  end if;
end $$;
