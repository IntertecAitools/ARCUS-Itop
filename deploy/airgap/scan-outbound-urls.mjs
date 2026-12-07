#!/usr/bin/env node
// ARC-14: every absolute http(s) address in the code that runs in production
// (the web app, the BFF, the engine's start-up scripts), each either explained
// below or reported. Exit 1 on an address nobody has explained, so a new
// "phone home" cannot slip in unnoticed. CI runs it; so can you:
//
//   node deploy/airgap/scan-outbound-urls.mjs [--built frontend/dist]
//
// --built also scans a built web app (bundled third-party code included).
// This is the static half of "nothing calls the internet"; the runtime half is
// the egress NetworkPolicy (values-airgap.yaml) and check-no-egress.sh.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOTS = ["frontend/src", "frontend/index.html", "frontend/public", "frontend/nginx", "backend/src", "docker/itop-prod"];
const EXT = /\.(ts|tsx|js|mjs|cjs|html|conf|php|json|sh|tpl|css)$/;
const SKIP = /(\.test\.|\/test\/|__tests__|\.stories\.)/;

// host -> why it is not a runtime call to the internet (or when it is one).
const EXPLAINED = {
  "www.w3.org": "XML/SVG namespace identifiers; never fetched",
  "login.microsoftonline.com": "only when the customer configures Microsoft 365 mail intake (MAIL_INTAKE_OAUTH_*) or Entra single sign-on; goes through the proxy",
  "outlook.office365.com": "an OAuth scope name for Microsoft 365 mail intake, not an address that is called",
  "helpdesk.example.com": "documentation example",
  "graph.microsoft.com": "only with MAIL_OUTBOUND=graph or MAIL_INTAKE_SOURCE=graph (Microsoft 365 mail by Graph); goes through the proxy",
  "api.botframework.com": "only with TEAMS=on (Microsoft Teams bot); goes through the proxy",
  "login.botframework.com": "only with TEAMS=on (Teams bot token checks); goes through the proxy",
  "adaptivecards.io": "the $schema identifier inside a Teams card; never fetched",
  "www.standardwebhooks.com": "a link in a comment (webhook signature format)",
  "docs.clamav.net": "a link in a comment (virus scanner protocol)",
  "schemas.xmlsoap.org": "SAML claim type names (identifiers in the sign-in response); never fetched",
  "schemas.microsoft.com": "SAML claim type names (identifiers in the sign-in response); never fetched",
  "github.com": "a comment in the development-only mock service worker (not served in production builds)",
  "reactjs.org": "React error-message links in bundled code; never fetched",
  "react.dev": "React error-message links in bundled code; never fetched",
  "fb.me": "React error-message links in bundled code; never fetched",
  "reactrouter.com": "React Router warning links in bundled code; never fetched",
  "tailwindcss.com": "licence comment in the built stylesheet",
  // PDF export (jsPDF, html2canvas): licence and credit comments, plus one real
  // address: jsPDF's output("pdfobjectnewwindow") loads pdfobject from cdnjs.
  // Arcus never calls that output type (it saves the file), so nothing is fetched.
  "cdnjs.cloudflare.com": "jsPDF output('pdfobjectnewwindow') only, which Arcus never calls (exports use save())",
  "jspdf.default.namespaceuri": "an XML namespace identifier inside jsPDF; never fetched",
  "hertzen.com": "html2canvas credit comment",
  "html2canvas.hertzen.com": "html2canvas credit comment",
  "opensource.org": "licence comment in bundled code",
  "www.cs.cmu.edu": "credit comment in jsPDF",
  "www.fpdf.org": "credit comment in jsPDF",
  "www.myersdaily.org": "credit comment in jsPDF",
  "www.phpied.com": "credit comment in jsPDF",
};
const EXAMPLE = /(^|\.)(example\.(com|org|net)|example|invalid|test|localhost)$/;

const args = process.argv.slice(2);
const built = args.includes("--built") ? args[args.indexOf("--built") + 1] : undefined;
const roots = [...ROOTS, ...(built ? [built] : [])];

function* walk(p) {
  if (!existsSync(p)) return;
  if (statSync(p).isFile()) return yield p;
  for (const e of readdirSync(p)) {
    if (e === "node_modules" || e.startsWith(".")) continue;
    yield* walk(join(p, e));
  }
}

const URL_RE = /https?:\/\/([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const found = new Map();
for (const r of roots) {
  for (const file of walk(resolve(root, r))) {
    const rel = relative(root, file).replaceAll("\\", "/");
    if (!EXT.test(file) || (SKIP.test(rel) && !(built && rel.startsWith(built)))) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(URL_RE)) {
      const host = m[1].toLowerCase();
      if (!found.has(host)) found.set(host, new Set());
      found.get(host).add(rel);
    }
  }
}

let unexplained = 0;
for (const [host, files] of [...found].sort()) {
  const why = EXPLAINED[host] ?? (EXAMPLE.test(host) ? "reserved example/test name" : undefined);
  if (!why) unexplained += 1;
  console.log(`${why ? "ok  " : "NEW "} ${host}  — ${why ?? "not explained: add it to EXPLAINED with the reason, or remove the call"}`);
  if (!why) for (const f of files) console.log(`       ${f}`);
}
console.log(`\n${found.size} host(s), ${unexplained} unexplained`);
process.exit(unexplained ? 1 : 0);
