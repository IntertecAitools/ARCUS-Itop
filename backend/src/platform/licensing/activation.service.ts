import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { readActivationRequest, type ActivationRequest } from "./activation.js";
import { EDITIONS, DEPLOYMENTS } from "./editions.js";
import { activationIssueRequest, isCurrent, issueAndRegister } from "./issuer/desk.js";
import { DEFAULT_INSTANCES, IssueError, type IssueRequest } from "./issuer/issue.js";
import type { RegisterEntry, RegisterStore } from "./issuer/register.store.js";
import { LICENCE_TYPES, parseBinding, type Signer } from "./sdk/index.js";

/**
 * The online activation service (LIC-06, Build Guide section 10): Intertec's
 * side of `LICENCE_ACTIVATION_URL`. An installation posts the activation
 * request it signed with its own key; the service finds the order it names,
 * and answers with a licence bound to that installation (and its cluster).
 *
 * Instance counts (LIC-08) are enforced here: an order allows a number of
 * installations (`installations`, default the licence's production +
 * non-production + standby instances). The same installation asking again
 * gets its licence again (or a re-issue when it moved cluster); one more
 * installation than the order allows is refused.
 *
 * Off unless LICENCE_ACTIVATION_SERVICE=on on the platform server that holds
 * the register and a signer. Orders waiting for activation are a JSON file
 * (LICENCE_ACTIVATION_ORDERS) the licence desk keeps; it is read on every
 * request, so a new order needs no restart.
 */

export const ACTIVATE_PATH = "/api/licence/activate";

export const ActivationOrderSchema = z.object({
  orderRef: z.string().trim().min(1).max(64),
  customer: z.string().trim().min(1).max(200),
  type: z.enum(LICENCE_TYPES),
  termYears: z.number().int().min(1).max(10).optional(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  order: z.object({
    edition: z.enum(EDITIONS),
    deployment: z.enum(DEPLOYMENTS).default("deployed"),
    agents: z.number().int().min(1),
    concurrentSeats: z.number().int().min(0).optional(),
    ciPacks: z.number().int().min(0).optional(),
    aiPacks: z.number().int().min(0).optional(),
    storagePacks: z.number().int().min(0).optional(),
    nodes: z.number().int().min(0).optional(),
  }),
  instances: z.object({ production: z.number().int().min(0), nonprod: z.number().int().min(0), standby: z.number().int().min(0) }).optional(),
  /** How many installations may activate against this order. Default: the sum of the instances. */
  installations: z.number().int().min(1).max(100).optional(),
  /** Closed orders activate nothing more; licences already issued keep working. */
  closed: z.boolean().optional(),
});
export type ActivationOrder = z.infer<typeof ActivationOrderSchema>;

export interface ActivationOrders {
  find(orderRef: string): Promise<ActivationOrder | undefined>;
}

export class MemoryActivationOrders implements ActivationOrders {
  constructor(private readonly orders: ActivationOrder[]) {}
  async find(orderRef: string) {
    return this.orders.find((o) => o.orderRef.toLowerCase() === orderRef.trim().toLowerCase());
  }
}

/** `{ "orders": [ ... ] }`, read on every request; a malformed file activates nothing. */
export class FileActivationOrders implements ActivationOrders {
  constructor(private readonly path: string) {}
  async find(orderRef: string) {
    const raw = JSON.parse(readFileSync(this.path, "utf8")) as { orders?: unknown };
    const orders = z.array(ActivationOrderSchema).parse(raw.orders ?? []);
    return new MemoryActivationOrders(orders).find(orderRef);
  }
}

export type ActivationOutcome =
  | { ok: true; status: 200 | 201; licenceId: string; text: string; reused: boolean; replaces?: string }
  | { ok: false; status: 400 | 404 | 409; message: string };

export interface ActivationServiceDeps {
  register: RegisterStore;
  signer: Signer;
  orders: ActivationOrders;
  now?: () => Date;
}

/** How many installations an order allows. */
export function installationsAllowed(order: ActivationOrder): number {
  if (order.installations !== undefined) return order.installations;
  const i = order.instances ?? DEFAULT_INSTANCES;
  return Math.max(1, i.production + i.nonprod + i.standby);
}

const installationOf = (e: RegisterEntry) => {
  const b = parseBinding(e.binding);
  return b?.kind === "install" ? b.installation : undefined;
};

/** One activation, start to end. Exported for tests and the CLI. */
export async function activate(input: unknown, deps: ActivationServiceDeps): Promise<ActivationOutcome> {
  const read = readActivationRequest(input);
  if (!read.ok) return { ok: false, status: 400, message: read.message };
  const request: ActivationRequest = read.request;
  if (!request.order_ref.trim()) return { ok: false, status: 400, message: "The activation request names no order. Enter the order reference and try again." };

  let order: ActivationOrder | undefined;
  try {
    order = await deps.orders.find(request.order_ref);
  } catch {
    return { ok: false, status: 404, message: "Activation is not available at the moment. Download the request and send it instead." };
  }
  if (!order) return { ok: false, status: 404, message: `Order ${request.order_ref} is not waiting for activation. Check the order reference.` };

  const installation = request.installation_id.toLowerCase();
  const current = (await deps.register.list()).filter((e) => isCurrent(e) && e.orderRef.toLowerCase() === order.orderRef.toLowerCase() && installationOf(e));
  const mine = current.find((e) => installationOf(e) === installation);
  const issueReq: IssueRequest = activationIssueRequest(request, {
    customer: order.customer,
    orderRef: order.orderRef,
    type: order.type,
    ...(order.termYears !== undefined ? { termYears: order.termYears } : {}),
    ...(order.validFrom ? { validFrom: order.validFrom } : {}),
    order: { ...order.order, deployment: "deployed" },
    ...(order.instances ? { instances: order.instances } : {}),
  });

  if (mine) {
    // The same installation again: the same licence, unless it moved cluster.
    if (mine.binding === issueReq.binding) return { ok: true, status: 200, licenceId: mine.licenceId, text: mine.text, reused: true };
    if (mine.expiresAt) issueReq.expiresAt = mine.expiresAt;
  } else {
    if (order.closed) return { ok: false, status: 409, message: `Order ${order.orderRef} is closed: no new installation can activate against it.` };
    const allowed = installationsAllowed(order);
    const used = new Set(current.map(installationOf)).size;
    if (used >= allowed) {
      return {
        ok: false,
        status: 409,
        message: `Order ${order.orderRef} allows ${allowed} installation${allowed === 1 ? "" : "s"} and ${used} ${used === 1 ? "is" : "are"} already activated. Retire one (the licence desk revokes its licence) or extend the order.`,
      };
    }
  }

  try {
    const issued = await issueAndRegister(deps.register, deps.signer, issueReq, {
      by: "activation-service",
      reason: mine ? "online activation: installation moved cluster" : "online activation",
      replaces: mine?.licenceId ?? null,
      reportPublicKey: request.report_public_key,
      ...(deps.now ? { now: deps.now() } : {}),
    });
    return { ok: true, status: 201, licenceId: issued.entry.licenceId, text: issued.text, reused: false, ...(mine ? { replaces: mine.licenceId } : {}) };
  } catch (err) {
    if (err instanceof IssueError) return { ok: false, status: 400, message: err.message };
    throw err;
  }
}

/**
 * `POST /api/licence/activate`, answered without a session (the request is
 * signed by the installation's key, and the licence is bound to it, so a
 * caller can only obtain a licence for an installation it controls and an
 * order it knows). The answer is what the installation's client reads:
 * `{ licence }` on success, `{ message }` otherwise.
 */
export function registerActivationService(app: FastifyInstance, deps: ActivationServiceDeps & { log?: (msg: string, data: object) => void }): void {
  app.post(ACTIVATE_PATH, { bodyLimit: 64 * 1024 }, async (request, reply) => {
    const outcome = await activate(request.body, deps);
    if (!outcome.ok) {
      deps.log?.("licence activation refused", { status: outcome.status, message: outcome.message });
      return reply.code(outcome.status).send({ message: outcome.message });
    }
    deps.log?.("licence activation", { licenceId: outcome.licenceId, reused: outcome.reused, replaces: outcome.replaces ?? null });
    return reply.code(outcome.status).send({ licence: outcome.text, licenceId: outcome.licenceId, reused: outcome.reused });
  });
}
