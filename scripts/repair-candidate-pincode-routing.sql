-- Run after the resolver migration. Idempotent: only still-mismatched leads change.
-- Every changed field is recorded in history. No bulk notification replay.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
create temporary table pin_repair on commit drop as
with pins as (
  select array_agg(distinct regexp_replace(post_code,'[^0-9]','','g')) codes
  from recruitment_leads where company_id='43866344-b550-4e8a-9a2d-9d23f3d8a997' and stream='workforce'
), routes as materialized (
  select r.* from pins cross join lateral recruitment_resolve_pincode_routes('43866344-b550-4e8a-9a2d-9d23f3d8a997',pins.codes) r
)
select l.id,l.company_id,l.location_id old_location,r.location_id new_location,
  old.code old_station,r.station_code new_station,r.post_code,r.source route_source,
  l.status old_status,l.archived old_archived,l.archived_at old_archived_at,
  l.assigned_profile_id old_assignee,l.updated_at old_updated_at,
  l.callback_at old_callback_at,l.follow_up_at old_follow_up_at,
  l.status='long_distance' reset_distance
from recruitment_leads l
join routes r on r.post_code=regexp_replace(l.post_code,'[^0-9]','','g')
left join recruitment_locations old on old.id=l.location_id
where l.company_id='43866344-b550-4e8a-9a2d-9d23f3d8a997' and l.stream='workforce'
  and l.location_id is distinct from r.location_id
  and coalesce(l.final_status,'')='' and lower(l.status) not in ('joined','selected')
  and not exists(select 1 from recruitment_applications a where a.lead_id=l.id and a.transferred_at is not null)
for update of l;

-- Do not race a message already claimed by the sender. A rerun handles it safely.
delete from pin_repair p where exists(select 1 from recruitment_whatsapp_outbox o
  where o.company_id=p.company_id and o.lead_id=p.id and o.status='sending');

insert into recruitment_lead_history(company_id,lead_id,event_type,field_name,old_value,new_value,remarks,actor_email,metadata,source_event_key)
select company_id,id,'routing_repair','location_id',old_location::text,new_location::text,
  'Candidate PIN '||post_code||': '||coalesce(old_station,'Unmapped')||' → '||new_station||
    case when reset_distance then '. Long Distance cleared; reopened for local follow-up.' else '. Existing call outcome retained.' end,
  'system:candidate-pincode-repair',to_jsonb(p),
  'candidate-pincode-20261206:'||id::text||':'||new_location::text
from pin_repair p
on conflict(company_id,source_event_key) do nothing;

update recruitment_leads l set location_id=p.new_location,
  status=case when p.reset_distance then '' else l.status end,
  archived=case when p.reset_distance then false else l.archived end,
  archived_at=case when p.reset_distance then null else l.archived_at end,
  callback_at=case when p.reset_distance then null else l.callback_at end,
  follow_up_at=case when p.reset_distance then null else l.follow_up_at end,
  assigned_profile_id=null,updated_at=now()
from pin_repair p where l.id=p.id and l.company_id=p.company_id;

-- Already sent messages remain history. Unsent old-location messages must not retry.
update recruitment_whatsapp_outbox o set status='skipped',updated_at=now(),
  last_error='Station corrected using candidate PIN; use the current station contact for the next follow-up.'
from pin_repair p where o.company_id=p.company_id and o.lead_id=p.id
  and o.sent_at is null and o.status in ('queued','retry','error');

select count(*) corrected,count(*) filter(where reset_distance) long_distance_cleared,
  count(*) filter(where reset_distance and old_archived) reopened,
  count(*) filter(where old_assignee is not null) old_assignees_cleared from pin_repair;
commit;
