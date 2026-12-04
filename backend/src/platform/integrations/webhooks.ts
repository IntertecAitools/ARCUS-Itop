import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

import { AppError, badRequest, notFound } from "../../core/errors.js";
import type { Logger } from "../../itop/client.js";
import type { Sealer } from "../auth/seal.js";
import type { DocStore } from "../../shared/doc-store.js";
import { isPrivateAddress } from "./network.js";
import { EVENT_TYPES } from "./resources.js";

/**
 * Outbound webhooks: per-tenant subscriptions, signed deliveries, retries
 * with backoff and a delivery log.
 *
 * Signing follows the Standard Webhooks specification
 * (https://www.standardwebhooks.com): headers `webhook-id`,
 * `webhook-timestamp` and `webhook-signature: v1,<base64 HMAC-SHA256 of
 * "<id>.<timestamp>.<body>">`, keyed with the subscription's `whsec_`
 * secret. Delivery is at least once: receivers dedupe on `webhook-id`.
 *
 * Everything lives in the tenant's partition of the document store:
 *   webhook           subscriptions, by id
 *   webhook_delivery  the log, by "<subscription>/<created>/<sequence>/<delivery>"
 *   webhook_queue     deliveries still to be (re)tried, by the same key
 */

const SUB = "webhook";
const LOG = "webhook_delivery";
const QUEUE = "webhook_queue";

/** Seconds after the first attempt each retry waits (about 30 hours in all), ±10%. */
export const RETRY_DELAYS_S = [30, 120, 600, 3_600, 6 * 3_600, 24 * 3_600];
export const MAX_ATTEMPTS = RETRY_DELAYS_S.length + 1;
const TIMEOUT_MS = 10_000;
/** Kept per subscription; older finished deliveries are dropped. */
const LOG_KEEP = 500;
const LOG_DAYS = 30;

export type WebhookFormat = "standard" | "teams";

export interface WebhookSubscription {
  id: string;
  tenantId: string;
  url: string;
  description: string;
  /** Event types, or ["*"] for every one. */
  events: string[];
  /** `standard`: signed JSON. `teams`: an Adaptive Card for a Teams channel's Workflows webhook. */
  format: WebhookFormat;
  status: "active" | "disabled";
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  secretHint: string;
}

interface StoredSubscription extends WebhookSubscription {
  /** The whsec_ secret, sealed (it is needed in clear to sign). */
  sealedSecret: string;
}

export interface DeliveryAttempt {
  at: string;
  statusCode?: number;
  error?: string;
  durationMs: number;
}

export interface WebhookDelivery {
  id: string;
  subscriptionId: string;
  event: string;
  createdAt: string;
  status: "pending" | "succeeded" | "failed";
  attempts: DeliveryAttempt[];
  nextAttemptAt?: string;
  /** The exact body sent (and signed). */
  body: string;
}

export interface SubscriptionInput {
  url?: string;
  description?: string;
  events?: string[];
  format?: WebhookFormat;
  status?: "active" | "disabled";
}

export interface WebhookOptions {
  allowHttp: boolean;
  allowPrivateNetworks: boolean;
  /** Turns an event into a Teams message body (format "teams"). */
  teamsCard?: (event: string, data: Record<string, unknown>) => unknown;
  /** The User-Agent of deliveries. */
  userAgent: string;
  fetch?: typeof fetch;
  lookup?: (host: string) => Promise<string[]>;
  now?: () => number;
  logger?: Logger;
}

/** The signature header value for one delivery, per Standard Webhooks. */
export function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

/**
 * What a receiver does: checks one of the signatures and that the
 * timestamp is recent. Exported for the docs' example and the tests.
 */
export function verifyWebhook(
  secret: string,
  headers: { id: string; timestamp: string; signature: string },
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const ts = Number(headers.timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) return false;
  const expected = Buffer.from(signWebhook(secret, headers.id, ts, body));
  return headers.signature.split(" ").some((candidate) => {
    const given = Buffer.from(candidate);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

function defaultLookup(host: string): Promise<string[]> {
  return dnsLookup(host, { all: true }).then((rows) => rows.map((r) => r.address));
}

function publicSub(stored: StoredSubscription): WebhookSubscription {
  const { sealedSecret: _secret, ...sub } = stored;
  return sub;
}

export class WebhookService {
  private readonly fetchImpl: typeof fetch;
  private readonly lookup: (host: string) => Promise<string[]>;
  private readonly now: () => number;
  private readonly inFlight = new Set<string>();
  private timer?: NodeJS.Timeout;
  private lastPrune = 0;
  private seq = 0;

  constructor(
    private readonly store: DocStore,
    private readonly sealer: Sealer,
    /** Every tenant partition with possible deliveries ("" without tenancy). */
    private readonly partitions: () => Promise<string[]>,
    private readonly options: WebhookOptions,
  ) {
    this.fetchImpl = options.fetch ?? fetch;
    this.lookup = options.lookup ?? defaultLookup;
    this.now = options.now ?? Date.now;
  }

  // ── Subscriptions ────────────────────────────────────────────────────────

  async list(tenantId: string): Promise<WebhookSubscription[]> {
    return (await this.store.list<StoredSubscription>(tenantId, SUB)).map((d) => publicSub(d.body));
  }

  private async owned(tenantId: string, id: string): Promise<StoredSubscription> {
    const doc = await this.store.get<StoredSubscription>(tenantId, SUB, id);
    if (!doc) throw notFound(`No webhook ${id}.`);
    return doc.body;
  }

  async get(tenantId: string, id: string): Promise<WebhookSubscription> {
    return publicSub(await this.owned(tenantId, id));
  }

  async create(tenantId: string, input: SubscriptionInput, by: string): Promise<{ webhook: WebhookSubscription; secret: string }> {
    const existing = await this.store.list<StoredSubscription>(tenantId, SUB);
    if (existing.length >= 50) throw badRequest("A tenant has at most 50 webhooks.");
    const id = `wh_${randomBytes(12).toString("hex")}`;
    const secret = `whsec_${randomBytes(24).toString("base64")}`;
    const at = new Date(this.now()).toISOString();
    const sub: StoredSubscription = {
      id,
      tenantId,
      url: this.checkUrl(input.url ?? ""),
      description: (input.description ?? "").trim().slice(0, 500),
      events: checkEvents(input.events ?? ["*"]),
      format: input.format ?? "standard",
      status: input.status ?? "active",
      createdAt: at,
      createdBy: by,
      updatedAt: at,
      secretHint: secret.slice(-4),
      sealedSecret: this.sealer.seal(secret, `webhook:${id}`).toString("base64"),
    };
    await this.store.put(tenantId, SUB, id, sub, by);
    return { webhook: publicSub(sub), secret };
  }

  async update(tenantId: string, id: string, input: SubscriptionInput, by: string): Promise<WebhookSubscription> {
    const sub = await this.owned(tenantId, id);
    const next: StoredSubscription = { ...sub, updatedAt: new Date(this.now()).toISOString() };
    if (input.url !== undefined) next.url = this.checkUrl(input.url);
    if (input.description !== undefined) next.description = input.description.trim().slice(0, 500);
    if (input.events !== undefined) next.events = checkEvents(input.events);
    if (input.format !== undefined) next.format = input.format;
    if (input.status !== undefined) next.status = input.status;
    await this.store.put(tenantId, SUB, id, next, by);
    return publicSub(next);
  }

  async rotateSecret(tenantId: string, id: string, by: string): Promise<{ webhook: WebhookSubscription; secret: string }> {
    const sub = await this.owned(tenantId, id);
    const secret = `whsec_${randomBytes(24).toString("base64")}`;
    const next: StoredSubscription = {
      ...sub,
      secretHint: secret.slice(-4),
      sealedSecret: this.sealer.seal(secret, `webhook:${id}`).toString("base64"),
      updatedAt: new Date(this.now()).toISOString(),
    };
    await this.store.put(tenantId, SUB, id, next, by);
    return { webhook: publicSub(next), secret };
  }

  async remove(tenantId: string, id: string): Promise<void> {
    await this.owned(tenantId, id);
    await this.store.delete(tenantId, SUB, id);
    for (const q of await this.store.list(tenantId, QUEUE, `${id}/`)) await this.store.delete(tenantId, QUEUE, q.key);
    for (const d of await this.store.list(tenantId, LOG, `${id}/`)) await this.store.delete(tenantId, LOG, d.key);
  }

  /** The delivery log of one webhook, newest first. */
  async deliveries(tenantId: string, id: string, limit = 50): Promise<WebhookDelivery[]> {
    await this.owned(tenantId, id);
    const docs = await this.store.list<WebhookDelivery>(tenantId, LOG, `${id}/`);
    return docs.map((d) => d.body).reverse().slice(0, Math.min(Math.max(1, limit), 200));
  }

  /** Sends one delivery again, as a new attempt series (same id, so receivers can dedupe). */
  async redeliver(tenantId: string, id: string, deliveryId: string): Promise<WebhookDelivery> {
    await this.owned(tenantId, id);
    const doc = (await this.store.list<WebhookDelivery>(tenantId, LOG, `${id}/`)).find((d) => d.body.id === deliveryId);
    if (!doc) throw notFound(`No delivery ${deliveryId}.`);
    const again: WebhookDelivery = { ...doc.body, status: "pending", nextAttemptAt: new Date(this.now()).toISOString() };
    await this.store.put(tenantId, LOG, doc.key, again, "redeliver");
    await this.store.put(tenantId, QUEUE, doc.key, { nextAt: this.now() }, "redeliver");
    return this.attempt(tenantId, doc.key);
  }

  /** A `ping` to one webhook, sent at once; answers with its delivery. */
  async ping(tenantId: string, id: string): Promise<WebhookDelivery> {
    const sub = await this.owned(tenantId, id);
    const key = await this.enqueue(sub, "ping", { message: "This is a test delivery." });
    return this.attempt(tenantId, key);
  }

  private checkUrl(raw: string): string {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw badRequest("The webhook address must be a full URL, e.g. https://example.com/hooks.");
    }
    if (url.protocol !== "https:" && !(url.protocol === "http:" && this.options.allowHttp)) {
      throw badRequest("The webhook address must use https.");
    }
    if (url.username || url.password) throw badRequest("Leave credentials out of the webhook address.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!this.options.allowPrivateNetworks && (host === "localhost" || (isIP(host) !== 0 && isPrivateAddress(host)))) {
      throw badRequest("The webhook address must be reachable on the internet, not a private or local address.");
    }
    if (url.href.length > 2_000) throw badRequest("The webhook address is too long.");
    return url.href;
  }

  // ── Events and deliveries ────────────────────────────────────────────────

  /** Queues `event` for every active webhook of the tenant that asked for it, and starts sending. */
  async emit(tenantId: string, event: string, data: Record<string, unknown>): Promise<number> {
    const subs = (await this.store.list<StoredSubscription>(tenantId, SUB))
      .map((d) => d.body)
      .filter((s) => s.status === "active" && (s.events.includes("*") || s.events.includes(event)));
    const keys: string[] = [];
    for (const sub of subs) keys.push(await this.enqueue(sub, event, data));
    for (const key of keys) {
      const run = this.attempt(tenantId, key)
        .catch((error: unknown) => this.options.logger?.error({ err: error, tenantId, key }, "Webhook delivery failed to run"))
        .finally(() => this.running.delete(run));
      this.running.add(run);
    }
    return keys.length;
  }

  private readonly running = new Set<Promise<unknown>>();

  /** Resolves once the first attempts of everything emitted so far are done (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all([...this.running]);
  }

  private async enqueue(sub: StoredSubscription, event: string, data: Record<string, unknown>): Promise<string> {
    const id = `msg_${randomBytes(12).toString("hex")}`;
    const createdAt = new Date(this.now()).toISOString();
    const body =
      sub.format === "teams" && this.options.teamsCard
        ? JSON.stringify(this.options.teamsCard(event, data))
        : JSON.stringify({ type: event, timestamp: createdAt, data });
    // The sequence keeps deliveries made in the same millisecond in order.
    const key = `${sub.id}/${createdAt}/${String(this.seq++ % 1e9).padStart(9, "0")}/${id}`;
    const delivery: WebhookDelivery = {
      id,
      subscriptionId: sub.id,
      event,
      createdAt,
      status: "pending",
      attempts: [],
      nextAttemptAt: createdAt,
      body,
    };
    await this.store.put(sub.tenantId, LOG, key, delivery, "webhooks");
    await this.store.put(sub.tenantId, QUEUE, key, { nextAt: this.now() }, "webhooks");
    return key;
  }

  /** Sends one queued delivery once, and records the outcome and the next try. */
  private async attempt(tenantId: string, key: string): Promise<WebhookDelivery> {
    const doc = await this.store.get<WebhookDelivery>(tenantId, LOG, key);
    if (!doc) {
      await this.store.delete(tenantId, QUEUE, key);
      throw notFound("That delivery is no longer in the log.");
    }
    if (this.inFlight.has(key)) return doc.body;
    this.inFlight.add(key);
    try {
      const delivery = doc.body;
      const subDoc = await this.store.get<StoredSubscription>(tenantId, SUB, delivery.subscriptionId);
      const sub = subDoc?.body;
      const started = this.now();
      let outcome: DeliveryAttempt;
      if (!sub || sub.status !== "active") {
        outcome = { at: new Date(started).toISOString(), error: "The webhook is disabled or removed.", durationMs: 0 };
        delivery.attempts.push(outcome);
        delivery.status = "failed";
        delete delivery.nextAttemptAt;
      } else {
        outcome = await this.send(sub, delivery);
        delivery.attempts.push(outcome);
        const ok = outcome.statusCode !== undefined && outcome.statusCode >= 200 && outcome.statusCode < 300;
        if (ok) {
          delivery.status = "succeeded";
          delete delivery.nextAttemptAt;
        } else if (delivery.attempts.length >= MAX_ATTEMPTS) {
          delivery.status = "failed";
          delete delivery.nextAttemptAt;
        } else {
          const base = RETRY_DELAYS_S[delivery.attempts.length - 1]! * 1000;
          const jitter = base * 0.1 * (Math.random() * 2 - 1);
          delivery.status = "pending";
          delivery.nextAttemptAt = new Date(this.now() + base + jitter).toISOString();
        }
      }
      await this.store.put(tenantId, LOG, key, delivery, "webhooks");
      if (delivery.status === "pending") {
        await this.store.put(tenantId, QUEUE, key, { nextAt: Date.parse(delivery.nextAttemptAt!) }, "webhooks");
      } else {
        await this.store.delete(tenantId, QUEUE, key);
      }
      return delivery;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async send(sub: StoredSubscription, delivery: WebhookDelivery): Promise<DeliveryAttempt> {
    const startedAt = this.now();
    const at = new Date(startedAt).toISOString();
    const done = (rest: Omit<DeliveryAttempt, "at" | "durationMs">): DeliveryAttempt => ({
      at,
      durationMs: Math.max(0, this.now() - startedAt),
      ...rest,
    });
    try {
      await this.assertPublic(sub.url);
    } catch (error) {
      return done({ error: (error as Error).message });
    }
    const secret = this.sealer.open(Buffer.from(sub.sealedSecret, "base64"), `webhook:${sub.id}`);
    if (secret === undefined) return done({ error: "The webhook's secret cannot be read; rotate it." });
    const timestamp = Math.floor(this.now() / 1000);
    try {
      const response = await this.fetchImpl(sub.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          "user-agent": this.options.userAgent,
          "webhook-id": delivery.id,
          "webhook-timestamp": String(timestamp),
          "webhook-signature": signWebhook(secret, delivery.id, timestamp, delivery.body),
        },
        body: delivery.body,
      });
      // The body is not kept: it is the receiver's, and may hold anything.
      await response.body?.cancel().catch(() => undefined);
      return done({ statusCode: response.status });
    } catch (error) {
      const name = (error as Error).name;
      return done({ error: name === "TimeoutError" ? `No answer within ${TIMEOUT_MS / 1000} s.` : "Could not connect." });
    }
  }

  /**
   * Refuses an address that resolves to a private, loopback or link-local
   * address (cloud metadata), unless WEBHOOKS_ALLOW_PRIVATE=on.
   */
  private async assertPublic(raw: string): Promise<void> {
    if (this.options.allowPrivateNetworks) return;
    const host = new URL(raw).hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) !== 0 ? [host] : await this.lookup(host).catch(() => [] as string[]);
    if (addresses.length === 0) throw new AppError("bad_request", "The webhook's host name does not resolve.");
    if (addresses.some(isPrivateAddress)) throw new AppError("bad_request", "The webhook's host resolves to a private address.");
  }

  // ── The retry loop ───────────────────────────────────────────────────────

  /** Sends every delivery whose next try is due. Returns how many were tried. */
  async runDue(): Promise<number> {
    let tried = 0;
    for (const tenantId of await this.partitions()) {
      const queue = await this.store.list<{ nextAt: number }>(tenantId, QUEUE);
      for (const item of queue) {
        if (item.body.nextAt > this.now()) continue;
        tried++;
        await this.attempt(tenantId, item.key).catch((error: unknown) =>
          this.options.logger?.error({ err: error, tenantId, key: item.key }, "Webhook retry failed to run"),
        );
      }
    }
    if (this.now() - this.lastPrune > 3_600_000) {
      this.lastPrune = this.now();
      await this.prune().catch((error: unknown) => this.options.logger?.error({ err: error }, "Webhook log pruning failed"));
    }
    return tried;
  }

  /** Drops finished deliveries past LOG_DAYS, and past LOG_KEEP per webhook. */
  async prune(): Promise<void> {
    const cutoff = new Date(this.now() - LOG_DAYS * 86_400_000).toISOString();
    for (const tenantId of await this.partitions()) {
      for (const sub of await this.store.list<StoredSubscription>(tenantId, SUB)) {
        const log = await this.store.list<WebhookDelivery>(tenantId, LOG, `${sub.key}/`);
        const excess = log.length - LOG_KEEP;
        for (const [index, doc] of log.entries()) {
          if (doc.body.status === "pending") continue;
          if (index < excess || doc.body.createdAt < cutoff) await this.store.delete(tenantId, LOG, doc.key);
        }
      }
    }
  }

  start(intervalMs: number): void {
    if (intervalMs <= 0 || this.timer) return;
    this.timer = setInterval(() => {
      void this.runDue().catch((error: unknown) => this.options.logger?.error({ err: error }, "Webhook retry loop failed"));
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

function checkEvents(events: string[]): string[] {
  if (events.length === 0) throw badRequest("Subscribe to at least one event, or to \"*\" for all.");
  const out = new Set<string>();
  for (const event of events) {
    if (event !== "*" && !EVENT_TYPES.includes(event)) throw badRequest(`Unknown event "${event}".`);
    out.add(event);
  }
  return out.has("*") ? ["*"] : [...out].sort();
}
