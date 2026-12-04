import type { ClassInfo } from "../../schema/types.js";

/**
 * Historical tickets: closed and resolved tickets brought over from a
 * previous tool, so their history is searchable here.
 *
 * How they reach iTop (3.4). A ticket's status is lifecycle-driven: the UI
 * and our own screens only move it with stimuli (assign, resolve, close),
 * each of which stamps the current time on dates such as resolution_date and
 * runs the state's actions (notifications, SLA stopwatches). Replaying those
 * stimuli for an old ticket would date it today and could mail its caller,
 * so neither is honest for history. Instead each ticket is created ONCE,
 * directly in its final state (`resolved` or `closed`) with the previous
 * tool's dates, through core/create: iTop takes the state attribute as a
 * plain value on insert, exactly as its own CSV import does, and runs no
 * stimulus, so nobody is notified and no SLA clock starts. What is not
 * pretended:
 *  - iTop gives the ticket a new reference (R-/I-xxxxxx); the previous
 *    tool's reference is kept in the description, in a marker line
 *    `[Imported ticket ref: <ref>]`, which is also what a re-run matches on
 *    (a ticket already imported is skipped, never duplicated);
 *  - a private log entry says the ticket was imported, from where, and that
 *    no lifecycle transitions ran;
 *  - SLA fields (tto/ttr passed, over) are left empty: the previous tool's
 *    SLA results are not known.
 */

/** The marker line written into an imported ticket's description. */
export function legacyMarker(ref: string): string {
  return `[Imported ticket ref: ${ref}]`;
}

/** What an OQL `LIKE` on the description matches a marker with. */
export function legacyLikePattern(ref: string): string {
  return `%${legacyMarker(ref)}%`;
}

const MARKER = /\[Imported ticket ref: ([^\]\r\n]+)\]/g;

/** The previous tool's references a description's marker lines hold. */
export function legacyRefsOf(description: unknown): string[] {
  const text = String(description ?? "")
    .replace(/&#91;/g, "[")
    .replace(/&#93;/g, "]")
    .replace(/&amp;/g, "&");
  return [...text.matchAll(MARKER)].map((m) => m[1]!.trim());
}

/** The ways a reference can be refused: too long, or holding what would end the marker. */
export function legacyRefProblem(ref: string): string | undefined {
  if (ref.length > 200) return "The previous tool's reference is longer than 200 characters.";
  if (/[\]\r\n]/.test(ref)) return `The previous tool's reference "${ref}" holds "]" or a line break.`;
  return undefined;
}

const FINAL_STATES = ["resolved", "closed"];

/**
 * Completes a historical ticket's fields (already typed by validateWrite)
 * and says what is wrong with it: the state defaults to closed and must be a
 * final one, the dates must be there and in order, and the description gets
 * its marker line. Changes `fields` in place.
 */
export function completeHistorical(info: ClassInfo, fields: Record<string, unknown>, legacyRef: string): string[] {
  const errors: string[] = [];
  const status = String(fields["status"] ?? "") || "closed";
  if (!FINAL_STATES.includes(status)) {
    errors.push(`A historical ticket is imported resolved or closed, not "${status}".`);
  }
  fields["status"] = status;

  const date = (code: string) => (typeof fields[code] === "string" && fields[code] !== "" ? String(fields[code]) : "");
  if (!date("start_date")) errors.push("start_date is empty: a historical ticket needs the date it was opened.");
  if (!date("resolution_date") && date("close_date") && info.fields["resolution_date"]) fields["resolution_date"] = date("close_date");
  if (status === "closed" && !date("close_date") && date("resolution_date")) fields["close_date"] = date("resolution_date");
  if (!date("resolution_date") && info.fields["resolution_date"]) errors.push("resolution_date (or close_date) is empty.");
  // "YYYY-MM-DD HH:MM:SS" sorts as text.
  const ordered = ["start_date", "assignment_date", "resolution_date", "close_date"].map(date).filter(Boolean);
  if (ordered.some((d, i) => i > 0 && d < ordered[i - 1]!)) {
    errors.push("The dates are out of order: opened, assigned, resolved, closed.");
  }
  if (status === "resolved") delete fields["close_date"];

  const marker = legacyMarker(legacyRef);
  const description = String(fields["description"] ?? "");
  if (description) {
    fields["description"] = /HTML/i.test(info.fields["description"]?.type ?? "")
      ? `${description}<p>${marker}</p>`
      : `${description}\n\n${marker}`;
  }
  return errors;
}

/** The private log entry an imported ticket starts with. */
export function importedNote(legacyRef: string, status: string, fileName: string): string {
  return (
    `Historical ticket imported from the previous tool (reference ${legacyRef})` +
    `${fileName ? `, file ${fileName}` : ""}. Created directly as ${status} with the previous tool's dates; ` +
    "no lifecycle transitions or notifications ran, and its SLA results were not carried over."
  );
}
