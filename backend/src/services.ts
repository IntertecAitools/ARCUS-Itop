import type { Config } from "./config/env.js";
import { ItopClient, type Logger } from "./itop/client.js";
import { CmdbSchema } from "./schema/load.js";
import { ForwardingSignInAudit, SiemExporter } from "./platform/siem/exporter.js";
import { SloRecorder } from "./platform/slo/slo.recorder.js";
import { StatusService } from "./platform/status/status.service.js";
import { AttachmentsService } from "./modules/attachments/attachments.service.js";
import { DashboardService } from "./modules/dashboard/index.js";
import { DirectoryService } from "./modules/directory/index.js";
import { IncidentsService, TicketExtras } from "./modules/incidents/index.js";
import {
  AiBudget,
  BudgetedModel,
  MemoryAiUsageStore,
  MySqlAiUsageStore,
  SILENT_BUDGET_LOG,
  DEFAULT_AI_BUDGET,
  type AiUsageStore,
} from "./platform/ai-budget/ai-budget.js";
import {
  anthropicRcaModel,
  bedrockRcaModel,
  ProblemsService,
  RcaEvidenceService,
  RcaService,
  type RcaModel,
} from "./modules/problems/index.js";
import { SlaService } from "./modules/sla/index.js";
import { AutoCloseService } from "./modules/auto-close/index.js";
import { BusinessHoursService } from "./modules/business-hours/index.js";
import { ServiceLevelsService } from "./modules/service-levels/index.js";
import {
  DEFAULT_EVENTS,
  EventIntakeService,
  MemoryEventQueue,
  MySqlEventQueue,
  urgencyImpact,
  type EventQueue,
} from "./platform/events/index.js";
import { createMailSource, type MailSource, MailIntakeService } from "./modules/mail-intake/index.js";
import {
  type AssignmentRuleStore,
  DispatchService,
  MemoryAssignmentRuleStore,
  MySqlAssignmentRuleStore,
} from "./modules/dispatch/index.js";
import {
  ChangeCalendarService,
  ChangeImpactService,
  ChangePirService,
  ChangeRiskService,
  ChangesService,
  MemoryPlanRuleStore,
  MySqlPlanRuleStore,
  type PlanRuleStore,
} from "./modules/changes/index.js";
import {
  MemoryRequestFormStore,
  MySqlRequestFormStore,
  RequestFormsService,
  type RequestFormStore,
} from "./modules/request-forms/index.js";
import { CsatService, ReportBuilder, ReportSchedulesService } from "./modules/reports/index.js";
import {
  DataImportService,
  MemoryImportReportStore,
  MySqlImportReportStore,
  type ImportReportStore,
  SyncSourcesService,
} from "./modules/data-import/index.js";
import {
  DraftsService,
  type DraftStore,
  MemoryDraftStore,
  MemoryTicketHandlingStore,
  MySqlDraftStore,
  MySqlTicketHandlingStore,
  type TicketHandlingStore,
  TicketHandlingService,
} from "./modules/ticket-handling/index.js";
import { type DocStore, MemoryDocStore, MySqlDocStore } from "./shared/doc-store.js";
import { KnowledgeService } from "./modules/knowledge/index.js";
import { TranslationsService } from "./platform/translations/translations.service.js";
import { BaselineService } from "./platform/baseline/baseline.service.js";
import { LookupsService } from "./platform/lookups/lookups.service.js";
import { Navigation } from "./platform/navigation/navigation.service.js";
import { Dashboards } from "./platform/dashboards/dashboards.service.js";
import { ObjectsService } from "./platform/objects/objects.service.js";
import { RelationsService } from "./shared/relations.service.js";
import { HistoryService } from "./platform/history/history.service.js";
import { TransferService } from "./platform/transfer/transfer.service.js";
import { AuthService } from "./platform/auth/auth.service.js";
import type { Pool } from "mysql2/promise";
import { createDbPool } from "./shared/mysql-pool.js";
import { MySqlRateStore, type RateSqlPool, useSharedRateStore } from "./core/rate-limiter.js";
import {
  DEFAULT_TENANT_LIMITS,
  MemoryTenantUsageStore,
  MySqlTenantUsageStore,
  StorageQuota,
} from "./platform/tenancy/tenant-limits.js";
import {
  AGENT_PROFILES,
  buildLicensing,
  buildUsage,
  LicenceLimitError,
  limitError,
  type ActivationOrders,
  type LicenceDeskParts,
  type LicenceService,
  type LicenceStore,
  type RegisterStore,
  type UsageCounters,
  type UsageService,
} from "./platform/licensing/index.js";
import { currentTenant } from "./core/request-context.js";
import { MySqlSessionStore } from "./platform/auth/session.mysql.js";
import { MemorySessionStore, type SessionStore } from "./platform/auth/session.store.js";
import { createMailer, type Mailer } from "./platform/auth/mailer.js";
import { DesignedMailer } from "./platform/auth/mail-design.js";
import { ticketReader } from "./platform/auth/mail-ticket.js";
import { MemoryOutboxStore, MySqlOutboxStore, OutboxMailer, type OutboxStore } from "./platform/auth/mail-outbox.js";
import { MailRelay } from "./platform/auth/mail-relay.js";
import { MemoryProcessedMailStore, MySqlProcessedMailStore } from "./modules/mail-intake/processed-mail.store.js";
import { PasswordResetService } from "./platform/auth/password-reset.service.js";
import {
  MemoryResetTokenStore,
  MySqlResetTokenStore,
  type ResetTokenStore,
} from "./platform/auth/reset-token.store.js";
import { UsersService } from "./platform/admin/users.service.js";
import { NotificationsService } from "./platform/admin/notifications.service.js";
import { AuditService } from "./platform/admin/audit.service.js";
import { QueriesService } from "./platform/queries/queries.service.js";
import { InboxService } from "./platform/inbox/inbox.service.js";
import { PortalService } from "./platform/portal/portal.service.js";
import { ApprovalsService } from "./platform/approvals/approvals.service.js";
import { ApprovalRulesService } from "./platform/approvals/approval-rules.service.js";
import { DefaultOrganization } from "./shared/default-organization.js";
import { CurrentContact } from "./shared/current-contact.js";
import { TenantScopedClient } from "./platform/tenancy/scoped-client.js";
import { scopeOf, TenantResolver } from "./platform/tenancy/resolve.js";
import {
  MemoryStaffAccessStore,
  MySqlStaffAccessStore,
  StaffAccessService,
  type StaffAccessStore,
} from "./platform/tenancy/staff-access.js";
import { TenantAdminService } from "./platform/tenancy/tenant-admin.service.js";
import { tenantOfEmail } from "./platform/tenancy/tenant.store.js";
import { RegistrationService } from "./platform/portal/registration.service.js";
import { MemoryPreferencesStore, MySqlPreferencesStore, type PreferencesStore } from "./platform/auth/preferences.store.js";
import { MemoryTenantStore, MySqlTenantStore, type TenantStore } from "./platform/tenancy/tenant.store.js";
import { MemoryMfaStore, MySqlMfaStore, type MfaStore } from "./platform/auth/mfa.store.js";
import { MfaService } from "./platform/auth/mfa.service.js";
import { Sealer } from "./platform/auth/seal.js";
import { MemorySignInAudit, MySqlSignInAudit, type SignInAudit } from "./platform/auth/sign-in-audit.js";
import { SsoService } from "./platform/auth/sso.service.js";
import { MemoryAuditTrail, MySqlAuditTrail, type AuditTrail } from "./platform/audit-trail/audit-trail.js";
import { ChainedSignInAudit } from "./platform/audit-trail/recorder.js";
import { SamlService } from "./platform/auth/saml.service.js";
import { UploadScreen } from "./modules/attachments/upload-screen.js";
import { NoBffRecords, SqlBffRecords, type BffRecords } from "./platform/data-rights/bff-records.js";
import { DEFAULT_RETENTION, RetentionService } from "./platform/data-rights/retention.js";
import { SubjectRequestService } from "./platform/data-rights/subject-requests.js";
import { CustomerExportService } from "./platform/data-rights/customer-export.js";
import { SelfServiceExport } from "./platform/data-rights/self-service-export.js";
import { CustomerImportService } from "./platform/data-rights/customer-import.js";
import { ContractEndService } from "./platform/data-rights/contract-end.js";
import type { SignInPolicy } from "./config/env.js";
import { DEFAULT_PRODUCT } from "./config/product-env.js";
import { FeatureFlags } from "./platform/feature-flags/feature-flags.js";
import { encryptingClient } from "./platform/field-encryption/encrypting-client.js";
import { FieldCipher, keyProviderFromConfig } from "./platform/field-encryption/field-crypto.js";
import { FieldEncryptionService } from "./platform/field-encryption/field-encryption.service.js";
import { OrdersService } from "./platform/orders/orders.service.js";
import { deskIssuer } from "./platform/orders/licence-issuer.js";
import { EvaluationsService } from "./platform/evaluations/evaluations.service.js";
import { AiNoticesService } from "./platform/ai-notices/ai-notices.service.js";
import { buildIntegrations, type Integrations } from "./platform/integrations/index.js";

/** No MFA, no single sign-on: what a Config without a sign-in policy (tests) means. */
const PASSWORD_ONLY: SignInPolicy = {
  mfaRequired: "off",
  totpIssuer: "Arcus Helpdesk",
  passwordSignIn: "all",
  breakGlassLogins: [],
};

export interface Services {
  config: Config;
  schema: CmdbSchema;
  navigation: Navigation;
  dashboards: Dashboards;
  client: ItopClient;
  objects: ObjectsService;
  attachments: AttachmentsService;
  lookups: LookupsService;
  relations: RelationsService;
  history: HistoryService;
  transfer: TransferService;
  auth: AuthService;
  sessions: SessionStore;
  mfa: MfaService;
  /** Present when OIDC_ISSUER is set. */
  sso?: SsoService;
  signInAudit: SignInAudit;
  /** The tamper-evident audit trail (SEC-15): sign-ins, admin, permission, export and AI actions. */
  auditTrail: AuditTrail;
  /** Present when SAML=on. */
  saml?: SamlService;
  /** Upload type allow-list and malware scan (SEC-13). */
  uploadScreen: UploadScreen;
  passwordReset: PasswordResetService;
  users: UsersService;
  notifications: NotificationsService;
  audit: AuditService;
  queries: QueriesService;
  inbox: InboxService;
  portal: PortalService;
  approvals: ApprovalsService;
  /** Who must approve requests of which request types (Combodo's ApprovalRule). */
  approvalRules: ApprovalRulesService;
  dashboard: DashboardService;
  incidents: IncidentsService;
  /** The arcus-incident-extras fields: next-action date, major flag. */
  ticketExtras: TicketExtras;
  problems: ProblemsService;
  /** Root-cause evidence and the AI draft on problems. */
  rca: RcaService;
  aiBudget: AiBudget;
  sla: SlaService;
  /** Coverage windows and holidays (Combodo's business-hours modules). */
  businessHours: BusinessHoursService;
  /** SLA targets, SLAs, and customer contracts with the SLA of each service. */
  serviceLevels: ServiceLevelsService;
  changes: ChangesService;
  /** Changes by planned dates, clashes, blackout windows. */
  changeCalendar: ChangeCalendarService;
  /** The risk questionnaire and each change's answers. */
  changeRisk: ChangeRiskService;
  /** Post-implementation reviews and the changes still waiting for one. */
  changePir: ChangePirService;
  /** What a change affects: impact graph, services, customers, open incidents, clashes. */
  changeImpact: ChangeImpactService;
  /** Article workflow and feedback on FAQs and known errors. */
  knowledge: KnowledgeService;
  /** Second-language (Arabic) fields of catalogue and knowledge content (FUN-06). */
  translations: TranslationsService;
  /** The out-of-the-box configuration a fresh installation starts with (FUN-04). */
  baseline: BaselineService;
  /** Team dispatch: the team queue, "Take it", the assignment rules. */
  dispatch: DispatchService;
  /** Present when MAIL_INTAKE_SOURCE is set. */
  mailIntake?: MailIntakeService;
  /** Present when EVENTS_TOKEN is set: monitoring events to incidents (ARC-17). */
  events?: EventIntakeService;
  /** Resolved tickets that close by themselves, and the reminder before. */
  autoClose: AutoCloseService;
  /** Outgoing email queue with retries; absent when email is not set up (HA-09). */
  mailOutbox?: OutboxMailer;
  /** Takes the engine's emails over SMTP (platform/auth/mail-relay.ts). Off when absent. */
  mailRelay?: MailRelay;
  /** Per-tenant file storage quota (PRF-07). */
  storageQuota: StorageQuota;
  requestForms: RequestFormsService;
  /** Customer satisfaction from the portal's ratings (modules/reports). */
  csat: CsatService;
  /** Report schedules and their background sender (modules/reports). */
  reportSchedules: ReportSchedulesService;
  /** The admin import wizard (REST, previewed) and its kept reports. */
  dataImport: DataImportService;
  /** Recurring feeds: iTop's Data Synchro sources. */
  syncSources: SyncSourcesService;
  /** Priority override, duplicates, cancel, worklogs on incidents and requests. */
  ticketHandling: TicketHandlingService;
  /** Each user's drafts of the new-ticket forms. */
  drafts: DraftsService;
  directory: DirectoryService;
  defaultOrganization: DefaultOrganization;
  currentContact: CurrentContact;
  tenancy: TenantResolver;
  staffAccess: StaffAccessService;
  tenantStore: TenantStore;
  /** A customer's own administration: organisations, teams, branding, email domains. */
  tenantAdmin: TenantAdminService;
  /** Joining by email domain (SELF_REGISTRATION=on). */
  registration: RegistrationService;
  /** Per-account settings iTop cannot keep: the interface language. */
  preferences: PreferencesStore;
  /** The licence module; absent with LICENSING=off (not loaded). */
  licensing?: LicenceService;
  /** Licence limits and metering, with the licence module. */
  licenceUsage?: UsageService;
  /** The licence desk's register and signer, with the licence module. */
  licenceDesk?: LicenceDeskParts;
  /** What the platform's own database holds about people and customers. */
  bffRecords: BffRecords;
  /** Retention per record type (BKP-12). */
  retention: RetentionService;
  /** Data subject requests: export, correct, anonymise (DPP-10). */
  subjectRequests: SubjectRequestService;
  /** A customer's full export in open formats (BKP-13). */
  customerExport: CustomerExportService;
  /** Loads a customer export into this install (BKP-13 round trip). */
  customerImport: CustomerImportService;
  /** Admin self-service full export (BKP-13). */
  selfServiceExport: SelfServiceExport;
  /** Contract-end deletion and its certificate (BKP-14). */
  contractEnd: ContractEndService;
  /** The platform's own small documents (risk answers, rules, flags...). */
  documents: DocStore;
  /** Per-tenant feature flags (PAT-07). */
  featureFlags: FeatureFlags;
  /** Sensitive fields encrypted before they reach iTop (DPP-08). */
  fieldEncryption: FieldEncryptionService;
  /** Outgoing mail, when a mail server is configured. */
  mailer?: Mailer;
  /** Orders: tenant, licence and invoice schedule; renewal reminders (SAS-03). */
  orders: OrdersService;
  /** Thirty-day evaluation tenants with demo data (SAS-05). */
  evaluations: EvaluationsService;
  /** AI model change notices and the evaluation behind each (AI-13). */
  aiNotices: AiNoticesService;
  /** Security events to SIEMs (SEC-16); absent with SIEM_EXPORT=off. */
  siem?: SiemExporter;
  /** Request counts and response times for the internal SLOs (HA-10). */
  slo: SloRecorder;
  /** The customer status page's incidents and maintenance (OPS-06). */
  status: StatusService;
  /** Public API, webhooks and Teams (platform/integrations); absent without INTEGRATIONS config (tests). */
  integrations?: Integrations;
}

export interface BuildServicesOptions {
  /** Injected in tests to avoid real HTTP and real schema files. */
  client?: ItopClient;
  schema?: CmdbSchema;
  navigation?: Navigation;
  dashboards?: Dashboards;
  sessions?: SessionStore;
  resetTokens?: ResetTokenStore;
  mfaStore?: MfaStore;
  signInAudit?: SignInAudit;
  auditTrail?: AuditTrail;
  /** Tenants for tests; otherwise from TENANTS_FILE or the BFF database. */
  tenants?: TenantStore;
  /** Preferences for tests; otherwise in the BFF database, or memory. */
  preferences?: PreferencesStore;
  /** Request forms for tests; otherwise in the BFF database, or memory. */
  requestForms?: RequestFormStore;
  /** Change plan rules for tests; otherwise in the BFF database, or memory. */
  planRules?: PlanRuleStore;
  /** Risk answers, reviews, blackouts, article workflow for tests; otherwise in the BFF database, or memory. */
  documents?: DocStore;
  /** Assignment rules for tests; otherwise in the BFF database, or memory. */
  assignmentRules?: AssignmentRuleStore;
  /** Import reports for tests; otherwise in the BFF database, or memory. */
  importReports?: ImportReportStore;
  /** Overrides and worklogs for tests; otherwise in the BFF database, or memory. */
  ticketHandling?: TicketHandlingStore;
  /** Drafts for tests; otherwise in the BFF database, or memory. */
  drafts?: DraftStore;
  /** Stands in for SMTP/Graph in tests; otherwise built from the outbound mail settings. */
  mailer?: Mailer;
  /** Puts the outbox in front of `mailer` (otherwise an injected mailer is used directly). */
  mailOutbox?: OutboxStore;
  /** Stands in for the support mailbox in tests. */
  mailSource?: MailSource;
  /** Stands in for the event queue in tests. */
  eventQueue?: EventQueue;
  /** Stands in for the Claude API in tests. */
  rcaModel?: RcaModel;
  /** Staff-access grants for tests; otherwise in the BFF database, or memory. */
  staffAccess?: StaffAccessStore;
  /** The staff-access clock, for tests. */
  staffAccessClock?: () => Date;
  /** AI usage counts for tests; otherwise in the BFF database, or memory. */
  aiUsage?: AiUsageStore;
  /** The AI budget's clock, for tests. */
  aiClock?: () => Date;
  /** Licence tables for tests; otherwise in the BFF database, or memory. */
  licenceStore?: LicenceStore;
  /** The platform's own records for the data-rights jobs, for tests. */
  bffRecords?: BffRecords;
  /** The licence module's clock, for tests. */
  licenceClock?: () => Date;
  /** Stands in for the key-encryption key of field encryption, for tests. */
  fieldKeyProvider?: import("./platform/field-encryption/field-crypto.js").KeyProvider;
  /** Agent and CI counts for the licence limits, for tests. */
  usageCounters?: UsageCounters;
  /** The licence register, for tests; otherwise the BFF database, or memory. */
  licenceRegister?: RegisterStore;
  /** Stands in for Intertec's activation and revocation addresses in tests. */
  licenceFetch?: typeof fetch;
  /** The online activation service's orders, for tests; otherwise LICENCE_ACTIVATION_ORDERS. */
  activationOrders?: ActivationOrders;
  /** Stands in for the OpenTelemetry collector in tests. */
  tracingFetch?: typeof fetch;
  /** Stands in for the network (webhook receivers, Microsoft), DNS and the clock of the integrations, in tests. */
  integrationFetch?: typeof fetch;
  integrationLookup?: (host: string) => Promise<string[]>;
  integrationClock?: () => number;
  /** 0: webhook events wait for an explicit flush (tests). */
  integrationEventDelayMs?: number;
  logger?: Logger;
}

interface Stores {
  sessions: SessionStore;
  resetTokens: ResetTokenStore;
  mfaStore: MfaStore;
  signInAudit: SignInAudit;
  /** The MySQL pool, when SESSION_STORE=mysql: tenants share it. */
  pool?: Pool;
}

/**
 * Sessions, reset links, authenticator enrolments and the sign-in audit log:
 * in memory, or in MySQL when SESSION_STORE=mysql (one pool for all; the
 * session store closes it).
 */
function buildStores(config: Config, logger: Logger | undefined): Stores {
  const { sessionStore: store, sessionIdleMs, sessionMaxMs } = config.auth;
  if (store.kind === "memory") {
    return {
      sessions: new MemorySessionStore(sessionIdleMs, sessionMaxMs),
      resetTokens: new MemoryResetTokenStore(),
      mfaStore: new MemoryMfaStore(),
      signInAudit: new MemorySignInAudit(logger),
    };
  }
  const pool = createDbPool({
    host: store.host,
    port: store.port,
    user: store.user,
    password: store.password,
    database: store.database,
    // Sessions are read on every request: a pool sized to the BFF's
    // concurrency (SESSION_DB_POOL_SIZE), connections kept alive through
    // firewalls and NAT, idle ones closed after a minute down to a floor.
    connectionLimit: store.poolSize ?? 10,
    maxIdle: Math.min(store.poolSize ?? 10, 4),
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 30_000,
    connectTimeout: 10_000,
  });
  return {
    sessions: new MySqlSessionStore(pool, store.secret, sessionIdleMs, sessionMaxMs),
    resetTokens: new MySqlResetTokenStore(pool),
    mfaStore: new MySqlMfaStore(pool, new Sealer(store.secret, "mfa")),
    signInAudit: new MySqlSignInAudit(pool, logger),
    pool,
  };
}

/** Tenants: injected, from TENANTS_FILE, or in the BFF database (sharing the session pool). */
function buildTenantStore(config: Config, pool: Pool | undefined, injected?: TenantStore): TenantStore {
  if (injected) return injected;
  const tenancy = config.tenancy;
  if (!tenancy?.enabled) return new MemoryTenantStore();
  if (tenancy.tenantsFile) return MemoryTenantStore.fromFile(tenancy.tenantsFile);
  if (pool) return new MySqlTenantStore(pool);
  throw new Error("TENANCY=on needs SESSION_STORE=mysql or TENANTS_FILE.");
}

export function buildServices(config: Config, options: BuildServicesOptions = {}): Services {
  const schema = options.schema ?? CmdbSchema.fromFile(config.schemaPath);
  const navigation =
    options.navigation ?? Navigation.fromFile(config.navigationPath, schema);
  // Every service talks to iTop through the tenant guard: the one place
  // tenancy is enforced (platform/tenancy/scoped-client.ts).
  const scoped = new TenantScopedClient(options.client ?? new ItopClient(config, options.logger), schema);
  // Above the guard: sensitive fields are encrypted for the request's tenant
  // on the way in and decrypted on the way out (DPP-08). Bound below, once
  // the document store exists.
  let fieldEncryption: FieldEncryptionService | undefined;
  const client = encryptingClient(scoped.asClient(), () => fieldEncryption);
  const objects = new ObjectsService(client, schema, config.itop.defaultComment, config.itop.timezone);
  const currentContact = new CurrentContact(client, config.itop.user);
  const defaultOrganization = new DefaultOrganization(
    objects,
    currentContact,
    config.defaultOrgId,
  );
  const policy = config.auth.signIn ?? PASSWORD_ONLY;
  const auth = new AuthService(client, Date.now, {
    policy,
    externalItopAuth: config.itop.externalAuthHeader !== undefined,
  });
  const stores =
    options.sessions && options.resetTokens && options.mfaStore && options.signInAudit
      ? undefined
      : buildStores(config, options.logger);
  const sessions = options.sessions ?? stores!.sessions;
  const resetTokens = options.resetTokens ?? stores!.resetTokens;
  const mfaStore = options.mfaStore ?? stores!.mfaStore;
  const storedSignInAudit = options.signInAudit ?? stores!.signInAudit;
  // SIEM_EXPORT=on: every sign-in audit entry also goes to the SIEM(s).
  const siem = config.siem ? new SiemExporter(config.siem, options.logger) : undefined;
  // Every sign-in audit entry is also chained into the audit trail (SEC-15).
  const auditTrail =
    options.auditTrail ??
    (stores?.pool
      ? new MySqlAuditTrail(stores.pool, config.auditTrail?.key, options.logger)
      : new MemoryAuditTrail(config.auditTrail?.key, options.logger));
  const chainedSignInAudit = new ChainedSignInAudit(storedSignInAudit, auditTrail);
  const signInAudit = siem ? new ForwardingSignInAudit(chainedSignInAudit, siem) : chainedSignInAudit;
  const tenantStore = buildTenantStore(config, stores?.pool, options.tenants);
  // ARC-02: rate limits count in the BFF database, so every instance behind
  // the load balancer enforces the same limit. Without one: per instance.
  useSharedRateStore(
    stores?.pool && config.rateLimitStore !== "memory" ? new MySqlRateStore(stores.pool as unknown as RateSqlPool) : undefined,
  );
  const tenantLimits = config.tenantLimits ?? DEFAULT_TENANT_LIMITS;
  const storageQuota = new StorageQuota(
    tenantLimits,
    stores?.pool ? new MySqlTenantUsageStore(stores.pool) : new MemoryTenantUsageStore(),
  );
  const staffAccess = new StaffAccessService(
    config.tenancy?.staffAccess ?? { mode: "open", maxHours: 8 },
    options.staffAccess ?? (stores?.pool ? new MySqlStaffAccessStore(stores.pool) : new MemoryStaffAccessStore()),
    options.staffAccessClock,
  );
  const tenancy = new TenantResolver(tenantStore, config.tenancy ?? { enabled: false, platformLogins: [] }, staffAccess);
  const reset = config.auth.passwordReset;
  // Every email goes through the outbox (HA-09): queued (in the BFF database
  // when there is one), delivered with retries, so SMTP being down delays
  // email but fails nothing. MAIL_OUTBOX=off sends directly, as before.
  // Every email gets its looks as it leaves, the engine's own included.
  const transport =
    options.mailer ??
    (reset
      ? new DesignedMailer(createMailer(reset), {
          brand: reset.brand ?? { name: "Intertec", platform: "Servicedesk", mark: "intertec" },
          repliesFiled: Boolean(config.mailIntake),
          ticket: ticketReader(client),
          ...(options.logger ? { logger: options.logger } : {}),
        })
      : undefined);
  const outboxStore =
    options.mailOutbox ??
    (options.mailer || config.mailOutbox === false
      ? undefined
      : stores?.pool
        ? new MySqlOutboxStore(stores.pool, new Sealer(config.auth.secret, "mail-outbox"))
        : new MemoryOutboxStore());
  const outbox = transport && outboxStore ? new OutboxMailer(transport, outboxStore, options.logger) : undefined;
  const mailer: Mailer | undefined = outbox ?? transport;
  // The engine's own emails leave the same way: queued here, sent by `transport`.
  const mailRelay =
    config.mailRelay && mailer
      ? new MailRelay(config.mailRelay, (mail) => (outbox ? outbox.queue(mail) : mailer.send(mail)), options.logger)
      : undefined;
  const dashboards =
    options.dashboards ?? Dashboards.fromFile(config.dashboardsPath, objects, schema, currentContact);
  const transfer = new TransferService(client, schema, config.itop.timezone);
  const businessHours = new BusinessHoursService(client);
  const changes = new ChangesService(
    client,
    options.planRules ?? (stores?.pool ? new MySqlPlanRuleStore(stores.pool) : new MemoryPlanRuleStore()),
    config.itop.timezone,
  );
  const documents = options.documents ?? (stores?.pool ? new MySqlDocStore(stores.pool) : new MemoryDocStore());
  const product = config.product ?? DEFAULT_PRODUCT;
  const featureFlags = new FeatureFlags(documents, product.featureFlags);
  const keyProvider = options.fieldKeyProvider ?? keyProviderFromConfig(product.fieldEncryption);
  fieldEncryption = new FieldEncryptionService(schema, documents, keyProvider ? new FieldCipher(keyProvider, documents) : undefined);
  const changeRisk = new ChangeRiskService(client, documents);
  changes.addGateCheck((id, type, gate) => changeRisk.check(id, type, gate));
  // Every action on a change, from any screen, meets the plan, risk and CAB rules.
  objects.addTransitionGuard((className, id, stimulus, fields) =>
    changes.guardTransition(className, id, stimulus, fields),
  );
  const changeCalendar = new ChangeCalendarService(client, documents, config.itop.timezone, (ids) => changeRisk.levels(ids));
  const knowledge = new KnowledgeService(client, documents, config.itop.timezone);
  const translations = new TranslationsService(documents);
  const notifications = new NotificationsService(
    client,
    schema,
    config.appBaseUrl,
    config.notificationSender,
    config.itop.timezone,
    Boolean(mailRelay),
  );
  // A FAQ or known error made on any screen starts as a draft.
  objects.addCreateListener((className, object) => knowledge.onCreate(className, object));
  const portal = new PortalService(client, schema, objects);
  portal.useFaqVisibility((ids) => knowledge.publishedFaqs(ids));
  const ticketExtras = new TicketExtras(client, config.itop.timezone);
  const relations = new RelationsService(client, schema);
  const rcaConfig = config.rca ?? { lookbackHours: 72 };
  const rcaModel =
    options.rcaModel ??
    (rcaConfig.ai
      ? rcaConfig.ai.provider === "bedrock"
        ? bedrockRcaModel(rcaConfig.ai.region, rcaConfig.ai.model, rcaConfig.ai.effort)
        : anthropicRcaModel(rcaConfig.ai.apiKey, rcaConfig.ai.model, rcaConfig.ai.effort, rcaConfig.ai.baseUrl)
      : undefined);
  // The evidence asks the service whether to offer the AI button; the service needs the evidence.
  let rca: RcaService | undefined;
  const rcaEvidence = new RcaEvidenceService(objects, relations, client, schema, config.itop.timezone, () =>
    rca ? rca.aiEnabled() : false,
  );
  // Every AI call spends from the tenant's token budget (platform/ai-budget).
  const aiBudget = new AiBudget(
    config.aiBudget ?? DEFAULT_AI_BUDGET,
    options.aiUsage ?? (stores?.pool ? new MySqlAiUsageStore(stores.pool) : new MemoryAiUsageStore()),
    options.logger
      ? { info: (obj, msg) => options.logger!.info?.(obj, msg), warn: (obj, msg) => options.logger!.warn(obj, msg) }
      : SILENT_BUDGET_LOG,
    options.aiClock,
  );
  rca = new RcaService(rcaEvidence, objects, rcaConfig, rcaModel ? new BudgetedModel(rcaModel, aiBudget, "rca_draft") : undefined, {
    auditTrail,
    ...(config.aiTimeoutMs ? { timeoutMs: config.aiTimeoutMs } : {}),
  });
  const incidents = new IncidentsService(objects, schema, defaultOrganization, ticketExtras, mailer);
  const dispatch = new DispatchService(
    client,
    objects,
    options.assignmentRules ??
      (stores?.pool ? new MySqlAssignmentRuleStore(stores.pool) : new MemoryAssignmentRuleStore()),
    currentContact,
    config.appBaseUrl ?? "",
    mailer,
    options.logger,
  );
  // Every new ticket, from any screen, the portal or the mailbox, meets the
  // assignment rules; every dispatch can email the team.
  objects.addCreateListener((className, object) => dispatch.route(className, object));
  objects.addTransitionGuard((className, _id, stimulus) => dispatch.guard(className, stimulus));
  objects.addStimulusListener((className, object, stimulus) => dispatch.afterStimulus(className, object, stimulus));
  incidents.useDispatchCheck(() => dispatch.available());
  const uploadScreen = new UploadScreen(config.uploads);
  const attachments = withQuota(new AttachmentsService(objects, schema, client), storageQuota);
  const mailIntake = config.mailIntake
    ? new MailIntakeService(
        config.mailIntake,
        options.mailSource ?? createMailSource(config.mailIntake),
        objects,
        incidents,
        defaultOrganization,
        mailer,
        config.notificationSender?.address ?? reset?.from,
        options.logger,
      )
    : undefined;
  // HA-08: Message-IDs in the BFF database, so a restart never refiles an email.
  mailIntake?.useStore(stores?.pool ? new MySqlProcessedMailStore(stores.pool) : new MemoryProcessedMailStore());
  if (reset) mailIntake?.useLinks(reset.appBaseUrl);
  mailIntake?.useFiles({
    screen: (file) => uploadScreen.check(file, options.logger as never),
    attach: async (className, id, file, from) => {
      await attachments.upload(className, id, file, { userId: 0, contactId: from.contactId, login: from.address, via: "by email" });
    },
    existing: async (className, id) => (await attachments.list(className, id)).items,
  });
  // An email from an unknown sender lands in the organisation its domain belongs to.
  mailIntake?.useSenderDomains(async (email) => {
    if (!tenancy.enabled) return undefined;
    const hit = tenantOfEmail(email, await tenantStore.list());
    return hit ? String(hit.orgId) : undefined;
  });
  // Monitoring events: a durable queue (the BFF database when there is one),
  // drained in the background lane into incidents.
  const events = config.events
    ? new EventIntakeService(
        { ...DEFAULT_EVENTS, ...config.events },
        options.eventQueue ?? (stores?.pool ? new MySqlEventQueue(stores.pool) : new MemoryEventQueue()),
        {
          create: async ({ title, description, severity }) => {
            const created = await incidents.create({ title, description, origin: "monitoring", ...urgencyImpact(severity) });
            return { id: String(created.id), ref: created.ref };
          },
          addLogEntry: async (id, text) => {
            await incidents.addLogEntry(id, text);
          },
        },
        options.logger,
      )
    : undefined;
  if (events && !stores?.pool) {
    options.logger?.warn({}, "event intake: no BFF database (SESSION_STORE=mysql), so queued events are lost on restart");
  }
  // One check per tenant, then one for the organisations no tenant owns.
  const autoClose = new AutoCloseService(
    client,
    schema,
    documents,
    async () => {
      if (!tenancy.enabled) return [{ key: "" }];
      const tenants = await tenantStore.list();
      return [
        ...tenants.filter((t) => t.status === "active").map((t) => ({ key: t.id, tenant: scopeOf(t) })),
        { key: "", excludeOrgIds: tenants.flatMap((t) => t.orgIds) },
      ];
    },
    config.itop.timezone,
    config.appBaseUrl ?? "",
    config.autoCloseIntervalMs ?? 0,
    mailer,
    options.logger,
  );
  const passwordReset = new PasswordResetService(client, auth, resetTokens, sessions, mailer, reset);
  // Customer satisfaction, and report schedules sent in the background per
  // tenant (REPORT_SCHEDULES; never without a mail server).
  const csat = new CsatService(client, config.itop.timezone, documents);
  portal.useRatingRecorder((id, score) => csat.markRated(id, score));
  const reportsConfig = config.reportSchedules ?? { enabled: false, checkIntervalMs: 0, timeZone: config.itop.timezone };
  const reportSchedules = new ReportSchedulesService(
    documents,
    new ReportBuilder(client, csat, reportsConfig.timeZone),
    async () => {
      if (!tenancy.enabled) return [{ key: "" }];
      const tenants = await tenantStore.list();
      return [...tenants.filter((t) => t.status === "active").map((t) => ({ key: t.id, tenant: scopeOf(t) })), { key: "" }];
    },
    {
      defaultTimeZone: reportsConfig.timeZone,
      intervalMs: reportsConfig.enabled ? reportsConfig.checkIntervalMs : 0,
      productName: config.publicName ?? "Servicedesk",
      ...(mailer ? { mailer } : {}),
      ...(options.logger ? { logger: options.logger } : {}),
    },
  );

  const bffRecords = options.bffRecords ?? (stores?.pool ? new SqlBffRecords(stores.pool) : new NoBffRecords());
  const customerExport = new CustomerExportService(client, bffRecords);
  const services: Services = {
    config,
    schema,
    navigation,
    dashboards,
    client,
    objects,
    attachments,
    storageQuota,
    lookups: new LookupsService(client, schema, config.lookupCacheTtlMs),
    relations,
    history: new HistoryService(client, schema, config.itop.timezone),
    transfer,
    queries: new QueriesService(client, schema, objects, transfer),
    auth,
    sessions,
    mfa: new MfaService(mfaStore, policy),
    ...(policy.sso ? { sso: new SsoService(policy.sso, new Sealer(config.auth.secret, "sso-state")) } : {}),
    signInAudit,
    auditTrail,
    ...(config.saml ? { saml: new SamlService(config.saml, new Sealer(config.auth.secret, "saml-state")) } : {}),
    uploadScreen,
    ...(siem ? { siem } : {}),
    slo: new SloRecorder(),
    status: new StatusService(config.statusFile, Date.now, options.logger),
    passwordReset,
    notifications,
    translations,
    baseline: new BaselineService(client, translations, notifications),
    inbox: new InboxService(client, config.itop.timezone),
    audit: new AuditService(client, schema),
    users: new UsersService(client, objects, auth, sessions, tenancy),
    portal,
    knowledge,
    approvals: new ApprovalsService(client, config.itop.timezone),
    approvalRules: new ApprovalRulesService(client, notifications.mailStatus().sender),
    dashboard: new DashboardService(objects, navigation, currentContact, schema, ticketExtras),
    defaultOrganization,
    currentContact,
    incidents,
    ...(mailIntake ? { mailIntake } : {}),
    ...(events ? { events } : {}),
    autoClose,
    ...(outbox ? { mailOutbox: outbox } : {}),
    ...(mailRelay ? { mailRelay } : {}),
    ticketExtras,
    problems: new ProblemsService(objects, client, config.itop.timezone),
    rca,
    aiBudget,
    sla: new SlaService(objects, config.itop.timezone, businessHours),
    businessHours,
    serviceLevels: new ServiceLevelsService(client),
    changes,
    changeCalendar,
    changeImpact: new ChangeImpactService(client, changeCalendar, config.itop.timezone),
    changeRisk,
    changePir: new ChangePirService(client, documents, config.itop.timezone),
    dispatch,
    csat,
    reportSchedules,
    requestForms: new RequestFormsService(
      client,
      options.requestForms ?? (stores?.pool ? new MySqlRequestFormStore(stores.pool) : new MemoryRequestFormStore()),
    ),
    dataImport: new DataImportService(
      client,
      schema,
      options.importReports ?? (stores?.pool ? new MySqlImportReportStore(stores.pool) : new MemoryImportReportStore()),
      config.itop.timezone,
    ),
    syncSources: new SyncSourcesService(client, schema, config.itop.timezone),
    ticketHandling: new TicketHandlingService(
      client,
      options.ticketHandling ??
        (stores?.pool ? new MySqlTicketHandlingStore(stores.pool) : new MemoryTicketHandlingStore()),
      config.itop.timezone,
    ),
    drafts: new DraftsService(
      options.drafts ?? (stores?.pool ? new MySqlDraftStore(stores.pool) : new MemoryDraftStore()),
    ),
    directory: new DirectoryService(objects),
    tenancy,
    staffAccess,
    tenantStore,
    tenantAdmin: new TenantAdminService(client, tenantStore, tenancy),
    registration: new RegistrationService(client, tenancy, passwordReset, config.selfRegistration === true),
    preferences:
      options.preferences ?? (stores?.pool ? new MySqlPreferencesStore(stores.pool) : new MemoryPreferencesStore()),
    ...licensingService(config, stores?.pool, options),
    bffRecords,
    retention: new RetentionService(client, bffRecords, config.retention ?? DEFAULT_RETENTION, () => new Date(), options.logger),
    subjectRequests: new SubjectRequestService(client, bffRecords, sessions, mfaStore),
    customerExport,
    customerImport: new CustomerImportService(client, schema),
    selfServiceExport: new SelfServiceExport(customerExport, documents, config.dataExportDir ?? "./data-exports", options.logger),
    contractEnd: new ContractEndService(client, bffRecords),
    documents,
    featureFlags,
    fieldEncryption,
    ...(mailer ? { mailer } : {}),
    // Replaced below, once the licence module (and its desk) is known.
    orders: undefined as unknown as OrdersService,
    evaluations: undefined as unknown as EvaluationsService,
    aiNotices: new AiNoticesService({
      store: documents,
      minNoticeDays: product.aiNotices.minNoticeDays,
      ...(rcaConfig.ai?.model ? { runningModel: rcaConfig.ai.model } : {}),
      ...(mailer ? { mailer } : {}),
      productName: config.publicName ?? "Servicedesk",
    }),
  };
  wireUsage(services, options);
  const issuer = deskIssuer(services.licensing, services.licenceDesk);
  const productName = config.publicName ?? "Servicedesk";
  const platformDeps = {
    store: documents,
    tenants: tenantStore,
    client,
    flags: featureFlags,
    tenancy: tenancy.enabled,
    ...(issuer ? { issuer } : {}),
    ...(mailer ? { mailer } : {}),
    productName,
    ...(options.logger ? { logger: options.logger } : {}),
    ...(options.licenceClock ? { now: options.licenceClock } : {}),
  };
  services.orders = new OrdersService({ ...platformDeps, ...(product.orders.notifyEmail ? { notifyEmail: product.orders.notifyEmail } : {}) });
  services.evaluations = new EvaluationsService({ ...platformDeps, days: product.evaluation.days });

  if (config.integrations) {
    services.integrations = buildIntegrations({
      config: config.integrations,
      secret: config.auth.secret,
      appBaseUrl: config.appBaseUrl ?? "",
      productName: config.publicName ?? "Servicedesk",
      documents,
      schema,
      objects,
      scoped,
      client,
      tenancy,
      tenantStore,
      approvals: services.approvals,
      portal,
      audit: signInAudit,
      ...(options.logger ? { logger: options.logger } : {}),
      ...(options.integrationFetch ? { fetch: options.integrationFetch } : {}),
      ...(options.integrationLookup ? { lookup: options.integrationLookup } : {}),
      ...(options.integrationClock ? { now: options.integrationClock } : {}),
      ...(options.integrationEventDelayMs !== undefined ? { eventDelayMs: options.integrationEventDelayMs } : {}),
    });
  }
  return services;
}

/**
 * Limits on top of the licence module: the seat check in the users service,
 * and counts of agents and CIs from the services that own them (held to the
 * current tenant by the scoped client).
 */
function wireUsage(services: Services, options: BuildServicesOptions): void {
  const { licensing, users, objects } = services;
  if (!licensing) return;
  const counters: UsageCounters = options.usageCounters ?? {
    agents: () => users.countAgents(AGENT_PROFILES),
    cis: async () => (await objects.list("FunctionalCI", { page: 1, limit: 1, fields: "id" })).total,
  };
  const usage = buildUsage(licensing, counters, options.licenceClock);
  services.licenceUsage = usage;
  users.seats = {
    agentProfiles: AGENT_PROFILES,
    assertSeat: (login) =>
      usage.assertCanAdd(licensing.scopeFor(currentTenant()?.id), "agents", 1, login).catch((err: unknown) => {
        throw err instanceof LicenceLimitError ? limitError(err) : err;
      }),
  };
}

/** The licence module, only when LICENSING is warn or enforce. */
function licensingService(
  config: Config,
  pool: Pool | undefined,
  options: BuildServicesOptions,
): { licensing?: LicenceService; licenceDesk?: LicenceDeskParts } {
  const built = buildLicensing(config.licensing, config.tenancy?.enabled === true, {
    ...(pool ? { pool } : {}),
    ...(config.auth.secret ? { secret: config.auth.secret } : {}),
    ...(options.licenceStore ? { store: options.licenceStore } : {}),
    ...(options.licenceRegister ? { register: options.licenceRegister } : {}),
    ...(options.licenceClock ? { now: options.licenceClock } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
  return built ? { licensing: built.licensing, licenceDesk: built.desk } : {};
}

export {
  ObjectsService,
  LookupsService,
  RelationsService,
  DashboardService,
  IncidentsService,
  DirectoryService,
};

function withQuota(attachments: AttachmentsService, quota: StorageQuota): AttachmentsService {
  attachments.useStorageQuota(quota);
  return attachments;
}
