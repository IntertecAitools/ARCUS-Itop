import type { LicenceDeskParts, LicenceService } from "../licensing/index.js";
import type { Edition } from "../licensing/editions.js";
import { issueAndRegister } from "../licensing/issuer/desk.js";
import type { IssueRequest } from "../licensing/issuer/issue.js";
import type { LicenceIssuer } from "./orders.service.js";

/**
 * Orders and evaluations issue their licences through the licence desk:
 * the same register and signer as the operator's Licences page, a SaaS
 * licence bound to the tenant, installed for it straight away. Undefined
 * when this server cannot sign (no LICENCE_SIGNER): the order then records
 * that the licence is still to be issued.
 */
export function deskIssuer(licensing: LicenceService | undefined, desk: LicenceDeskParts | undefined): LicenceIssuer | undefined {
  if (!licensing || !desk?.signer) return undefined;
  const signer = desk.signer;
  return {
    async issue(i) {
      const req: IssueRequest = {
        customer: i.customer,
        orderRef: i.orderRef,
        type: i.type,
        ...(i.type === "subscription" ? { termYears: i.termYears } : {}),
        order: { edition: i.edition as Edition, deployment: "saas", agents: i.agents, concurrentSeats: 0, ciPacks: 0, aiPacks: 0, storagePacks: 0 },
        binding: `tenant:${i.tenantId}`,
        validFrom: i.validFrom,
      };
      const issued = await issueAndRegister(desk.register, signer, req, { by: i.by, reason: i.type === "evaluation" ? "evaluation tenant" : "order" });
      if (licensing.settings.tenancy) await licensing.install(i.tenantId, issued.text, i.by, true);
      return { licenceId: issued.entry.licenceId, expiresAt: issued.entry.expiresAt };
    },
  };
}
