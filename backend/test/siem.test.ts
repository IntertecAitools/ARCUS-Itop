import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { describe, it } from "node:test";

import { runAs } from "../src/core/request-context.js";
import { MemorySignInAudit } from "../src/platform/auth/sign-in-audit.js";
import { fromSignInEntry } from "../src/platform/siem/events.js";
import { ForwardingSignInAudit, SiemExporter } from "../src/platform/siem/exporter.js";
import {
  cefHeader,
  cefValue,
  frame,
  headerField,
  priority,
  sdValue,
  toCef,
  toRfc5424,
  type FormatOptions,
  type SecurityEvent,
} from "../src/platform/siem/formats.js";
import { StreamSender, UdpSender, type LineSender } from "../src/platform/siem/sender.js";
import { siemConfigFromEnv, type SiemConfig, type SiemDestination } from "../src/platform/siem/siem.config.js";

const AT = Date.UTC(2026, 11, 4, 9, 30, 15, 123);

const options: FormatOptions = {
  hostname: "desk-prod-1",
  appName: "Arcus",
  vendor: "Intertec",
  version: "1.4.0",
  facility: 10,
  enterpriseId: 32473,
  procId: "4242",
};

const refused: SecurityEvent = {
  at: AT,
  name: "sign_in_refused",
  title: "Sign-in refused",
  severity: "warning",
  outcome: "failure",
  category: "authentication",
  user: "j.smith",
  userId: 17,
  method: "password",
  address: "203.0.113.9",
  tenant: "acme",
  detail: "wrong password",
};

describe("syslog RFC 5424", () => {
  it("writes header, structured data and message", () => {
    assert.equal(
      toRfc5424(refused, options),
      '<84>1 2026-12-04T09:30:15.123Z desk-prod-1 Arcus 4242 sign_in_refused ' +
        '[security@32473 category="authentication" outcome="failure" user="j.smith" userId="17" method="password" src="203.0.113.9" tenant="acme" detail="wrong password"] ' +
        "Sign-in refused: wrong password",
    );
  });

  it("computes PRI from facility and severity", () => {
    assert.equal(priority(10, "info"), 86);
    assert.equal(priority(10, "warning"), 84);
    assert.equal(priority(4, "alert"), 33);
    assert.equal(priority(16, "notice"), 133);
  });

  it("escapes structured-data values and keeps one line", () => {
    assert.equal(sdValue('a"b\\c]d'), 'a\\"b\\\\c\\]d');
    assert.equal(sdValue("x\ny\tz"), "x y z");
    const line = toRfc5424({ ...refused, detail: 'GET /x"] -> 403\nnext' }, options);
    assert.ok(!line.includes("\n"));
    assert.ok(line.includes('detail="GET /x\\"\\] -> 403 next"'));
  });

  it("header fields are printable ASCII, cut to length, '-' when empty", () => {
    assert.equal(headerField("my host", 255), "myhost");
    assert.equal(headerField("", 48), "-");
    assert.equal(headerField(undefined, 48), "-");
    assert.equal(headerField("Sérvice", 48), "Srvice");
    assert.equal(headerField("x".repeat(60), 48).length, 48);
  });

  it("leaves out fields the event does not have", () => {
    const line = toRfc5424({ ...refused, user: undefined, userId: undefined, address: undefined, tenant: undefined, detail: undefined }, options);
    assert.ok(line.endsWith('[security@32473 category="authentication" outcome="failure" method="password"] Sign-in refused'));
  });
});

describe("CEF", () => {
  it("writes the CEF header and extension after a syslog header", () => {
    assert.equal(
      toCef(refused, options),
      "<84>1 2026-12-04T09:30:15.123Z desk-prod-1 Arcus 4242 sign_in_refused - " +
        "CEF:0|Intertec|Arcus|1.4.0|sign_in_refused|Sign-in refused|6|" +
        "rt=1796376615123 cat=authentication act=sign_in_refused outcome=failure suser=j.smith suid=17 src=203.0.113.9 " +
        "cs1=acme cs1Label=Tenant cs2=password cs2Label=Method msg=wrong password dvchost=desk-prod-1",
    );
  });

  it("escapes header pipes and backslashes, extension equals, backslashes and line breaks", () => {
    assert.equal(cefHeader("a|b\\c"), "a\\|b\\\\c");
    assert.equal(cefValue("k=v\\w\r\nx"), "k\\=v\\\\w\\r\\nx");
    const line = toCef({ ...refused, detail: "a=b\nc|d" }, options);
    assert.ok(line.includes("msg=a\\=b\\nc|d"));
    assert.ok(!line.includes("\n"));
  });

  it("puts an IPv6 address in c6a2", () => {
    const line = toCef({ ...refused, address: "2001:db8::7" }, options);
    assert.ok(line.includes("c6a2=2001:db8::7 c6a2Label=Source IPv6 Address"));
    assert.ok(!line.includes(" src="));
  });

  it("maps severities to CEF 0-10", () => {
    const sev = (s: SecurityEvent["severity"]) => toCef({ ...refused, severity: s }, options).split("|")[6];
    assert.deepEqual([sev("info"), sev("notice"), sev("warning"), sev("alert")], ["3", "5", "6", "9"]);
  });
});

describe("framing", () => {
  it("octet counting counts bytes, not characters", () => {
    assert.equal(frame("abc", "octet"), "3 abc");
    assert.equal(frame("é", "octet"), "2 é");
  });
  it("newline framing ends each message with one line feed", () => {
    assert.equal(frame("a\nb", "newline"), "a b\n");
  });
});

describe("sign-in audit entries as security events", () => {
  it("names, rates and attributes them", () => {
    const e = fromSignInEntry(
      { at: AT, event: "break_glass_sign_in", login: "bg-1", method: "break-glass", address: "10.0.0.5" },
      "acme",
    );
    assert.deepEqual(e, {
      at: AT,
      name: "break_glass_sign_in",
      title: "Break-glass account signed in",
      severity: "alert",
      outcome: "success",
      category: "authentication",
      user: "bg-1",
      method: "break-glass",
      address: "10.0.0.5",
      tenant: "acme",
    });
    assert.equal(fromSignInEntry({ at: AT, event: "mfa_failed", login: "x", method: "password" }).outcome, "failure");
    const api = fromSignInEntry({ at: AT, event: "api_token_refused", login: "client-7", method: "admin" });
    assert.deepEqual([api.category, api.outcome, api.severity], ["integration", "failure", "warning"]);
  });
});

describe("siemConfigFromEnv", () => {
  const defaults = { appName: "Arcus", version: "1.0.0" };
  const files: Record<string, string> = {
    "/t.json": JSON.stringify({
      tenants: {
        acme: { host: "siem.acme.example", transport: "tcp", format: "cef" },
        globex: { host: "10.1.2.3", port: 6515, caFile: "/ca.pem" },
      },
    }),
    "/ca.pem": "-----BEGIN CERTIFICATE-----x",
  };
  const read = (p: string) => {
    if (!(p in files)) throw new Error(`ENOENT ${p}`);
    return files[p]!;
  };

  it("is off by default", () => {
    assert.equal(siemConfigFromEnv({}, defaults, read), undefined);
    assert.equal(siemConfigFromEnv({ SIEM_EXPORT: "off", SIEM_HOST: "x" }, defaults, read), undefined);
  });

  it("needs a destination when on", () => {
    assert.throws(() => siemConfigFromEnv({ SIEM_EXPORT: "on" }, defaults, read), /SIEM_HOST or SIEM_TENANTS_FILE/);
  });

  it("defaults to TLS on 6514 with octet counting, RFC 5424, facility authpriv", () => {
    const c = siemConfigFromEnv({ SIEM_EXPORT: "on", SIEM_HOST: "siem.example", SIEM_HOSTNAME: "h" }, defaults, read)!;
    assert.deepEqual(c.deployment, { host: "siem.example", port: 6514, transport: "tls", format: "rfc5424", framing: "octet" });
    assert.equal(c.facility, 10);
    assert.equal(c.enterpriseId, 32473);
    assert.equal(c.appName, "Arcus");
    assert.equal(c.hostname, "h");
  });

  it("UDP and TCP default to 514 and newline framing", () => {
    const c = siemConfigFromEnv({ SIEM_EXPORT: "on", SIEM_HOST: "s", SIEM_TRANSPORT: "udp", SIEM_FORMAT: "CEF" }, defaults, read)!;
    assert.deepEqual(c.deployment, { host: "s", port: 514, transport: "udp", format: "cef", framing: "newline" });
  });

  it("reads per-tenant destinations", () => {
    const c = siemConfigFromEnv({ SIEM_EXPORT: "on", SIEM_TENANTS_FILE: "/t.json" }, defaults, read)!;
    assert.equal(c.deployment, undefined);
    assert.deepEqual(c.tenants.acme, { host: "siem.acme.example", port: 514, transport: "tcp", format: "cef", framing: "newline" });
    assert.equal(c.tenants.globex!.ca, files["/ca.pem"]);
    assert.equal(c.tenants.globex!.port, 6515);
  });

  it("refuses what it cannot use", () => {
    const on = { SIEM_EXPORT: "on", SIEM_HOST: "s" };
    assert.throws(() => siemConfigFromEnv({ ...on, SIEM_TRANSPORT: "http" }, defaults, read), /transport must be one of/);
    assert.throws(() => siemConfigFromEnv({ ...on, SIEM_FORMAT: "leef" }, defaults, read), /format must be one of/);
    assert.throws(() => siemConfigFromEnv({ ...on, SIEM_PORT: "70000" }, defaults, read), /port must be an integer/);
    assert.throws(() => siemConfigFromEnv({ ...on, SIEM_TRANSPORT: "udp", SIEM_TLS_CA_FILE: "/ca.pem" }, defaults, read), /tls transport only/);
    assert.throws(() => siemConfigFromEnv({ ...on, SIEM_FACILITY: "24" }, defaults, read), /SIEM_FACILITY/);
    assert.throws(() => siemConfigFromEnv({ SIEM_EXPORT: "yes" }, defaults, read), /SIEM_EXPORT must be one of/);
    assert.throws(() => siemConfigFromEnv({ SIEM_EXPORT: "on", SIEM_TENANTS_FILE: "/missing.json" }, defaults, read), /SIEM_TENANTS_FILE/);
  });
});

class Capture implements LineSender {
  lines: string[] = [];
  send(line: string) {
    this.lines.push(line);
  }
  async close() {}
  stats() {
    return { sent: this.lines.length, dropped: 0, queued: 0, connected: true };
  }
}

function captured(config: SiemConfig) {
  const by = new Map<string, Capture>();
  const exporter = new SiemExporter(config, undefined, (dest) => {
    const c = new Capture();
    by.set(dest.host, c);
    return c;
  });
  return { exporter, by };
}

const dest = (host: string, format: SiemDestination["format"] = "rfc5424"): SiemDestination => ({
  host,
  port: 514,
  transport: "udp",
  format,
  framing: "newline",
});

const baseConfig = {
  hostname: "h",
  appName: "Arcus",
  vendor: "Intertec",
  version: "1",
  facility: 10,
  enterpriseId: 32473,
  queueLimit: 100,
};

describe("SiemExporter", () => {
  it("sends every event to the deployment and a tenant's events to that tenant only", () => {
    const { exporter, by } = captured({
      ...baseConfig,
      deployment: dest("soc"),
      tenants: { acme: dest("acme-siem", "cef"), globex: dest("globex-siem") },
    });
    exporter.export(refused); // acme
    exporter.export({ ...refused, tenant: undefined }); // platform
    exporter.export({ ...refused, tenant: "initech" }); // no SIEM of its own
    assert.equal(by.get("soc")!.lines.length, 3);
    assert.equal(by.get("acme-siem")!.lines.length, 1);
    assert.ok(by.get("acme-siem")!.lines[0]!.includes("CEF:0|"));
    assert.equal(by.get("globex-siem")!.lines.length, 0);
  });
});

describe("ForwardingSignInAudit", () => {
  it("stores the entry and exports it with the request's tenant", async () => {
    const { exporter, by } = captured({ ...baseConfig, deployment: dest("soc"), tenants: {} });
    const inner = new MemorySignInAudit(undefined, () => AT);
    const audit = new ForwardingSignInAudit(inner, exporter, () => AT);
    await runAs(
      undefined,
      () => audit.record({ event: "sign_in", login: "ana", method: "sso", address: "198.51.100.4" }),
      { id: "acme", name: "Acme", orgIds: [3] },
    );
    assert.equal((await audit.list({ limit: 10 })).length, 1);
    const line = by.get("soc")!.lines[0]!;
    assert.ok(line.startsWith("<86>1 2026-12-04T09:30:15.123Z h Arcus "));
    assert.ok(line.includes('user="ana"') && line.includes('tenant="acme"') && line.includes('method="sso"'));
  });

  it("still exports when the store fails", async () => {
    const { exporter, by } = captured({ ...baseConfig, deployment: dest("soc"), tenants: {} });
    const broken = {
      record: async () => {
        throw new Error("db down");
      },
      list: async () => [],
      ready: async () => {},
    };
    const audit = new ForwardingSignInAudit(broken, exporter, () => AT);
    await assert.rejects(audit.record({ event: "mfa_failed", login: "x", method: "password" }), /db down/);
    assert.equal(by.get("soc")!.lines.length, 1);
  });
});

describe("senders on a real socket", () => {
  it("UDP: one datagram per event", async () => {
    const server = createSocket("udp4");
    server.bind(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    const got = once(server, "message");
    const sender = new UdpSender({ host: "127.0.0.1", port, transport: "udp", format: "rfc5424", framing: "newline" });
    sender.send(toRfc5424(refused, options));
    const [msg] = (await got) as [Buffer];
    assert.equal(msg.toString("utf8"), toRfc5424(refused, options));
    await sender.close();
    server.close();
  });

  it("TCP: queues while the collector is down, then delivers framed messages in order", async () => {
    // Pick a free port, then leave it closed for the first attempt.
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = (probe.address() as AddressInfo).port;
    probe.close();
    await once(probe, "close");

    const sender = new StreamSender({ host: "127.0.0.1", port, transport: "tcp", format: "rfc5424", framing: "octet" }, 3);
    for (const n of [1, 2, 3, 4]) sender.send(`event ${n}`);
    // Give the first connection attempt time to fail.
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(sender.stats(), { sent: 0, dropped: 1, queued: 3, connected: false });

    let received = "";
    const server = createServer((socket: Socket) => socket.on("data", (d) => (received += d.toString("utf8"))));
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    sender.send("event 5"); // queue full again: event 2 goes
    // The retry comes after the 1 s backoff.
    const deadline = Date.now() + 5_000;
    while (!received.includes("event 5") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    assert.equal(received, "7 event 37 event 47 event 5");
    assert.equal(sender.stats().dropped, 2);
    await sender.close();
    server.close();
  });
});
