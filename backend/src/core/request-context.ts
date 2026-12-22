import { AsyncLocalStorage } from "node:async_hooks";

import type { Lane } from "../itop/lanes.js";

/** Who a request is for, resolved from the session cookie. */
export interface Caller {
  /** iTop User id. */
  userId: number;
  login: string;
  /** The Person behind the account; 0 when none is linked. */
  contactId: number;
  name: string;
  email: string;
  /**
   * `staff` work in the agent screens and call iTop as themselves.
   * `portal` are end users; iTop's REST API refuses them (webservices/rest.php
   * logs in for the back office only), so they use the self-service API.
   */
  kind: "staff" | "portal";
  profiles: string[];
  isAdmin: boolean;
  /** Organisations the account is limited to; empty means all. */
  allowedOrgIds: number[];
  /** The organisation of the linked Person, when there is one. */
  orgId: number;
  /**
   * The user's own iTop credentials, for staff: every iTop call on their
   * behalf is made with them, so iTop applies their profiles and records
   * their name in history. Held in server memory only.
   *
   * After single sign-on there is no password: `external` calls carry the
   * login in ITOP_EXTERNAL_AUTH_HEADER, which iTop's "external" login trusts
   * (a UserExternal account).
   */
  credentials?: ItopCredentials;
  /** How this session signed in, and whether it is still waiting for MFA. */
  signIn?: SignInState;
}

export type ItopCredentials = { user: string; password: string } | { user: string; external: true };

export interface SignInState {
  method: "password" | "sso" | "break-glass";
  /** The second factor given, when one was: our authenticator code, a recovery code, or the IdP's (`amr`). */
  mfa?: "totp" | "recovery" | "idp";
  /**
   * Set while the password (or IdP) is checked but the authenticator code is
   * not: the session reaches only /api/auth/mfa/* until `until`.
   */
  pending?: {
    step: "verify" | "enrol";
    until: number;
    /** Wrong codes so far; the sign-in starts over after a few. */
    attempts: number;
    /** The secret being enrolled, until the first code confirms it. */
    secret?: string;
  };
}

/**
 * The customer a request is for, when the platform serves several
 * (TENANCY=on): every iTop read and write is limited to these organisations
 * (platform/tenancy). Absent means unscoped: tenancy is off, or a platform
 * operator on the platform's own address.
 */
export interface TenantScope {
  id: string;
  name: string;
  orgIds: number[];
  /**
   * The platform's only customer (TenantResolver, for a signed-in user). Its
   * administrators may manage the platform's notification and approval rules,
   * which would otherwise reach other customers' records.
   */
  onlyCustomer?: true;
}

interface RequestContext {
  caller?: Caller;
  /** Set by runAsServiceAccount: iTop calls use the BFF's own account. */
  asService?: boolean;
  tenant?: TenantScope;
  /** Set by runUnscoped: the tenant guard lets these calls through as they are. */
  unscoped?: boolean;
  /** Which pool of engine calls this work uses (itop/lanes.ts); interactive when absent. */
  lane?: Lane;
  /** Set by runAiReadOnly: work done for an AI feature, which may read but never write (AI-04). */
  aiReadOnly?: boolean;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Binds a caller to the rest of the current request. Called from the auth
 * hook; everything the request does after it, however deep, sees the caller.
 */
export function enterRequestContext(caller: Caller | undefined, tenant?: TenantScope): void {
  storage.enterWith({ ...(caller ? { caller } : {}), ...(tenant ? { tenant } : {}) });
}

/**
 * Binds an integration (an API client) to the rest of the current request:
 * it has no iTop account of its own, so every iTop call runs as the service
 * account, held to `tenant` by the tenant guard like any other request.
 */
export function enterServiceContext(caller: Caller, tenant?: TenantScope): void {
  storage.enterWith({ caller, asService: true, ...(tenant ? { tenant } : {}) });
}

/**
 * Runs `fn` with `caller` bound; for code outside a request (tests, jobs).
 * The current tenant stays bound unless one is given: switching the account
 * a call runs as never widens what it may see.
 */
export function runAs<T>(caller: Caller | undefined, fn: () => T, tenant?: TenantScope): T {
  const bound = tenant ?? storage.getStore()?.tenant;
  return storage.run({ ...(caller ? { caller } : {}), ...(bound ? { tenant: bound } : {}) }, fn);
}

export function currentTenant(): TenantScope | undefined {
  const store = storage.getStore();
  return store?.unscoped ? undefined : store?.tenant;
}

/**
 * Runs `fn` with the tenant guard stood down. Only for what has to look
 * across tenants before one is known: finding the account behind a sign-in.
 * Grep for it; every use is a place tenancy is deliberately not applied.
 */
export function runUnscoped<T>(fn: () => T): T {
  return storage.run({ ...storage.getStore(), unscoped: true }, fn);
}

export function currentCaller(): Caller | undefined {
  return storage.getStore()?.caller;
}

/**
 * Runs `fn` with every iTop call in it made as the service account, the
 * caller still bound. For code that is itself the access control and reuses
 * shared services, like the self-service portal's attachments: iTop refuses
 * end users, so their calls cannot run as them.
 */
export function runAsServiceAccount<T>(fn: () => T): T {
  return storage.run({ ...storage.getStore(), asService: true }, fn);
}

export function serviceAccountBound(): boolean {
  return storage.getStore()?.asService === true;
}

/** Puts the rest of the current request in a lane (itop/lanes.ts). Called from an onRequest hook. */
export function enterLane(lane: Lane): void {
  storage.enterWith({ ...storage.getStore(), lane });
}

/** Runs `fn` with its engine calls in `lane`; for jobs outside a request. */
export function runInLane<T>(lane: Lane, fn: () => T): T {
  return storage.run({ ...storage.getStore(), lane }, fn);
}

export function currentLane(): Lane {
  return storage.getStore()?.lane ?? "interactive";
}

/**
 * Runs `fn` as AI work (AI-04): the engine client refuses every write made
 * inside it, whatever service tries. No AI feature may close, update, bulk
 * change or delete a record; a person saves what the AI drafted.
 */
export function runAiReadOnly<T>(fn: () => T): T {
  return storage.run({ ...storage.getStore(), aiReadOnly: true }, fn);
}

export function aiReadOnlyBound(): boolean {
  return storage.getStore()?.aiReadOnly === true;
}
