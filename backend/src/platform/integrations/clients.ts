import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { AppError, badRequest, notFound } from "../../core/errors.js";
import type { DocStore } from "../../shared/doc-store.js";
import { normalizeAllowList } from "./network.js";
import { isScope, type Scope } from "./resources.js";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

/**
 * Clients live in one partition of the BFF's document store, not the
 * tenant's: the token endpoint has to find a client before it knows the
 * tenant. Each client names its tenant, and only ever acts inside it.
 */
export const CLIENT_PARTITION = "_platform";
const KIND = "api_client";

/** An integration allowed to call the public API (OAuth 2.0 client credentials). */
export interface ApiClient {
  /** The OAuth client_id. */
  id: string;
  name: string;
  description: string;
  /** The tenant it acts for; "" without tenancy. */
  tenantId: string;
  scopes: Scope[];
  rateLimitPerMinute: number;
  /** IP addresses or CIDR ranges it may call from; empty: anywhere. */
  ipAllowList: string[];
  status: "active" | "disabled";
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  /** When it last obtained a token. */
  lastUsedAt?: string;
  /** The last four characters of the secret, so an administrator can tell secrets apart. */
  secretHint: string;
}

interface StoredClient extends ApiClient {
  /** scrypt$<salt b64url>$<hash b64url> */
  secretHash: string;
  /** Raised on every secret rotation and disable: tokens carry it, so older ones stop working. */
  tokenVersion: number;
}

export interface ClientInput {
  name?: string;
  description?: string;
  scopes?: string[];
  rateLimitPerMinute?: number;
  ipAllowList?: string[];
  status?: "active" | "disabled";
}

/** What the token endpoint and the request guard need of a client. */
export interface ClientGrant {
  client: ApiClient;
  tokenVersion: number;
}

const CACHE_MS = 30_000;

async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

async function secretMatches(secret: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(secret, Buffer.from(salt, "base64url"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function publicView(stored: StoredClient): ApiClient {
  const { secretHash: _hash, tokenVersion: _version, ...client } = stored;
  return client;
}

/**
 * API clients: created by a tenant's administrator, each with its scopes,
 * rate limit and IP allow-list. The secret is shown once and kept only as a
 * scrypt hash.
 */
export class ApiClientService {
  /** Recently read clients, so each API call does not read the store. Up to 30 s stale on other instances. */
  private readonly cache = new Map<string, { at: number; client: StoredClient | undefined }>();

  constructor(
    private readonly store: DocStore,
    private readonly defaultRateLimit: number,
    private readonly now: () => number = Date.now,
  ) {}

  private async load(id: string, fresh = false): Promise<StoredClient | undefined> {
    const hit = this.cache.get(id);
    if (!fresh && hit && this.now() - hit.at < CACHE_MS) return hit.client;
    const doc = await this.store.get<StoredClient>(CLIENT_PARTITION, KIND, id);
    this.cache.set(id, { at: this.now(), client: doc?.body });
    if (this.cache.size > 5_000) this.cache.clear();
    return doc?.body;
  }

  private async save(client: StoredClient, by: string): Promise<void> {
    await this.store.put(CLIENT_PARTITION, KIND, client.id, client, by);
    this.cache.set(client.id, { at: this.now(), client });
  }

  /** Clients of one tenant; every client when `tenantId` is undefined (a platform operator). */
  async list(tenantId: string | undefined): Promise<ApiClient[]> {
    const docs = await this.store.list<StoredClient>(CLIENT_PARTITION, KIND);
    return docs
      .map((d) => d.body)
      .filter((c) => tenantId === undefined || c.tenantId === tenantId)
      .map(publicView)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** One client of the tenant; 404 for any other, so ids of other tenants stay unknown. */
  async get(id: string, tenantId: string | undefined): Promise<ApiClient> {
    return publicView(await this.owned(id, tenantId));
  }

  private async owned(id: string, tenantId: string | undefined): Promise<StoredClient> {
    const client = await this.load(id, true);
    if (!client || (tenantId !== undefined && client.tenantId !== tenantId)) throw notFound(`No API client ${id}.`);
    return client;
  }

  async create(tenantId: string, input: ClientInput, by: string): Promise<{ client: ApiClient; clientSecret: string }> {
    const name = (input.name ?? "").trim();
    if (!name) throw badRequest("An API client needs a name.");
    const secret = `cs_${randomBytes(32).toString("base64url")}`;
    const at = new Date(this.now()).toISOString();
    const client: StoredClient = {
      id: `cli_${randomBytes(12).toString("hex")}`,
      name: name.slice(0, 100),
      description: (input.description ?? "").trim().slice(0, 500),
      tenantId,
      scopes: checkScopes(input.scopes ?? []),
      rateLimitPerMinute: checkRate(input.rateLimitPerMinute ?? this.defaultRateLimit),
      ipAllowList: checkAllowList(input.ipAllowList ?? []),
      status: input.status ?? "active",
      createdAt: at,
      createdBy: by,
      updatedAt: at,
      secretHint: secret.slice(-4),
      secretHash: await hashSecret(secret),
      tokenVersion: 1,
    };
    await this.save(client, by);
    return { client: publicView(client), clientSecret: secret };
  }

  async update(id: string, tenantId: string | undefined, input: ClientInput, by: string): Promise<ApiClient> {
    const client = await this.owned(id, tenantId);
    const next: StoredClient = { ...client, updatedAt: new Date(this.now()).toISOString() };
    if (input.name !== undefined) {
      if (!input.name.trim()) throw badRequest("An API client needs a name.");
      next.name = input.name.trim().slice(0, 100);
    }
    if (input.description !== undefined) next.description = input.description.trim().slice(0, 500);
    if (input.scopes !== undefined) next.scopes = checkScopes(input.scopes);
    if (input.rateLimitPerMinute !== undefined) next.rateLimitPerMinute = checkRate(input.rateLimitPerMinute);
    if (input.ipAllowList !== undefined) next.ipAllowList = checkAllowList(input.ipAllowList);
    if (input.status !== undefined) next.status = input.status;
    // Fewer scopes or a disable take effect at once: tokens already out are void.
    const narrowed = next.scopes.some((s) => !client.scopes.includes(s)) || client.scopes.some((s) => !next.scopes.includes(s));
    if (next.status !== client.status || narrowed) next.tokenVersion = client.tokenVersion + 1;
    await this.save(next, by);
    return publicView(next);
  }

  async rotateSecret(id: string, tenantId: string | undefined, by: string): Promise<{ client: ApiClient; clientSecret: string }> {
    const client = await this.owned(id, tenantId);
    const secret = `cs_${randomBytes(32).toString("base64url")}`;
    const next: StoredClient = {
      ...client,
      secretHash: await hashSecret(secret),
      secretHint: secret.slice(-4),
      tokenVersion: client.tokenVersion + 1,
      updatedAt: new Date(this.now()).toISOString(),
    };
    await this.save(next, by);
    return { client: publicView(next), clientSecret: secret };
  }

  async remove(id: string, tenantId: string | undefined): Promise<void> {
    await this.owned(id, tenantId);
    await this.store.delete(CLIENT_PARTITION, KIND, id);
    this.cache.set(id, { at: this.now(), client: undefined });
  }

  /** Checks a client's credentials at the token endpoint. Undefined when they are wrong or it is disabled. */
  async authenticate(id: string, secret: string): Promise<ClientGrant | undefined> {
    if (!/^cli_[0-9a-f]{24}$/.test(id) || secret.length > 200) return undefined;
    const client = await this.load(id, true);
    if (!client || !(await secretMatches(secret, client.secretHash)) || client.status !== "active") return undefined;
    const used: StoredClient = { ...client, lastUsedAt: new Date(this.now()).toISOString() };
    await this.save(used, "token-endpoint").catch(() => undefined);
    return { client: publicView(used), tokenVersion: used.tokenVersion };
  }

  /** The client behind a token, while it is still valid for it. */
  async forToken(id: string, tokenVersion: number): Promise<ApiClient | undefined> {
    const client = await this.load(id);
    if (!client || client.status !== "active" || client.tokenVersion !== tokenVersion) return undefined;
    return publicView(client);
  }

  /** Every client of a tenant goes: the tenant was removed. */
  async removeTenant(tenantId: string): Promise<number> {
    const mine = await this.list(tenantId);
    for (const client of mine) await this.remove(client.id, tenantId);
    return mine.length;
  }
}

function checkScopes(scopes: string[]): Scope[] {
  const out = new Set<Scope>();
  for (const scope of scopes) {
    if (!isScope(scope)) throw badRequest(`Unknown scope "${scope}".`);
    out.add(scope);
  }
  if (out.size === 0) throw badRequest("Give the client at least one scope.");
  return [...out].sort();
}

function checkRate(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 100_000) {
    throw badRequest("The rate limit is a whole number of requests per minute, from 1 to 100000.");
  }
  return value;
}

function checkAllowList(entries: string[]): string[] {
  if (entries.length > 50) throw badRequest("An IP allow-list holds at most 50 entries.");
  try {
    return normalizeAllowList(entries);
  } catch (error) {
    throw new AppError("bad_request", (error as Error).message);
  }
}
