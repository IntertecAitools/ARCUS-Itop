import type { BadgeTone } from '@/components/ui';
import type { ChangeImpact, ImpactReach } from '../types';

/** The reach, worded as the default risk question's options. */
export const REACH_LABEL: Record<ImpactReach, string> = {
  'one-team': 'One team or a single CI',
  'one-service': 'One business service',
  several: 'Several services',
  business: 'The whole business or customers',
};

export const REACH_TONE: Record<ImpactReach, BadgeTone> = {
  'one-team': 'good',
  'one-service': 'info',
  several: 'warning',
  business: 'critical',
};

/** The risk question the impact answers, and its option for each reach, in the default risk model. */
export const IMPACT_QUESTION_ID = 'impact';

/** One line for a list: "4 services · 2 customers · 1 clash". */
export function impactSummary(impact: ChangeImpact): string {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  if (impact.cis.length === 0) return 'No CIs yet';
  const parts = [
    plural(impact.affected.length, 'CI affected', 'CIs affected'),
    plural(impact.services.length + impact.applications.length, 'service'),
    plural(impact.customers.length, 'customer'),
  ];
  if (impact.openIncidents.length) parts.push(plural(impact.openIncidents.length, 'open incident'));
  if (impact.clashes.length) parts.push(plural(impact.clashes.length, 'clash', 'clashes'));
  return parts.join(' · ');
}
