import { runAsServiceAccount, runUnscoped } from "../../core/request-context.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import { oqlString, PRIORITY_MAP, STATUS_MAP, str } from "../../shared/ticket-mapping.js";
import type { TicketCard } from "./mail-design.js";

const BRACKETED = /\[\s*([IR]-\d{4,})\s*\]/i;
const BARE = /\b([IR]-\d{4,})\b/i;

/** "2026-12-16 15:13:43" as "16 Dec 2026". */
export function dayOf(itopTime: string): string {
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(itopTime) ?? [];
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1];
  return y && month ? `${Number(d)} ${month} ${y}` : "";
}

/**
 * Where the ticket is on the line an email shows. The engine has no "in
 * progress" of its own: an assigned ticket is, once something was written on
 * it or it waits for an answer. A rejected request is on no line.
 */
export function stepOf(status: string, hasUpdates: boolean): TicketCard["step"] {
  const ours = STATUS_MAP[status];
  if (ours === "resolved" || ours === "closed") return 3;
  if (ours === "pending") return 2;
  if (ours === "open") return hasUpdates ? 2 : 1;
  if (ours === "new" || ours === "dispatched" || ours === "awaiting_approval" || ours === "approved") return 0;
  return undefined;
}

/**
 * The incident or request an email's subject names, as it is when the email
 * leaves. Read with the service account, outside any tenant: emails leave in
 * the background, with nobody signed in, to people the sender already chose.
 */
export function ticketReader(client: ItopClient): (subject: string) => Promise<TicketCard | undefined> {
  return async (subject) => {
    const ref = (BRACKETED.exec(subject) ?? BARE.exec(subject))?.[1]?.toUpperCase();
    if (!ref) return undefined;
    const className = ref.startsWith("R") ? "UserRequest" : "Incident";
    const result = await runUnscoped(() =>
      runAsServiceAccount(() =>
        client.call("core/get", {
          class: className,
          key: `SELECT ${className} WHERE ref = '${oqlString(ref)}'`,
          output_fields: "ref,title,status,priority,start_date,agent_id_friendlyname,public_log",
          limit: 1,
          page: 1,
        }),
      ),
    );
    const row = normalizeObjects(result.objects)[0];
    if (!row) return undefined;
    const f = row.fields;
    const log = f["public_log"] as { entries?: unknown[] } | undefined;
    const step = stepOf(str(f["status"]), (log?.entries?.length ?? 0) > 0);
    const priority = PRIORITY_MAP[str(f["priority"])];
    const received = dayOf(str(f["start_date"]));
    const agent = str(f["agent_id_friendlyname"]).trim();
    const details: TicketCard["details"] = [];
    if (priority) details.push(["Priority", priority.charAt(0).toUpperCase() + priority.slice(1)]);
    if (received) details.push(["Received", received]);
    if (agent) details.push(["Assigned to", agent]);
    return { ref, title: str(f["title"]), ...(step !== undefined ? { step } : {}), details };
  };
}
