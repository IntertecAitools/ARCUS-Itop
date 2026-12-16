/**
 * The out-of-the-box baseline (FUN-04): what a fresh installation starts
 * with so the first ticket has a service, a priority, SLA deadlines, help
 * articles and notification texts, instead of a checklist typed in by hand.
 *
 * Every text has an Arabic version (FUN-06). The English one goes into the
 * system of record's own field; the Arabic one is kept by the platform as the
 * record's second-language fields (translations.service.ts) and shown to
 * people whose language is Arabic.
 *
 * Known issues (SUP-06) are the platform's known limitations and the bugs
 * found in testing that customers can meet, each with its workaround.
 */
import type { Criterion } from "../objects/criteria.js";

export interface Bilingual {
  en: string;
  ar: string;
}

/* ------------------------------------------------------------------------ *
 * Priority matrix
 * ------------------------------------------------------------------------ */

/**
 * Priority from impact (1 = a department, 2 = a service, 3 = a person) and
 * urgency (1 = critical … 4 = low). The engine computes priority with this
 * matrix itself; it is here so screens, docs and the SLA targets below agree
 * with it, and a test checks the targets cover every cell.
 */
export const PRIORITY_MATRIX: Record<"1" | "2" | "3", Record<"1" | "2" | "3" | "4", "1" | "2" | "3" | "4">> = {
  "1": { "1": "1", "2": "1", "3": "2", "4": "4" },
  "2": { "1": "1", "2": "2", "3": "3", "4": "4" },
  "3": { "1": "2", "2": "3", "3": "3", "4": "4" },
};

export const PRIORITY_LABELS: Record<"1" | "2" | "3" | "4", Bilingual> = {
  "1": { en: "Critical", ar: "حرجة" },
  "2": { en: "High", ar: "عالية" },
  "3": { en: "Medium", ar: "متوسطة" },
  "4": { en: "Low", ar: "منخفضة" },
};

export function priorityOf(impact: string, urgency: string): "1" | "2" | "3" | "4" {
  const row = PRIORITY_MATRIX[impact as "1" | "2" | "3"];
  const cell = row?.[urgency as "1" | "2" | "3" | "4"];
  if (!cell) throw new Error(`No priority for impact ${impact}, urgency ${urgency}.`);
  return cell;
}

/* ------------------------------------------------------------------------ *
 * SLA templates
 * ------------------------------------------------------------------------ */

export type RequestType = "incident" | "service_request";

export interface SlaTarget {
  priority: "1" | "2" | "3" | "4";
  requestType: RequestType;
  metric: "tto" | "ttr";
  value: number;
  unit: "minutes" | "hours";
}

export interface SlaTemplate {
  key: string;
  name: string;
  nameAr: string;
  description: string;
  targets: SlaTarget[];
}

/** TTO and TTR per priority for incidents and requests, from four [tto, ttr] pairs. */
function targets(
  incident: Array<[number, "minutes" | "hours", number, "minutes" | "hours"]>,
  request: Array<[number, "minutes" | "hours", number, "minutes" | "hours"]>,
): SlaTarget[] {
  const out: SlaTarget[] = [];
  for (const [requestType, rows] of [
    ["incident", incident],
    ["service_request", request],
  ] as const) {
    rows.forEach(([tto, ttoUnit, ttr, ttrUnit], k) => {
      const priority = String(k + 1) as SlaTarget["priority"];
      out.push({ priority, requestType, metric: "tto", value: tto, unit: ttoUnit });
      out.push({ priority, requestType, metric: "ttr", value: ttr, unit: ttrUnit });
    });
  }
  return out;
}

export const SLA_TEMPLATES: readonly SlaTemplate[] = [
  {
    key: "standard",
    name: "Standard support",
    nameAr: "الدعم القياسي",
    description: "Business-hours support: P1 answered in 30 minutes, fixed in 8 hours.",
    targets: targets(
      [
        [30, "minutes", 8, "hours"],
        [1, "hours", 16, "hours"],
        [4, "hours", 40, "hours"],
        [8, "hours", 80, "hours"],
      ],
      [
        [1, "hours", 16, "hours"],
        [4, "hours", 24, "hours"],
        [8, "hours", 40, "hours"],
        [16, "hours", 80, "hours"],
      ],
    ),
  },
  {
    key: "premium",
    name: "Premium support",
    nameAr: "الدعم المتميز",
    description: "Faster targets for critical services: P1 answered in 15 minutes, fixed in 4 hours.",
    targets: targets(
      [
        [15, "minutes", 4, "hours"],
        [30, "minutes", 8, "hours"],
        [2, "hours", 24, "hours"],
        [4, "hours", 40, "hours"],
      ],
      [
        [30, "minutes", 8, "hours"],
        [2, "hours", 16, "hours"],
        [4, "hours", 24, "hours"],
        [8, "hours", 40, "hours"],
      ],
    ),
  },
];

/** The target's record name, unique per template. */
export const targetName = (t: SlaTemplate, s: SlaTarget) =>
  `${t.name} – P${s.priority} ${s.requestType === "incident" ? "incident" : "request"} ${s.metric.toUpperCase()}`;

/* ------------------------------------------------------------------------ *
 * Service catalogue
 * ------------------------------------------------------------------------ */

export interface CatalogItem {
  name: Bilingual;
  description: Bilingual;
  requestType: RequestType;
}

export interface CatalogService {
  name: Bilingual;
  description: Bilingual;
  /** Which SLA template its contract line uses. */
  sla: "standard" | "premium";
  items: CatalogItem[];
}

export const SERVICE_FAMILY: Bilingual = { en: "IT services", ar: "خدمات تقنية المعلومات" };

const item = (en: string, ar: string, descEn: string, descAr: string, requestType: RequestType): CatalogItem => ({
  name: { en, ar },
  description: { en: descEn, ar: descAr },
  requestType,
});

export const CATALOG: readonly CatalogService[] = [
  {
    name: { en: "End-user support", ar: "دعم المستخدمين" },
    description: { en: "Help with laptops, desktops, printers and everyday software.", ar: "المساعدة في الحواسيب والطابعات والبرامج اليومية." },
    sla: "standard",
    items: [
      item("Something is broken", "عطل في جهاز أو برنامج", "Report a fault with your device or software.", "الإبلاغ عن عطل في جهازك أو برنامجك.", "incident"),
      item("Install software", "تثبيت برنامج", "Ask for approved software to be installed.", "طلب تثبيت برنامج معتمد.", "service_request"),
      item("New or replacement device", "جهاز جديد أو بديل", "Order a laptop, monitor or accessory.", "طلب حاسوب أو شاشة أو ملحق.", "service_request"),
    ],
  },
  {
    name: { en: "Accounts and access", ar: "الحسابات والصلاحيات" },
    description: { en: "Sign-in problems, passwords and access to systems.", ar: "مشاكل تسجيل الدخول وكلمات المرور والوصول إلى الأنظمة." },
    sla: "premium",
    items: [
      item("I cannot sign in", "لا أستطيع تسجيل الدخول", "Locked out, password expired or MFA not working.", "الحساب مقفل أو كلمة المرور منتهية أو التحقق الثنائي لا يعمل.", "incident"),
      item("Access to a system or folder", "صلاحية الوصول إلى نظام أو مجلد", "Ask for access; your manager approves it.", "اطلب الصلاحية ويوافق عليها مديرك.", "service_request"),
      item("New starter account", "حساب موظف جديد", "Accounts and equipment for someone joining.", "الحسابات والأجهزة لموظف جديد.", "service_request"),
      item("Leaver: remove access", "موظف مغادر: إلغاء الصلاحيات", "Close the accounts of someone leaving.", "إغلاق حسابات موظف مغادر.", "service_request"),
    ],
  },
  {
    name: { en: "Email and collaboration", ar: "البريد الإلكتروني والتعاون" },
    description: { en: "Email, calendars, Teams and shared mailboxes.", ar: "البريد الإلكتروني والتقويم وTeams وصناديق البريد المشتركة." },
    sla: "premium",
    items: [
      item("Email is not working", "البريد الإلكتروني لا يعمل", "Cannot send or receive email.", "لا يمكن إرسال البريد أو استلامه.", "incident"),
      item("Shared mailbox or distribution list", "صندوق بريد مشترك أو قائمة توزيع", "Create or change a shared mailbox or list.", "إنشاء صندوق بريد مشترك أو قائمة أو تعديلهما.", "service_request"),
    ],
  },
  {
    name: { en: "Network and connectivity", ar: "الشبكة والاتصال" },
    description: { en: "Wi-Fi, VPN and office network.", ar: "الشبكة اللاسلكية والشبكة الافتراضية الخاصة وشبكة المكتب." },
    sla: "premium",
    items: [
      item("No network or VPN", "لا توجد شبكة أو اتصال VPN", "Cannot connect to the network or VPN.", "لا يمكن الاتصال بالشبكة أو VPN.", "incident"),
      item("Network change", "تعديل على الشبكة", "A new network point, firewall rule or Wi-Fi access.", "نقطة شبكة جديدة أو قاعدة جدار حماية أو وصول لاسلكي.", "service_request"),
    ],
  },
  {
    name: { en: "Business applications", ar: "تطبيقات الأعمال" },
    description: { en: "Line-of-business systems such as ERP, HR and finance.", ar: "أنظمة الأعمال مثل تخطيط الموارد والموارد البشرية والمالية." },
    sla: "standard",
    items: [
      item("Application error", "خطأ في تطبيق", "An application shows an error or is slow.", "يظهر خطأ في التطبيق أو يعمل ببطء.", "incident"),
      item("Report or data request", "طلب تقرير أو بيانات", "Ask for a report or a data extract.", "طلب تقرير أو استخراج بيانات.", "service_request"),
    ],
  },
];

/* ------------------------------------------------------------------------ *
 * Knowledge
 * ------------------------------------------------------------------------ */

export interface Article {
  key: string;
  category: "getting_started" | "accounts" | "known_issues";
  title: Bilingual;
  summary: Bilingual;
  /** Plain text, blank line = paragraph. */
  body: Bilingual;
  keywords: string;
}

export const FAQ_CATEGORIES: Record<Article["category"], Bilingual> = {
  getting_started: { en: "Getting started", ar: "البدء" },
  accounts: { en: "Accounts and passwords", ar: "الحسابات وكلمات المرور" },
  known_issues: { en: "Known issues", ar: "المشكلات المعروفة" },
};

export const ARTICLES: readonly Article[] = [
  {
    key: "raise-request",
    category: "getting_started",
    title: { en: "How to raise a request or report a problem", ar: "كيفية تقديم طلب أو الإبلاغ عن مشكلة" },
    summary: { en: "Use the portal, or email the support address.", ar: "استخدم البوابة أو أرسل بريدًا إلى عنوان الدعم." },
    body: {
      en: "Open the portal and choose New request. Pick the service closest to your need, describe what happened and attach a screenshot if you can.\n\nYou can also email the support address: the email becomes a ticket and replies go to the same ticket.\n\nYou will get an email with the ticket reference. Use it when you call.",
      ar: "افتح البوابة واختر طلب جديد. اختر الخدمة الأقرب لحاجتك وصف ما حدث وأرفق لقطة شاشة إن أمكن.\n\nيمكنك أيضًا إرسال بريد إلى عنوان الدعم: يتحول البريد إلى تذكرة وتضاف الردود إلى التذكرة نفسها.\n\nستصلك رسالة برقم التذكرة. استخدمه عند الاتصال.",
    },
    keywords: "portal new request email",
  },
  {
    key: "priorities",
    category: "getting_started",
    title: { en: "How priority and response times work", ar: "كيف تعمل الأولوية وأوقات الاستجابة" },
    summary: { en: "Priority comes from impact and urgency; it sets the response and fix times.", ar: "تُحدَّد الأولوية من الأثر والإلحاح، وهي التي تحدد وقت الاستجابة والحل." },
    body: {
      en: "Each ticket has an impact (one person, a service, a whole department) and an urgency. Together they give the priority, from P1 (critical) to P4 (low).\n\nThe priority sets two deadlines: time to first response and time to fix. Deadlines count in the support hours of your contract and skip public holidays.",
      ar: "لكل تذكرة أثر (شخص واحد أو خدمة أو قسم كامل) ودرجة إلحاح، ويحددان معًا الأولوية من P1 (حرجة) إلى P4 (منخفضة).\n\nتحدد الأولوية موعدين: وقت الاستجابة الأولى ووقت الحل. تُحتسب المواعيد ضمن ساعات الدعم في عقدك وتُستثنى منها العطل الرسمية.",
    },
    keywords: "priority sla deadline response",
  },
  {
    key: "reset-password",
    category: "accounts",
    title: { en: "Reset a forgotten password", ar: "إعادة تعيين كلمة مرور منسية" },
    summary: { en: "Use Forgot password on the sign-in page.", ar: "استخدم نسيت كلمة المرور في صفحة الدخول." },
    body: {
      en: "On the sign-in page choose Forgot password and enter your email. A link valid for a short time arrives by email.\n\nIf your organisation signs in with Microsoft or another single sign-on, reset the password there instead.",
      ar: "في صفحة الدخول اختر نسيت كلمة المرور وأدخل بريدك. سيصلك رابط صالح لفترة قصيرة.\n\nإذا كانت مؤسستك تستخدم الدخول الموحد عبر مايكروسوفت أو غيرها، فأعد تعيين كلمة المرور هناك.",
    },
    keywords: "password reset forgot",
  },
  {
    key: "mfa",
    category: "accounts",
    title: { en: "Set up two-step sign-in", ar: "إعداد الدخول بخطوتين" },
    summary: { en: "Scan the code with an authenticator app at first sign-in.", ar: "امسح الرمز بتطبيق المصادقة عند أول دخول." },
    body: {
      en: "When asked, scan the QR code with an authenticator app (Microsoft Authenticator, Google Authenticator or similar) and enter the six-digit code.\n\nKeep the recovery codes somewhere safe. Lost your phone? Ask the service desk to reset two-step sign-in.",
      ar: "عند الطلب امسح رمز QR بتطبيق مصادقة (Microsoft Authenticator أو Google Authenticator أو ما يماثلهما) وأدخل الرمز المكون من ستة أرقام.\n\nاحتفظ برموز الاسترداد في مكان آمن. إذا فقدت هاتفك فاطلب من مكتب الخدمة إعادة تعيين الدخول بخطوتين.",
    },
    keywords: "mfa two-step authenticator",
  },
  // Known issues (SUP-06): known limitations and bugs customers can meet, with the way round them.
  {
    key: "ki-sort-cap",
    category: "known_issues",
    title: { en: "Known issue: sorting very long lists", ar: "مشكلة معروفة: فرز القوائم الطويلة جدًا" },
    summary: { en: "Lists longer than 2,000 rows are sorted on the first 2,000 only.", ar: "القوائم التي تتجاوز 2000 صف تُفرز على أول 2000 صف فقط." },
    body: {
      en: "Symptom: on a list with more than 2,000 rows, sorting by a column does not put the whole list in order.\n\nWorkaround: narrow the list with a filter (status, team, date) until it has fewer than 2,000 rows, or export it and sort in Excel.",
      ar: "العَرَض: في قائمة تتجاوز 2000 صف لا يرتّب الفرز حسب عمود القائمة كاملة.\n\nالحل البديل: ضيّق القائمة بمرشح (الحالة أو الفريق أو التاريخ) حتى تقل عن 2000 صف، أو صدّرها ورتّبها في Excel.",
    },
    keywords: "sort list 2000 limit",
  },
  {
    key: "ki-import-partial",
    category: "known_issues",
    title: { en: "Known issue: an import stopped half way keeps the rows already saved", ar: "مشكلة معروفة: الاستيراد المتوقف في المنتصف يحتفظ بالصفوف المحفوظة" },
    summary: { en: "Saves are one row at a time; re-run the same file to finish.", ar: "يتم الحفظ صفًا صفًا؛ أعد تشغيل الملف نفسه لإكماله." },
    body: {
      en: "Symptom: an import was interrupted (connection lost, browser closed) and only part of the file is in.\n\nWhy: each row is saved on its own, there is no all-or-nothing save.\n\nWorkaround: run the same file again. Rows already saved show as unchanged and are skipped; the rest are added.",
      ar: "العَرَض: انقطع الاستيراد (انقطاع الاتصال أو إغلاق المتصفح) ولم يدخل إلا جزء من الملف.\n\nالسبب: يُحفظ كل صف على حدة، ولا يوجد حفظ شامل دفعة واحدة.\n\nالحل البديل: شغّل الملف نفسه مرة أخرى. تظهر الصفوف المحفوظة كما هي دون تغيير وتُتخطى، ويُضاف الباقي.",
    },
    keywords: "import csv partial interrupted",
  },
  {
    key: "ki-islamic-holidays",
    category: "known_issues",
    title: { en: "Known issue: Eid and other Islamic holiday dates are expected dates", ar: "مشكلة معروفة: تواريخ العيد والعطل الإسلامية تواريخ متوقعة" },
    summary: { en: "Move them when the official announcement differs.", ar: "عدّلها إذا اختلف الإعلان الرسمي." },
    body: {
      en: "Symptom: an SLA deadline counts through a day that turned out to be a public holiday, or skips a working day.\n\nWhy: the shipped UAE and KSA calendars hold the expected dates of holidays that depend on moon sighting.\n\nWorkaround: when the official dates are announced, an administrator moves the holidays under Administration → Business hours. Deadlines already set are kept.",
      ar: "العَرَض: موعد اتفاقية مستوى الخدمة يحتسب يومًا تبيّن أنه عطلة رسمية، أو يتخطى يوم عمل.\n\nالسبب: تحتوي تقاويم الإمارات والسعودية المرفقة على التواريخ المتوقعة للعطل التي تعتمد على رؤية الهلال.\n\nالحل البديل: عند إعلان التواريخ الرسمية يعدّل المسؤول العطل من الإدارة ← ساعات العمل. تبقى المواعيد المحددة مسبقًا كما هي.",
    },
    keywords: "holiday eid ramadan calendar sla",
  },
  {
    key: "ki-mail-reply-thread",
    category: "known_issues",
    title: { en: "Known issue: a reply with a changed subject opens a new ticket", ar: "مشكلة معروفة: الرد بعنوان مختلف يفتح تذكرة جديدة" },
    summary: { en: "Keep the ticket reference in the subject when replying.", ar: "أبقِ رقم التذكرة في عنوان الرد." },
    body: {
      en: "Symptom: you replied to a ticket email and a second ticket was opened.\n\nWhy: replies are matched to the ticket by the email's reply headers and the reference in the subject; some mail apps drop the headers when the subject is edited.\n\nWorkaround: reply without changing the subject, or keep the reference (for example I-000123) in it. The service desk can merge the two tickets.",
      ar: "العَرَض: رددت على رسالة تذكرة ففُتحت تذكرة ثانية.\n\nالسبب: تُربط الردود بالتذكرة عبر ترويسات الرد ورقم التذكرة في العنوان، وبعض برامج البريد تحذف الترويسات عند تعديل العنوان.\n\nالحل البديل: رد دون تغيير العنوان أو أبقِ رقم التذكرة فيه (مثل I-000123). يمكن لمكتب الخدمة دمج التذكرتين.",
    },
    keywords: "email reply new ticket subject",
  },
  {
    key: "ki-sign-in-session",
    category: "known_issues",
    title: { en: "Known issue: signed out after a long idle time", ar: "مشكلة معروفة: تسجيل الخروج بعد فترة خمول طويلة" },
    summary: { en: "Sessions end after an hour without use; unsaved text in a form is lost.", ar: "تنتهي الجلسة بعد ساعة دون استخدام؛ ويضيع النص غير المحفوظ في النموذج." },
    body: {
      en: "Symptom: after leaving the page open for a long time, saving asks you to sign in again.\n\nWhy: for security, a session ends after a period without use (one hour by default) and after twelve hours in all.\n\nWorkaround: copy long text before stepping away, or save a draft. Administrators can change the times.",
      ar: "العَرَض: بعد ترك الصفحة مفتوحة لفترة طويلة يطلب الحفظ تسجيل الدخول مرة أخرى.\n\nالسبب: لأسباب أمنية تنتهي الجلسة بعد فترة دون استخدام (ساعة افتراضيًا) وبعد اثنتي عشرة ساعة إجمالًا.\n\nالحل البديل: انسخ النص الطويل قبل الابتعاد أو احفظ مسودة. يمكن للمسؤولين تغيير المدد.",
    },
    keywords: "session timeout signed out",
  },
];

/* ------------------------------------------------------------------------ *
 * Notification templates
 * ------------------------------------------------------------------------ */

export interface NotificationTemplate {
  key: string;
  name: string;
  event: {
    kind: "created" | "updated" | "state_entered" | "sla_threshold";
    state?: string;
    fields?: string[];
    sla?: { timer: "tto" | "ttr"; percent: "75" | "100" };
    conditions?: Criterion[];
  };
  recipient: "caller" | "agent" | "agent_not_author" | "team";
  subject: Bilingual;
  body: Bilingual;
}

/** The tickets each template makes a rule for. */
export const NOTIFICATION_RECORD_TYPES = [
  { recordType: "Incident", suffix: "[baseline]" },
  { recordType: "UserRequest", suffix: "for requests [baseline]" },
] as const;

/**
 * Texts use the notification screen's {{field}} names. A bilingual email
 * carries both languages: English first, then Arabic (shown right to left).
 * Subjects carry [{{ref}}], so a reply lands on its ticket (mail-intake).
 */
export const NOTIFICATION_TEMPLATES: readonly NotificationTemplate[] = [
  {
    key: "ticket-created",
    name: "Ticket received (to the caller)",
    // Email to ticket answers emailed tickets itself.
    event: { kind: "created", conditions: [{ field: "origin", op: "not_in", values: ["mail"] }] },
    recipient: "caller",
    subject: { en: "[{{ref}}] We received your request", ar: "استلمنا طلبك" },
    body: {
      en: "Hello {{caller}},\n\nWe received your request {{ref}}: {{title}}. Its priority is {{priority}}. We will keep you posted.\n\n{{link}}",
      ar: "مرحبًا {{caller}}،\n\nاستلمنا طلبك {{ref}}: {{title}}. أولويته {{priority}}. سنبقيك على اطلاع.\n\n{{link}}",
    },
  },
  {
    key: "ticket-assigned",
    name: "Ticket assigned (to the agent)",
    event: { kind: "state_entered", state: "assigned" },
    recipient: "agent",
    subject: { en: "[{{ref}}] Assigned to you", ar: "تم إسناد التذكرة إليك" },
    body: {
      en: "{{ref}} ({{title}}) from {{caller}} is assigned to you. Priority {{priority}}.\n\n{{link}}",
      ar: "تم إسناد {{ref}} ({{title}}) من {{caller}} إليك. الأولوية {{priority}}.\n\n{{link}}",
    },
  },
  {
    key: "ticket-updated-caller",
    name: "Ticket updated (to the caller)",
    event: { kind: "updated", fields: ["public_log"] },
    recipient: "caller",
    subject: { en: "[{{ref}}] New update on your request", ar: "تحديث جديد على طلبك" },
    body: {
      en: "Hello {{caller}},\n\nThere is a new update on {{ref}} ({{title}}):\n\n{{latest_update}}\n\nTo answer, reply to this email.\n\n{{link}}",
      ar: "مرحبًا {{caller}}،\n\nيوجد تحديث جديد على {{ref}} ({{title}}):\n\n{{latest_update}}\n\nللرد، أجب على هذه الرسالة.\n\n{{link}}",
    },
  },
  {
    key: "ticket-updated-agent",
    name: "Ticket updated (to the agent)",
    event: { kind: "updated", fields: ["public_log"] },
    // Not the agent's own updates.
    recipient: "agent_not_author",
    subject: { en: "[{{ref}}] New message on your ticket", ar: "رسالة جديدة على تذكرتك" },
    body: {
      en: "{{ref}} ({{title}}) from {{caller}} has a new message:\n\n{{latest_update}}\n\n{{link}}",
      ar: "وصلت رسالة جديدة على {{ref}} ({{title}}) من {{caller}}:\n\n{{latest_update}}\n\n{{link}}",
    },
  },
  {
    key: "ticket-resolved",
    name: "Ticket resolved (to the caller)",
    event: { kind: "state_entered", state: "resolved" },
    recipient: "caller",
    subject: { en: "[{{ref}}] Your request is resolved", ar: "تم حل طلبك" },
    body: {
      en: "Hello {{caller}},\n\n{{ref}} ({{title}}) is resolved. If it is not fixed, reply to this email and we will reopen it. Please rate our help in the portal.\n\n{{link}}",
      ar: "مرحبًا {{caller}}،\n\nتم حل {{ref}} ({{title}}). إذا لم تُحل المشكلة فرد على هذه الرسالة وسنعيد فتحها. يرجى تقييم خدمتنا في البوابة.\n\n{{link}}",
    },
  },
  {
    key: "sla-warning",
    name: "SLA at 75% (to the team)",
    event: { kind: "sla_threshold", sla: { timer: "ttr", percent: "75" } },
    recipient: "team",
    subject: { en: "[{{ref}}] 75% of the time to fix is used", ar: "استُهلك ‏75% من وقت الحل" },
    body: {
      en: "{{ref}} ({{title}}, priority {{priority}}) has used 75% of its time to fix. Assigned to {{agent}}.\n\n{{link}}",
      ar: "استهلك {{ref}} ({{title}}، الأولوية {{priority}}) ‏75% من وقت الحل. مسند إلى {{agent}}.\n\n{{link}}",
    },
  },
  {
    key: "sla-breached",
    name: "SLA missed (to the team)",
    event: { kind: "sla_threshold", sla: { timer: "ttr", percent: "100" } },
    recipient: "team",
    subject: { en: "[{{ref}}] The time to fix has run out", ar: "انتهى وقت الحل" },
    body: {
      en: "{{ref}} ({{title}}, priority {{priority}}) has passed its time to fix. Assigned to {{agent}}.\n\n{{link}}",
      ar: "تجاوز {{ref}} ({{title}}، الأولوية {{priority}}) وقت الحل المحدد. مسند إلى {{agent}}.\n\n{{link}}",
    },
  },
];

/** One email's subject and body in both languages. */
export function bilingualText(t: Pick<NotificationTemplate, "subject" | "body">): { subject: string; body: string } {
  return { subject: `${t.subject.en} | ${t.subject.ar}`, body: `${t.body.en}\n\n———\n\n${t.body.ar}` };
}
