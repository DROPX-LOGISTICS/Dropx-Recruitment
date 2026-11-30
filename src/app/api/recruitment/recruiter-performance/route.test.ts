import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ session: vi.fn(), permission: vi.fn(), full: vi.fn(), from: vi.fn(), queries: [] as any[] }));
vi.mock('@/lib/recruitment-api', () => ({ recruitmentSession: mocks.session, canUseRecruitmentMenu: mocks.permission, hasFullLeadAccess: mocks.full, requiredEnv: () => 'company' }));
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/recruitment-workforce-config', () => ({ loadWorkforceConfig: async () => ({}), workforceFunctionFor: vi.fn() }));
vi.mock('@/lib/recruitment-menu-roles', () => ({ loadUniversalRecruitmentPermissions: vi.fn(), matchUniversalRole: vi.fn() }));
vi.mock('@/lib/workforce-register', () => ({ WORKFORCE_PROFILE_TABLE: 'field_executives' }));
import { GET } from './route';
const request = () => new Request('https://recruit.example/api/recruitment/recruiter-performance?from=2026-11-30&to=2026-11-30&allLocations=true');
const session = { profileId:'ops', recruitmentFunction:'manager', allLocations:false, locationIds:['kl'], roleIds:['da'] };
beforeEach(() => {
  vi.clearAllMocks(); mocks.queries.length=0; mocks.session.mockResolvedValue(session);
  mocks.permission.mockImplementation((_s,_m,level) => level === 'view'); mocks.full.mockReturnValue(false);
  mocks.from.mockImplementation(table => {
    const filters: any[] = []; mocks.queries.push({table,filters});
    const query: any = {};
    for (const method of ['select','eq','in','gte','lte','order']) query[method] = (...args: any[]) => { filters.push([method,...args]); return query; };
    query.range = async (start: number, end: number) => {
      let data: any[] = table === 'recruitment_lead_history'
        ? [{id:'h',lead_id:'l',event_type:'status_change',field_name:'status',new_value:'call_back',actor_profile_id:'station',actor_email:null,created_at:'2026-11-30T06:00:00Z',metadata:null}]
        : table === 'profiles' ? [{id:'station',full_name:'Station team',role:'user'}]
        : [{id:'l',location_id:'kl',role_id:'da',full_name:'Lead',recruitment_locations:{code:'KOZA'},recruitment_roles:{name:'Delivery Associate'}}];
      if (table === 'recruitment_leads') for (const [method,key,values] of filters) if(method==='in') data=data.filter(row=>values.includes(row[key]));
      return {data:data.slice(start,end+1),error:null};
    };
    return query;
  });
});
describe('Calling activity endpoint', () => {
  it('requires authentication and menu permission before loading history', async () => {
    mocks.session.mockResolvedValueOnce(null); expect((await GET(request())).status).toBe(401);
    mocks.permission.mockReturnValue(false); expect((await GET(request())).status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it('includes a station editor without a telecaller roster and scopes touched leads server-side', async () => {
    const response = await GET(request()), result = await response.json();
    expect(result.activity.map((row:any)=>row.name)).toEqual(['Station team']);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const query = mocks.queries.find(q=>q.table==='recruitment_leads');
    expect(query.filters).toContainEqual(['eq','company_id','company']);
    expect(query.filters).toContainEqual(['eq','stream','workforce']);
    expect(query.filters).toContainEqual(['in','location_id',['kl']]);
    expect(query.filters).toContainEqual(['in','role_id',['da']]);
    expect(query.filters).toContainEqual(['in','id',['l']]);
    expect(mocks.queries.map(q=>q.table).sort()).toEqual(['profiles','recruitment_lead_history','recruitment_leads']);
  });
  it('hides activity outside the location or designation scope', async () => {
    mocks.session.mockResolvedValueOnce({...session,locationIds:['ap']});
    expect((await (await GET(request())).json()).activity).toEqual([]);
    mocks.session.mockResolvedValueOnce({...session,roleIds:['driver']});
    expect((await (await GET(request())).json()).activity).toEqual([]);
  });
  it('retains personal-only telecaller access and denies empty location scope', async () => {
    mocks.session.mockResolvedValueOnce({...session,recruitmentFunction:'telecaller'});
    expect((await (await GET(request())).json()).activity).toEqual([]);
    mocks.from.mockClear(); mocks.session.mockResolvedValueOnce({...session,locationIds:[]});
    expect((await (await GET(request())).json()).activity).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it('rejects invalid periods before querying history', async () => {
    expect((await GET(new Request('https://example.test?from=2026-11-30&to=2026-11-01'))).status).toBe(400);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
