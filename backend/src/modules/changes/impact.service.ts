import { currentCaller, currentTenant } from "../../core/request-context.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, parseFoundCount } from "../../itop/normalize.js";
import { itopTimeToIso } from "../../shared/itop-time.js";
import { str } from "../../shared/ticket-mapping.js";
import type { ChangeCalendarService } from "./calendar.service.js";
import { distinct } from "./calendar.js";
import { readChange } from "./change-model.js";
import type {
  ChangeImpact,
  ImpactCi,
  ImpactClash,
  ImpactCustomer,
  ImpactIncident,
  ImpactService,
  NamedRef,
} from "./changes.types.js";
import { APPLICATION_CLASS, BUSINESS_PROCESS_CLASS, impactClashes, reachOf } from "./impact.js";

/** The change's CIs the impact follows at most; a change with more is truncated. */
export const IMPACT_ROOT_CAP = 50;
/** Open incidents listed at most. */
export const IMPACT_INCIDENT_CAP = 100;
/** How long a worked-out impact is reused, per user. */
export const IMPACT_CACHE_MS = 2 * 60 * 1000;
const CACHE_SIZE = 200;
/** ids per IN (...) clause. */
const CHUNK = 200;
/** The widest span the calendar looks at for clashes. */
const MAX_SPAN_MS = 100 * 86_400_000;

const CLOSED_INCIDENT = ["resolved", "closed"];

const chunks = <T>(list: T[]): T[][] =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

const ref = (id: unknown, name: unknown): NamedRef => ({ id: String(id ?? ""), name: str(name) });

/**
 * What a change affects: its CIs, everything they impact in iTop's CMDB
 * (core/get_related, relation "impacts", downwards, from all of them at once),
 * the services those CIs support, the customers whose contracts in force
 * cover those services, the incidents already open on them, and the other
 * changes planned at the same time on any of it.
 *
 * Everything is read as the caller, so a user sees only the records iTop
 * (and, with tenancy, the tenant scope) lets them see. The answer is cached
 * for a couple of minutes per user, change and depth: the CAB queue asks for
 * every change it lists, and iTop's impact lookup is not quick.
 */
export class ChangeImpactService {
  private readonly cache = new Map<string, { at: number; value: ChangeImpact }>();

  constructor(
    private readonly client: ItopClient,
    private readonly calendar: Pick<ChangeCalendarService, "calendar">,
    private readonly timeZone: string,
    private readonly now: () => number = Date.now,
  ) {}

  async impact(id: number, depth: number, refresh = false): Promise<ChangeImpact> {
    const key = [currentTenant()?.id ?? "", currentCaller()?.login ?? "", id, depth].join("|");
    const hit = this.cache.get(key);
    if (!refresh && hit && this.now() - hit.at < IMPACT_CACHE_MS) return hit.value;

    const value = await this.compute(id, depth);
    this.cache.delete(key);
    this.cache.set(key, { at: this.now(), value });
    // Oldest first in a Map: drop from the front.
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return value;
  }

  private iso(value: unknown): string {
    const text = str(value);
    return text ? itopTimeToIso(text, this.timeZone) : "";
  }

  private async compute(id: number, depth: number): Promise<ChangeImpact> {
    // Read first: a change the caller cannot see is a 404 before anything else.
    const change = await readChange(this.client, id, "start_date,end_date");
    const start = this.iso(change.fields["start_date"]);
    const end = this.iso(change.fields["end_date"]);

    const { cis, truncated } = await this.changeCis(id);
    const graph = await this.graph(cis, depth);

    const rootIds = new Set(cis.map((c) => Number(c.id)));
    const affected: ImpactCi[] = graph.nodes
      .filter((n) => !rootIds.has(n.id))
      .map((n) => ({ id: String(n.id), class: n.class, name: n.label }))
      .sort((a, b) => a.class.localeCompare(b.class) || a.name.localeCompare(b.name));

    const everyCi = [...cis, ...affected];
    const ciName = new Map(everyCi.map((c) => [c.id, c.name]));
    const [services, openIncidents] = await Promise.all([
      this.services(everyCi.map((c) => c.id), ciName),
      this.incidents(everyCi.map((c) => c.id), ciName),
    ]);
    const [customers, clashes] = await Promise.all([
      this.customers(services, start),
      this.clashes(id, start, end, affected),
    ]);

    const applications = distinct(
      affected.filter((c) => c.class === APPLICATION_CLASS).map((c) => ({ id: c.id, name: c.name })),
    );
    const businessProcesses = distinct(
      affected.filter((c) => c.class === BUSINESS_PROCESS_CLASS).map((c) => ({ id: c.id, name: c.name })),
    );
    const { reach, reason } = reachOf({
      cis: cis.length,
      affected: affected.length,
      services: services.length,
      applications: applications.length,
      businessProcesses: businessProcesses.length,
      customers: customers.length,
    });

    return {
      changeId: String(change.id),
      ref: change.ref,
      depth,
      cis,
      cisTruncated: truncated,
      affected,
      graph: {
        roots: cis.map((c) => ({ class: c.class, id: Number(c.id) })),
        nodes: graph.nodes.map((n) => ({ ...n, key: `${n.class}::${n.id}` })),
        edges: graph.edges,
      },
      services,
      applications,
      businessProcesses,
      customers,
      openIncidents: openIncidents.items,
      incidentsTruncated: openIncidents.truncated,
      scheduled: Boolean(start),
      clashes,
      reach,
      reachReason: reason,
      computedAt: new Date(this.now()).toISOString(),
    };
  }

  /** The CIs linked to the change, with their real class. */
  private async changeCis(id: number): Promise<{ cis: ImpactCi[]; truncated: boolean }> {
    const result = await this.client.call("core/get", {
      class: "lnkFunctionalCIToTicket",
      key: `SELECT lnkFunctionalCIToTicket WHERE ticket_id = ${id}`,
      output_fields: "functionalci_id,functionalci_name,functionalci_id_finalclass_recall",
    });
    const all = new Map<string, ImpactCi>();
    for (const link of normalizeObjects(result.objects)) {
      const ciId = String(link.fields["functionalci_id"] ?? "");
      if (!/^\d+$/.test(ciId) || ciId === "0") continue;
      all.set(ciId, {
        id: ciId,
        class: str(link.fields["functionalci_id_finalclass_recall"]) || "FunctionalCI",
        name: str(link.fields["functionalci_name"]) || `#${ciId}`,
      });
    }
    const sorted = [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
    return { cis: sorted.slice(0, IMPACT_ROOT_CAP), truncated: sorted.length > IMPACT_ROOT_CAP };
  }

  /** iTop's impact graph from all the change's CIs at once. */
  private async graph(
    cis: ImpactCi[],
    depth: number,
  ): Promise<{ nodes: Array<{ class: string; id: number; label: string }>; edges: Array<{ from: string; to: string }> }> {
    if (cis.length === 0) return { nodes: [], edges: [] };
    const result = await this.client.call("core/get_related", {
      class: "FunctionalCI",
      key: `SELECT FunctionalCI WHERE id IN (${cis.map((c) => c.id).join(",")})`,
      relation: "impacts",
      direction: "down",
      depth,
      redundancy: false,
    });
    const nodes = normalizeObjects(result.objects).map((flat) => {
      const friendly = str(flat.fields["friendlyname"]);
      return { class: flat.class, id: flat.id, label: friendly || `${flat.class}::${flat.id}` };
    });
    // The change's CIs are in the answer; one iTop left out (a CI the caller
    // cannot see as a root, say) is still drawn, under the link's name.
    for (const ci of cis) {
      if (!nodes.some((n) => n.id === Number(ci.id))) nodes.push({ class: ci.class, id: Number(ci.id), label: ci.name });
    }
    const keys = new Set(nodes.map((n) => `${n.class}::${n.id}`));
    const edges: Array<{ from: string; to: string }> = [];
    for (const [from, targets] of Object.entries(result.relations ?? {})) {
      for (const target of targets ?? []) {
        if (target?.key && keys.has(from) && keys.has(target.key)) edges.push({ from, to: target.key });
      }
    }
    return { nodes, edges };
  }

  /** The services the CIs support, each with the CIs it is supported by. */
  private async services(ciIds: string[], ciName: Map<string, string>): Promise<ImpactService[]> {
    const out = new Map<string, ImpactService>();
    for (const ids of chunks(ciIds)) {
      const result = await this.client.call("core/get", {
        class: "lnkFunctionalCIToService",
        key: `SELECT lnkFunctionalCIToService WHERE functionalci_id IN (${ids.join(",")})`,
        output_fields: "functionalci_id,service_id,service_name",
      });
      for (const link of normalizeObjects(result.objects)) {
        const service = ref(link.fields["service_id"], link.fields["service_name"]);
        if (!service.id || service.id === "0") continue;
        const entry = out.get(service.id) ?? { ...service, via: [] };
        const name = ciName.get(String(link.fields["functionalci_id"]));
        if (name && !entry.via.includes(name)) entry.via.push(name);
        out.set(service.id, entry);
      }
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The customers whose contracts cover an affected service and are in force
   * when the change runs (or today, when it is not scheduled): not obsolete,
   * started, and not ended.
   */
  private async customers(services: ImpactService[], start: string): Promise<ImpactCustomer[]> {
    if (services.length === 0) return [];
    const links = new Map<string, NamedRef[]>(); // contract id -> services
    for (const ids of chunks(services.map((s) => s.id))) {
      const result = await this.client.call("core/get", {
        class: "lnkCustomerContractToService",
        key: `SELECT lnkCustomerContractToService WHERE service_id IN (${ids.join(",")})`,
        output_fields: "customercontract_id,service_id,service_name",
      });
      for (const link of normalizeObjects(result.objects)) {
        const contractId = String(link.fields["customercontract_id"] ?? "");
        if (!/^\d+$/.test(contractId) || contractId === "0") continue;
        const list = links.get(contractId) ?? [];
        list.push(ref(link.fields["service_id"], link.fields["service_name"]));
        links.set(contractId, list);
      }
    }
    if (links.size === 0) return [];

    const day = (start || new Date(this.now()).toISOString()).slice(0, 10);
    const customers = new Map<string, ImpactCustomer>();
    for (const ids of chunks([...links.keys()])) {
      const result = await this.client.call("core/get", {
        class: "CustomerContract",
        key: `SELECT CustomerContract WHERE id IN (${ids.join(",")})`,
        output_fields: "name,org_id,organization_name,status,start_date,end_date",
      });
      for (const row of normalizeObjects(result.objects)) {
        const f = row.fields;
        if (str(f["status"]) === "obsolete") continue;
        const from = str(f["start_date"]).slice(0, 10);
        const to = str(f["end_date"]).slice(0, 10);
        if ((from && from > day) || (to && to < day)) continue;
        const org = ref(f["org_id"], f["organization_name"]);
        if (!org.id || org.id === "0") continue;
        const entry = customers.get(org.id) ?? { ...org, contracts: [], services: [] };
        entry.contracts = distinct([...entry.contracts, { id: String(row.id), name: str(f["name"]) || `#${row.id}` }]);
        entry.services = distinct([...entry.services, ...(links.get(String(row.id)) ?? [])]);
        customers.set(org.id, entry);
      }
    }
    return [...customers.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Incidents not yet resolved on any of the CIs. */
  private async incidents(
    ciIds: string[],
    ciName: Map<string, string>,
  ): Promise<{ items: ImpactIncident[]; truncated: boolean }> {
    if (ciIds.length === 0) return { items: [], truncated: false };
    const cisOf = new Map<string, string[]>();
    for (const ids of chunks(ciIds)) {
      const result = await this.client.call("core/get", {
        class: "lnkFunctionalCIToTicket",
        key:
          `SELECT lnkFunctionalCIToTicket AS l JOIN Incident AS i ON l.ticket_id = i.id ` +
          `WHERE l.functionalci_id IN (${ids.join(",")}) AND i.status NOT IN (${CLOSED_INCIDENT.map((s) => `'${s}'`).join(",")})`,
        output_fields: "ticket_id,functionalci_id",
      });
      for (const link of normalizeObjects(result.objects)) {
        const ticket = String(link.fields["ticket_id"] ?? "");
        const name = ciName.get(String(link.fields["functionalci_id"]));
        if (!ticket) continue;
        const list = cisOf.get(ticket) ?? [];
        if (name && !list.includes(name)) list.push(name);
        cisOf.set(ticket, list);
      }
    }
    if (cisOf.size === 0) return { items: [], truncated: false };

    const wanted = [...cisOf.keys()].map(Number).sort((a, b) => b - a);
    const result = await this.client.call("core/get", {
      class: "Incident",
      key: `SELECT Incident WHERE id IN (${wanted.slice(0, IMPACT_INCIDENT_CAP).join(",")})`,
      output_fields: "ref,title,status,priority",
    });
    const items = normalizeObjects(result.objects)
      .map((row) => ({
        id: String(row.id),
        ref: str(row.fields["ref"]),
        title: str(row.fields["title"]),
        status: str(row.fields["status"]),
        priority: str(row.fields["priority"]),
        cis: cisOf.get(String(row.id)) ?? [],
      }))
      .sort((a, b) => a.priority.localeCompare(b.priority) || Number(b.id) - Number(a.id));
    const found = parseFoundCount(result.message) ?? items.length;
    return { items, truncated: wanted.length > IMPACT_INCIDENT_CAP || found > items.length };
  }

  /** Other changes over the same span on the same CIs or services, or on an affected CI. */
  private async clashes(id: number, start: string, end: string, affected: ImpactCi[]): Promise<ImpactClash[]> {
    if (!start) return [];
    const from = Date.parse(start);
    const planned = end ? Date.parse(end) : NaN;
    const to = Number.isFinite(planned) && planned > from ? Math.min(planned, from + MAX_SPAN_MS) : from + 60 * 60 * 1000;
    const calendar = await this.calendar.calendar({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    const self = calendar.items.find((i) => i.id === String(id));
    if (!self) return [];
    return impactClashes(
      self,
      calendar.items,
      affected.map((a) => ({ id: a.id, name: a.name })),
    );
  }
}

