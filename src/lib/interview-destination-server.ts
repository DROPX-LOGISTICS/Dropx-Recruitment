import { randomUUID } from "node:crypto";
import {
  activeInterviewDestination,
  cleanInterviewText,
  normalizeInterviewContactMobile,
  parseInterviewDestination,
  sameInterviewMobile,
  type InterviewDestination,
  type InterviewDestinationOptions
} from "./interview-destination";
import { outboxNotificationTrigger } from "./recruitment-notification-delivery";
import {
  buildNotificationTemplate,
  configuredNotificationRule,
  interviewContactPreview,
  mergeNotificationContacts,
  NotificationConfigurationError,
  type NotificationContact,
  type NotificationLead,
  type NotificationRule
} from "./recruitment-notifications";
import { supabaseAdmin } from "./supabase-admin";
import { loadAllSupabaseRows } from "./supabase-pagination";

const CONTACT_FIELDS = "address,latitude,longitude,poc_name,poc_mobile";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InterviewDestinationError extends Error {}

function db() {
  if (!supabaseAdmin) throw new Error("Supabase is not configured.");
  return supabaseAdmin;
}

/** Latest recorded destination per lead, including resets to the default. */
export async function loadInterviewDestinations(companyId: string, leadIds: string[]) {
  const latest = new Map<string, InterviewDestination>();
  const ids = [...new Set(leadIds.filter(Boolean))];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const rows = await loadAllSupabaseRows<{ lead_id: string; destination: unknown }>((from, to) =>
      db().from("recruitment_lead_history")
        .select("lead_id,destination:metadata->interview_destination")
        .eq("company_id", companyId)
        .in("lead_id", batch)
        .not("metadata->interview_destination", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to) as any);
    for (const row of rows) {
      if (latest.has(row.lead_id)) continue;
      const destination = parseInterviewDestination(row.destination);
      if (destination) latest.set(row.lead_id, destination);
    }
  }
  return latest;
}

export async function loadInterviewDestination(companyId: string, leadId: string) {
  const result = await db().from("recruitment_lead_history")
    .select("destination:metadata->interview_destination")
    .eq("company_id", companyId)
    .eq("lead_id", leadId)
    .not("metadata->interview_destination", "is", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (result.error) throw new Error(result.error.message);
  return parseInterviewDestination((result.data?.[0] as any)?.destination);
}

type Station = { id: string; code: string; name: string; active: boolean; contact: NotificationContact };

async function loadStations(companyId: string, onlyId?: string): Promise<Station[]> {
  let locations = db().from("recruitment_locations")
    .select(`id,station_id,code,name,is_active,${CONTACT_FIELDS}`).eq("company_id", companyId);
  let contacts = db().from("recruitment_location_contacts")
    .select(`location_id,${CONTACT_FIELDS}`).eq("company_id", companyId);
  if (onlyId) {
    locations = locations.eq("id", onlyId);
    contacts = contacts.eq("location_id", onlyId);
  }
  const [locationRows, contactRows] = await Promise.all([locations.order("code").limit(1000), contacts.limit(1000)]);
  if (locationRows.error || contactRows.error) throw new Error(locationRows.error?.message || contactRows.error?.message);
  const byLocation = new Map(((contactRows.data ?? []) as any[]).map((row) => [row.location_id, row]));
  return ((locationRows.data ?? []) as any[]).map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    active: Boolean(row.is_active && row.station_id),
    contact: mergeNotificationContacts(byLocation.get(row.id), row)
  }));
}

async function interviewRule(): Promise<NotificationRule> {
  const rule = await configuredNotificationRule("workforce", "interview");
  if (!rule) throw new Error("Notification rule is missing in Master.");
  return rule;
}

export async function interviewDestinationOptions(
  companyId: string,
  lead: { id: string; location_id: string | null }
): Promise<InterviewDestinationOptions> {
  const [rule, stations, saved] = await Promise.all([
    interviewRule(), loadStations(companyId), loadInterviewDestination(companyId, lead.id)
  ]);
  const current = activeInterviewDestination(saved, lead.location_id);
  return {
    leadLocationId: lead.location_id ?? null,
    current,
    whatsapp: {
      enabled: rule.enabled,
      requireContact: rule.requireContact,
      requireAddress: rule.requireAddress,
      usesStation: rule.contactSource !== "stream_default"
    },
    stations: stations
      .filter((station) => station.active || station.id === lead.location_id || station.id === current?.location_id)
      .map((station) => {
        const { contact, mapLink } = interviewContactPreview(rule, station.contact);
        return {
          id: station.id, code: station.code, name: station.name, active: station.active,
          address: cleanInterviewText(contact.address), mapLink,
          contactName: cleanInterviewText(contact.poc_name),
          contactMobile: cleanInterviewText(contact.poc_mobile)
        };
      })
  };
}

function sameContent(left: InterviewDestination, right: InterviewDestination) {
  if (!left.overridden || !right.overridden) return left.overridden === right.overridden;
  return left.location_id === right.location_id
    && cleanInterviewText(left.address) === cleanInterviewText(right.address)
    && left.latitude === right.latitude && left.longitude === right.longitude
    && cleanInterviewText(left.poc_name) === cleanInterviewText(right.poc_name)
    && sameInterviewMobile(left.poc_mobile, right.poc_mobile);
}

export type ResolvedInterviewDestination = {
  /** Stored on the status-change history row. Null keeps the untouched default. */
  record: InterviewDestination | null;
  override: NotificationContact | null;
  revision: string | null;
  changed: boolean;
};

export function interviewOverrideContact(destination: InterviewDestination | null): NotificationContact | null {
  if (!destination?.overridden) return null;
  const { address, latitude, longitude, poc_name, poc_mobile } = destination;
  return { address, latitude, longitude, poc_name, poc_mobile };
}

/**
 * `input` undefined keeps the saved choice (older clients and the mobile app),
 * null resets to the assigned station, an object sets an explicit choice.
 */
export async function resolveInterviewDestination(
  companyId: string,
  lead: NotificationLead,
  input: unknown
): Promise<ResolvedInterviewDestination> {
  const leadLocationId = lead.location_id ?? null;
  const saved = await loadInterviewDestination(companyId, lead.id);
  const current = activeInterviewDestination(saved, leadLocationId);
  const settle = (next: Omit<InterviewDestination, "revision"> | null): ResolvedInterviewDestination => {
    if (!next?.overridden && !saved) return { record: null, override: null, revision: null, changed: false };
    const draft: InterviewDestination = {
      location_id: leadLocationId, lead_location_id: leadLocationId, station_code: null, station_name: null,
      address: null, latitude: null, longitude: null, poc_name: null, poc_mobile: null,
      station_changed: false, contact_changed: false, overridden: false, ...next, revision: ""
    };
    const changed = !saved || !sameContent(saved, draft);
    const record = { ...draft, revision: changed ? randomUUID() : saved!.revision };
    return { record, override: interviewOverrideContact(record), revision: record.revision, changed };
  };

  if (input === undefined) {
    return current
      ? { record: current, override: interviewOverrideContact(current), revision: current.revision, changed: false }
      : settle(null);
  }
  if (input !== null && (typeof input !== "object" || Array.isArray(input))) {
    throw new InterviewDestinationError("Choose a valid interview station.");
  }
  const choice = (input ?? { locationId: leadLocationId ?? "" }) as Record<string, unknown>;
  const locationId = cleanInterviewText(choice.locationId);
  if (!locationId) {
    if (leadLocationId) throw new InterviewDestinationError("Choose an interview station.");
    if (cleanInterviewText(choice.contactMobile) || cleanInterviewText(choice.contactName)) {
      throw new InterviewDestinationError("Choose an interview station before changing the contact.");
    }
    return settle(null);
  }
  if (!UUID.test(locationId)) throw new InterviewDestinationError("Choose a valid interview station.");

  const [[station], rule] = await Promise.all([loadStations(companyId, locationId), interviewRule()]);
  const stationChanged = locationId !== leadLocationId;
  if (!station || (stationChanged && !station.active && current?.location_id !== locationId)) {
    throw new InterviewDestinationError("Select an active interview station.");
  }
  const identity = { location_id: station.id, lead_location_id: leadLocationId, station_code: station.code, station_name: station.name };
  const base = interviewContactPreview(rule, station.contact).contact;
  const baseName = cleanInterviewText(base.poc_name);
  const baseMobile = cleanInterviewText(base.poc_mobile);
  const typedMobile = choice.contactMobile === undefined ? baseMobile : cleanInterviewText(choice.contactMobile);
  const typedName = choice.contactName === undefined ? baseName : cleanInterviewText(choice.contactName);
  if (typedName.length > 160) throw new InterviewDestinationError("Station contact name is too long.");

  const mobileChanged = !sameInterviewMobile(typedMobile, baseMobile);
  let mobile = baseMobile;
  if (mobileChanged) {
    const normalized = normalizeInterviewContactMobile(typedMobile);
    if (!normalized) throw new InterviewDestinationError("Enter a valid 10-digit mobile number for the station contact.");
    mobile = normalized;
  }
  // Never pair a new number with the previous contact person's name.
  const name = mobileChanged ? (typedName === baseName ? "" : typedName) : (typedName || baseName);
  const contactChanged = mobileChanged || name !== baseName;

  if (!stationChanged && !contactChanged) {
    return settle({ ...identity, overridden: false } as InterviewDestination);
  }
  const coordinate = (value: unknown) => value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  const resolved = settle({
    ...identity,
    overridden: true,
    address: cleanInterviewText(base.address) || null,
    latitude: coordinate(base.latitude),
    longitude: coordinate(base.longitude),
    poc_name: name || null,
    poc_mobile: mobile || null,
    station_changed: stationChanged,
    contact_changed: contactChanged
  });
  if (rule.enabled) {
    try {
      // Only station problems block here; candidate problems keep their usual warning.
      buildNotificationTemplate("interview", {
        ...lead,
        full_name: cleanInterviewText(lead.full_name) || "Candidate",
        phone: cleanInterviewText(lead.phone) || "candidate",
        interview_override: resolved.override
      }, { ...rule, templateName: rule.templateName || "interview" });
    } catch (error) {
      if (!(error instanceof NotificationConfigurationError)) throw error;
      throw new InterviewDestinationError(`WhatsApp cannot be sent for ${station.code}. ${error.message}`);
    }
  }
  return resolved;
}

/** Stop undelivered interview messages that carry outdated details. */
export async function supersedePendingInterviewMessages(companyId: string, leadId: string, revision: string) {
  const pending = await db().from("recruitment_whatsapp_outbox")
    .select("id,template_name,notification_trigger,notification_context")
    .eq("company_id", companyId).eq("lead_id", leadId).in("status", ["queued", "retry"]);
  if (pending.error) throw new Error(pending.error.message);
  const ids = (pending.data ?? [])
    .filter((row: any) => outboxNotificationTrigger(row) === "interview" && row.notification_context?.destination_revision !== revision)
    .map((row: any) => row.id as string);
  if (!ids.length) return 0;
  const now = new Date().toISOString();
  const result = await db().from("recruitment_whatsapp_outbox")
    .update({ status: "skipped", failed_at: now, updated_at: now, last_error: "Replaced by updated interview station or contact details." })
    .eq("company_id", companyId).in("id", ids).in("status", ["queued", "retry"]).select("id");
  if (result.error) throw new Error(result.error.message);
  return result.data?.length ?? 0;
}
