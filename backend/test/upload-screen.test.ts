import assert from "node:assert/strict";
import { createServer, type Server } from "node:net";
import { after, before, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { uploadPolicy } from "../src/config/security-env.js";
import { AppError } from "../src/core/errors.js";
import { ClamdScanner, UploadScreen } from "../src/modules/attachments/upload-screen.js";
import { FakeItopClient, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

/**
 * SEC-13: uploads are held to a type allow-list, programs in disguise are
 * refused, and with UPLOAD_SCAN=clamav every file goes through ClamAV first.
 *
 * The EICAR test file is assembled at run time, so no file in the repository
 * trips a virus scanner on a developer's machine.
 */
const EICAR = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join("");

/** A stand-in clamd speaking INSTREAM: finds EICAR, like the real one. */
function fakeClamd(): Promise<{ server: Server; port: number; streams: number[] }> {
  const streams: number[] = [];
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data]);
      const command = "zINSTREAM\0";
      if (buffer.length < command.length + 4) return;
      let offset = command.length;
      const parts: Buffer[] = [];
      for (;;) {
        if (buffer.length < offset + 4) return;
        const size = buffer.readUInt32BE(offset);
        if (size === 0) break;
        if (buffer.length < offset + 4 + size) return;
        parts.push(buffer.subarray(offset + 4, offset + 4 + size));
        offset += 4 + size;
      }
      const content = Buffer.concat(parts);
      streams.push(content.length);
      socket.end(content.includes(EICAR) ? "stream: Win.Test.EICAR_HDB-1 FOUND\0" : "stream: OK\0");
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as { port: number }).port, streams })));
}

const file = (filename: string, content: string | Buffer) => ({ filename, mimeType: "application/octet-stream", content: Buffer.from(content) });

describe("upload type allow-list", () => {
  const screen = new UploadScreen(uploadPolicy({}));

  it("accepts business files and refuses programs, scripts and pages", async () => {
    for (const name of ["report.pdf", "screen.PNG", "logs.zip", "notes.txt", "sheet.xlsx", "mail.eml"]) {
      await screen.check(file(name, "plain bytes"));
    }
    for (const name of ["setup.exe", "run.bat", "x.ps1", "page.html", "a.svg", "lib.dll", "tool.js", "noextension", "macro.docm"]) {
      await assert.rejects(screen.check(file(name, "x")), (e: unknown) => e instanceof AppError && e.status === 415, name);
    }
  });

  it("refuses a program renamed to look like a document", async () => {
    for (const content of [Buffer.from("MZ\x90\x00rest", "latin1"), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]), Buffer.from("#!/bin/sh\nrm -rf /")]) {
      await assert.rejects(screen.check(file("invoice.pdf", content)), /cannot be attached/);
    }
  });

  it("takes its list from UPLOAD_ALLOWED_TYPES", async () => {
    const custom = new UploadScreen(uploadPolicy({ UPLOAD_ALLOWED_TYPES: ".pdf, CAD" }));
    await custom.check(file("drawing.cad", "x"));
    await assert.rejects(custom.check(file("photo.png", "x")), /cannot be attached/);
  });
});

describe("malware scanning with ClamAV (clamd INSTREAM)", () => {
  let clamd: Awaited<ReturnType<typeof fakeClamd>>;
  before(async () => {
    clamd = await fakeClamd();
  });
  after(() => clamd.server.close());

  const policy = (extra: Record<string, string> = {}) =>
    uploadPolicy({ UPLOAD_SCAN: "clamav", CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: String(clamd.port), CLAMAV_TIMEOUT_MS: "2000", ...extra });

  it("is off by default", () => {
    assert.equal(uploadPolicy({}).scan, "off");
  });

  it("refuses the EICAR test file and lets a clean file through", async () => {
    const screen = new UploadScreen(policy());
    await assert.rejects(screen.check(file("eicar.txt", EICAR)), (e: unknown) => e instanceof AppError && /EICAR/.test(e.message) && e.status === 400);
    await screen.check(file("clean.txt", "nothing to see"));
    // Large files go in several chunks.
    await screen.check(file("big.pdf", Buffer.alloc(300 * 1024, 65)));
    assert.equal(clamd.streams.at(-1), 300 * 1024);
  });

  it("refuses the upload when the scanner is down, unless told to allow it", async () => {
    const down = { UPLOAD_SCAN: "clamav", CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: "1", CLAMAV_TIMEOUT_MS: "500" };
    await assert.rejects(new UploadScreen(uploadPolicy(down)).check(file("a.txt", "x")), (e: unknown) => e instanceof AppError && e.code === "upstream_unavailable");
    await new UploadScreen(uploadPolicy({ ...down, UPLOAD_SCAN_ON_ERROR: "allow" })).check(file("a.txt", "x"));
  });

  it("works against a real clamd when CLAMAV_TEST_HOST is set (owner to run)", { skip: !process.env["CLAMAV_TEST_HOST"] }, async () => {
    const scanner = new ClamdScanner({ host: process.env["CLAMAV_TEST_HOST"]!, port: Number(process.env["CLAMAV_TEST_PORT"] ?? 3310), timeoutMs: 30_000 });
    assert.deepEqual(await scanner.scan(Buffer.from("clean")), { clean: true });
    const verdict = await scanner.scan(Buffer.from(EICAR));
    assert.equal(verdict.clean, false);
  });
});

describe("upload routes run the screen before anything is stored", async () => {
  const clamd = await fakeClamd();
  after(() => clamd.server.close());
  const fake = new FakeItopClient();
  const schema = sampleSchema();
  const { app } = buildApp(
    { ...testConfig(), uploads: uploadPolicy({ UPLOAD_SCAN: "clamav", CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: String(clamd.port) }) },
    { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema) },
  );
  after(() => app.close());

  function multipart(filename: string, content: string) {
    const boundary = "----arcus-test";
    const payload =
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n` +
      `${content}\r\n--${boundary}--\r\n`;
    return { payload, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
  }

  it("refuses a disallowed type with 415 and EICAR with 400, calling the engine for neither", async () => {
    const exe = await app.inject({ method: "POST", url: "/api/objects/UserRequest/7/attachments", ...multipart("tool.exe", "MZ") });
    assert.equal(exe.statusCode, 415);
    const virus = await app.inject({ method: "POST", url: "/api/objects/UserRequest/7/attachments", ...multipart("readme.txt", EICAR) });
    assert.equal(virus.statusCode, 400);
    assert.match(virus.json().error.message, /malware scanner found/);
    assert.equal(fake.calls.length, 0, "nothing reached the engine");
  });
});
