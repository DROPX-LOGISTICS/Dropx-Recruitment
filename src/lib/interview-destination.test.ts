import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  rules: [] as any[],
  allowed: true,
  access: true,
  clock: 0,
  beforeUpdate: null as null | (() => void)
}));

vi.mock("./recruitment-api", () => ({
  recruitmentSession: async () => ({ profileId: "caller", email: "caller@example.test", workforce: true, hr: false, allLocations: true, locationIds: [], roleIds: [] }),
  canUseRecruitmentMenu: () => state.allowed,
  canAccessLead: () => state.access,
  requiredEnv: () => "company"
}));
vi.mock("./connection-config", () => ({
  getConnectionConfig: async () => ({ isEnabled: true, publicConfig: { notification_rules: JSON.stringify(state.rules) }, secrets: {} })
}));
vi.mock("./recruitment-workforce-config", () => ({ loadWorkforceConfig: async () => ({ leadStatusMaster: [] }) }));
vi.mock("./supabase-admin", () => {
  const read = (row: any, column: string) => column === "metadata->interview_destination" ? row.metadata?.interview_destination : row[column];
  const from = (table: string) => {
    const filters: Array<(row: any) => boolean> = [];
    let mode = "select", payload: any, columns = "", single = false, limit = Infinity, offset = 0, descending = false;
    const rows = () => (state.tables[table] ??= []);
    const run = () => {
      let data: any[];
      if (mode === "insert") {
        data = [payload].flat().map((row) => ({ id: `h${++state.clock}`, created_at: new Date(state.clock * 1000).toISOString(), ...row }));
        rows().push(...data);
      } else if (mode === "upsert") {
        data = rows().some((row) => row.idempotency_key === payload.idempotency_key) ? [] : [payload];
        rows().push(...data);
      } else {
        if (mode === "update" && table === "recruitment_leads") state.beforeUpdate?.();
        data = rows().filter((row) => filters.every((test) => test(row)));
        if (mode === "update") data.forEach((row) => Object.assign(row, payload));
        if (descending) data = [...data].reverse();
        data = data.slice(offset, offset + limit).map((row) => columns.includes("destination:")
          ? { ...row, destination: row.metadata?.interview_destination } : { ...row });
      }
      return { data: single ? data[0] ?? null : data, error: null };
    };
    const query: any = {
      select: (value = "") => { columns = value; return query; },
      insert: (value: any) => { mode = "insert"; payload = value; return query; },
      upsert: (value: any) => { mode = "upsert"; payload = value; return query; },
      update: (value: any) => { mode = "update"; payload = value; return query; },
      eq: (c: string, v: any) => { filters.push((row) => read(row, c) === v); return query; },
      in: (c: string, v: any[]) => { filters.push((row) => v.includes(read(row, c))); return query; },
      not: (c: string) => { filters.push((row) => read(row, c) != null); return query; },
      order: (_c: string, o?: any) => { if (o?.ascending === false) descending = true; return query; },
      limit: (n: number) => { limit = n; return query; },
      range: (a: number, b: number) => { offset = a; limit = b - a + 1; return query; },
      maybeSingle: async () => { single = true; return run(); },
      single: async () => { single = true; return run(); },
      then: (ok: any, fail: any) => Promise.resolve(run()).then(ok, fail)
    };
    return query;
  };
  return { supabaseAdmin: { from } };
});

import { PATCH } from "../app/api/recruitment/leads/[id]/status/route";
import { GET as detail, PATCH as edit } from "../app/api/recruitment/leads/[id]/route";
import { GET as options } from "../app/api/recruitment/leads/[id]/interview-destination/route";
import { POST as replay } from "../app/api/recruitment/whatsapp-log/route";
import { normalizeInterviewContactMobile } from "./interview-destination";
import { outboxCoversReplayCandidate } from "./recruitment-whatsapp-log";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const at = new Date(Date.now() + 86_400_000).toISOString();
const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
const ctx = { params: { id: "lead" } };
const request = (body?: any, method = "PATCH") => new Request("https://example.test/x?menu=All%20Leads", body ? { method, body: JSON.stringify(body) } : undefined);
const schedule = (extra: any = {}) => PATCH(request({ status: "interview_scheduled", interviewAt: at, ...extra }), ctx);
const reschedule = (extra: any = {}) => PATCH(request({ status: "interview_rescheduled", interviewAt: at, ...extra }), ctx);
const lead = () => state.tables.recruitment_leads[0];
const outbox = () => state.tables.recruitment_whatsapp_outbox;
const sent = () => outbox().filter((row) => row.status !== "skipped").map((row) => row.template_parameters.slice(1));
const station = (id: string, code: string, extra: any = {}) => ({ id, company_id: "company", station_id: id, code, name: code, is_active: true, address: `${code} road`, latitude: 10, longitude: 76, poc_name: `${code} poc`, poc_mobile: "9000000001", ...extra });

beforeEach(() => {
  Object.assign(state, { rules: [], allowed: true, access: true, clock: 0, beforeUpdate: null });
  state.tables = {
    recruitment_leads: [{ id: "lead", company_id: "company", status: "", stream: "workforce", archived: false, location_id: A, role_id: "r", phone: "9876543210", full_name: "Asha", updated_at: "t0" }],
    recruitment_locations: [station(A, "AAA"), station(B, "BBB", { poc_mobile: "9000000002", latitude: 11 }), station(C, "CCC", { poc_mobile: null, poc_name: null }), station(D, "DDD", { is_active: false })],
    recruitment_location_contacts: [{ company_id: "company", location_id: B, address: "BBB master road" }],
    recruitment_lead_history: [],
    recruitment_whatsapp_outbox: []
  };
});

describe("interview station and contact", () => {
  it("keeps the default flow unchanged", async () => {
    expect((await schedule({ interviewDestination: null })).status).toBe(200);
    expect(sent()).toEqual([["AAA road", "https://maps.google.com/?q=10,76", "9000000001"]]);
    expect(outbox()[0].notification_context).toEqual({ anchor: at, contact_source: "station" });
    expect(state.tables.recruitment_lead_history[0].metadata.interview_destination).toBeUndefined();
  });

  it("treats unchanged values as the default", async () => {
    await schedule({ interviewDestination: { locationId: A, contactName: "AAA poc", contactMobile: "+91 90000 00001" } });
    expect(state.tables.recruitment_lead_history[0].metadata.interview_destination).toBeUndefined();
  });

  it("sends the chosen station without moving the lead", async () => {
    expect((await schedule({ interviewDestination: { locationId: B } })).status).toBe(200);
    expect(sent()).toEqual([["BBB master road", "https://maps.google.com/?q=11,76", "9000000002"]]);
    expect(lead().location_id).toBe(A);
    const body = await (await detail(request(), ctx)).json();
    expect(body.interviewDestination).toMatchObject({ station_code: "BBB", poc_name: "BBB poc", station_changed: true });
  });

  it("sends a custom contact and drops the old contact name", async () => {
    await schedule({ interviewDestination: { locationId: A, contactName: "AAA poc", contactMobile: "+91 98888 77777" } });
    expect(sent()[0][2]).toBe("9888877777");
    expect(state.tables.recruitment_lead_history[0].metadata.interview_destination).toMatchObject({ poc_name: null, contact_changed: true, station_changed: false });
    expect(state.tables.recruitment_locations[0].poc_mobile).toBe("9000000001");
    await reschedule({ interviewDestination: { locationId: A, contactName: "", contactMobile: "9888877777" } });
    expect(outbox()).toHaveLength(1);
    expect(state.tables.recruitment_lead_history.at(-1).metadata.interview_destination.poc_name).toBeNull();
  });

  it("still saves a chosen station for an unnamed candidate", async () => {
    lead().full_name = null;
    const body = await (await schedule({ interviewDestination: { locationId: B } })).json();
    expect(body.notificationWarning).toContain("Candidate name is missing");
    expect(state.tables.recruitment_lead_history[0].metadata.interview_destination.station_code).toBe("BBB");
  });

  it("rejects invalid choices before saving anything", async () => {
    for (const choice of [{ locationId: C }, { locationId: D }, { locationId: "nope" }, { locationId: "" }, "B", { locationId: B, contactMobile: "12345" }, { locationId: B, contactMobile: "" }]) {
      expect((await schedule({ interviewDestination: choice })).status).toBe(400);
    }
    expect((await schedule({ status: "not_fit", interviewDestination: { locationId: B } })).status).toBe(400);
    expect((await schedule({ interviewAt: "soon" })).status).toBe(400);
    expect(lead().status).toBe("");
    expect(outbox()).toHaveLength(0);
  });

  it("lets a custom number unblock a station with no contact", async () => {
    expect((await schedule({ interviewDestination: { locationId: C, contactMobile: "9111122222", contactName: "Ravi" } })).status).toBe(200);
    expect(sent()[0][2]).toBe("9111122222");
  });

  it("supports leads without an assigned station", async () => {
    lead().location_id = null;
    expect((await schedule({ interviewDestination: { locationId: B } })).status).toBe(200);
    expect(sent()[0][0]).toBe("BBB master road");
  });

  it("replaces an undelivered message when only the station changes", async () => {
    await schedule();
    await reschedule({ interviewDestination: { locationId: B } });
    expect(outbox().map((row) => row.status)).toEqual(["skipped", "queued"]);
    await reschedule({ interviewDestination: null });
    expect(outbox().map((row) => row.status)).toEqual(["skipped", "skipped", "queued"]);
    expect(sent()[0][0]).toBe("AAA road");
  });

  it("does not resend identical details and keeps them for older clients", async () => {
    await schedule({ interviewDestination: { locationId: B } });
    await reschedule({ interviewDestination: { locationId: B } });
    expect(outbox()).toHaveLength(1);
    await reschedule({ interviewAt: later });
    expect(sent().map((row) => row[0])).toEqual(["BBB master road", "BBB master road"]);
    await edit(request({ follow_up_at: new Date(Date.now() + 3 * 86_400_000).toISOString() }), ctx);
    expect(sent()[2][0]).toBe("BBB master road");
  });

  it("replays with the chosen station and never revives replaced messages", async () => {
    await schedule();
    await reschedule({ interviewDestination: { locationId: B } });
    lead().follow_up_at = at.replace(".000Z", "+00:00");
    const covered = await (await replay(request({ action: "apply" }, "POST"))).json();
    expect(covered).toMatchObject({ covered: 1, queued: 0, retried: 0 });
    outbox().pop();
    const missing = await (await replay(request({ action: "apply" }, "POST"))).json();
    expect(missing).toMatchObject({ queued: 1, retried: 0 });
    expect(sent()[0][0]).toBe("BBB master road");
  });

  it("drops the override after the lead itself is re-routed", async () => {
    await schedule({ interviewDestination: { locationId: B } });
    lead().location_id = C;
    state.tables.recruitment_locations[2].poc_mobile = "9000000003";
    await reschedule({ interviewAt: later });
    expect(sent().map((row) => row[0])).toEqual(["CCC road"]);
  });

  it("honours the explicit choice under a default-only rule", async () => {
    state.rules = [{ stream: "workforce", trigger: "interview", contactSource: "stream_default", defaultAddress: "HO", defaultContactMobile: "9000000009" }];
    await schedule({ interviewDestination: { locationId: A, contactMobile: "9111122222" } });
    expect(sent()[0]).toEqual(["HO", "https://www.google.com/maps/search/?api=1&query=HO", "9111122222"]);
  });

  it("refuses a concurrent update", async () => {
    state.beforeUpdate = () => { lead().updated_at = "t1"; };
    expect((await schedule({ interviewDestination: { locationId: B } })).status).toBe(409);
    expect(outbox()).toHaveLength(0);
  });

  it("lists active stations only to editors of the lead", async () => {
    const body = await (await options(request(), ctx)).json();
    expect(body.stations.map((item: any) => item.code)).toEqual(["AAA", "BBB", "CCC"]);
    expect(body.stations[1].address).toBe("BBB master road");
    state.access = false;
    expect((await options(request(), ctx)).status).toBe(403);
    state.access = true; state.allowed = false;
    expect((await options(request(), ctx)).status).toBe(403);
  });

  it("validates mobile numbers and matches equivalent timestamps", () => {
    expect(normalizeInterviewContactMobile("098765 43210")).toBe("9876543210");
    expect(normalizeInterviewContactMobile("123459876543210")).toBeNull();
    expect(normalizeInterviewContactMobile("call 9876543210")).toBeNull();
    expect(outboxCoversReplayCandidate({ notification_trigger: "interview", notification_context: { anchor: "2027-01-04T03:30:00.000Z" } }, { trigger: "interview", anchor: "2027-01-04T03:30:00+00:00" })).toBe(true);
  });
});
