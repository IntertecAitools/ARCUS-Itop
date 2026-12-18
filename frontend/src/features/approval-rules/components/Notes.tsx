import type { ReactNode } from 'react';
import { Info, MailWarning } from 'lucide-react';

const NOTE = 'mb-4 flex gap-2 rounded-card border px-4 py-3 text-[13px]';

/** Shown on both screens while notification emails are not set up. */
export function MailNotSetUp() {
  return (
    <div role="note" className={`${NOTE} border-warning/30 bg-warning-soft text-warning-ink`}>
      <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        Email is not set up yet, so approvers get no email and no notice in the bell. What waits for them shows
        only on their Approvals page (staff in the app, everyone else in the portal), so tell them to look there.
      </span>
    </div>
  );
}

/** That a rule only changes requests raised from now on. */
export function AppliesToNewRequests({ children }: { children: ReactNode }) {
  return (
    <div role="note" className={`${NOTE} border-line bg-surface-hover text-ink-secondary`}>
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
