import { supabaseAdmin } from "./supabase-admin";

export type WorkforcePincodeRouteSource =
  | "configured_override" | "service_network" | "station_pincode"
  | "delivered_shipments" | "advertised_station";
export type WorkforcePincodeRoute = {
  locationId: string | null;
  stationCode: string | null;
  source: WorkforcePincodeRouteSource;
  postCode: string | null;
};

export function normalizeIndianPostCode(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}

/** The same database resolver is used for intake and audited historical repairs. */
export async function resolveWorkforceLeadLocation(input: {
  companyId: string;
  postCode: unknown;
  stream: string | null | undefined;
  advertisedLocationId: string | null;
  advertisedStationCode: string | null;
}): Promise<WorkforcePincodeRoute> {
  const postCode = normalizeIndianPostCode(input.postCode);
  const fallback: WorkforcePincodeRoute = {
    locationId: input.advertisedLocationId,
    stationCode: input.advertisedStationCode,
    source: "advertised_station", postCode
  };
  if (input.stream !== "workforce" || !postCode) return fallback;
  if (!supabaseAdmin) throw new Error("Supabase is not configured.");
  const result = await supabaseAdmin.rpc("recruitment_resolve_pincode_routes", {
    p_company_id: input.companyId, p_post_codes: [postCode]
  });
  // Retry failed intake instead of sending the wrong station's contact details.
  if (result.error) throw new Error(`Candidate PIN routing failed: ${result.error.message}`);
  const rows = result.data ?? [];
  const match = rows.length === 1 ? rows[0] : null;
  if (!match?.location_id || match.post_code !== postCode) return fallback;
  return { locationId: match.location_id, stationCode: match.station_code,
    source: match.source, postCode };
}
