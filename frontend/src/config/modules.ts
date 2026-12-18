import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Feature } from '@/features/licensing';
import {
  BellRing,
  Building2,
  CalendarX2,
  BookOpen,
  FilePen,
  CalendarCheck2,
  CalendarDays,
  CalendarOff,
  FileCheck2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Database,
  Inbox,
  KeyRound,
  FileUp,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  Mail,
  ListChecks,
  ListFilter,
  Gauge,
  NotebookPen,
  Repeat,
  Route,
  ScrollText,
  ShieldCheck,
  Handshake,
  Timer,
  UserCheck,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  THE MODULE REGISTRY
 * ════════════════════════════════════════════════════════════════════════════
 *
 * This file is the single source of truth for what the app contains. The
 * sidebar, the route table and the Ctrl-K palette are all generated from it —
 * none of them has its own hardcoded list.
 *
 * ── The rule ───────────────────────────────────────────────────────────────
 * A module appears here ONLY once it is actually built. Nothing is listed
 * ahead of time: no dead nav items, no routes that lead to an apology, no
 * search results for screens that don't exist. If you can see it, it works.
 *
 * ── Adding a module ────────────────────────────────────────────────────────
 *   1. Build the feature under `src/features/<feature>/` (pages/, api/, …)
 *      and export its route-level screens from `src/features/<feature>/index.ts`.
 *   2. Add one entry to `modules` below:
 *
 *        {
 *          id: 'incidents',
 *          label: 'Incidents',
 *          path: 'incidents',
 *          icon: LifeBuoy,                    // from lucide-react
 *          group: 'operations',
 *          description: 'Unplanned interruptions to a service.',
 *          badgeKey: 'openIncidents',         // optional sidebar count
 *          component: lazy(() =>
 *            import('@/features/incidents').then((m) => ({ default: m.IncidentListPage })),
 *          ),
 *          children: [
 *            {
 *              path: ':id',
 *              component: lazy(() =>
 *                import('@/features/incidents').then((m) => ({ default: m.IncidentDetailPage })),
 *              ),
 *            },
 *          ],
 *        }
 *
 * Nav item, route, breadcrumb and palette entry all light up from that one
 * edit. Keep `component` lazy so the shell never pulls a module's code until
 * someone visits it.
 */

/** Visual grouping in the sidebar — each group is separated by a hairline. */
export type NavGroup = 'operations' | 'resources' | 'administration';

/**
 * The module (one of iTop's menu groups) a page belongs to in the sidebar.
 * The sidebar lists the page inside that module, after iTop's own entries.
 */
export type ModuleHome =
  | 'ConfigManagement'
  | 'RequestManagement'
  | 'IncidentManagement'
  | 'ProblemManagement'
  | 'ChangeManagement'
  | 'ServiceManagement'
  | 'DataAdministration'
  | 'AdminTools';

/**
 * Every home, in sidebar order, with the label used when iTop does not
 * publish that group (an iTop without the module, the mock API).
 */
export const moduleHomes: Array<{ id: ModuleHome; label: string }> = [
  { id: 'ConfigManagement', label: 'Configuration management' },
  { id: 'RequestManagement', label: 'Helpdesk' },
  { id: 'IncidentManagement', label: 'Incident Management' },
  { id: 'ProblemManagement', label: 'Problem management' },
  { id: 'ChangeManagement', label: 'Change management' },
  { id: 'ServiceManagement', label: 'Service management' },
  { id: 'DataAdministration', label: 'Data administration' },
  { id: 'AdminTools', label: 'Administration' },
];

export interface ModuleDefinition {
  /** Stable id. Also the i18n key and the query-key namespace. */
  id: string;
  /** Sidebar label. */
  label: string;
  /** Route path under the agent layout, without a leading slash. */
  path: string;
  icon: LucideIcon;
  group: NavGroup;
  /**
   * The sidebar module this page sits in. Without one, the page is its own
   * item at the top of the sidebar (Dashboard, Approvals, My work pages).
   */
  home?: ModuleHome;
  /** Short line shown in the command palette. */
  description: string;
  /**
   * The licence feature that unlocks this module (the BFF's editions.ts).
   * With licensing enforced, a module the edition lacks leaves the sidebar
   * and the palette, and its route shows "Not included in your edition".
   */
  feature: Feature;
  /**
   * Which counter (if any) feeds this item's sidebar badge. The shell reads the
   * value from the nav-counts query — the module itself owns the number.
   */
  badgeKey?: string;
  /**
   * Registered and routable, but kept out of the sidebar and the palette.
   *
   * For screens that are reached from somewhere else rather than chosen from a
   * menu. The generic record screens are the case this exists for: every one
   * of iTop's ~41 navigation entries links into `/records/<class>`, so those
   * routes must exist, while a separate "Records" nav item would only be a
   * second, developer-facing way into the same screens.
   *
   * It does NOT weaken the registry rule: a module is still listed here only
   * once it is built. This says where it is offered, not whether it exists.
   */
  hidden?: boolean;
  /**
   * Offered only to administrators. The route still exists for everyone and
   * the BFF refuses the API to anyone else; this only keeps it out of their menus.
   */
  adminOnly?: boolean;
  /**
   * Offered only to platform operators on the platform's own address (the
   * licence desk). The BFF refuses its API to anyone else.
   */
  operatorOnly?: boolean;
  /** Route element. Required: a registered module is a built module. */
  component: LazyExoticComponent<ComponentType>;
  /** Nested routes (detail screens, tabs) owned by the module. */
  children?: ModuleRoute[];
}

export interface ModuleRoute {
  /** Path relative to the module, e.g. `:id` or `new`. */
  path: string;
  component: LazyExoticComponent<ComponentType>;
  /** Breadcrumb label; falls back to the module label. */
  label?: string;
}

export const modules: ModuleDefinition[] = [
  {
    id: 'dashboard',
    feature: 'service_desk',
    label: 'Dashboard',
    path: 'dashboard',
    icon: LayoutDashboard,
    group: 'operations',
    description: 'KPIs, trends and your queue at a glance.',
    component: lazy(() =>
      import('@/features/dashboard').then((m) => ({ default: m.DashboardPage })),
    ),
  },
  {
    id: 'approvals',
    feature: 'approvals_forms',
    label: 'Approvals',
    path: 'approvals',
    icon: ClipboardCheck,
    group: 'operations',
    description: 'Requests waiting for your approval, and the ones you decided.',
    badgeKey: 'pendingApprovals',
    component: lazy(() =>
      import('@/features/approvals').then((m) => ({ default: m.ApprovalListPage })),
    ),
    children: [
      {
        path: ':id',
        label: 'Approval',
        component: lazy(() =>
          import('@/features/approvals').then((m) => ({ default: m.ApprovalDetailPage })),
        ),
      },
    ],
  },
  {
    id: 'incidents',
    feature: 'service_desk',
    label: 'Incidents',
    path: 'incidents',
    icon: LifeBuoy,
    group: 'operations',
    description: 'Unplanned interruptions to a service.',
    badgeKey: 'openIncidents',
    // Reached from iTop's own Incident Management group and from the
    // dashboard's cross-links, rather than from a nav item of its own.
    hidden: true,
    component: lazy(() =>
      import('@/features/incidents').then((m) => ({ default: m.IncidentListPage })),
    ),
    children: [
      // `new` is declared before `:id` so it is matched as a literal rather
      // than parsed as an incident id.
      {
        path: 'new',
        label: 'New incident',
        component: lazy(() =>
          import('@/features/incidents').then((m) => ({ default: m.NewIncidentPage })),
        ),
      },
      {
        // An incident opens on the generic record screen: every field iTop
        // offers, plus the incident's own features as tabs.
        path: ':id',
        component: lazy(() =>
          import('@/features/incidents').then((m) => ({ default: m.IncidentRecordRedirect })),
        ),
      },
    ],
  },
  {
    id: 'team-queue',
    feature: 'service_desk',
    label: 'My team’s queue',
    path: 'team-queue',
    icon: Inbox,
    group: 'operations',
    description: 'Tickets sent to your teams that nobody has taken yet.',
    component: lazy(() => import('@/features/dispatch').then((m) => ({ default: m.TeamQueuePage }))),
  },
  {
    id: 'drafts',
    feature: 'service_desk',
    label: 'My drafts',
    path: 'drafts',
    icon: FilePen,
    group: 'operations',
    description: 'New incidents and requests you started and saved, to finish later.',
    component: lazy(() => import('@/features/ticket-handling').then((m) => ({ default: m.MyDraftsPage }))),
  },
  {
    id: 'time-logged',
    feature: 'service_desk',
    label: 'Time logged',
    path: 'time-logged',
    icon: Timer,
    group: 'operations',
    description: 'Time agents logged on incidents and requests, per agent and per ticket.',
    component: lazy(() => import('@/features/ticket-handling').then((m) => ({ default: m.TimeReportPage }))),
  },
  {
    id: 'cab',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'Awaiting CAB',
    path: 'cab',
    icon: CalendarCheck2,
    group: 'operations',
    description: 'Planned normal and emergency changes waiting for the Change Advisory Board.',
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.CabQueuePage }))),
  },
  {
    id: 'change-calendar',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'Change calendar',
    path: 'change-calendar',
    icon: CalendarDays,
    group: 'operations',
    description: 'Changes by planned dates, with clashes and blackout windows flagged.',
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.ChangeCalendarPage }))),
  },
  {
    id: 'pir-due',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'PIR due',
    path: 'pir-due',
    icon: FileCheck2,
    group: 'operations',
    description: 'Implemented changes still waiting for their post-implementation review.',
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.PirQueuePage }))),
  },
  {
    id: 'problem-trends',
    feature: 'problem',
    home: 'ProblemManagement',
    label: 'Problem trends',
    path: 'problem-trends',
    icon: Repeat,
    group: 'operations',
    description: 'Incidents that keep coming back, by service, CI or category.',
    component: lazy(() =>
      import('@/features/problems').then((m) => ({ default: m.ProblemTrendsPage })),
    ),
  },
  {
    id: 'sla',
    feature: 'service_levels',
    home: 'ServiceManagement',
    label: 'SLA dashboard',
    path: 'sla',
    icon: Timer,
    group: 'operations',
    description: 'Open tickets within target, at risk or breached, by team, priority and customer.',
    component: lazy(() => import('@/features/sla').then((m) => ({ default: m.SlaDashboardPage }))),
  },
  {
    id: 'records',
    feature: 'service_desk',
    label: 'Records',
    path: 'records',
    icon: Database,
    group: 'resources',
    description: 'Every record type, browsable and editable.',
    // The target of every iTop navigation entry; not a menu item itself.
    hidden: true,
    component: lazy(() =>
      import('@/features/records').then((m) => ({ default: m.RecordsIndexPage })),
    ),
    children: [
      {
        path: ':className',
        component: lazy(() =>
          import('@/features/records').then((m) => ({ default: m.RecordListPage })),
        ),
      },
      // `new` and `import` before `:id`, or they are matched as a record id.
      {
        path: ':className/import',
        label: 'Import',
        component: lazy(() =>
          import('@/features/records').then((m) => ({ default: m.RecordImportPage })),
        ),
      },
      {
        path: ':className/new',
        label: 'New record',
        component: lazy(() =>
          import('@/features/records').then((m) => ({ default: m.RecordNewPage })),
        ),
      },
      {
        path: ':className/:id',
        component: lazy(() =>
          import('@/features/records').then((m) => ({ default: m.RecordDetailPage })),
        ),
      },
    ],
  },
  {
    id: 'knowledge',
    feature: 'knowledge',
    home: 'ProblemManagement',
    label: 'Knowledge',
    path: 'knowledge',
    icon: BookOpen,
    group: 'resources',
    description: 'Knowledge articles: draft, review, publish, retire; what readers found helpful.',
    component: lazy(() => import('@/features/knowledge-base').then((m) => ({ default: m.KnowledgeListPage }))),
    children: [
      {
        path: ':kind/:id',
        label: 'Article',
        component: lazy(() => import('@/features/knowledge-base').then((m) => ({ default: m.KnowledgeArticlePage }))),
      },
    ],
  },
  {
    id: 'dashboards',
    // The standard overview dashboards are in every edition; custom queries are analytics.
    feature: 'service_desk',
    label: 'Dashboards',
    path: 'dashboards',
    icon: LayoutGrid,
    group: 'resources',
    description: 'Overview dashboards.',
    // Reached from the "Overview" entries in each module group.
    hidden: true,
    component: lazy(() =>
      import('@/features/itop-dashboards').then((m) => ({ default: m.DashboardViewPage })),
    ),
    children: [
      {
        path: ':id',
        component: lazy(() =>
          import('@/features/itop-dashboards').then((m) => ({ default: m.DashboardViewPage })),
        ),
      },
    ],
  },
  {
    id: 'modules',
    feature: 'service_desk',
    label: 'Modules',
    path: 'modules',
    icon: LayoutGrid,
    group: 'resources',
    description: 'All modules and what each provides.',
    // Reached from the 'All' link in the sidebar's iTop modules header.
    hidden: true,
    component: lazy(() =>
      import('@/features/navigation').then((m) => ({ default: m.ModulesIndexPage })),
    ),
  },
  {
    id: 'queries',
    feature: 'analytics',
    label: 'Queries',
    path: 'queries',
    icon: ListFilter,
    group: 'resources',
    description: 'Saved searches over any kind of record: run, export, share.',
    component: lazy(() => import('@/features/queries').then((m) => ({ default: m.QueryListPage }))),
    children: [
      // `:id/run` before `:id`, so the results are not read as an editor.
      {
        path: ':id/run',
        label: 'Results',
        component: lazy(() => import('@/features/queries').then((m) => ({ default: m.QueryRunPage }))),
      },
      {
        path: ':id',
        label: 'Query',
        component: lazy(() => import('@/features/queries').then((m) => ({ default: m.QueryEditorPage }))),
      },
    ],
  },
  {
    id: 'users',
    feature: 'service_desk',
    home: 'AdminTools',
    label: 'Users',
    path: 'users',
    icon: UsersRound,
    group: 'administration',
    description: 'Accounts, profiles and who may sign in.',
    adminOnly: true,
    component: lazy(() => import('@/features/users').then((m) => ({ default: m.UserListPage }))),
    children: [
      {
        path: ':id',
        label: 'User',
        component: lazy(() => import('@/features/users').then((m) => ({ default: m.UserEditorPage }))),
      },
    ],
  },
  {
    id: 'tenant-admin',
    feature: 'multi_org',
    home: 'AdminTools',
    label: 'Organisation admin',
    path: 'organisation',
    icon: Building2,
    group: 'administration',
    description: 'Your organisations, teams, branding and email domains.',
    adminOnly: true,
    component: lazy(() => import('@/features/tenant-admin').then((m) => ({ default: m.TenantAdminPage }))),
  },
  {
    id: 'notifications',
    feature: 'service_desk',
    home: 'AdminTools',
    label: 'Notifications',
    path: 'notifications',
    icon: BellRing,
    group: 'administration',
    description: 'Who gets an email when tickets are created, assigned or resolved.',
    adminOnly: true,
    component: lazy(() =>
      import('@/features/notifications').then((m) => ({ default: m.NotificationListPage })),
    ),
    children: [
      {
        path: ':id',
        label: 'Rule',
        component: lazy(() =>
          import('@/features/notifications').then((m) => ({ default: m.NotificationEditorPage })),
        ),
      },
    ],
  },
  {
    id: 'approval-rules',
    feature: 'approvals_forms',
    home: 'AdminTools',
    label: 'Approval rules',
    path: 'approval-rules',
    icon: UserCheck,
    group: 'administration',
    description: 'Which kinds of request need approval before work starts, and who approves them.',
    adminOnly: true,
    component: lazy(() =>
      import('@/features/approval-rules').then((m) => ({ default: m.ApprovalRuleListPage })),
    ),
    children: [
      {
        path: ':id',
        label: 'Rule',
        component: lazy(() =>
          import('@/features/approval-rules').then((m) => ({ default: m.ApprovalRuleEditorPage })),
        ),
      },
    ],
  },
  {
    id: 'request-forms',
    feature: 'approvals_forms',
    home: 'RequestManagement',
    label: 'Request forms',
    path: 'request-forms',
    icon: ClipboardList,
    group: 'administration',
    description: 'The extra questions each service asks when a request is raised.',
    adminOnly: true,
    component: lazy(() =>
      import('@/features/request-forms').then((m) => ({ default: m.RequestFormListPage })),
    ),
    children: [
      {
        path: ':scope/:id',
        label: 'Form',
        component: lazy(() =>
          import('@/features/request-forms').then((m) => ({ default: m.RequestFormEditorPage })),
        ),
      },
    ],
  },
  {
    id: 'data-import',
    feature: 'import_export',
    home: 'DataAdministration',
    label: 'Data import',
    path: 'data-import',
    icon: FileUp,
    group: 'administration',
    description: 'Load people, organisations, teams and CIs from CSV or Excel, and recurring sync feeds.',
    adminOnly: true,
    component: lazy(() => import('@/features/data-import').then((m) => ({ default: m.DataImportPage }))),
    children: [
      {
        path: 'sync-sources',
        label: 'Sync sources',
        component: lazy(() => import('@/features/data-import').then((m) => ({ default: m.SyncSourcesPage }))),
      },
      {
        path: 'sync-sources/:id',
        label: 'Sync source',
        component: lazy(() => import('@/features/data-import').then((m) => ({ default: m.SyncSourcePage }))),
      },
    ],
  },
  {
    id: 'service-levels',
    feature: 'service_levels',
    home: 'ServiceManagement',
    label: 'Service levels',
    path: 'service-levels',
    icon: Handshake,
    group: 'administration',
    description: 'SLA targets, SLAs, and the SLA each customer contract’s service runs under.',
    adminOnly: true,
    component: lazy(() => import('@/features/sla').then((m) => ({ default: m.ServiceLevelsPage }))),
  },
  {
    id: 'business-hours',
    feature: 'service_levels',
    home: 'ServiceManagement',
    label: 'Business hours',
    path: 'business-hours',
    icon: CalendarClock,
    group: 'administration',
    description: 'Open hours and holidays, so TTO and TTR count working time only.',
    adminOnly: true,
    component: lazy(() => import('@/features/sla').then((m) => ({ default: m.BusinessHoursPage }))),
  },
  {
    id: 'assignment-rules',
    feature: 'service_desk',
    home: 'IncidentManagement',
    label: 'Assignment rules',
    path: 'assignment-rules',
    icon: Route,
    group: 'administration',
    description: 'Which team a new ticket goes to, by service, subcategory, organization and category.',
    adminOnly: true,
    component: lazy(() => import('@/features/dispatch').then((m) => ({ default: m.AssignmentRulesPage }))),
  },
  {
    id: 'auto-close',
    feature: 'service_desk',
    home: 'IncidentManagement',
    label: 'Auto-close',
    path: 'auto-close',
    icon: CalendarX2,
    group: 'administration',
    description: 'When resolved tickets close by themselves, and the reminder the caller gets first.',
    adminOnly: true,
    component: lazy(() => import('@/features/auto-close').then((m) => ({ default: m.AutoClosePage }))),
  },
  {
    id: 'event-console',
    feature: 'service_desk',
    home: 'IncidentManagement',
    label: 'Event console',
    path: 'event-console',
    icon: BellRing,
    group: 'administration',
    description: 'Alerts from monitoring, grouped by fault, and the incident each fault feeds.',
    adminOnly: true,
    component: lazy(() => import('@/features/events').then((m) => ({ default: m.EventConsolePage }))),
  },
  {
    id: 'report-schedules',
    feature: 'service_desk',
    home: 'ServiceManagement',
    label: 'Scheduled reports',
    path: 'report-schedules',
    icon: Mail,
    group: 'administration',
    description: 'Built-in reports (SLA & volume, customer satisfaction, open backlog) emailed on a schedule.',
    adminOnly: true,
    component: lazy(() => import('@/features/reports').then((m) => ({ default: m.ReportSchedulesPage }))),
  },
  {
    id: 'change-rules',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'Change plan rules',
    path: 'change-rules',
    icon: ListChecks,
    group: 'administration',
    description: 'The plans each change type needs before it can be planned or implemented.',
    adminOnly: true,
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.ChangeRulesPage }))),
  },
  {
    id: 'change-risk',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'Change risk questions',
    path: 'change-risk',
    icon: Gauge,
    group: 'administration',
    description: 'The weighted questions that score a change’s risk, per change type.',
    adminOnly: true,
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.ChangeRiskPage }))),
  },
  {
    id: 'change-blackouts',
    feature: 'change',
    home: 'ChangeManagement',
    label: 'Change blackouts',
    path: 'change-blackouts',
    icon: CalendarOff,
    group: 'administration',
    description: 'Periods closed to changes, flagged on the change calendar.',
    adminOnly: true,
    component: lazy(() => import('@/features/changes').then((m) => ({ default: m.ChangeBlackoutsPage }))),
  },
  {
    id: 'knowledge-settings',
    feature: 'knowledge',
    home: 'ProblemManagement',
    label: 'Knowledge reviewers',
    path: 'knowledge-settings',
    icon: NotebookPen,
    group: 'administration',
    description: 'Who reviews knowledge articles, and how often published ones are reviewed again.',
    adminOnly: true,
    component: lazy(() => import('@/features/knowledge-base').then((m) => ({ default: m.KnowledgeSettingsPage }))),
  },
  {
    id: 'licence',
    feature: 'service_desk',
    home: 'AdminTools',
    label: 'Licence',
    path: 'licence',
    icon: KeyRound,
    group: 'administration',
    description: 'What your organisation bought, what it uses, and installing a new licence key.',
    adminOnly: true,
    component: lazy(() => import('@/features/licensing').then((m) => ({ default: m.LicencePage }))),
  },
  {
    id: 'licences',
    feature: 'service_desk',
    home: 'AdminTools',
    label: 'Licences',
    path: 'licences',
    icon: ScrollText,
    group: 'administration',
    description: 'The licence desk: every licence issued, issue, re-issue, revoke, renewals due.',
    adminOnly: true,
    operatorOnly: true,
    component: lazy(() => import('@/features/licensing').then((m) => ({ default: m.LicencesPage }))),
  },
  {
    id: 'audit',
    feature: 'audit_sync',
    home: 'AdminTools',
    label: 'Audit',
    path: 'audit',
    icon: ShieldCheck,
    group: 'administration',
    description: 'Data-quality checks on the CMDB: the records that fail them, and the checks themselves.',
    adminOnly: true,
    component: lazy(() => import('@/features/audit').then((m) => ({ default: m.AuditPage }))),
    children: [
      {
        path: 'categories/:id',
        label: 'Category',
        component: lazy(() => import('@/features/audit').then((m) => ({ default: m.CategoryEditorPage }))),
      },
      {
        path: 'rules/:id',
        label: 'Rule',
        component: lazy(() => import('@/features/audit').then((m) => ({ default: m.RuleEditorPage }))),
      },
    ],
  },
];

export const navGroups: NavGroup[] = ['operations', 'resources', 'administration'];

/**
 * Modules offered in the chrome: the sidebar and the Ctrl-K palette.
 *
 * Routing uses `modules` instead, because a hidden module still routes. Keep
 * these two separate — conflating them is how a reachable screen becomes
 * unreachable, or a hidden one reappears in a menu.
 */
/**
 * What the menus offer beyond `isAdmin` (`useMenuFilter`): the features the
 * edition includes when licensing enforces them (null or absent: all), and
 * whether this is a platform operator (operator-only pages).
 */
export interface EditionFilter {
  features?: ReadonlySet<Feature> | null;
  operator?: boolean;
}

const inEdition = (m: ModuleDefinition, filter: EditionFilter | undefined) =>
  (!filter?.features || filter.features.has(m.feature)) && (!m.operatorOnly || filter?.operator === true);

export function navigableModules(isAdmin = false, features?: EditionFilter) {
  return modules.filter((m) => !m.hidden && (!m.adminOnly || isAdmin) && inEdition(m, features));
}

export function modulesInGroup(group: NavGroup, isAdmin = false, features?: EditionFilter) {
  return navigableModules(isAdmin, features).filter((m) => m.group === group);
}

/** Pages listed on their own at the top of the sidebar. */
export function standaloneModules(isAdmin = false, features?: EditionFilter) {
  return navigableModules(isAdmin, features).filter((m) => !m.home);
}

/** Pages listed inside one sidebar module. */
export function modulesAtHome(home: string, isAdmin = false, features?: EditionFilter) {
  return navigableModules(isAdmin, features).filter((m) => m.home === home);
}

export function findModuleByPath(path: string) {
  return modules.find((m) => m.path === path);
}

/**
 * Is this in-app path backed by a registered module?
 *
 * Used by cross-links (a dashboard card's "View all →") so the UI never offers
 * a route to a module that hasn't been built. Links appear as modules land.
 */
export function isModuleRegistered(path: string) {
  const [, first] = path.split('?')[0].split('/');
  return modules.some((m) => m.path === first);
}

/** Where `/` lands. */
export const HOME_PATH = '/dashboard';
