import { describe, expect, it } from 'vitest';
import { buildCallingActivity, callingActor, callingDay, callingMetrics, filterCallingActivity, groupCallingUsers, type CallingEvent, type CallingLead } from './calling-performance';

const profiles = [{id:'ops',full_name:'Operations',role:'manager'}, {id:'station',full_name:'Station user',role:'user'}, {id:'former',full_name:'Former caller',email:'former@example.com'}];
const leads: CallingLead[] = [
  {id:'a',full_name:'Lead A',location_id:'kl',role_id:'da',recruitment_locations:{code:'KOZA'},recruitment_roles:{name:'Delivery Associate'}},
  {id:'b',full_name:'Lead B',location_id:'ap',role_id:'driver',recruitment_locations:{code:'GDRD'},recruitment_roles:{name:'Driver'}}
];
const event = (id: string, patch: Partial<CallingEvent> = {}): CallingEvent => ({id,lead_id:'a',event_type:'status_change',field_name:'status',new_value:'call_back',actor_profile_id:'ops',actor_email:null,created_at:'2026-11-30T05:00:00Z',metadata:null,...patch});
const build = (events: CallingEvent[]) => buildCallingActivity({leads,profiles,events,from:'2026-11-30',to:'2026-11-30'});
describe('Calling performance', () => {
  it('counts every actual editor, regardless of telecaller membership or current activation', () => {
    const rows = build([event('1'),event('2',{actor_profile_id:'station'}),event('3',{actor_profile_id:'former'})]);
    expect(groupCallingUsers(rows).map(r=>r.id).sort()).toEqual(['former','ops','station']);
    expect(callingMetrics(rows).attended).toBe(1);
  });
  it('credits the actor once, never an assigned or referral owner in metadata', () => {
    expect(callingActor(event('1',{metadata:{telecaller_profile_id:'station',influencer_profile_id:'former'},actor_email:'former@example.com'}),profiles)).toBe('ops');
    expect(callingActor(event('1',{actor_profile_id:null,actor_email:'former@example.com'}),profiles)).toBe('former');
    expect(callingActor(event('1',{actor_profile_id:null,metadata:{telecaller_profile_id:'station'}}),profiles)).toBe('station');
    expect(callingActor(event('1',{actor_profile_id:null,metadata:{telecaller_profile_id:'station',recruiter_profile_id:'ops'}}),profiles)).toBeNull();
    expect(callingActor(event('1',{actor_profile_id:null,event_type:'workforce_joining_record',metadata:{telecaller_profile_id:'station'}}),profiles)).toBeNull();
  });
  it('excludes automation, reassignment and leads outside scope', () => {
    expect(build([event('1',{event_type:'source_ingest'}),event('2',{event_type:'whatsapp_notification_sent'}),event('3',{event_type:'field_update',field_name:'assigned_profile_id'}),event('4',{lead_id:'hidden'}),event('5',{actor_profile_id:'foreign'})])).toEqual([]);
  });
  it('enforces personal scope without crediting metadata recipients', () => {
    expect(buildCallingActivity({leads,profiles,events:[event('1'),event('2',{actor_profile_id:'station'})],from:'2026-11-30',to:'2026-11-30',personalProfileId:'station'}).map(r=>r.profileId)).toEqual(['station']);
  });
  it('deduplicates leads and history rows, retains repeated updates and the last status', () => {
    const one = event('1',{new_value:'no_response'});
    const rows = build([one,one,event('2',{created_at:'2026-11-30T06:00:00Z',new_value:'interview_scheduled'}),event('3',{created_at:'2026-11-30T07:00:00Z',event_type:'field_update',field_name:'remarks',new_value:'called'})]);
    expect(callingMetrics(rows)).toMatchObject({attended:1,updates:3,attempts:1,statuses:{interview_scheduled:1}});
  });
  it('keeps daily history and India midnight boundaries', () => {
    expect(callingDay('2026-11-29T18:30:00Z')).toBe('2026-11-30');
    const rows = build([event('1',{created_at:'2026-11-29T18:29:59Z'}),event('2',{created_at:'2026-11-29T18:30:00Z'}),event('3',{created_at:'2026-11-30T18:29:59Z'}),event('4',{created_at:'2026-11-30T18:30:00Z'})]);
    expect(rows.map(r=>r.id)).toEqual(['3','2']);
  });
  it('counts the last no-response attempt even when the outcome auto-archives', () => {
    expect(callingMetrics(build([event('1',{new_value:'archived',metadata:{requested_status:'no_response'}})]))).toMatchObject({attempts:1,statuses:{archived:1}});
  });
  it('cascades searchable multi-select filters, ignores only its own facet, never broadens zero matches', () => {
    const rows = build([event('1'),event('2',{actor_profile_id:'station',lead_id:'b'})]);
    const filters = {user:'ops,station',station:'kl',role:'da',search:''};
    expect(filterCallingActivity(rows,filters)).toHaveLength(1);
    expect(filterCallingActivity(rows,{...filters,role:'driver'})).toEqual([]);
    expect(filterCallingActivity(rows,{...filters,role:'driver'},'role')).toHaveLength(1);
    expect(filterCallingActivity(rows,{user:'',station:'',role:'',search:'gdrd'}).map(r=>r.profileId)).toEqual(['station']);
  });
});
