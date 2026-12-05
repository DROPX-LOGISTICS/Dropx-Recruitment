import type { RecruitmentMenuId, RecruitmentWorkspace } from "@/lib/recruitment-menu-roles";

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  menuIds: RecruitmentMenuId[];
  workspaces?: RecruitmentWorkspace[];
};

const WRITE_NAME_PATTERN = /(write|create|update|delete|mutate|insert|upsert|patch|remove|approve|reject|submit)/i;

const streamProp = {
  stream: {
    type: "string",
    description: "Optional workspace stream: workforce or hr. Defaults to both when permitted."
  }
};

export const MCP_READ_ONLY_TOOLS: McpToolDefinition[] = [
  {
    name: "recruit_list_scope",
    description: "Describe the caller's Recruit permission scope (no lead or candidate directory dump).",
    menuIds: ["Dashboard"],
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "recruit_dashboard_summary",
    description: "Read-only dashboard funnel metrics (counts only; no names or phones).",
    menuIds: ["Dashboard"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_lead_status_summary",
    description: "Read-only lead counts grouped by status within scope.",
    menuIds: ["Dashboard", "All Leads"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_sla_queues",
    description: "Read-only SLA queue counts (no status, callback, stale buckets).",
    menuIds: ["Dashboard", "No Response / Call Back"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_interview_summary",
    description: "Read-only interview outcome counts for a date range (no candidate PII).",
    menuIds: ["Interviews", "Reports"],
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "ISO start date YYYY-MM-DD" },
        to: { type: "string", description: "ISO end date YYYY-MM-DD" }
      }
    }
  },
  {
    name: "recruit_ads_summary",
    description: "Read-only active ad counts by delivery/route status (no creative payloads).",
    menuIds: ["Active Ads"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_unmapped_count",
    description: "Count of unmapped intake leads needing station or designation mapping.",
    menuIds: ["Unmapped"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_requisition_summary",
    description: "Read-only open job requisition counts and remaining openings.",
    menuIds: ["Job Requisitions"],
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "recruit_reports_snapshot",
    description: "List operational report types available to the caller (no XLSX export or row dumps).",
    menuIds: ["Reports"],
    inputSchema: { type: "object", properties: { ...streamProp } }
  },
  {
    name: "recruit_workforce_command_center",
    description: "Read-only workforce action board: ad pendency + capacity gap by station/designation (no PII).",
    menuIds: ["Workforce Plan"],
    workspaces: ["workforce"],
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "recruit_capacity_demand",
    description: "Read-only hiring capacity demand: workload, current headcount, required headcount and gap by station.",
    menuIds: ["Workforce Plan", "Dashboard"],
    workspaces: ["workforce"],
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "recruit_onboarding_summary",
    description: "Read-only DA / field-executive onboarding pipeline counts by stage (no names or contact details).",
    menuIds: ["Field Executive Onboarding", "DA In-app Onboarding"],
    workspaces: ["workforce"],
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "recruit_field_ops_summary",
    description: "Read-only field-executive duty and attendance summary for a date range (counts only, no PII).",
    menuIds: ["Field Recruitment"],
    workspaces: ["workforce"],
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "ISO start date YYYY-MM-DD. Defaults to 7 days ago." },
        to: { type: "string", description: "ISO end date YYYY-MM-DD. Defaults to today." }
      }
    }
  },
  {
    name: "recruit_leads_query",
    description:
      "Filtered lead list. Returns name, phone, status, station, role, city, source, created date, remarks and attempt counts. Use to find leads for a specific station/role, list candidates with contact details, or screen for experience keywords in remarks. Max 100 rows per call; use page for more.",
    menuIds: ["All Leads", "Dashboard"],
    inputSchema: {
      type: "object",
      properties: {
        stream: { type: "string", description: "workforce or hr (required)." },
        stationCodes: {
          type: "array",
          items: { type: "string" },
          description: "Filter to specific station codes, e.g. [\"KTUO\"]."
        },
        roleCodes: {
          type: "array",
          items: { type: "string" },
          description: "Filter to specific role/designation codes, e.g. [\"TL\", \"DA\"]."
        },
        statuses: {
          type: "array",
          items: { type: "string" },
          description: "Filter by status values, e.g. [\"new\", \"no_response\", \"call_back\"]."
        },
        search: {
          type: "string",
          description: "Full-text search across city, source, ad_name and remarks."
        },
        leadFrom: { type: "string", description: "ISO date YYYY-MM-DD — created on or after." },
        leadTo: { type: "string", description: "ISO date YYYY-MM-DD — created on or before." },
        page: { type: "number", description: "Page number, 1-based. Defaults to 1." },
        limit: { type: "number", description: "Rows per page, max 100. Defaults to 50." }
      },
      required: ["stream"]
    }
  },
  {
    name: "recruit_lead_screening_results",
    description:
      "AI screening scores and summaries for a set of lead IDs (from recruit_leads_query). Returns fit_score, recommendation, strengths, gaps and summary per lead. No PII.",
    menuIds: ["AI Fit Review", "Screening", "All Leads"],
    inputSchema: {
      type: "object",
      properties: {
        leadIds: {
          type: "array",
          items: { type: "string" },
          description: "Lead IDs to fetch screening results for (max 50)."
        }
      },
      required: ["leadIds"]
    }
  }
];

export function isWriteLikeToolName(name: string) {
  return WRITE_NAME_PATTERN.test(name);
}

export function listMcpTools() {
  return MCP_READ_ONLY_TOOLS;
}

export function findMcpTool(name: string) {
  return MCP_READ_ONLY_TOOLS.find((tool) => tool.name === name) ?? null;
}

export function assertReadOnlyToolName(name: string) {
  if (isWriteLikeToolName(name) || !findMcpTool(name)) {
    const error = new Error(`Unknown or unsupported tool: ${name}`) as Error & { code: number };
    error.code = -32601;
    throw error;
  }
}

export type McpMenuCheck = (menuId: RecruitmentMenuId, workspace?: RecruitmentWorkspace) => boolean;

export function mcpToolsGate(canAccess: McpMenuCheck) {
  if (canAccess("Dashboard", "workforce") || canAccess("Dashboard", "hr")) return true;
  return MCP_READ_ONLY_TOOLS.some((tool) =>
    tool.menuIds.some((menuId) =>
      (tool.workspaces ?? ["workforce", "hr"]).some((workspace) => canAccess(menuId, workspace))
    )
  );
}

export function listMcpToolsForAuth(canAccess: McpMenuCheck): McpToolDefinition[] {
  if (!mcpToolsGate(canAccess)) return [];
  return MCP_READ_ONLY_TOOLS.filter((tool) =>
    tool.menuIds.some((menuId) =>
      (tool.workspaces ?? ["workforce", "hr"]).some((workspace) => canAccess(menuId, workspace))
    )
  );
}

export function toolToListEntry(tool: McpToolDefinition) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
  };
}
