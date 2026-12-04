import { resultToAppError, type CallOptions, type ItopClient } from "../../itop/client.js";
import type { ItopResult, ItopVerb } from "../../itop/types.js";
import type { FieldEncryptionService } from "./field-encryption.service.js";

type Params = Record<string, unknown>;

/**
 * The iTop client every service uses, with field encryption on top: the
 * marked fields of a create or update are encrypted before the call, and
 * every encrypted value in a read is decrypted after it. Sits above the
 * tenant guard, so the tenant a value is encrypted for is the request's.
 *
 * Not covered (docs/security/DPP-08-field-encryption.md): searching on an
 * encrypted field (iTop only sees ciphertext), iTop's own CSV import and
 * export (they carry ciphertext), and history entries iTop writes.
 */
export function encryptingClient(inner: ItopClient, service: () => FieldEncryptionService | undefined): ItopClient {
  const wrapper = {
    async callRaw<T extends ItopResult = ItopResult>(verb: ItopVerb, params: Params, options: CallOptions = {}): Promise<T> {
      const fe = service();
      if (!fe) return inner.callRaw<T>(verb, params, options);
      let sent = params;
      if ((verb === "core/create" || verb === "core/update") && typeof params["class"] === "string" && params["fields"]) {
        sent = { ...params, fields: await fe.encryptWrite(params["class"], params["fields"] as Params) };
      }
      const result = await inner.callRaw<T>(verb, sent, options);
      return fe.decryptResult(result);
    },
  };
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "callRaw") return wrapper.callRaw;
      if (prop === "call") {
        return async <T extends ItopResult = ItopResult>(verb: ItopVerb, params: Params, options: CallOptions = {}) => {
          const result = await wrapper.callRaw<T>(verb, params, options);
          if (result.code !== 0) throw resultToAppError(verb, result);
          return result;
        };
      }
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
