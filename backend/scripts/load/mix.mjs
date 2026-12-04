/**
 * What a virtual user does: the weighted action mix of the load and soak tests
 * (PRF-02, PRF-03). Each action is one screen, i.e. the BFF calls that screen
 * makes, in parallel where the frontend makes them in parallel.
 *
 * The weights model an agent's working day (docs/performance-load-test.md,
 * "The mix"): mostly reading queues and tickets, some searching, about one
 * action in six a write. Portal users mostly look at their own requests.
 *
 * Every call has a class, which is what docs/performance-targets.md sets a p95
 * for: session, read, search, write, dashboard, bulk, signin.
 */

const WORDS = ['VPN', 'printer', 'email', 'laptop', 'password', 'network', 'outlook', 'access', 'slow', 'server'];

const pick = (rnd, xs) => xs[Math.floor(rnd() * xs.length)];
const enc = (v) => encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v));

/** Staff screens. `ctx` holds the shared pools (ids seen in earlier answers). */
export const AGENT_ACTIONS = [
  {
    name: 'home',
    weight: 8,
    calls: () => [
      ['dashboard 7d', 'dashboard', 'GET', '/api/dashboard/overview?range=7d'],
      ['nav counts', 'read', 'GET', '/api/nav/counts'],
      ['bell count', 'read', 'GET', '/api/me/notifications/count'],
      ['auth/me', 'session', 'GET', '/api/auth/me'],
    ],
  },
  {
    name: 'my queue',
    weight: 15,
    calls: () => [['incidents: assigned to me', 'read', 'GET', '/api/incidents?assignee=me&status=open,in_progress,pending&limit=25']],
  },
  {
    name: 'team list',
    weight: 14,
    calls: (rnd) => [['list UserRequest', 'read', 'GET', `/api/objects/UserRequest?limit=25&page=${1 + Math.floor(rnd() * 5)}`]],
    collect: 'UserRequest',
  },
  {
    name: 'open incidents',
    weight: 8,
    calls: () => [['list Incident open', 'read', 'GET', '/api/incidents?status=open,in_progress,pending&limit=25']],
    collect: 'Incident',
  },
  {
    name: 'open ticket',
    weight: 20,
    calls: (rnd, ctx) => {
      const t = ctx.anyTicket(rnd);
      if (!t) return [['list UserRequest', 'read', 'GET', '/api/objects/UserRequest?limit=25']];
      return [
        ['record detail', 'read', 'GET', `/api/objects/${t.cls}/${t.id}`],
        ['record history', 'read', 'GET', `/api/objects/${t.cls}/${t.id}/history`],
      ];
    },
  },
  {
    name: 'search',
    weight: 10,
    calls: (rnd) => [['search Incident', 'search', 'GET', `/api/objects/Incident?limit=25&q=${enc(pick(rnd, WORDS))}`]],
  },
  {
    name: 'advanced search',
    weight: 3,
    calls: () => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
      const criteria = [
        { field: 'status', op: 'in', values: ['assigned', 'pending'] },
        { field: 'start_date', op: 'gte', value: since },
      ];
      return [['advanced search UserRequest', 'search', 'GET', `/api/objects/UserRequest?limit=25&criteria=${enc(criteria)}`]];
    },
  },
  {
    name: 'picker',
    weight: 4,
    calls: (rnd) => [['picker caller', 'search', 'GET', `/api/meta/classes/UserRequest/fields/caller_id/options?q=${enc(pick(rnd, ['Sh', 'Ma', 'An', 'Ra', 'Jo']))}`]],
  },
  {
    name: 'add case-log entry',
    weight: 8,
    write: true,
    calls: (rnd, ctx) => {
      const id = ctx.openIncident(rnd);
      if (!id) return [];
      return [['incident: add log entry', 'write', 'POST', `/api/incidents/${id}/log`, { message: `Load test note ${Date.now()}` }]];
    },
  },
  {
    name: 'change urgency',
    weight: 3,
    write: true,
    calls: (rnd, ctx) => {
      const id = ctx.openIncident(rnd);
      if (!id) return [];
      return [['incident: update', 'write', 'PATCH', `/api/incidents/${id}`, { urgency: pick(rnd, ['2', '3', '4']) }]];
    },
  },
  {
    name: 'create incident',
    weight: 3,
    write: true,
    calls: (rnd) => [
      ['incident: create', 'write', 'POST', '/api/incidents', {
        title: `Load test: ${pick(rnd, WORDS)} issue`,
        description: 'Created by the load test (backend/scripts/load). Safe to close.',
        urgency: pick(rnd, ['3', '4']),
        impact: '3',
      }],
    ],
    created: 'Incident',
  },
  {
    name: 'dashboard 90d',
    weight: 1,
    calls: () => [['dashboard 90d', 'dashboard', 'GET', '/api/dashboard/overview?range=90d']],
  },
  {
    name: 'export',
    weight: 0.5,
    calls: () => {
      const since = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
      const criteria = [{ field: 'start_date', op: 'gte', value: since }];
      return [['export UserRequest 14d (csv)', 'bulk', 'GET', `/api/objects/UserRequest/export?format=csv&fields=ref,title,status,priority,start_date&criteria=${enc(criteria)}`]];
    },
  },
];

/** Portal (end-user) screens. */
export const PORTAL_ACTIONS = [
  {
    name: 'my open requests',
    weight: 40,
    calls: () => [['portal: my open requests', 'read', 'GET', '/api/portal/requests?state=open&page=1&limit=20']],
    collect: 'portal',
  },
  { name: 'catalogue', weight: 20, calls: () => [['portal: catalogue', 'read', 'GET', '/api/portal/catalog']] },
  {
    name: 'request detail',
    weight: 25,
    calls: (rnd, ctx) => {
      const id = ctx.portalRequest(rnd);
      return id ? [['portal: request detail', 'read', 'GET', `/api/portal/requests/${id}`]] : [];
    },
  },
  {
    name: 'new request',
    weight: 8,
    write: true,
    calls: (rnd) => [
      ['portal: create request', 'write', 'POST', '/api/portal/requests', {
        title: `Load test: ${pick(rnd, WORDS)} request`,
        description: 'Created by the load test (backend/scripts/load). Safe to close.',
        urgency: '4',
      }],
    ],
  },
  {
    name: 'comment',
    weight: 7,
    write: true,
    calls: (rnd, ctx) => {
      const id = ctx.portalRequest(rnd);
      return id ? [['portal: comment', 'write', 'POST', `/api/portal/requests/${id}/comments`, { message: `Load test comment ${Date.now()}` }]] : [];
    },
  },
];

/** Calls every staff VU makes on a timer, as the open app does (badge counts). */
export const AGENT_POLL = {
  everyMs: 60_000,
  calls: [
    ['poll: nav counts', 'read', 'GET', '/api/nav/counts'],
    ['poll: bell count', 'read', 'GET', '/api/me/notifications/count'],
  ],
};

/** p95 / p99 targets per class, from docs/performance-targets.md (ms). */
export const TARGETS = {
  session: { p95: 50, p99: 100 },
  read: { p95: 500, p99: 1000 },
  search: { p95: 800, p99: 1500 },
  write: { p95: 1000, p99: 2000 },
  signin: { p95: 1500, p99: 3000 },
  dashboard: { p95: 1500, p99: 2500 }, // 7-day; the 90-day call is held to 3 s below
  bulk: { p95: 10_000, p99: 20_000 },
};

/** Calls with their own target, tighter or looser than their class. */
export const CALL_TARGETS = {
  'dashboard 90d': { p95: 3000, p99: 5000 },
};

export const TIERS = {
  small: { agents: 50, portal: 20 },
  medium: { agents: 250, portal: 60 },
  large: { agents: 1000, portal: 200 },
};

/** Picks an action by weight. */
export function pickAction(actions, rnd, allowWrites) {
  const usable = allowWrites ? actions : actions.filter((a) => !a.write);
  const total = usable.reduce((s, a) => s + a.weight, 0);
  let r = rnd() * total;
  for (const a of usable) {
    r -= a.weight;
    if (r < 0) return a;
  }
  return usable[usable.length - 1];
}
