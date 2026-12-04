/**
 * What the public API exposes: each resource is one record type, read and
 * (where allowed) written through the same objects service the screens use,
 * so every validation, assignment rule and tenant check applies unchanged.
 *
 * The public names here are the contract. The record types behind them are
 * an implementation detail and never appear in a response's paths or docs.
 */

export const SCOPES = {
  "tickets:read": "Read incidents, requests, problems and changes.",
  "tickets:write": "Create and update incidents, requests, problems and changes.",
  "contacts:read": "Read contacts (people).",
  "contacts:write": "Create and update contacts.",
  "organizations:read": "Read organisations.",
  "cis:read": "Read configuration items.",
  "cis:write": "Create and update configuration items.",
  "knowledge:read": "Read knowledge articles.",
  "webhooks:manage": "Manage the tenant's webhook subscriptions and read their delivery log.",
} as const;

export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];

export function isScope(value: string): value is Scope {
  return Object.hasOwn(SCOPES, value);
}

export interface PublicResource {
  /** The path segment: /api/public/v1/<path>. */
  path: string;
  /** Singular, for the docs: "incident". */
  noun: string;
  /** The record type behind it. */
  className: string;
  readScope: Scope;
  /** Absent: read only. */
  writeScope?: Scope;
  /**
   * When creating, the caller names a concrete type from this list
   * (configuration items are polymorphic); otherwise `className` is made.
   */
  createClasses?: string[];
  /** Fields a list returns by default (detail reads return every field). */
  summaryFields: string[];
  /** Exact-match filters a list accepts, as ?<name>=value. */
  filters: string[];
  /** Event prefix for webhooks: "incident" gives incident.created... Absent: no events. */
  event?: string;
}

const TICKET_SUMMARY = ["ref", "title", "status", "priority", "org_id", "org_name", "caller_id", "caller_name", "team_id", "agent_id", "start_date", "last_update"];
const TICKET_FILTERS = ["status", "org_id", "caller_id", "team_id", "agent_id", "priority"];

export const RESOURCES: PublicResource[] = [
  { path: "incidents", noun: "incident", className: "Incident", readScope: "tickets:read", writeScope: "tickets:write", summaryFields: TICKET_SUMMARY, filters: TICKET_FILTERS, event: "incident" },
  { path: "requests", noun: "service request", className: "UserRequest", readScope: "tickets:read", writeScope: "tickets:write", summaryFields: TICKET_SUMMARY, filters: TICKET_FILTERS, event: "request" },
  { path: "problems", noun: "problem", className: "Problem", readScope: "tickets:read", writeScope: "tickets:write", summaryFields: ["ref", "title", "status", "priority", "org_id", "org_name", "team_id", "agent_id", "start_date", "last_update"], filters: ["status", "org_id", "team_id", "agent_id", "priority"], event: "problem" },
  { path: "changes", noun: "change", className: "Change", readScope: "tickets:read", writeScope: "tickets:write", createClasses: ["NormalChange", "RoutineChange", "EmergencyChange"], summaryFields: ["ref", "title", "status", "org_id", "org_name", "team_id", "agent_id", "start_date", "end_date", "last_update"], filters: ["status", "org_id", "team_id", "agent_id"], event: "change" },
  { path: "contacts", noun: "contact", className: "Person", readScope: "contacts:read", writeScope: "contacts:write", summaryFields: ["name", "first_name", "email", "phone", "org_id", "org_name", "status"], filters: ["org_id", "email", "status"], event: "contact" },
  { path: "organizations", noun: "organisation", className: "Organization", readScope: "organizations:read", summaryFields: ["name", "code", "status", "parent_id"], filters: ["status", "code"] },
  { path: "cis", noun: "configuration item", className: "FunctionalCI", readScope: "cis:read", writeScope: "cis:write", createClasses: ["Server", "PC", "NetworkDevice", "VirtualMachine", "ApplicationSolution", "BusinessProcess", "WebApplication", "DBServer", "Printer", "Phone", "MobilePhone", "Tablet"], summaryFields: ["name", "org_id", "organization_name", "business_criticity"], filters: ["org_id", "business_criticity"], event: "ci" },
  { path: "knowledge", noun: "knowledge article", className: "FAQ", readScope: "knowledge:read", summaryFields: ["title", "category_id", "category_name", "summary"], filters: ["category_id"] },
];

/** The resource a record type belongs to, for webhook events (subclasses included). */
export function resourceOfClass(lineage: string[]): PublicResource | undefined {
  return RESOURCES.find((r) => r.event && lineage.includes(r.className));
}

export const EVENT_ACTIONS = ["created", "updated", "status_changed"] as const;

/** Every event a subscription may ask for, plus `ping` (the test delivery). */
export const EVENT_TYPES: string[] = [
  ...RESOURCES.filter((r) => r.event).flatMap((r) =>
    EVENT_ACTIONS.filter((a) => a !== "status_changed" || r.event !== "contact").map((a) => `${r.event}.${a}`),
  ),
  "ping",
];
