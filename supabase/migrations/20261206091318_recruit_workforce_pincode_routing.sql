-- Recruitment exceptions are data, not application constants. Station coverage
-- continues to come from the operational masters and recent deliveries.
create table if not exists public.recruitment_pincode_overrides (
  company_id uuid not null references public.companies(id) on delete cascade,
  post_code text not null check (post_code ~ '^[1-9][0-9]{5}$'),
  location_id uuid not null references public.recruitment_locations(id),
  is_active boolean not null default true,
  notes text,
  primary key (company_id, post_code)
);
alter table public.recruitment_pincode_overrides enable row level security;
revoke all on public.recruitment_pincode_overrides from public, anon, authenticated;
grant all on public.recruitment_pincode_overrides to service_role;

-- Preserve the six previously configured exceptions when removing hardcoding.
insert into public.recruitment_pincode_overrides(company_id,post_code,location_id,notes)
select l.company_id,v.pin,l.id,'Migrated existing recruitment PIN exception'
from (values ('673525','PMB'),('673526','CHM'),('673527','CHM'),
  ('673528','CHM'),('673524','MEP'),('754001','PHN')) v(pin,code)
join public.recruitment_locations l on l.code=v.code
join public.companies c on c.id=l.company_id
where l.company_id='43866344-b550-4e8a-9a2d-9d23f3d8a997'
on conflict(company_id,post_code) do nothing;

create or replace function public.recruitment_resolve_pincode_routes(
  p_company_id uuid, p_post_codes text[]
) returns table(post_code text, location_id uuid, station_code text, source text)
language sql stable security invoker set search_path=public
as $$
with pins as materialized (
  select distinct btrim(x) pin from unnest(p_post_codes) x
  where btrim(x) ~ '^[1-9][0-9]{5}$'
), locations as materialized (
  select l.id,l.code,l.station_id from recruitment_locations l
  join stations s on s.id=l.station_id and s.company_id=l.company_id and s.is_active
  where l.company_id=p_company_id and l.is_active
), masters as materialized (
  select p.pin,l.id,l.code,1 priority,'configured_override'::text origin
  from pins p join recruitment_pincode_overrides o on o.post_code=p.pin
    and o.company_id=p_company_id and o.is_active
  join locations l on l.id=o.location_id
  union all
  select p.pin,l.id,l.code,2,'service_network'
  from pins p join ops_network_sector_pincodes n on n.pincode=p.pin
    and n.company_id=p_company_id and n.service_state in ('active','temporary','split')
    and n.effective_from<=current_date and (n.effective_to is null or n.effective_to>=current_date)
  join locations l on l.station_id=n.station_id
  union all
  select p.pin,l.id,l.code,3,'station_pincode'
  from pins p join pincode_assignments a on a.pincode=p.pin
  join locations l on l.station_id=a.station_id
), preferred as materialized (
  select distinct m.* from masters m
  where priority=(select min(m2.priority) from masters m2 where m2.pin=m.pin)
), evidence as materialized (
  -- Indexed PIN/date lookup, capped per PIN. No delivery scan for a unique master.
  select p.pin,d.station_code,count(*) n
  from pins p cross join lateral (
    select f.station_code from delivered_shipment_facts f
    where f.company_id=p_company_id and f.postal_code=p.pin
      and f.work_date>=current_date-180 and f.work_date<=current_date
    order by f.work_date desc,f.id desc limit 2000
  ) d
  where (select count(*) from preferred m where m.pin=p.pin)<>1
  group by p.pin,d.station_code
), candidates as (
  select m.pin,m.id,m.code,m.origin,coalesce(e.n,0) n
  from preferred m left join evidence e on e.pin=m.pin and upper(e.station_code)=upper(m.code)
  union all
  select e.pin,l.id,l.code,'delivered_shipments',e.n
  from evidence e join locations l on upper(l.code)=upper(e.station_code)
  where not exists(select 1 from preferred m where m.pin=e.pin)
), ranked as (
  select *,dense_rank() over(partition by pin order by n desc) r from candidates
), winners as (
  select *,count(*) over(partition by pin) ties from ranked where r=1
)
select pin,id,code,origin from winners where ties=1;
$$;
revoke all on function public.recruitment_resolve_pincode_routes(uuid,text[]) from public,anon,authenticated;
grant execute on function public.recruitment_resolve_pincode_routes(uuid,text[]) to service_role;
comment on function public.recruitment_resolve_pincode_routes(uuid,text[]) is
  'Candidate PIN routing: configured exception, current network, station PIN master, recent deliveries. Ambiguous or unknown PINs retain the advertised station. Service-side only.';
notify pgrst,'reload schema';
