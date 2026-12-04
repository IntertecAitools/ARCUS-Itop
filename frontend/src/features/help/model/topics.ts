/**
 * Which help topic a page shows (keys under `help.topics` in the locales),
 * by the first segment of its path. Pages without their own topic show
 * "general".
 */
export const TOPICS = [
  'dashboard',
  'incidents',
  'team-queue',
  'approvals',
  'cab',
  'change-calendar',
  'sla',
  'records',
  'data-import',
  'service-levels',
  'request-forms',
  'users',
  'tenant-admin',
] as const;

export type TopicId = (typeof TOPICS)[number] | 'general';

export function topicFor(pathname: string): TopicId {
  const first = pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  return (TOPICS as readonly string[]).includes(first) ? (first as TopicId) : 'general';
}
