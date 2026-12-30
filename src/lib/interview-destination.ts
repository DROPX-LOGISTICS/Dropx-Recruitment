/**
 * Where one candidate is sent for an interview. This only changes the details
 * shared with that candidate; the lead's assigned station and the Station
 * Contacts master stay untouched.
 */
export const INTERVIEW_SCHEDULE_STATUSES = ["interview_scheduled", "interview_rescheduled"];

export function isInterviewScheduleStatus(status: unknown) {
  return INTERVIEW_SCHEDULE_STATUSES.includes(String(status ?? ""));
}

export type InterviewDestinationInput = {
  locationId: string;
  contactName?: string | null;
  contactMobile?: string | null;
};

export type InterviewDestination = {
  revision: string;
  overridden: boolean;
  location_id: string | null;
  lead_location_id: string | null;
  station_code: string | null;
  station_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  poc_name: string | null;
  poc_mobile: string | null;
  station_changed: boolean;
  contact_changed: boolean;
};

export type InterviewStationOption = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  address: string;
  mapLink: string;
  contactName: string;
  contactMobile: string;
};

export type InterviewDestinationOptions = {
  leadLocationId: string | null;
  stations: InterviewStationOption[];
  current: InterviewDestination | null;
  whatsapp: { enabled: boolean; requireContact: boolean; requireAddress: boolean; usesStation: boolean };
};

export function cleanInterviewText(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim() : "";
}

/** Strict Indian mobile check for numbers typed by a recruiter. */
export function normalizeInterviewContactMobile(value: unknown) {
  const raw = cleanInterviewText(value);
  if (!raw || !/^\+?[\d\s()-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function sameInterviewMobile(left: unknown, right: unknown) {
  const a = cleanInterviewText(left), b = cleanInterviewText(right);
  if (a === b) return true;
  const normalized = normalizeInterviewContactMobile(a);
  return Boolean(normalized && normalized === normalizeInterviewContactMobile(b));
}

export function parseInterviewDestination(value: unknown): InterviewDestination | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!cleanInterviewText(row.revision)) return null;
  const text = (key: string) => cleanInterviewText(row[key]) || null;
  const coordinate = (key: string) => row[key] == null || !Number.isFinite(Number(row[key])) ? null : Number(row[key]);
  return {
    revision: String(row.revision),
    overridden: row.overridden === true,
    location_id: text("location_id"),
    lead_location_id: text("lead_location_id"),
    station_code: text("station_code"),
    station_name: text("station_name"),
    address: text("address"),
    latitude: coordinate("latitude"),
    longitude: coordinate("longitude"),
    poc_name: text("poc_name"),
    poc_mobile: text("poc_mobile"),
    station_changed: row.station_changed === true,
    contact_changed: row.contact_changed === true
  };
}

/** An override lapses once an administrator re-routes the lead itself. */
export function activeInterviewDestination(destination: InterviewDestination | null | undefined, leadLocationId: string | null | undefined) {
  if (!destination?.overridden) return null;
  return (destination.lead_location_id ?? null) === (leadLocationId ?? null) ? destination : null;
}

export function interviewDestinationSummary(destination: InterviewDestination | null | undefined) {
  if (!destination) return "";
  if (!destination.overridden) return `Interview details reset to ${destination.station_code || "the assigned station"}`;
  const contact = [destination.poc_name, destination.poc_mobile].filter(Boolean).join(" ");
  return `Interview at ${destination.station_code || "selected station"}${contact ? ` · ${contact}` : ""}`;
}

export function interviewDestinationIssues(
  whatsapp: InterviewDestinationOptions["whatsapp"],
  details: { address: string; mapLink: string; contactMobile: string }
) {
  if (!whatsapp.enabled) return [];
  const issues: string[] = [];
  if (whatsapp.requireContact && !cleanInterviewText(details.contactMobile)) issues.push("Station contact mobile is missing.");
  if (whatsapp.requireAddress && !cleanInterviewText(details.address)) issues.push("Station address is missing in Station Contacts.");
  if (!details.mapLink) issues.push("Station map pin or address is missing in Station Contacts.");
  return issues;
}
