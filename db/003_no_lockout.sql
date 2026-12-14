-- Version 3: no limit on wrong codes (the user's choice). A wrong code is simply refused.
create or replace function public.code_check(p_club text, p_code text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  select k.code_hash into h from public.club_claim_codes k where k.club_id = p_club;
  if h is null or h <> encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'That code is not right for this club'); end if;
  return jsonb_build_object('ok', true, 'club', p_club);
end $$;
revoke all on function public.code_check(text, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.code_check(text, text, text) to service_role; end if;
end $$;
