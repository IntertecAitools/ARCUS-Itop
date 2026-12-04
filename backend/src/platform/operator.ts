import { AppError } from "../core/errors.js";
import { currentCaller, currentTenant, type Caller } from "../core/request-context.js";

/**
 * Who runs the platform itself (not one customer of it): an administrator
 * on the platform's own address. With tenancy on that is one of
 * TENANCY_PLATFORM_LOGINS with no tenant bound; with tenancy off, any
 * administrator. Without sign-in (development, tests) the BFF acts as its
 * own operator, as it acts as its own administrator elsewhere.
 */
export interface OperatorPolicy {
  tenancy: boolean;
  platformLogins: string[];
  authRequired: boolean;
}

export function isPlatformOperator(policy: OperatorPolicy, caller: Caller | undefined = currentCaller()): boolean {
  if (currentTenant()) return false;
  if (!caller) return !policy.authRequired;
  if (caller.kind !== "staff" || !caller.isAdmin) return false;
  if (!policy.tenancy) return true;
  return policy.platformLogins.some((l) => l.toLowerCase() === caller.login.toLowerCase());
}

export function assertPlatformOperator(policy: OperatorPolicy, what = "This"): void {
  if (!isPlatformOperator(policy)) {
    throw new AppError("forbidden", `${what} is for platform operators, on the platform's own address.`);
  }
}

export function operatorPolicy(config: {
  tenancy?: { enabled: boolean; platformLogins: string[] };
  auth: { required: boolean };
}): OperatorPolicy {
  return {
    tenancy: config.tenancy?.enabled === true,
    platformLogins: config.tenancy?.platformLogins ?? [],
    authRequired: config.auth.required,
  };
}
