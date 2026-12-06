import { beforeEach, describe, expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("./supabase-admin", () => ({ supabaseAdmin: { rpc } }));
import { normalizeIndianPostCode, resolveWorkforceLeadLocation } from "./workforce-pincode-routing";
const input = { companyId: "company", postCode: "671 121", stream: "workforce",
  advertisedLocationId: "klza", advertisedStationCode: "KLZA" };
beforeEach(() => rpc.mockReset());
describe("candidate PIN routing", () => {
  it("normalizes valid PINs and rejects incomplete/zero PINs", () => {
    expect(normalizeIndianPostCode("671 121")).toBe("671121");
    expect(normalizeIndianPostCode("67112")).toBeNull();
    expect(normalizeIndianPostCode("000000")).toBeNull();
  });
  it("overrides an ad station with the current master route", async () => {
    rpc.mockResolvedValue({data:[{post_code:"671121",location_id:"kgqc",station_code:"KGQC",source:"station_pincode"}]});
    expect(await resolveWorkforceLeadLocation(input)).toEqual({postCode:"671121",locationId:"kgqc",stationCode:"KGQC",source:"station_pincode"});
    expect(rpc).toHaveBeenCalledWith("recruitment_resolve_pincode_routes",{p_company_id:"company",p_post_codes:["671121"]});
  });
  it("reads changed master mappings afresh without station hardcoding", async () => {
    rpc.mockResolvedValueOnce({data:[{post_code:"671121",location_id:"one",station_code:"ONE",source:"service_network"}]})
      .mockResolvedValueOnce({data:[{post_code:"671121",location_id:"two",station_code:"TWO",source:"service_network"}]});
    expect((await resolveWorkforceLeadLocation(input)).locationId).toBe("one");
    expect((await resolveWorkforceLeadLocation(input)).locationId).toBe("two");
  });
  it.each([null,"12","000000"])("does not reroute invalid PIN %s", async postCode => {
    expect((await resolveWorkforceLeadLocation({...input,postCode})).locationId).toBe("klza");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("leaves HR routing alone", async () => {
    expect((await resolveWorkforceLeadLocation({...input,stream:"hr"})).locationId).toBe("klza");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("retains the ad station for unknown or ambiguous coverage", async () => {
    rpc.mockResolvedValue({data:[]});
    expect((await resolveWorkforceLeadLocation(input)).source).toBe("advertised_station");
  });
  it("retries lookup errors instead of silently routing to the wrong station", async () => {
    rpc.mockResolvedValue({error:{message:"database unavailable"}});
    await expect(resolveWorkforceLeadLocation(input)).rejects.toThrow("Candidate PIN routing failed");
  });
});
