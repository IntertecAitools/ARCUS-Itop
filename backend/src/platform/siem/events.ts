import type { SignInAuditEntry, SignInEvent } from "../auth/sign-in-audit.js";
import type { SecurityEvent, SecuritySeverity } from "./formats.js";

/** Each sign-in audit event as a security event: a title, how serious, and whether it succeeded. */
const SIGN_IN: Record<SignInEvent, { title: string; severity: SecuritySeverity; outcome: "success" | "failure" }> = {
  sign_in: { title: "Signed in", severity: "info", outcome: "success" },
  sign_in_refused: { title: "Sign-in refused", severity: "warning", outcome: "failure" },
  mfa_failed: { title: "Second factor refused", severity: "warning", outcome: "failure" },
  mfa_enrolled: { title: "Authenticator enrolled", severity: "notice", outcome: "success" },
  recovery_code_used: { title: "Recovery code used", severity: "notice", outcome: "success" },
  recovery_codes_renewed: { title: "Recovery codes renewed", severity: "notice", outcome: "success" },
  mfa_reset: { title: "Second factor reset by an administrator", severity: "notice", outcome: "success" },
  break_glass_sign_in: { title: "Break-glass account signed in", severity: "alert", outcome: "success" },
  break_glass_refused: { title: "Break-glass sign-in refused", severity: "alert", outcome: "failure" },
  break_glass_request: { title: "Break-glass account request", severity: "warning", outcome: "success" },
  api_client_changed: { title: "API client changed", severity: "notice", outcome: "success" },
  api_token_issued: { title: "API token issued", severity: "info", outcome: "success" },
  api_token_refused: { title: "API token refused", severity: "warning", outcome: "failure" },
  api_request: { title: "API write request", severity: "info", outcome: "success" },
  webhook_changed: { title: "Webhook changed", severity: "notice", outcome: "success" },
  teams_linked: { title: "Microsoft Teams linked", severity: "notice", outcome: "success" },
};

/** The family each event belongs to: sign-in and access, or the public API and integrations. */
const category = (event: SignInEvent) =>
  event.startsWith("api_") || event === "webhook_changed" || event === "teams_linked" ? "integration" : "authentication";

export function fromSignInEntry(entry: SignInAuditEntry, tenant?: string): SecurityEvent {
  const known = SIGN_IN[entry.event] ?? { title: entry.event, severity: "notice" as const, outcome: "success" as const };
  return {
    at: entry.at,
    name: entry.event,
    title: known.title,
    severity: known.severity,
    outcome: known.outcome,
    category: category(entry.event),
    user: entry.login,
    method: entry.method,
    ...(entry.userId !== undefined ? { userId: entry.userId } : {}),
    ...(entry.address ? { address: entry.address } : {}),
    ...(entry.detail ? { detail: entry.detail } : {}),
    ...(tenant ? { tenant } : {}),
  };
}
