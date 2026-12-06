-- Transactional checks: all changes are rolled back, no candidate writes/messages.
begin;
do $$
declare
  company uuid := '43866344-b550-4e8a-9a2d-9d23f3d8a997';
  target uuid;
  actual text;
begin
  select station_code into actual from recruitment_resolve_pincode_routes(company,array['671121']);
  if actual is distinct from 'KGQA' then raise exception 'Current coverage did not beat stale map: %',actual; end if;
  select station_code into actual from recruitment_resolve_pincode_routes(company,array['673525']);
  if actual is distinct from 'PMB' then raise exception 'Configured exception missing'; end if;
  if exists(select 1 from recruitment_resolve_pincode_routes(company,array['999999','000000','12'])) then raise exception 'Unknown/invalid PIN routed'; end if;
  if exists(select 1 from recruitment_resolve_pincode_routes('00000000-0000-0000-0000-000000000000',array['671121','673525'])) then raise exception 'Cross-company route leak'; end if;
  select id into strict target from recruitment_locations where company_id=company and code='KGQC';
  update recruitment_pincode_overrides set location_id=target where company_id=company and post_code='673525';
  select station_code into actual from recruitment_resolve_pincode_routes(company,array['673525']);
  if actual is distinct from 'KGQC' then raise exception 'Changed configuration not applied'; end if;
  if has_function_privilege('anon','public.recruitment_resolve_pincode_routes(uuid,text[])','execute')
    or has_function_privilege('authenticated','public.recruitment_resolve_pincode_routes(uuid,text[])','execute') then raise exception 'Public resolver access'; end if;
  if not has_function_privilege('service_role','public.recruitment_resolve_pincode_routes(uuid,text[])','execute') then raise exception 'Intake cannot resolve'; end if;
end $$;
rollback;
select 'PASS: current coverage, configured exception, dynamic updates, invalid/unknown PINs, tenant isolation, service-only access; rolled back' as result;
