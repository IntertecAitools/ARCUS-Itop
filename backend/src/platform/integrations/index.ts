import type { FastifyInstance } from "fastify";

import type { IntegrationsConfig } from "../../config/env.js";
import type { ItopClient, Logger } from "../../itop/client.js";
import type { CmdbSchema } from "../../schema/load.js";
import type { Services } from "../../services.js";
import type { DocStore } from "../../shared/doc-store.js";
import type { ApprovalsService } from "../approvals/approvals.service.js";
import { Sealer } from "../auth/seal.js";
import type { SignInAudit } from "../auth/sign-in-audit.js";
import type { ObjectsService } from "../objects/objects.service.js";
import type { PortalService } from "../portal/portal.service.js";
import type { TenantResolver } from "../tenancy/resolve.js";
import type { TenantScopedClient } from "../tenancy/scoped-client.js";
import type { TenantStore } from "../tenancy/tenant.store.js";
import { registerIntegrationAdminRoutes } from "./admin.routes.js";
import { ApiClientService } from "./clients.js";
import { registerDeprecations } from "./deprecation.js";
import { EventSource } from "./events.js";
import { registerPublicApi, registerPublicApiGuard } from "./public-api.js";
import { BotTokenVerifier } from "./teams/bot-auth.js";
import { eventMessage } from "./teams/cards.js";
import { BotConnector } from "./teams/connector.js";
import { registerTeamsRoutes } from "./teams/teams.routes.js";
import { TeamsService } from "./teams/teams.service.js";
import { TokenSigner } from "./tokens.js";
import { WebhookService } from "./webhooks.js";

export { PUBLIC_PREFIX, SPEC_PATH, TOKEN_PATH, V1 } from "./public-api.js";
export { TEAMS_MESSAGES_PATH } from "./teams/teams.routes.js";
export { buildOpenApi } from "./openapi.js";
export { signWebhook, verifyWebhook } from "./webhooks.js";

/** Everything the integration layer holds: API clients, tokens, webhooks, Teams. */
export interface Integrations {
  config: IntegrationsConfig;
  clients: ApiClientService;
  tokens: TokenSigner;
  webhooks: WebhookService;
  events: EventSource;
  teams?: TeamsService;
  /** Set with Teams on. */
  botVerifier?: BotTokenVerifier;
  now: () => number;
  stop(): void;
}

export interface IntegrationDeps {
  config: IntegrationsConfig;
  secret: string | undefined;
  appBaseUrl: string;
  productName: string;
  documents: DocStore;
  schema: CmdbSchema;
  objects: ObjectsService;
  scoped: TenantScopedClient;
  client: ItopClient;
  tenancy: TenantResolver;
  tenantStore: TenantStore;
  approvals: ApprovalsService;
  portal: PortalService;
  audit: SignInAudit;
  logger?: Logger;
  /** Tests: stand-ins for the network and the clock. */
  fetch?: typeof fetch;
  lookup?: (host: string) => Promise<string[]>;
  now?: () => number;
  /** Tests: 0 to flush events by hand. */
  eventDelayMs?: number;
}

export function buildIntegrations(deps: IntegrationDeps): Integrations {
  const now = deps.now ?? Date.now;
  const webhooks = new WebhookService(
    deps.documents,
    new Sealer(deps.secret, "webhooks"),
    async () => (deps.tenancy.enabled ? (await deps.tenantStore.list()).map((t) => t.id) : [""]),
    {
      allowHttp: deps.config.webhooks.allowHttp,
      allowPrivateNetworks: deps.config.webhooks.allowPrivateNetworks,
      teamsCard: (event, data) => eventMessage(event, data, deps.appBaseUrl, deps.productName),
      userAgent: `${deps.productName.replace(/[^\w.-]+/g, "-")}-Webhooks/1`,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      ...(deps.lookup ? { lookup: deps.lookup } : {}),
      now,
      ...(deps.logger ? { logger: deps.logger } : {}),
    },
  );
  const events = new EventSource(deps.schema, deps.objects, deps.tenancy, webhooks, deps.eventDelayMs ?? 1_000, deps.logger);
  deps.scoped.addWriteListener((event) => events.onWrite(event));

  let teams: TeamsService | undefined;
  let botVerifier: BotTokenVerifier | undefined;
  const t = deps.config.teams;
  if (t) {
    const connector = new BotConnector(t.appId, t.appPassword, t.appTenantId, t.serviceUrlHosts, deps.fetch ?? fetch, now);
    teams = new TeamsService(t.appId, deps.documents, connector, {
      client: deps.client,
      approvals: deps.approvals,
      portal: deps.portal,
      tenants: deps.tenantStore,
      tenancyEnabled: deps.tenancy.enabled,
      audit: deps.audit,
      productName: deps.productName,
      ...(deps.logger ? { logger: deps.logger } : {}),
      now,
    });
    botVerifier = new BotTokenVerifier(t.appId, deps.fetch ?? fetch, now);
  }

  return {
    config: deps.config,
    clients: new ApiClientService(deps.documents, deps.config.defaultRateLimitPerMinute, now),
    tokens: new TokenSigner(deps.secret, now),
    webhooks,
    events,
    ...(teams ? { teams } : {}),
    ...(botVerifier ? { botVerifier } : {}),
    now,
    stop() {
      webhooks.stop();
      events.stop();
    },
  };
}

/**
 * The guard of the public API: right after the sign-in guard, before the
 * licence guard (see app.ts).
 */
export function registerIntegrationGuard(app: FastifyInstance, services: Services): void {
  if (services.integrations?.config.publicApi) registerPublicApiGuard(app, services);
}

/** Routes: the public API (PUBLIC_API=on), administration, Teams (TEAMS=on). */
export function registerIntegrations(app: FastifyInstance, services: Services): void {
  const integrations = services.integrations;
  if (!integrations) return;
  registerIntegrationAdminRoutes(app, services);
  if (integrations.config.publicApi) {
    registerDeprecations(app);
    registerPublicApi(app, services);
  }
  if (integrations.teams && integrations.botVerifier) registerTeamsRoutes(app, integrations.teams, integrations.botVerifier);
  integrations.webhooks.start(integrations.config.webhooks.pollIntervalMs);
  app.addHook("onClose", async () => {
    integrations.stop();
    await integrations.webhooks.idle();
  });
}
