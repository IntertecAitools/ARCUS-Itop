#!/usr/bin/env node
// ARC-15 check, no network needed: proves the BFF's runtime (Node 24) sends its
// outbound HTTPS calls through HTTPS_PROXY when NODE_USE_ENV_PROXY=1, skips it
// for NO_PROXY names, and trusts a customer CA given in NODE_EXTRA_CA_CERTS.
//
//   node deploy/airgap/test-node-proxy-ca.mjs            (needs openssl on PATH)
//
// The "proxy" here records CONNECT requests and refuses them, so nothing leaves
// the machine. The Claude SDK check runs when backend/node_modules is installed.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const backend = resolve(here, "../../backend");
const dir = mkdtempSync(join(tmpdir(), "arcus-proxy-ca-"));
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures += 1;
};

// A private CA and a server certificate for "localhost" signed by it.
const ossl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
ossl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=Arcus Test Customer CA", "-keyout", "ca.key", "-out", "ca.crt");
ossl("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-keyout", "srv.key", "-out", "srv.csr");
writeFileSync(join(dir, "ext.cnf"), "subjectAltName=DNS:localhost,IP:127.0.0.1\n");
ossl("x509", "-req", "-in", "srv.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", "ext.cnf", "-out", "srv.crt");

const tlsServer = createHttpsServer(
  { key: readFileSync(join(dir, "srv.key")), cert: readFileSync(join(dir, "srv.crt")) },
  (_req, res) => res.end("ok-from-customer-tls"),
);
const connects = [];
const proxy = createHttpServer((req, res) => {
  connects.push(`GET ${req.url}`);
  res.writeHead(502).end();
});
proxy.on("connect", (req, socket) => {
  connects.push(`CONNECT ${req.url}`);
  socket.end("HTTP/1.1 502 Refused by test proxy\r\n\r\n");
});
await new Promise((r) => tlsServer.listen(0, "127.0.0.1", r));
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const tlsPort = tlsServer.address().port;
const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;

// Each probe runs in a child Node with the env the chart sets (async: the
// servers above live in this process and must keep answering).
function probe(code, env) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
      cwd: backend,
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill(), 30_000);
    child.on("close", () => {
      clearTimeout(timer);
      done(out.trim());
    });
  });
}
const proxyEnv = { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, NO_PROXY: "localhost,127.0.0.1,.svc", NODE_USE_ENV_PROXY: "1" };

// 1. fetch() to an outside name goes to the proxy.
connects.length = 0;
await probe(`try { await fetch("https://login.example-idp.test/x"); } catch (e) { console.log("err", e.cause?.code ?? e.message); }`, proxyEnv);
check("fetch() uses HTTPS_PROXY", connects.some((c) => c.startsWith("CONNECT login.example-idp.test:443")), connects.join("; "));

// 2. node:https (Bedrock SDK, some libraries) goes to the proxy too.
connects.length = 0;
await probe(`import https from "node:https"; await new Promise(r => https.get("https://licence.example-vendor.test/", () => r()).on("error", () => r()));`, proxyEnv);
check("https.get() uses HTTPS_PROXY", connects.some((c) => c.startsWith("CONNECT licence.example-vendor.test:443")), connects.join("; "));

// 3. Without NODE_USE_ENV_PROXY the proxy is ignored (why the chart sets it).
connects.length = 0;
await probe(`try { await fetch("https://login.example-idp.test/x", { signal: AbortSignal.timeout(3000) }); } catch {}`, { ...proxyEnv, NODE_USE_ENV_PROXY: "" });
check("without NODE_USE_ENV_PROXY=1 Node ignores the proxy", connects.length === 0, connects.join("; "));

// 4. NO_PROXY names are called directly, and the customer CA is trusted.
connects.length = 0;
const direct = await probe(`const r = await fetch("https://localhost:${tlsPort}/"); console.log(await r.text());`, {
  ...proxyEnv,
  NODE_EXTRA_CA_CERTS: join(dir, "ca.crt"),
});
check("NO_PROXY name skips the proxy", connects.length === 0, connects.join("; "));
check("NODE_EXTRA_CA_CERTS trusts the customer CA", direct.includes("ok-from-customer-tls"), direct.slice(0, 120));

// 5. ...and without the CA the same call is refused.
const noCa = await probe(`try { await fetch("https://localhost:${tlsPort}/"); console.log("accepted"); } catch (e) { console.log("refused", e.cause?.code); }`, proxyEnv);
check("without the customer CA the certificate is refused", noCa.startsWith("refused"), noCa.slice(0, 120));

// 6. The Claude SDK (AI drafting) follows the proxy.
if (existsSync(join(backend, "node_modules/@anthropic-ai/sdk"))) {
  connects.length = 0;
  await probe(
    `import Anthropic from "@anthropic-ai/sdk"; try { await new Anthropic({ apiKey: "test", maxRetries: 0 }).models.list(); } catch (e) { console.log(e.constructor.name); }`,
    proxyEnv,
  );
  check("Claude SDK uses HTTPS_PROXY", connects.some((c) => c.startsWith("CONNECT api.anthropic.com:443")), connects.join("; "));
  connects.length = 0;
  await probe(
    `import Anthropic from "@anthropic-ai/sdk"; try { await new Anthropic({ apiKey: "test", maxRetries: 0, baseURL: "https://localhost:${tlsPort}" }).models.list(); } catch (e) { console.log(e.constructor.name); }`,
    { ...proxyEnv, NODE_EXTRA_CA_CERTS: join(dir, "ca.crt") },
  );
  check("Claude SDK with RCA_AI_BASE_URL reaches an in-network gateway directly", connects.length === 0, connects.join("; "));
} else {
  console.log("SKIP  Claude SDK checks (run npm ci in backend/)");
}

tlsServer.close();
proxy.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
