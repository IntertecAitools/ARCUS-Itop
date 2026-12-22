import assert from "node:assert/strict";
import { constants, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createPool } from "mysql2/promise";

import { createDbPool } from "../src/shared/mysql-pool.js";

/**
 * The sign-in a MySQL 8 server asks for when it does not remember the user,
 * as after every restart (caching_sha2_password, full authentication, no TLS).
 * mysql2 3.26 began to refuse it by default, and a release stopped on staging.
 * A database that already knows the user hides the problem, so a small server
 * that never does stands in for it here.
 */
const PASSWORD = "first-sign-in-1";
const NONCE = Buffer.from("abcdefghijklmnopqrst"); // 20 bytes
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = publicKey.export({ type: "spki", format: "pem" }).toString();

const zero = (text: string) => Buffer.from(`${text}\0`);
const u16 = (n: number) => Buffer.from([n & 0xff, (n >> 8) & 0xff]);

/** PROTOCOL_41, SECURE_CONNECTION, PLUGIN_AUTH, CONNECT_WITH_DB, TRANSACTIONS; no SSL. */
const CAPABILITIES = 0x1 | 0x8 | 0x200 | 0x2000 | 0x8000 | 0x80000;
const greeting = Buffer.concat([
  Buffer.from([10]),
  zero("8.4.13-test"),
  Buffer.from([1, 0, 0, 0]),
  NONCE.subarray(0, 8),
  Buffer.from([0]),
  u16(CAPABILITIES & 0xffff),
  Buffer.from([45]),
  u16(2),
  u16(CAPABILITIES >>> 16),
  Buffer.from([21]),
  Buffer.alloc(10),
  NONCE.subarray(8),
  Buffer.from([0]),
  zero("caching_sha2_password"),
]);
const OK = Buffer.from([0, 0, 0, 2, 0, 0, 0]);

function serve(socket: Socket, seen: string[]): void {
  const send = (seq: number, body: Buffer) =>
    socket.write(Buffer.concat([Buffer.from([body.length & 0xff, (body.length >> 8) & 0xff, 0, seq]), body]));
  let step: "greeted" | "switched" | "full" | "key" | "in" = "greeted";
  let buffered = Buffer.alloc(0);
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 4 && buffered.length >= 4 + buffered.readUIntLE(0, 3)) {
      const length = buffered.readUIntLE(0, 3);
      const seq = buffered[3]! + 1;
      const body = buffered.subarray(4, 4 + length);
      buffered = buffered.subarray(4 + length);
      if (step === "greeted") {
        step = "switched";
        send(seq, Buffer.concat([Buffer.from([0xfe]), zero("caching_sha2_password"), NONCE, Buffer.from([0])]));
      } else if (step === "switched") {
        step = "full"; // not remembered: ask for the password itself
        send(seq, Buffer.from([1, 4]));
      } else if (step === "full") {
        assert.deepEqual([...body], [2], "the client asks for the public key");
        seen.push("key asked for");
        step = "key";
        send(seq, Buffer.concat([Buffer.from([1]), Buffer.from(PEM)]));
      } else if (step === "key") {
        const plain = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING }, body);
        const password = Buffer.from(plain.map((b, i) => b ^ NONCE[i % NONCE.length]!)).toString();
        seen.push(password === `${PASSWORD}\0` ? "right password" : "wrong password");
        step = "in";
        send(seq, OK);
      } else {
        socket.end(); // COM_QUIT
      }
    }
  });
  send(0, greeting);
}

describe("createDbPool", () => {
  const seen: string[] = [];
  const server = createServer((socket) => serve(socket, seen));
  before(() => new Promise<void>((done) => server.listen(0, "127.0.0.1", done)));
  after(() => new Promise<void>((done) => server.close(() => done())));
  const target = () => ({
    host: "127.0.0.1",
    port: (server.address() as AddressInfo).port,
    user: "arcus_bff",
    password: PASSWORD,
    database: "arcus_bff",
    connectTimeout: 5_000,
  });

  it("signs in to a server that does not remember the user", async () => {
    seen.length = 0;
    const pool = createDbPool(target());
    try {
      (await pool.getConnection()).release();
      assert.deepEqual(seen, ["key asked for", "right password"]);
    } finally {
      await pool.end();
    }
  });

  it("is needed: a plain mysql2 pool is refused by its own default", async () => {
    seen.length = 0;
    const pool = createPool(target());
    try {
      await assert.rejects(pool.getConnection(), /allowPublicKeyRetrieval/);
      assert.deepEqual(seen, []);
    } finally {
      await pool.end();
    }
  });

  it("is the only way the source opens a MySQL connection", () => {
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const direct = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => /\bcreate(Pool|Connection|PoolCluster)\b[^;]*from "mysql2/.test(readFileSync(join(src, file), "utf8")))
      .map((file) => file.replaceAll("\\", "/"));
    assert.deepEqual(direct, ["shared/mysql-pool.ts"]);
  });
});
