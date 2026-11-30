"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import MultiFilter from './MultiFilter';
import { callingMetrics, filterCallingActivity, groupCallingUsers, type CallingActivity, type CallingFilters } from '@/lib/calling-performance';
import styles from './CallingPerformance.module.css';

const empty: CallingFilters = { user: '', station: '', role: '', search: '' };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const label = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const time = (value: string) => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const dateLabel = (value: string) => new Date(`${value}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
function StatusMix({ counts }: { counts: Record<string, number> }) {
  return <div className={styles.statuses}>{Object.entries(counts).sort((a,b) => b[1]-a[1]).map(([status,count]) => <span key={status}>{label(status)} <b>{count}</b></span>)}</div>;
}
function UserDetails({ rows }: { rows: CallingActivity[] }) {
  const groups = new Map<string, CallingActivity[]>();
  for (const row of rows) {
    const key = `${row.date}|${row.stationId}|${row.roleId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return <div className={styles.detail}>
    <p>Latest status recorded by this person for each lead on that day. Calls and follow-ups use recorded updates.</p>
    <div className={styles.scroll}><table className={styles.breakdown}><thead><tr><th>Date</th><th>Station</th><th>Role / designation</th><th>Leads attended</th><th>Updates</th><th>Status updated</th><th>Details</th></tr></thead>
      <tbody>{[...groups].sort((a,b) => b[1][0].date.localeCompare(a[1][0].date) || a[1][0].station.localeCompare(b[1][0].station)).map(([key, activity]) => {
        const metrics = callingMetrics(activity), first = activity[0];
        const leads = [...new Set(activity.map(r => r.leadId))].map(id => {
          const records = activity.filter(r => r.leadId === id);
          return { ...records[0], status: records.find(r => r.status)?.status || 'details_updated', updates: records.length };
        });
        return <tr key={key}><td>{dateLabel(first.date)}</td><td><b>{first.station}</b></td><td>{first.role}</td><td>{metrics.attended}</td><td>{metrics.updates}</td><td><StatusMix counts={metrics.statuses}/></td><td>
          <details className={styles.leads}><summary>View leads</summary><ul>{leads.map(lead => <li key={lead.leadId}><b>{lead.candidate}</b><span>{label(lead.status)} · {lead.updates} update{lead.updates === 1 ? '' : 's'}</span><small>{time(lead.at)} IST</small></li>)}</ul></details>
        </td></tr>;
      })}</tbody>
    </table></div>
  </div>;
}
export default function CallingPerformance({ data, requestHeaders }: { data: any; requestHeaders: () => Record<string, string> }) {
  const [payload, setPayload] = useState(data);
  const [from, setFrom] = useState(data?.from || today());
  const [to, setTo] = useState(data?.to || today());
  const [filters, setFilters] = useState<CallingFilters>(empty);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sort, setSort] = useState('attended');
  const controller = useRef<AbortController>();
  useEffect(() => { controller.current?.abort(); setBusy(false); setPayload(data); if (data?.from) setFrom(data.from); if (data?.to) setTo(data.to); setExpanded(new Set()); }, [data]);
  useEffect(() => () => controller.current?.abort(), []);
  async function load(start = from, end = to) {
    controller.current?.abort();
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError('');
    try {
      const response = await fetch(`/api/recruitment/recruiter-performance?${new URLSearchParams({ from: start, to: end })}`, {
        headers: requestHeaders(), cache: 'no-store', signal: request.signal
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load calling activity.');
      if (!request.signal.aborted) { setPayload(result); setExpanded(new Set()); }
    } catch (caught) { if (!request.signal.aborted) setError(caught instanceof Error ? caught.message : 'Unable to load calling activity.'); }
    finally { if (!request.signal.aborted) setBusy(false); }
  }
  const activity: CallingActivity[] = payload?.activity || [];
  const visible = useMemo(() => filterCallingActivity(activity, filters), [activity, filters]);
  const users = useMemo(() => {
    const result = groupCallingUsers(visible);
    return sort === 'name' ? result.sort((a,b) => a.name.localeCompare(b.name)) : sort === 'updates' ? result.sort((a,b) => b.updates-a.updates) : result;
  }, [visible, sort]);
  const metrics = useMemo(() => callingMetrics(visible), [visible]);
  const options = useMemo(() => {
    const option = (key: 'user' | 'station' | 'role', id: 'profileId' | 'stationId' | 'roleId', text: 'name' | 'station' | 'role'): Array<[string,string]> => {
      const names = new Map(activity.map(row => [row[id], row[text]]));
      const available = new Set(filterCallingActivity(activity, filters, key).map(row => row[id]));
      filters[key].split(',').filter(Boolean).forEach(value => available.add(value));
      return [...available].map(value => [value, names.get(value) || 'Selected (no activity)'] as [string,string]).sort((a,b) => a[1].localeCompare(b[1]));
    };
    return { user: option('user','profileId','name'), station: option('station','stationId','station'), role: option('role','roleId','role') };
  }, [activity, filters]);
  function toggle(id: string) { setExpanded(previous => { const next = new Set(previous); next.has(id) ? next.delete(id) : next.add(id); return next; }); }
  return <section className={styles.root} aria-busy={busy}>
    <div className={styles.filters}>
      <label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)}/></label>
      <label>To<input type="date" value={to} onChange={event => setTo(event.target.value)}/></label>
      <button className="primary-action" disabled={busy} onClick={() => void load()}>{busy ? 'Loading…' : 'Apply dates'}</button>
      <button disabled={busy} onClick={() => { const day = today(); setFrom(day); setTo(day); void load(day, day); }}>Today</button>
      <MultiFilter label="People" value={filters.user} options={options.user} onChange={user => setFilters({...filters,user})}/>
      <MultiFilter label="Stations" value={filters.station} options={options.station} onChange={station => setFilters({...filters,station})}/>
      <MultiFilter label="Roles" value={filters.role} options={options.role} onChange={role => setFilters({...filters,role})}/>
      <input aria-label="Search calling activity" className={styles.search} placeholder="Search person, station, role or lead" value={filters.search} onChange={event => setFilters({...filters,search:event.target.value})}/>
      <button onClick={() => setFilters(empty)}>Clear filters</button>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className={styles.metrics}>{[['People',users.length],['Unique leads attended',metrics.attended],['Updates recorded',metrics.updates],['Stations covered',new Set(visible.map(row => row.stationId)).size]].map(([name,value]) => <article key={name}><span>{name}</span><strong>{Number(value).toLocaleString('en-IN')}</strong></article>)}</div>
    <div className={styles.panel}>
      <header><div><h2>Individual calling performance</h2><p>{payload?.from ? `${dateLabel(payload.from)}${payload.from !== payload.to ? ` – ${dateLabel(payload.to)}` : ''} · IST` : 'Loading activity…'} · Expand a person for daily station and role details.</p></div>
        <select aria-label="Sort people" value={sort} onChange={event => setSort(event.target.value)}><option value="attended">Leads attended · highest first</option><option value="updates">Updates · highest first</option><option value="name">Name · A–Z</option></select>
      </header>
      <div className={styles.scroll}><table className={styles.people}><thead><tr><th>Person</th><th>Leads attended</th><th>Updates</th><th>Stations</th><th>Latest outcomes</th><th>Last update (IST)</th></tr></thead>
        <tbody>{users.map(user => <UserRow key={user.id} user={user} open={expanded.has(user.id)} toggle={() => toggle(user.id)}/>)}</tbody>
      </table></div>
      {!users.length && <p className={styles.empty}>{busy || !payload ? 'Loading calling activity…' : 'No recorded lead updates match these dates and filters.'}</p>}
      <footer>Each person is credited for their own updates. Repeated updates count once per lead under “Leads attended”; the overall lead total removes duplicates across people.</footer>
    </div>
  </section>;
}
function UserRow({ user, open, toggle }: { user: ReturnType<typeof groupCallingUsers>[number]; open: boolean; toggle: () => void }) {
  return <><tr className={open ? styles.selected : ''}><td><button className={styles.person} aria-expanded={open} aria-controls={`calling-${user.id}`} onClick={toggle}><span aria-hidden="true">{open ? '▾' : '▸'}</span>{user.name}</button></td><td><b>{user.attended}</b></td><td>{user.updates}</td><td>{new Set(user.activity.map(row => row.stationId)).size}</td><td><StatusMix counts={user.statuses}/></td><td>{time(user.latestAt)}</td></tr>
    {open && <tr id={`calling-${user.id}`}><td colSpan={6}><UserDetails rows={user.activity}/></td></tr>}</>;
}
