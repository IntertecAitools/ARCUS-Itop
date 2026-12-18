/**
 * How an entry of iTop's send log reads: sent, still queued, or failed.
 *
 * iTop writes free text (core/action.class.inc.php, core/asynctask.class.inc.php):
 * "Sent", "TEST - Notification sent (…)", "Pending" / "Notification pending"
 * while the email waits in the queue, and "Errors: …", "Error: …",
 * "Notification was not sent: …", "Sending eMail failed…" or
 * "Failed to process async task…" when it did not go. Failures are checked
 * first: "Notification was not sent" contains "sent".
 */
export type SentTone = 'good' | 'neutral' | 'bad';

export function sentTone(result: string): SentTone {
  const text = result.trim();
  if (!text) return 'neutral';
  if (/not sent|error|fail/i.test(text)) return 'bad';
  if (/pending|queued/i.test(text)) return 'neutral';
  if (/\bsent\b/i.test(text)) return 'good';
  return 'neutral';
}
