import type { ImportRequest } from "../../modules/data-import/data-import.types.js";

/**
 * Migration importers (FUN-12): how an export from another service desk
 * tool maps onto the import wizard's classes. Each preset reads the
 * vendor's own column headings (the names its standard CSV export uses,
 * with the variants seen in practice), turns values into ours, and hands
 * the result to the import wizard, which previews and writes it like any
 * other import (modules/data-import).
 *
 * The mapping spec for every vendor, including the objects not loaded
 * here (tickets, history), is docs/migration/FUN-12-migration-mapping.md.
 */
export const VENDORS = {
  servicenow: "ServiceNow",
  manageengine: "ManageEngine ServiceDesk Plus",
  jira: "Jira Service Management",
  freshservice: "Freshservice",
  ivanti: "Ivanti Neurons for ITSM",
} as const;
export type Vendor = keyof typeof VENDORS;

export const OBJECTS = ["people", "organisations", "computers"] as const;
export type MigrationObject = (typeof OBJECTS)[number];

type Row = Record<string, string>;

export interface ColumnRule {
  /** The import wizard's column target: an attribute, or a reference matched on a field (`org_id->name`). */
  target: string;
  /** The vendor headings that carry it, most usual first; matched without case or spacing. */
  from: string[];
  /** Turns the vendor's value (and the whole row, for derived values) into ours. "" leaves it empty. */
  transform?: (value: string, row: Row) => string;
  required?: boolean;
}

export interface Preset {
  vendor: Vendor;
  object: MigrationObject;
  className: string;
  /** What the vendor export is, so an administrator knows which file to take. */
  source: string;
  keys: string[];
  columns: ColumnRule[];
}

const yesNoStatus = (active: string, inactive: string) => (v: string) => {
  const s = v.trim().toLowerCase();
  if (!s) return "";
  if (["true", "1", "yes", "y", "active", "enabled"].includes(s)) return active;
  if (["false", "0", "no", "n", "inactive", "disabled", "deleted", "terminated", "left"].includes(s)) return inactive;
  return "";
};

/** "Ann Lee" -> first "Ann", last "Lee"; "Lee, Ann" -> the same. */
export function splitName(full: string): { first: string; last: string } {
  const t = full.trim().replace(/\s+/g, " ");
  if (!t) return { first: "", last: "" };
  if (t.includes(",")) {
    const [last, first] = t.split(",").map((s) => s.trim());
    return { first: first ?? "", last: last ?? "" };
  }
  const at = t.lastIndexOf(" ");
  return at < 0 ? { first: "", last: t } : { first: t.slice(0, at), last: t.slice(at + 1) };
}

const pick = (row: Row, names: string[]) => {
  for (const n of names) {
    const v = row[norm(n)];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return "";
};

/** Person columns: last name falls back to the full name's last word, first name to the rest. */
function personColumns(h: {
  first: string[];
  last: string[];
  full: string[];
  email: string[];
  phone: string[];
  mobile: string[];
  title: string[];
  org: string[];
  employee: string[];
  active?: string[];
}): ColumnRule[] {
  return [
    {
      target: "name",
      from: [...h.last, ...h.full],
      required: true,
      transform: (_v, row) => pick(row, h.last) || splitName(pick(row, h.full)).last,
    },
    { target: "first_name", from: [...h.first, ...h.full], transform: (_v, row) => pick(row, h.first) || splitName(pick(row, h.full)).first },
    { target: "email", from: h.email, required: true, transform: (v) => v.trim().toLowerCase() },
    { target: "phone", from: h.phone },
    { target: "mobile_phone", from: h.mobile },
    { target: "function", from: h.title },
    { target: "org_id->name", from: h.org, required: true },
    { target: "employee_number", from: h.employee },
    ...(h.active ? [{ target: "status", from: h.active, transform: yesNoStatus("active", "inactive") }] : []),
  ];
}

const orgColumns = (name: string[], code: string[], active?: string[]): ColumnRule[] => [
  { target: "name", from: name, required: true },
  { target: "code", from: code },
  ...(active ? [{ target: "status", from: active, transform: yesNoStatus("active", "inactive") }] : []),
];

const pcStatus = (v: string) => {
  const s = v.trim().toLowerCase();
  if (!s) return "";
  if (/(in use|installed|deployed|operational|production|assigned|active)/.test(s)) return "production";
  if (/(stock|store|available|spare|in transit|on order)/.test(s)) return "stock";
  if (/(retired|disposed|obsolete|scrapped|expired|lost|stolen)/.test(s)) return "obsolete";
  if (/(build|implement|repair|maintenance|staging)/.test(s)) return "implementation";
  return "";
};
const pcType = (v: string) => (/laptop|notebook|portable/i.test(v) ? "laptop" : /desktop|workstation|tower|pc/i.test(v) ? "desktop" : "");

const pcColumns = (h: { name: string[]; serial: string[]; asset: string[]; org: string[]; status: string[]; type: string[]; description: string[] }): ColumnRule[] => [
  { target: "name", from: h.name, required: true },
  { target: "org_id->name", from: h.org, required: true },
  { target: "serialnumber", from: h.serial },
  { target: "asset_number", from: h.asset },
  { target: "status", from: h.status, transform: pcStatus },
  { target: "type", from: h.type, transform: pcType },
  { target: "description", from: h.description },
];

export const PRESETS: Preset[] = [
  /* ServiceNow: list exports (CSV) of sys_user, core_company, cmdb_ci_computer. */
  {
    vendor: "servicenow",
    object: "people",
    className: "Person",
    source: "Users list (sys_user), exported as CSV",
    keys: ["email"],
    columns: personColumns({
      first: ["first_name", "First name"],
      last: ["last_name", "Last name"],
      full: ["name", "Name"],
      email: ["email", "Email"],
      phone: ["phone", "Business phone"],
      mobile: ["mobile_phone", "Mobile phone"],
      title: ["title", "Title"],
      org: ["company", "Company"],
      employee: ["employee_number", "Employee number"],
      active: ["active", "Active"],
    }),
  },
  {
    vendor: "servicenow",
    object: "organisations",
    className: "Organization",
    source: "Companies list (core_company), exported as CSV",
    keys: ["name"],
    columns: orgColumns(["name", "Name"], ["stock_symbol", "Stock symbol", "u_code"]),
  },
  {
    vendor: "servicenow",
    object: "computers",
    className: "PC",
    source: "Computers list (cmdb_ci_computer), exported as CSV",
    keys: ["name", "org_id->name"],
    columns: pcColumns({
      name: ["name", "Name"],
      serial: ["serial_number", "Serial number"],
      asset: ["asset_tag", "Asset tag"],
      org: ["company", "Company"],
      status: ["install_status", "Status", "Install status"],
      type: ["form_factor", "Form factor", "sys_class_name"],
      description: ["short_description", "Description"],
    }),
  },
  /* ManageEngine ServiceDesk Plus: Requesters, Accounts/Sites, Workstations exports. */
  {
    vendor: "manageengine",
    object: "people",
    className: "Person",
    source: "Admin > Users > Requesters, Export (CSV or XLSX)",
    keys: ["email"],
    columns: personColumns({
      first: ["First Name"],
      last: ["Last Name"],
      full: ["Name", "Requester Name", "Display Name"],
      email: ["Email ID", "Email", "Primary Email"],
      phone: ["Phone", "Phone Number"],
      mobile: ["Mobile", "Mobile Number"],
      title: ["Job title", "Job Title"],
      org: ["Account", "Site", "Department Site", "Organization"],
      employee: ["Employee ID", "Employee Id"],
    }),
  },
  {
    vendor: "manageengine",
    object: "organisations",
    className: "Organization",
    source: "Accounts (MSP edition) or Sites, Export",
    keys: ["name"],
    columns: orgColumns(["Account Name", "Site Name", "Name"], ["Account Code", "Code"]),
  },
  {
    vendor: "manageengine",
    object: "computers",
    className: "PC",
    source: "Assets > Workstations, Export",
    keys: ["name", "org_id->name"],
    columns: pcColumns({
      name: ["Workstation Name", "Asset Name", "Name"],
      serial: ["Service Tag", "Serial Number", "Serial No"],
      asset: ["Asset Tag", "Barcode"],
      org: ["Account", "Site", "Organization"],
      status: ["Asset State", "State"],
      type: ["Product Type", "Product", "Type"],
      description: ["Description"],
    }),
  },
  /* Jira Service Management: customers and organisations exports. */
  {
    vendor: "jira",
    object: "people",
    className: "Person",
    source: "Customers list (Customers > Export) or a user export from admin.atlassian.com",
    keys: ["email"],
    columns: personColumns({
      first: [],
      last: [],
      full: ["Display name", "Full name", "Name", "User name"],
      email: ["Email address", "Email"],
      phone: ["Phone"],
      mobile: [],
      title: ["Job title"],
      org: ["Organization", "Organizations", "Organisation"],
      employee: [],
      active: ["User status", "Active"],
    }),
  },
  {
    vendor: "jira",
    object: "organisations",
    className: "Organization",
    source: "Organizations list, Export",
    keys: ["name"],
    columns: orgColumns(["Organization", "Name", "Organization name"], []),
  },
  /* Freshservice: Requesters, Departments, Assets (Computers) exports. */
  {
    vendor: "freshservice",
    object: "people",
    className: "Person",
    source: "Admin > Requesters, Export (CSV)",
    keys: ["email"],
    columns: personColumns({
      first: ["First Name"],
      last: ["Last Name"],
      full: ["Name"],
      email: ["Primary Email", "Email"],
      phone: ["Work Phone", "Phone"],
      mobile: ["Mobile Phone", "Mobile"],
      title: ["Job Title"],
      org: ["Department", "Departments", "Company"],
      employee: ["Employee ID"],
      active: ["Active", "Status"],
    }),
  },
  {
    vendor: "freshservice",
    object: "organisations",
    className: "Organization",
    source: "Admin > Departments (or Companies in MSP mode), Export",
    keys: ["name"],
    columns: orgColumns(["Department Name", "Company Name", "Name"], ["Code"]),
  },
  {
    vendor: "freshservice",
    object: "computers",
    className: "PC",
    source: "Assets > Computer, Export (CSV)",
    keys: ["name", "org_id->name"],
    columns: pcColumns({
      name: ["Display Name", "Name", "Hostname"],
      serial: ["Serial Number"],
      asset: ["Asset Tag"],
      org: ["Department", "Company"],
      status: ["Asset State", "State", "Usage Type"],
      type: ["Asset Type", "Product"],
      description: ["Description"],
    }),
  },
  /* Ivanti Neurons for ITSM (HEAT): Employee and Organizational Unit business objects. */
  {
    vendor: "ivanti",
    object: "people",
    className: "Person",
    source: "Employee business object, exported from a saved search (CSV)",
    keys: ["email"],
    columns: personColumns({
      first: ["FirstName", "First Name"],
      last: ["LastName", "Last Name"],
      full: ["DisplayName", "Display Name"],
      email: ["PrimaryEmail", "Primary Email", "Email"],
      phone: ["Phone1", "Phone", "Business Phone"],
      mobile: ["MobilePhone", "Mobile Phone"],
      title: ["Title", "Job Title"],
      org: ["OrganizationalUnit", "Organizational Unit", "OrgUnitLink"],
      employee: ["EmployeeID", "Employee ID", "LoginID"],
      active: ["Status"],
    }),
  },
  {
    vendor: "ivanti",
    object: "organisations",
    className: "Organization",
    source: "OrganizationalUnit business object, exported (CSV)",
    keys: ["name"],
    columns: orgColumns(["Name", "OrganizationalUnit", "OrgUnitName"], ["Code", "OrgUnitCode"], ["Status"]),
  },
];

/** Headings compared as letters and digits only, lower case: "Email ID" = "email_id" = "EmailId". */
export function norm(heading: string): string {
  return heading.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function findPreset(vendor: string, object: string): Preset | undefined {
  return PRESETS.find((p) => p.vendor === vendor && p.object === object);
}

export interface MappedTable {
  className: string;
  request: ImportRequest;
  /** Which vendor heading fed each target. */
  used: Record<string, string>;
  /** Headings of the file that nothing reads. */
  ignored: string[];
  /** Required targets with no heading in the file: the import would fail every row. */
  missing: string[];
}

/** Turns a vendor export into an import request for the wizard. */
export function mapTable(preset: Preset, table: { headings: string[]; rows: string[][]; fileName?: string }): MappedTable {
  const index = new Map(table.headings.map((h, i) => [norm(h), i]));
  const used: Record<string, string> = {};
  const read = new Set<number>();
  const columns: ColumnRule[] = [];
  const missing: string[] = [];
  for (const rule of preset.columns) {
    const hit = rule.from.find((f) => index.has(norm(f)));
    if (hit === undefined) {
      if (rule.required) missing.push(`${rule.target} (${rule.from.join(" / ") || "no source column"})`);
      continue;
    }
    for (const f of rule.from) if (index.has(norm(f))) read.add(index.get(norm(f))!);
    used[rule.target] = table.headings[index.get(norm(hit))!]!;
    columns.push(rule);
  }
  const rows = table.rows.map((cells) => {
    const row: Row = {};
    table.headings.forEach((h, i) => (row[norm(h)] = cells[i] ?? ""));
    return columns.map((rule) => {
      const raw = pick(row, rule.from);
      return rule.transform ? rule.transform(raw, row) : raw;
    });
  });
  return {
    className: preset.className,
    request: {
      ...(table.fileName ? { fileName: table.fileName } : {}),
      columns: columns.map((c) => c.target),
      rows,
      keys: preset.keys.filter((k) => columns.some((c) => c.target === k)),
      comment: `Migration from ${VENDORS[preset.vendor]}`,
    },
    used,
    ignored: table.headings.filter((_h, i) => !read.has(i)),
    missing,
  };
}
