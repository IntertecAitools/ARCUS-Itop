/**
 * Order to cash (SAS-03): what an order is, its invoice schedule and when
 * its renewal reminders are due. Pure functions; the service does the I/O.
 */

export const BILLING = ["upfront", "annual", "quarterly", "monthly"] as const;
export type Billing = (typeof BILLING)[number];

export const REMINDER_DAYS = [90, 60, 30] as const;

export interface InvoiceLine {
  seq: number;
  /** YYYY-MM-DD: when the invoice is raised (the first day of its period). */
  due: string;
  periodStart: string;
  periodEnd: string;
  /** Minor units (fils, cents): no rounding drift. */
  amountMinor: number;
}

export interface ReminderSent {
  days: number;
  sentAt: string;
  to: string[];
}

export interface Order {
  /** ORD-2026-0001 */
  id: string;
  customer: string;
  /** The purchase order or contract reference on the customer's side. */
  orderRef: string;
  tenantId: string;
  edition: string;
  agents: number;
  termYears: number;
  /** YYYY-MM-DD, first and last day of the subscription. */
  startDate: string;
  endDate: string;
  currency: string;
  totalMinor: number;
  billing: Billing;
  billingEmail: string;
  /** The licence issued for it; absent when this server could not issue one (the order says why). */
  licenceId?: string;
  licencePending?: string;
  invoices: InvoiceLine[];
  reminders: ReminderSent[];
  status: "active" | "renewed" | "cancelled";
  createdAt: string;
  createdBy: string;
  /** The order that renews this one, once there is one. */
  renewedBy?: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDay(day: string): Date {
  const m = DAY.exec(day);
  if (!m) throw new Error(`"${day}" is not a date (YYYY-MM-DD).`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== day) throw new Error(`"${day}" is not a date.`);
  return d;
}

export function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return formatDay(d);
}

/** The same day `n` months later, clamped to the month's end (31 Jan + 1 → 28/29 Feb). */
export function addMonths(day: string, n: number): string {
  const d = parseDay(day);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return formatDay(target);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
}

/** The last day of a term starting `start` and lasting `years`. */
export function termEnd(start: string, years: number): string {
  return addDays(addMonths(start, years * 12), -1);
}

const MONTHS: Record<Billing, number> = { upfront: 0, annual: 12, quarterly: 3, monthly: 1 };

/**
 * Splits the order's total into invoices, one per billing period, raised on
 * the first day of each. The total is split evenly in minor units; what
 * does not divide goes on the first invoice, so the lines always add up.
 */
export function invoiceSchedule(start: string, termYears: number, billing: Billing, totalMinor: number): InvoiceLine[] {
  if (!Number.isInteger(totalMinor) || totalMinor < 0) throw new Error("The total must be a whole, non-negative amount in minor units.");
  const end = termEnd(start, termYears);
  const step = MONTHS[billing];
  const starts: string[] = [];
  if (step === 0) starts.push(start);
  else for (let m = 0; m < termYears * 12; m += step) starts.push(addMonths(start, m));
  const n = starts.length;
  const base = Math.floor(totalMinor / n);
  const rest = totalMinor - base * n;
  return starts.map((s, i) => ({
    seq: i + 1,
    due: s,
    periodStart: s,
    periodEnd: i + 1 < n ? addDays(starts[i + 1]!, -1) : end,
    amountMinor: base + (i === 0 ? rest : 0),
  }));
}

/**
 * The renewal reminder due today, if any: the smallest of 90/60/30 days
 * that the end is now within and that has not been sent. A reminder missed
 * (the server was down at 90) is not sent late once a nearer one is due.
 */
export function dueReminder(order: Pick<Order, "endDate" | "reminders" | "status">, today: string): number | undefined {
  if (order.status !== "active") return undefined;
  const left = daysBetween(today, order.endDate);
  if (left < 0) return undefined;
  const due = [...REMINDER_DAYS].sort((a, b) => a - b).find((d) => left <= d);
  if (due === undefined) return undefined;
  return order.reminders.some((r) => r.days <= due) ? undefined : due;
}

export function formatMoney(minor: number, currency: string): string {
  return `${currency} ${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
