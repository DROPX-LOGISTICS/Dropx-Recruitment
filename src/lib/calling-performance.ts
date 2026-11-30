/** Daily calling activity comes from the editor, never the assigned recruiter. */
export type CallingEvent = {
  id?: string; lead_id: string; event_type: string; field_name?: string | null;
  new_value: string | null; actor_profile_id: string | null; actor_email: string | null;
  created_at: string; metadata: Record<string, unknown> | null;
};
export type CallingLead = {
  id: string; full_name: string | null; location_id: string | null; role_id: string | null;
  recruitment_locations: { code?: string | null; name?: string | null } | null;
  recruitment_roles: { code?: string | null; name?: string | null } | null;
};
export type CallingProfile = { id: string; full_name?: string | null; email?: string | null; role?: string | null };
const humanEvents = new Set(['status_change', 'contact_attempt', 'workforce_joining_record']);
const updateFields = new Set(['remarks', 'callback_at', 'follow_up_at', 'status', 'final_status']);
export function isCallingUpdate(event: CallingEvent) {
  return humanEvents.has(event.event_type)
    || (event.event_type === 'field_update' && updateFields.has(event.field_name || ''));
}
export function callingActor(event: CallingEvent, profiles: CallingProfile[]) {
  const explicit = event.actor_profile_id || String(event.metadata?.actor_profile_id || '');
  if (explicit) return profiles.some(p => p.id === explicit) ? explicit : null;
  const email = String(event.actor_email || '').trim().toLowerCase();
  if (email) {
    const matches = profiles.filter(p => p.email?.trim().toLowerCase() === email);
    return matches.length === 1 ? matches[0].id : null;
  }
  // Older calling actions used these fields instead of actor_profile_id.
  // Joining metadata is referral ownership, not evidence of who edited it.
  if (event.event_type === 'workforce_joining_record') return null;
  const legacy = [...new Set([event.metadata?.telecaller_profile_id, event.metadata?.recruiter_profile_id]
    .filter(Boolean).map(String))];
  return legacy.length === 1 && profiles.some(p => p.id === legacy[0]) ? legacy[0] : null;
}
export function callingDay(timestamp: string) {
  return new Date(new Date(timestamp).getTime() + 330 * 60000).toISOString().slice(0, 10);
}
function recordedStatus(event: CallingEvent) {
  if (event.event_type === 'workforce_joining_record') return 'joined';
  return event.event_type === 'status_change' || event.event_type === 'contact_attempt'
    || ['status', 'final_status'].includes(event.field_name || '')
    ? event.new_value?.trim().toLowerCase() || null : null;
}
export type CallingActivity = {
  id: string; profileId: string; name: string; userRole: string; date: string;
  leadId: string; candidate: string; stationId: string; station: string;
  roleId: string; role: string; status: string | null; update: string;
  attempt: boolean; at: string;
};
/** The caller supplies only permission-scoped leads and company profiles. */
export function buildCallingActivity(input: {
  leads: CallingLead[]; profiles: CallingProfile[]; events: CallingEvent[];
  from: string; to: string; personalProfileId?: string;
}): CallingActivity[] {
  const leads = new Map(input.leads.map(l => [l.id, l]));
  const profiles = new Map(input.profiles.map(p => [p.id, p]));
  const seen = new Set<string>();
  return input.events.flatMap(event => {
    const lead = leads.get(event.lead_id);
    if (!lead || !isCallingUpdate(event)) return [];
    const date = callingDay(event.created_at);
    if (date < input.from || date > input.to) return [];
    const actor = callingActor(event, input.profiles);
    if (!actor || (input.personalProfileId && actor !== input.personalProfileId)) return [];
    const id = event.id || `${actor}|${event.lead_id}|${event.created_at}|${event.event_type}|${event.field_name}|${event.new_value}`;
    if (seen.has(id)) return [];
    seen.add(id);
    const profile = profiles.get(actor)!;
    const status = recordedStatus(event);
    const requested = String(event.metadata?.requested_status || status || '');
    return [{
      id, profileId: actor, name: profile.full_name || profile.email || 'User',
      userRole: profile.role || '', date, leadId: lead.id, candidate: lead.full_name || 'Unnamed lead',
      stationId: lead.location_id || 'unmapped', station: lead.recruitment_locations?.code || 'Unmapped',
      roleId: lead.role_id || 'unmapped', role: lead.recruitment_roles?.name || lead.recruitment_roles?.code || 'Unmapped',
      status, update: status || (event.field_name === 'remarks' ? 'note_updated' : 'follow_up_updated'),
      attempt: event.event_type === 'contact_attempt' || ['contacting', 'no_response', 'call_back'].includes(requested),
      at: event.created_at
    }];
  }).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}
export type CallingFilters = { user: string; station: string; role: string; search: string };
export function filterCallingActivity(rows: CallingActivity[], filters: CallingFilters, except?: 'user' | 'station' | 'role') {
  const users = new Set(filters.user.split(',').filter(Boolean));
  const stations = new Set(filters.station.split(',').filter(Boolean));
  const roles = new Set(filters.role.split(',').filter(Boolean));
  const search = filters.search.trim().toLowerCase();
  return rows.filter(r => (except === 'user' || !users.size || users.has(r.profileId))
    && (except === 'station' || !stations.size || stations.has(r.stationId))
    && (except === 'role' || !roles.size || roles.has(r.roleId))
    && (!search || [r.name, r.station, r.role, r.candidate, r.status?.replaceAll('_', ' '), r.leadId].join(' ').toLowerCase().includes(search)));
}
export function callingMetrics(rows: CallingActivity[]) {
  const latest = new Map<string, CallingActivity>();
  for (const row of [...rows].sort((a,b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))) {
    const key = `${row.profileId}|${row.leadId}`;
    const previous = latest.get(key);
    if (!previous || (!previous.status && row.status)) latest.set(key, row);
  }
  const statuses: Record<string, number> = {};
  for (const row of latest.values()) {
    const status = row.status || 'details_updated';
    statuses[status] = (statuses[status] || 0) + 1;
  }
  return { attended: new Set(rows.map(r => r.leadId)).size, updates: rows.length,
    attempts: rows.filter(r => r.attempt).length, statuses,
    latestAt: rows.reduce((value,r) => r.at > value ? r.at : value, '') };
}
export function groupCallingUsers(rows: CallingActivity[]) {
  const users = new Map<string, CallingActivity[]>();
  for (const row of rows) {
    if (!users.has(row.profileId)) users.set(row.profileId, []);
    users.get(row.profileId)!.push(row);
  }
  return [...users].map(([id, activity]) => ({ id, name: activity[0].name,
    activity, ...callingMetrics(activity) }))
    .sort((a,b) => b.attended - a.attended || b.updates - a.updates || a.name.localeCompare(b.name));
}
