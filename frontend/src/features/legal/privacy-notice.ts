/**
 * The portal's privacy and cookie notice (readiness item DPP-15).
 *
 * DRAFT TEXT, written on 2026-12-03 for Legal, the Data Protection Officer
 * and Product to approve: docs/policies/DPP-15-privacy-cookie-notice.md is
 * the same text with the review notes. When it is approved:
 *   1. replace the text below with the approved wording (fill in the region
 *      and the data protection contact),
 *   2. set DRAFT to false (the "draft for review" banner goes away),
 *   3. add the approved Arabic translation (until then the page says it is
 *      in English only).
 *
 * The cookie list must match what the product really sets: the session
 * cookie (backend/src/platform/auth/sign-in.flow.ts), the SSO state cookie
 * (sso.routes.ts) and the browser-storage keys. Update it when they change.
 *
 * `{company}` is replaced with the installation's company name.
 */

export const DRAFT = true;

export const LAST_UPDATED = 'Draft of 3 December 2026';

export interface NoticeSection {
  heading: string;
  paragraphs: string[];
}

export const PRIVACY_SECTIONS: NoticeSection[] = [
  {
    heading: 'Who is responsible for your data',
    paragraphs: [
      'This service desk is provided to you by your organisation (the organisation that gave you access). Your organisation decides why and how your personal data is used, and is responsible for it. {company} runs the service for your organisation and processes your data only on its instructions.',
    ],
  },
  {
    heading: 'What we process',
    paragraphs: [
      'Your name, email address, phone number, organisation and location; your sign-in details (your password is stored only as a secure hash, or you use your organisation’s single sign-on); the requests, messages and attachments you send and the replies you receive; the approvals you give; and technical information such as your IP address, browser and times of access, which keeps the service secure.',
    ],
  },
  {
    heading: 'Why',
    paragraphs: [
      'To let you raise and follow requests, receive notifications, find help articles and approve requests; to keep the service secure and working; and to meet legal obligations. Your organisation chooses the legal basis, for example your employment or service contract.',
    ],
  },
  {
    heading: 'Who else sees it',
    paragraphs: [
      'The support staff and approvers at your organisation who handle your requests, and {company} and the cloud and email providers it uses to run the service, as listed in the data processing agreement with your organisation.',
      'If your organisation has turned on AI-assisted drafting, text from some tickets may be sent, with email addresses and phone numbers removed, to an AI service that helps staff analyse recurring problems. Your data is never used to train shared AI models.',
    ],
  },
  {
    heading: 'Where',
    paragraphs: ['Your data is stored in the region your organisation’s service runs in. [Region to be stated on approval.]'],
  },
  {
    heading: 'How long',
    paragraphs: ['For as long as your organisation keeps its service and its records. Backups are kept for up to 90 days.'],
  },
  {
    heading: 'Your rights',
    paragraphs: [
      'Under UAE data protection law you can ask for access to your data, a copy of it, correction, erasure, restriction, or to object to its processing. Contact your organisation’s service desk or data protection contact; {company} will help your organisation answer you. You can also complain to the UAE Data Office.',
    ],
  },
  {
    heading: 'Contact',
    paragraphs: ['Your organisation’s service desk. {company}’s data protection contact: [to be added on approval].'],
  },
];

export interface CookieRow {
  name: string;
  kind: string;
  purpose: string;
  lifetime: string;
}

export const COOKIE_INTRO =
  'This service uses only the cookies and browser storage it needs to work. There are no analytics, advertising or tracking cookies, and no third-party cookies. Because these are strictly necessary, we do not ask for consent. If you block cookies, you cannot sign in.';

export const COOKIES: CookieRow[] = [
  {
    name: 'intertec_sid',
    kind: 'Cookie',
    purpose: 'Keeps you signed in.',
    lifetime: 'Deleted when you sign out, after a period without activity, or after at most a working day.',
  },
  {
    name: 'intertec_sso',
    kind: 'Cookie',
    purpose: 'Protects single sign-on while you are sent to your organisation’s sign-in page and back.',
    lifetime: '10 minutes',
  },
  {
    name: 'arcus.lang, arcus.theme',
    kind: 'Browser storage',
    purpose: 'Remember your language and light or dark mode.',
    lifetime: 'Until you clear your browser storage',
  },
  {
    name: 'Table preferences',
    kind: 'Browser storage',
    purpose: 'Remember the table columns and views you chose.',
    lifetime: 'Until you clear your browser storage',
  },
];

export function withCompany(text: string, company: string): string {
  return text.split('{company}').join(company);
}
