#!/usr/bin/env node
/**
 * A stand-in for the engine's rest.php, for load-testing the BFF on its own.
 *
 * It answers every REST verb the BFF uses with plausible objects, and models
 * the engine as a queue: each call holds one of --cores "CPU cores" for
 * --service-ms (the real engine spends ~100 ms of CPU per call on a free core,
 * docs/performance.md), so it saturates like the engine does: past
 * cores / service time calls a second, calls wait.
 *
 * What a run against it tells: how much the BFF itself costs (CPU, memory,
 * event-loop delay) at a tier's load, and where an engine of N cores starts
 * queueing. What it does not: anything about the real engine's or MySQL's
 * behaviour, or the correctness of answers. Use the real stack for that.
 *
 *   node scripts/load/fake-itop.mjs [--port 8199] [--cores 4] [--service-ms 100]
 *
 * Then a BFF with ITOP_BASE_URL=http://127.0.0.1:8199, AUTH_REQUIRED=true,
 * MFA_REQUIRED=off; any password is accepted. Logins containing "user" are
 * portal users, the others Support Agents.
 */

import { createServer } from 'node:http';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const PORT = Number(arg('port', '8199'));
const CORES = Number(arg('cores', '4'));
const SERVICE_MS = Number(arg('service-ms', '100'));

/** How many objects a class "has". */
const TOTALS = { UserRequest: 20_000, Incident: 18_000, Problem: 2_000, Change: 10_000, Ticket: 50_000, Person: 2_000, FunctionalCI: 10_000, Organization: 20, Team: 100, Service: 60, ServiceSubcategory: 240 };
const STATUSES = ['assigned', 'pending', 'new', 'assigned', 'resolved'];

// ---------- the engine as a queue of cores ----------
let busy = 0;
const waiting = [];
let served = 0;
let peakQueue = 0;
function withCore(work) {
  return new Promise((resolve) => {
    const start = () => {
      busy += 1;
      setTimeout(() => {
        busy -= 1;
        served += 1;
        resolve(work());
        const next = waiting.shift();
        if (next) next();
      }, SERVICE_MS * (0.8 + Math.random() * 0.4));
    };
    if (busy < CORES) start();
    else {
      waiting.push(start);
      peakQueue = Math.max(peakQueue, waiting.length);
    }
  });
}

// ---------- plausible objects ----------
const logins = new Map(); // user id -> login
const idOf = (login) => {
  let h = 7;
  for (const c of login) h = (h * 31 + c.charCodeAt(0)) % 900_000;
  const id = 1000 + h;
  logins.set(id, login);
  return id;
};
const pad = (n) => String(n).padStart(6, '0');
const date = (id) => {
  const d = new Date(Date.now() - (id % 90) * 86_400_000 - (id % 1440) * 60_000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

function value(cls, id, field, ctx) {
  if (field === 'id') return String(id);
  if (field === 'ref') return `${cls[0]}-${pad(id)}`;
  if (field === 'finalclass') return cls === 'Ticket' ? 'UserRequest' : cls;
  if (field === 'login') return ctx.login ?? logins.get(id) ?? `user${id}`;
  if (field === 'profile') return /user/.test(ctx.login ?? '') ? 'Portal user' : 'Support Agent';
  if (field === 'status') return cls === 'User' || cls.startsWith('User') && cls !== 'UserRequest' ? 'enabled' : STATUSES[id % STATUSES.length];
  if (field === 'operational_status') return 'ongoing';
  if (field === 'email') return `person${id}@example.test`;
  if (field === 'allowed_org_id' || field === 'org_id' || field === 'contactid') return '1';
  if (/^(public|private)_log$/.test(field)) return { entries: [] };
  if (/_list$/.test(field)) return [];
  if (/_id$/.test(field)) return String(1 + (id % 50));
  if (/_friendlyname$|_name$|^friendlyname$|^name$|^first_name$|^last_name$|^title$/.test(field)) return `${field.replace(/_.*/, '')} ${id}`;
  if (/date|_time$|^last_update$/.test(field)) return date(id);
  if (/^(priority|urgency|impact)$/.test(field)) return String(1 + (id % 4));
  if (/^(tto|ttr|sla)/.test(field)) return '0';
  return `${field} ${id}`;
}

function objects(cls, ids, fields, ctx) {
  const out = {};
  for (const id of ids) {
    const f = {};
    for (const name of fields) f[name] = value(cls, id, name, ctx);
    out[`${cls}::${id}`] = { code: 0, message: '', class: cls, key: String(id), fields: f };
  }
  return out;
}

function get(params) {
  const cls = String(params.class ?? 'Ticket');
  const key = params.key;
  const fieldsRaw = String(params.output_fields ?? 'id');
  const fields = fieldsRaw === '*' || fieldsRaw === '*+' ? ['id', 'name', 'friendlyname', 'status', 'ref', 'title'] : fieldsRaw.split(',').map((s) => s.trim()).filter(Boolean);
  const oql = typeof key === 'string' ? key : '';
  const ctx = {};
  // One object: a numeric key, an id condition, a login, a user's profiles/orgs.
  const login = /login\s*=\s*'([^']+)'/.exec(oql)?.[1];
  if (login) {
    ctx.login = login;
    return { objects: objects(cls, [idOf(login)], fields, ctx), total: 1 };
  }
  const userid = /userid\s*=\s*(\d+)/.exec(oql)?.[1];
  if (userid) {
    ctx.login = logins.get(Number(userid));
    return { objects: objects(cls, [Number(userid) * 10 + 1], fields, ctx), total: 1 };
  }
  const single = typeof key === 'number' || /^\d+$/.test(String(key)) ? Number(key) : Number(/\bid\s*=\s*(\d+)/.exec(oql)?.[1] ?? NaN);
  if (!Number.isNaN(single)) return { objects: objects(cls, [single], fields, ctx), total: 1 };
  // A set: filtered queries are smaller than the whole class.
  // Extension classes with serialized fields (approval schemes): none here.
  if (/^Approval/.test(cls)) return { objects: null, total: 0 };
  let total = TOTALS[cls] ?? 50;
  if (/WHERE/i.test(oql)) total = Math.max(1, Math.round(total / ((oql.match(/ AND /gi)?.length ?? 0) + 1) / 8));
  const limit = Number(params.limit ?? 0) || Math.min(total, 500);
  const page = Number(params.page ?? 1) || 1;
  const first = (page - 1) * limit;
  const ids = [];
  for (let i = first; i < Math.min(total, first + limit); i++) ids.push(total - i);
  return { objects: ids.length ? objects(cls, ids, fields, ctx) : null, total };
}

function handle(op, params) {
  switch (op) {
    case 'list_operations':
      return { code: 0, message: 'Operations: 0', version: '1.4', operations: [] };
    case 'core/check_credentials':
      return { code: 0, message: '', authorized: true };
    case 'core/get': {
      const r = get(params);
      return { code: 0, message: `Found: ${r.total}`, objects: r.objects };
    }
    case 'core/create':
    case 'core/update':
    case 'core/apply_stimulus': {
      const cls = String(params.class ?? 'Ticket');
      const id = op === 'core/create' ? 100_000 + served : Number(params.key) || 1;
      const fields = String(params.output_fields ?? 'id').split(',').map((s) => s.trim());
      return { code: 0, message: '', objects: objects(cls, [id], fields, {}) };
    }
    case 'core/delete':
      return { code: 0, message: 'Deleted: 0', objects: null };
    case 'core/get_related':
      return { code: 0, message: 'Scope: 0', objects: null, relations: {} };
    default:
      return { code: 1, message: `Fake engine: no ${op}` };
  }
}

/**
 * Answers are deterministic, so reads are built once and kept: building a
 * 2,000-row page takes this single thread tens of milliseconds, and without
 * the cache the stand-in, not the modelled cores, becomes the bottleneck.
 */
const cache = new Map();
function answer(op, payload) {
  if (op !== 'core/get') return JSON.stringify(handle(op, payload));
  const key = JSON.stringify([payload.class, payload.key, payload.output_fields, payload.limit, payload.page]);
  let text = cache.get(key);
  if (text === undefined) {
    text = JSON.stringify(handle(op, payload));
    if (cache.size >= 5_000) cache.delete(cache.keys().next().value);
    cache.set(key, text);
  }
  return text;
}

const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    if (req.url === '/stats') {
      // Calls served so far: the BFF's fan-out per screen is the difference.
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ served, busy, queued: waiting.length }));
      return;
    }
    if (req.url?.includes('export-v2.php')) {
      // A CSV download of 200 rows, after the time an export holds a core
      // (5 calls' worth): enough for the BFF's export path to run end to end.
      const text = await withCore(() => {
        const rows = ['"id","ref","title","status"'];
        for (let i = 1; i <= 200; i++) rows.push(`"${i}","R-${pad(i)}","title ${i}","${STATUSES[i % STATUSES.length]}"`);
        return rows.join('\r\n') + '\r\n';
      });
      await new Promise((r) => setTimeout(r, SERVICE_MS * 4));
      res.writeHead(200, { 'content-type': 'text/csv; charset=UTF-8', 'content-disposition': 'attachment; filename="export.csv"' }).end(text);
      return;
    }
    if (!req.url?.includes('rest.php')) {
      res.writeHead(404).end();
      return;
    }
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    let payload = {};
    try {
      payload = JSON.parse(form.get('json_data') ?? '{}');
    } catch {
      /* answered below */
    }
    const op = String(payload.operation ?? '');
    const text = await withCore(() => answer(op, payload));
    res.writeHead(200, { 'content-type': 'application/json' }).end(text);
  });
});
server.keepAliveTimeout = 65_000;
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Fake engine on http://127.0.0.1:${PORT}/webservices/rest.php: ${CORES} cores × ${SERVICE_MS} ms → at most ${Math.round((CORES * 1000) / SERVICE_MS)} calls/s`);
});
setInterval(() => {
  console.log(`[fake engine] served ${served}, busy ${busy}/${CORES}, queued ${waiting.length}, peak queue ${peakQueue}`);
  peakQueue = waiting.length;
}, 60_000).unref();
