import { MailWarning } from 'lucide-react';
import type { MailStatus } from '../types';

/**
 * Says up front that notification emails aren't set up, instead of letting an
 * administrator fill in a rule and meet the server's refusal on save.
 */
export function MailNotice({ mail }: { mail: MailStatus | undefined }) {
  if (!mail || mail.sender) return null;
  return (
    <div
      role="note"
      className="mb-4 flex gap-2.5 rounded-card border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning-ink"
    >
      <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        Notification emails aren’t set up on this server yet, so rules can’t be created or changed. Whoever runs the
        server sets the sender address (<code>NOTIFICATION_FROM</code> or <code>MAIL_FROM</code>) and the mail connection;
        rules you already have stay as they are.
      </p>
    </div>
  );
}
