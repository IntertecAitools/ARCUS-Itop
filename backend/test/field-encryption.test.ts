import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";

import { fieldEncryptionFromEnv } from "../src/config/product-env.js";
import { runAs } from "../src/core/request-context.js";
import {
  FieldCipher,
  isEncrypted,
  KmsKeyProvider,
  LocalKeyProvider,
  type KmsLike,
} from "../src/platform/field-encryption/field-crypto.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { getResponse } from "./helpers.js";
import { defaultFake, tenantApp } from "./product-helpers.js";

const kek = () => new LocalKeyProvider("k1", randomBytes(32));

describe("field encryption (DPP-08): the cipher", () => {
  it("round-trips, uses a fresh IV, and keeps plain text readable", async () => {
    const cipher = new FieldCipher(kek(), new MemoryDocStore());
    const a = await cipher.encrypt("acme", "+971 50 123 4567");
    const b = await cipher.encrypt("acme", "+971 50 123 4567");
    assert.ok(isEncrypted(a));
    assert.notEqual(a, b);
    assert.match(a, /^enc:v1:acme\.d1:/);
    assert.equal(await cipher.decrypt(a), "+971 50 123 4567");
    assert.equal(await cipher.decrypt("plain"), "plain");
  });

  it("stores the data key only wrapped, and a new process can open old values", async () => {
    const store = new MemoryDocStore();
    const provider = kek();
    const token = await new FieldCipher(provider, store).encrypt("acme", "secret");
    const ring = await store.get<{ keys: { wrapped: string }[] }>("", "field-dek", "acme");
    assert.equal(ring?.body.keys.length, 1);
    assert.ok(!JSON.stringify(ring).includes("secret"));
    assert.equal(await new FieldCipher(provider, store).decrypt(token), "secret");
    // Another KEK cannot unwrap it.
    await assert.rejects(new FieldCipher(kek(), store).decrypt(token));
  });

  it("detects tampering and binds a value to its tenant", async () => {
    const cipher = new FieldCipher(kek(), new MemoryDocStore());
    const token = await cipher.encrypt("acme", "secret");
    const flipped = token.slice(0, -3) + (token.at(-3) === "A" ? "B" : "A") + token.slice(-2);
    await assert.rejects(cipher.decrypt(flipped));
    await cipher.encrypt("globex", "x");
    await assert.rejects(cipher.decrypt(token.replace("acme.d1", "globex.d1")));
  });

  it("refuses a value whose authentication tag was cut short", async () => {
    const cipher = new FieldCipher(kek(), new MemoryDocStore());
    const token = await cipher.encrypt("acme", "secret");
    const [head, b64] = [token.slice(0, token.lastIndexOf(":") + 1), token.slice(token.lastIndexOf(":") + 1)];
    const raw = Buffer.from(b64, "base64url");
    // Drop 12 of the 16 tag bytes: a 4-byte tag must not be accepted.
    await assert.rejects(cipher.decrypt(head + raw.subarray(0, raw.length - 12).toString("base64url")));
    await assert.rejects(cipher.decrypt(head + Buffer.alloc(4).toString("base64url")), /damaged/);
  });

  it("rotation: new values use the new key, old ones still open", async () => {
    const cipher = new FieldCipher(kek(), new MemoryDocStore());
    const old = await cipher.encrypt("acme", "one");
    assert.equal(await cipher.rotate("acme"), "d2");
    const fresh = await cipher.encrypt("acme", "two");
    assert.match(fresh, /acme\.d2:/);
    assert.equal(await cipher.decrypt(old), "one");
    assert.deepEqual((await cipher.keys("acme")).map((k) => k.id), ["d1", "d2"]);
  });

  it("the KMS provider wraps through KMS with the tenant in the encryption context", async () => {
    const seen: Record<string, string>[] = [];
    const fakeKms: KmsLike = {
      async encrypt(i) {
        seen.push(i.EncryptionContext);
        return { CiphertextBlob: Buffer.from(i.Plaintext).reverse() };
      },
      async decrypt(i) {
        seen.push(i.EncryptionContext);
        return { Plaintext: Buffer.from(i.CiphertextBlob).reverse() };
      },
    };
    const store = new MemoryDocStore();
    const token = await new FieldCipher(new KmsKeyProvider("arn:aws:kms:x", fakeKms), store).encrypt("acme", "hi");
    assert.equal(await new FieldCipher(new KmsKeyProvider("arn:aws:kms:x", fakeKms), store).decrypt(token), "hi");
    assert.deepEqual(seen[0], { purpose: "arcus-field-dek", tenant: "acme" });
    assert.equal(seen.length, 2);
  });

  it("reads its key from the environment", () => {
    assert.equal(fieldEncryptionFromEnv({}), undefined);
    assert.throws(() => fieldEncryptionFromEnv({ FIELD_ENCRYPTION_KEY: "c2hvcnQ=" }), /32 bytes/);
    const local = fieldEncryptionFromEnv({ FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
    assert.equal(local?.kind, "local");
    assert.throws(() => fieldEncryptionFromEnv({ FIELD_ENCRYPTION_KMS_KEY_ID: "k" }), /REGION/);
    assert.equal(fieldEncryptionFromEnv({ FIELD_ENCRYPTION_KMS_KEY_ID: "k", AWS_REGION: "me-central-1" })?.kind, "kms");
  });
});

describe("field encryption (routes and the client)", async () => {
  const fake = defaultFake();
  const stored = new Map<string, Record<string, unknown>>();
  fake.on("core/create", (p) => {
    stored.set(String(p["class"]), { ...(p["fields"] as Record<string, unknown>) });
    return getResponse([{ class: String(p["class"]), id: 77, fields: p["fields"] as Record<string, unknown> }]);
  });
  fake.on("core/get", (p) => {
    if (p["class"] === "Organization") return getResponse([{ class: "Organization", id: 10, fields: { name: "Acme HQ", org_id: 10 } }]);
    return p["class"] === "Person" && stored.has("Person")
      ? getResponse([{ class: "Person", id: 77, fields: { ...stored.get("Person")!, org_id: 10 } }])
      : getResponse([]);
  });
  const { send, ann, root, services } = await tenantApp({ fake, build: { fieldKeyProvider: kek() } });

  it("refuses to mark fields while the flag is off, and checks the fields", async () => {
    const off = await send("PUT", "/api/admin/field-encryption", ann, { fields: [{ className: "Person", field: "employee_number" }] });
    assert.equal(off.statusCode, 403);
    assert.equal((off.json() as { error: { code: string } }).error.code, "FEATURE_OFF");
    await send("PUT", "/api/admin/feature-flags/acme", root, { flags: { field_encryption: true } });
    const bad = await send("PUT", "/api/admin/field-encryption", ann, { fields: [{ className: "Person", field: "org_id" }] });
    assert.equal(bad.statusCode, 400);
    const candidates = (await send("GET", "/api/admin/field-encryption/candidates/Person", ann)).json() as { fields: { field: string }[] };
    assert.ok(candidates.fields.some((f) => f.field === "employee_number"));
  });

  it("encrypts a marked field on the way into iTop and decrypts it on the way out", async () => {
    const ok = await send("PUT", "/api/admin/field-encryption", ann, { fields: [{ className: "Person", field: "employee_number" }] });
    assert.equal(ok.statusCode, 200);
    const tenant = { id: "acme", name: "Acme", orgIds: [10, 11] };
    await runAs(undefined, () => services.client.call("core/create", { class: "Person", fields: { name: "Pat", employee_number: "E-555-0100", org_id: 10 } }), tenant);
    const raw = stored.get("Person")!;
    assert.ok(isEncrypted(raw["employee_number"]));
    assert.equal(raw["name"], "Pat");
    const read = await runAs(undefined, () => services.client.call("core/get", { class: "Person", key: 77, output_fields: "*" }), tenant);
    const fields = Object.values(read.objects!)[0]!.fields as Record<string, unknown>;
    assert.equal(fields["employee_number"], "E-555-0100");
    const view = (await send("GET", "/api/admin/field-encryption", ann)).json() as { available: boolean; enabled: boolean; fields: unknown[]; keys: unknown[] };
    assert.equal(view.available, true);
    assert.equal(view.enabled, true);
    assert.equal(view.fields.length, 1);
    assert.equal(view.keys.length, 1);
  });
});
