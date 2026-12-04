import { AppError } from "../core/errors.js";
import { traceClient } from "../core/tracing.js";
import type { Config } from "../config/env.js";
import { ItopCode, itopCodeToErrorCode, looksLikeAmbiguous, looksLikeNotFound } from "./codes.js";
import { CallGate } from "./call-gate.js";
import { cleanMessage } from "./normalize.js";
import { currentCaller, currentLane, serviceAccountBound, type ItopCredentials } from "../core/request-context.js";
import { LANES, type Lane } from "./lanes.js";
import type { ItopResult, ItopVerb } from "./types.js";

/**
 * Verbs with no side effects, so a transport-level failure can be retried
 * safely. Writes are never retried: rest.php has already executed DBInsert by
 * the time a response could be lost, and a retry would duplicate the object.
 */
const IDEMPOTENT_VERBS: ReadonlySet<string> = new Set<ItopVerb>([
  "core/get",
  "core/get_related",
  "core/check_credentials",
  "list_operations",
]);

/**
 * HTTP statuses worth another attempt. A 500 means a PHP fatal and a 4xx means
 * the request or URL is wrong, so neither improves on retry.
 */
const RETRIABLE_STATUSES: ReadonlySet<number> = new Set([408, 429, 502, 503, 504]);

/** Calls in flight and waiting, per lane (GET /health/lanes). */
export type LaneStats = Record<Lane, { active: number; queued: number; max: number; engine: "primary" | "reporting" }>;

/** Scripts that only read: allowed on the reporting engine. */
const READ_ONLY_SCRIPTS: ReadonlySet<string> = new Set(["webservices/export-v2.php", "webservices/export.php"]);

export interface CallOptions {
  /** Overrides the retry budget for this call. */
  retries?: number;
  signal?: AbortSignal;
  /**
   * Use the BFF's own service account even when a signed-in staff user is
   * bound to the request. Only for lookups the user is not expected to be
   * allowed to make themselves: resolving a sign-in, changing one's own
   * password, the self-service portal.
   */
  asService?: boolean;
}

export interface Logger {
  debug(obj: unknown, msg?: string): void;
  /** Optional: pino has it; a plain stand-in may not. */
  info?(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const NOOP_LOGGER: Logger = { debug: () => {}, warn: () => {}, error: () => {} };

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) {
      reject(new AppError("upstream_timeout", "Request aborted."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError("upstream_timeout", "Request aborted."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class ItopClient {
  private readonly cfg: Config["itop"];
  private readonly log: Logger;
  private readonly authRequired: boolean;
  /** One gate per lane (itop/lanes.ts): a full reporting lane never holds an agent's call. */
  private readonly gates: Record<Lane, CallGate>;
  private readonly caps: Record<Lane, number>;

  constructor(config: Config, logger: Logger = NOOP_LOGGER) {
    this.cfg = config.itop;
    this.log = logger;
    this.authRequired = config.auth.required;
    this.caps = {
      interactive: config.itop.maxConcurrency ?? 0,
      reporting: config.itop.reportingMaxConcurrency ?? 0,
      background: config.itop.backgroundMaxConcurrency ?? 0,
    };
    this.gates = {
      interactive: new CallGate(this.caps.interactive),
      reporting: new CallGate(this.caps.reporting),
      background: new CallGate(this.caps.background),
    };
  }

  /** What each lane is doing now. */
  laneStats(): LaneStats {
    const out = {} as LaneStats;
    for (const lane of LANES) {
      out[lane] = {
        active: this.gates[lane].active,
        queued: this.gates[lane].queued,
        max: this.caps[lane],
        engine: lane === "reporting" && this.cfg.reportingBaseUrl ? "reporting" : "primary",
      };
    }
    return out;
  }

  /**
   * Where a call goes: reads in the reporting lane go to the reporting engine
   * (the read replica) when there is one. Writes always go to the primary,
   * whatever the lane: a replica cannot take them.
   */
  private endpointFor(lane: Lane, readOnly: boolean): string {
    if (lane === "reporting" && readOnly && this.cfg.reportingBaseUrl) {
      return `${this.cfg.reportingBaseUrl}/webservices/rest.php`;
    }
    return this.cfg.endpoint;
  }

  /**
   * Issues one REST call and returns the parsed body.
   *
   * Throws AppError for transport failures, malformed responses, and any
   * non-zero iTop result code. Callers that need to inspect a non-zero code
   * themselves (core/delete simulation, for instance) should use callRaw.
   */
  async call<T extends ItopResult = ItopResult>(
    verb: ItopVerb,
    params: Record<string, unknown>,
    options: CallOptions = {},
  ): Promise<T> {
    const result = await this.callRaw<T>(verb, params, options);
    if (result.code !== ItopCode.OK) {
      throw resultToAppError(verb, result);
    }
    return result;
  }

  /** Like call(), but returns non-zero result codes instead of throwing. */
  async callRaw<T extends ItopResult = ItopResult>(
    verb: ItopVerb,
    params: Record<string, unknown>,
    options: CallOptions = {},
  ): Promise<T> {
    // OPS-01: a CLIENT span per engine call when tracing is on (the verb and class only, never the data).
    const cls = typeof params["class"] === "string" ? params["class"] : undefined;
    return traceClient(`engine ${verb}`, { "rpc.system": "engine", "rpc.method": verb, ...(cls ? { "arcus.class": cls } : {}), "arcus.lane": currentLane() }, () =>
      this.callRawUntraced<T>(verb, params, options),
    );
  }

  private async callRawUntraced<T extends ItopResult = ItopResult>(
    verb: ItopVerb,
    params: Record<string, unknown>,
    options: CallOptions,
  ): Promise<T> {
    const payload = { operation: verb, ...params };
    const credentials = this.credentialsFor(options);
    const body = new URLSearchParams({
      version: this.cfg.version,
      ...this.formAuth(credentials),
      json_data: JSON.stringify(payload),
    });
    const authHeaders = this.headerAuth(credentials);
    const lane = currentLane();
    const gate = this.gates[lane];
    const endpoint = this.endpointFor(lane, IDEMPOTENT_VERBS.has(verb));

    const maxAttempts =
      1 + (IDEMPOTENT_VERBS.has(verb) ? (options.retries ?? this.cfg.retries) : 0);

    let lastError: AppError | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await gate.run(() => this.attempt<T>(verb, body, options.signal, authHeaders, endpoint), options.signal);
      } catch (error) {
        // Application-level failures are deterministic; only transport faults
        // are worth another attempt.
        const retriable =
          error instanceof AppError &&
          (error.code === "upstream_unavailable" || error.code === "upstream_timeout");
        if (!retriable || attempt === maxAttempts) throw error;

        lastError = error;
        const backoffMs = Math.min(250 * 2 ** (attempt - 1), 2_000);
        this.log.warn(
          { verb, attempt, maxAttempts, backoffMs, reason: error.message },
          "iTop call failed, retrying",
        );
        await sleep(backoffMs, options.signal);
      }
    }

    /* c8 ignore next -- the loop either returns or throws */
    throw lastError ?? new AppError("internal_error", "Retry loop exited unexpectedly.");
  }

  private async attempt<T extends ItopResult>(
    verb: ItopVerb,
    body: URLSearchParams,
    callerSignal?: AbortSignal,
    authHeaders: Record<string, string> = {},
    endpoint: string = this.cfg.endpoint,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(this.cfg.timeoutMs);
    const signal = callerSignal ? AbortSignal.any([timeout, callerSignal]) : timeout;

    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "application/json",
          ...authHeaders,
        },
        body,
        signal,
        redirect: "follow",
      });
    } catch (error) {
      // AbortSignal.timeout surfaces as TimeoutError; a caller abort as AbortError.
      const name = (error as { name?: string } | null)?.name;
      if (name === "TimeoutError") {
        throw new AppError(
          "upstream_timeout",
          `iTop did not respond within ${this.cfg.timeoutMs}ms (${verb}).`,
          { cause: error },
        );
      }
      if (name === "AbortError") {
        throw new AppError("upstream_timeout", `Request cancelled (${verb}).`, { cause: error });
      }
      throw new AppError(
        "upstream_unavailable",
        `Cannot reach iTop at ${endpoint}: ${(error as Error).message}`,
        { cause: error },
      );
    }

    const text = await response.text();
    this.log.debug(
      { verb, status: response.status, ms: Date.now() - startedAt, bytes: text.length },
      "iTop call complete",
    );

    // rest.php always answers 200 for application errors, so a non-2xx status
    // means the web server itself failed -- a PHP fatal, a 401 from Apache, a
    // misconfigured path, or a gateway in front of iTop.
    if (!response.ok) {
      throw new AppError(
        // Gateway and throttling statuses are transient and worth another
        // attempt; a 500 (PHP fatal) or a 4xx (wrong URL) will just recur.
        RETRIABLE_STATUSES.has(response.status) ? "upstream_unavailable" : "upstream_error",
        `iTop returned HTTP ${response.status} for ${verb}. ` +
          `Check that ${endpoint} is correct and reachable.`,
        { details: truncate(text) },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Typically a PHP warning or an HTML login page printed ahead of the JSON.
      throw new AppError(
        "upstream_error",
        `iTop returned a non-JSON response for ${verb}. This usually means a PHP ` +
          `error or an HTML login page was emitted instead of the REST payload.`,
        { details: truncate(text) },
      );
    }

    if (typeof parsed !== "object" || parsed === null || !("code" in parsed)) {
      throw new AppError("upstream_error", `iTop response for ${verb} has no "code" field.`, {
        details: truncate(text),
      });
    }

    return parsed as T;
  }

  /**
   * POSTs to one of iTop's form-based scripts (webservices/export-v2.php,
   * webservices/import.php) and returns the raw response.
   *
   * These are not REST: they answer HTML or CSV, report failures as HTTP 200
   * text, and render a login form when credentials fail. Callers interpret the
   * body. Credentials go both as form fields (the `form` login mode) and as
   * Basic auth (the `basic` mode), whichever this instance allows. Never
   * retried: an import is a write.
   */
  async postScript(
    script: string,
    params: Record<string, string>,
    options: { timeoutMs?: number; signal?: AbortSignal; asService?: boolean } = {},
  ): Promise<Response> {
    const lane = currentLane();
    const base =
      lane === "reporting" && this.cfg.reportingBaseUrl && READ_ONLY_SCRIPTS.has(script)
        ? this.cfg.reportingBaseUrl
        : this.cfg.baseUrl;
    const url = `${base}/${script}`;
    const credentials = this.credentialsFor(options);
    const body = new URLSearchParams({ ...this.formAuth(credentials), ...params });
    const timeout = AbortSignal.timeout(options.timeoutMs ?? Math.max(this.cfg.timeoutMs, 120_000));
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    const authHeaders =
      "password" in credentials
        ? { Authorization: `Basic ${Buffer.from(`${credentials.user}:${credentials.password}`).toString("base64")}` }
        : this.headerAuth(credentials);

    const send = () =>
      fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          ...authHeaders,
        },
        body,
        signal,
        redirect: "follow",
      });
    let response: Response;
    try {
      // Exports from a dashboard or saved query count against the reporting
      // lane's cap (until the engine starts answering); interactive scripts
      // keep their old, ungated path.
      response = lane === "interactive" ? await send() : await this.gates[lane].run(send, options.signal);
    } catch (error) {
      if (error instanceof AppError) throw error;
      const name = (error as { name?: string } | null)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new AppError("upstream_timeout", `iTop did not finish ${script} in time.`, { cause: error });
      }
      throw new AppError("upstream_unavailable", `Cannot reach iTop at ${url}: ${(error as Error).message}`, {
        cause: error,
      });
    }
    if (!response.ok) {
      throw new AppError("upstream_error", `iTop returned HTTP ${response.status} for ${script}.`, {
        details: truncate(await response.text()),
      });
    }
    this.log.debug({ script, status: response.status }, "iTop script call complete");
    return response;
  }

  /**
   * Whose account a call runs under: the signed-in staff user's when one is
   * bound to the request, so iTop applies their rights and records them in
   * history; the BFF's service account only when the call asks for it.
   *
   * With sign-in required, a call that is not marked asService and has no
   * staff user behind it is refused rather than quietly made as the service
   * account (an Administrator): nobody signed in, or an end user (who has no
   * iTop credentials here), must never end up with its rights because a
   * route was reached that the guard should have stopped.
   */
  private credentialsFor(options: { asService?: boolean }): ItopCredentials {
    const service = { user: this.cfg.user, password: this.cfg.password };
    if (options.asService || serviceAccountBound()) return service;
    const caller = currentCaller();
    // A session still waiting for its authenticator code has no rights yet.
    if (caller?.credentials && !caller.signIn?.pending) return caller.credentials;
    if (!this.authRequired) return service;
    if (!caller) throw new AppError("unauthorized", "Sign in to continue.");
    throw new AppError("forbidden", "This is not available to end-user accounts.");
  }

  /** auth_user/auth_pwd for iTop's "form" login; nothing for an external identity. */
  private formAuth(credentials: ItopCredentials): Record<string, string> {
    return "password" in credentials ? { auth_user: credentials.user, auth_pwd: credentials.password } : {};
  }

  /**
   * The header iTop's "external" login reads (ext_auth_variable), for a user
   * who signed in with single sign-on and so has no password here. Refused
   * when the header is not configured, rather than sent anonymously.
   */
  private headerAuth(credentials: ItopCredentials): Record<string, string> {
    if ("password" in credentials) return {};
    if (!this.cfg.externalAuthHeader) {
      throw new AppError("forbidden", "Single sign-on is not set up for iTop calls (ITOP_EXTERNAL_AUTH_HEADER).");
    }
    return { [this.cfg.externalAuthHeader]: credentials.user };
  }

  /** Cheap connectivity + credentials probe for the health endpoint. */
  async checkCredentials(): Promise<boolean> {
    return this.verifyCredentials(this.cfg.user, this.cfg.password);
  }

  /**
   * Does this login/password open an iTop account? Asked as the service
   * account, because the person signing in may be an end user, whom iTop's
   * REST API refuses to log in directly. Works for local, LDAP and external
   * accounts alike (UserRights::CheckCredentials).
   */
  async verifyCredentials(user: string, password: string): Promise<boolean> {
    const result = await this.call(
      "core/check_credentials",
      { user, password },
      { asService: true },
    );
    return result.authorized === true;
  }

  async listOperations(): Promise<{ verb: string; description: string }[]> {
    const result = await this.call("list_operations", {});
    return (result.operations ?? []).map(({ verb, description }) => ({ verb, description }));
  }
}

/**
 * Maps an iTop result code plus message onto a meaningful HTTP error.
 *
 * Exported for callers of callRaw() that inspect some codes themselves (the
 * core/delete simulation) and still need every other code mapped the same way
 * call() maps it.
 */
export function resultToAppError(verb: ItopVerb, result: ItopResult): AppError {
  const message = cleanMessage(result.message) || `iTop call ${verb} failed.`;

  if (result.code === ItopCode.INTERNAL_ERROR) {
    // iTop collapses "not found" and "ambiguous key" into INTERNAL_ERROR, so
    // the message is the only signal available.
    if (looksLikeNotFound(message)) {
      return new AppError("not_found", message, { itopCode: result.code });
    }
    if (looksLikeAmbiguous(message)) {
      return new AppError("conflict", message, { itopCode: result.code });
    }
    // The request lacked data iTop requires -- the caller's to fix, so a 400,
    // not the 502 a genuine upstream fault gets
    // (restservices.class.inc.php:509-536).
    if (/^(Missing mandatory attribute|Invalid stimulus)/i.test(message)) {
      return new AppError("bad_request", message, { itopCode: result.code });
    }
  }

  if (result.code === ItopCode.UNAUTHORIZED) {
    // iTop returns code 1 for two very different faults, and only its message
    // tells them apart (webservices/rest.php:110-130). Conflating them sends
    // you hunting for a missing profile when the password is simply wrong, so
    // echo iTop's own wording and only add the hint that actually applies.
    //
    // Code 1 is also what an operation returns when the account lacks the
    // right for one action ("…not have enough permissions for deleting…",
    // restservices.class.inc.php:644). Neither hint applies to that.
    const hint = /invalid login/i.test(message)
      ? ` (iTop reports this exact wording when ITOP_USER/ITOP_PASSWORD do not ` +
        `match an account -- it is NOT the "REST Services User" profile check, ` +
        `which returns a different message.)`
      : /web services/i.test(message)
        ? ` (iTop's secure_rest_services defaults to true, so the REST account ` +
          `needs the "REST Services User" profile.)`
        : "";

    return new AppError("forbidden", `${message}${hint}`, { itopCode: result.code });
  }

  return new AppError(itopCodeToErrorCode(result.code), message, { itopCode: result.code });
}

function truncate(text: string, max = 600): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > max ? `${collapsed.slice(0, max)}...` : collapsed;
}
