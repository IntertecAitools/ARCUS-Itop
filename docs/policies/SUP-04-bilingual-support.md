# SUP-04: Support in English and Arabic

**Status: DRAFT — needs approval by the Support lead (staffing), Product, and
a native Arabic-speaking reviewer for every Arabic text.** The Arabic below was
drafted for review; it must not be sent to a customer until a native speaker
on the support team has checked it.

*Customer-facing once approved (sections 1–4); section 5 is internal.*
Version 0.1, 2026-12-04. Builds on the Support Policy (SUP-01), which already
lists English and Arabic for both tiers.

---

## 1. What "support in English and Arabic" means

You can raise, follow and close every support ticket in **English or Arabic**,
and get the same service in either language: the same response targets
(SUP-01 §4), the same severity rules and the same escalation path.

* **The language of the ticket is the language you write in.** We answer in
  that language for the life of the ticket. You can ask to switch at any
  time.
* **Targets do not change with the language.** A ticket in Arabic has the
  same first-response and update targets as one in English.
* **Technical detail.** Product names, screen names, error messages and log
  extracts are quoted as they appear (often in English), with the explanation
  in your language.
* **If the two versions of a document differ**, the English version of a
  contract or policy prevails, unless your order form says otherwise.

## 2. Hours and languages per channel

Support hours are those of SUP-01 §2: Standard, Sunday–Thursday 08:00–18:00
Gulf Standard Time (GST), excluding UAE public holidays *[same working-week
question as SUP-01]*; Premium, 24×7 for Severity 1 and 08:00–20:00 GST for
other severities.

| Channel | English | Arabic | Notes |
|---|---|---|---|
| Support portal | ✓ all support hours | ✓ all support hours | The portal screens are available in English and Arabic (right-to-left); choose the language on the sign-in page or in your profile |
| Email | ✓ all support hours | ✓ all support hours | Write in either language; we reply in the same one |
| Phone hotline (Premium, Severity 1) | ✓ 24×7 | ✓ during support hours; **outside support hours** the call is answered in English and an Arabic-speaking engineer joins or calls back within **[60] minutes** if you ask | *[Support lead: confirm the out-of-hours Arabic cover can be staffed; otherwise say "English only outside support hours".]* |
| Escalation (SUP-01 §6) | ✓ | ✓ | Level 3 and 4 contacts speak both languages *[confirm]* |
| Incident notices and maintenance notices (LEG-05 §4–5) | ✓ | ✓ | Sent in both languages in one email (Arabic first or English first, as you choose at onboarding) |
| Incident reports after a major outage (LEG-05 §5.2) | ✓ within the committed time | ✓ translation within **5 further business days** on request | The English report is sent first so you are not kept waiting |
| Quarterly service review (Premium, SUP-08) | ✓ | ✓ on request | Meeting in either language; the report pack in English, Arabic on request |
| Product documentation | ✓ | Partly: the portal guide and agent guide in Arabic are in preparation | Administration and technical documentation are in English |
| Training (SUP-11) | ✓ | ✓ trainer-led in Arabic on request; Arabic slides and exercise cards are in preparation | |

**The product itself.** The end-user portal, sign-in, the dashboard and the
Organisation administration screens are available in Arabic with a
right-to-left layout. Other staff screens are in English today. Your own
content (service catalogue, request forms, knowledge articles, notification
wording) is shown in the language you write it in.

## 3. Templates we use

We use the templates in section 4 for the messages you receive most often.
Each has an English and an Arabic version with the same fields
(`{{field}}`), so the two always say the same thing.

| # | Template | Sent when |
|---|---|---|
| T1 | Ticket received | A new ticket is logged |
| T2 | More information needed | We cannot continue without your answer |
| T3 | Service incident: first notice | An unplanned outage or major degradation affects your service |
| T4 | Service incident: update, and resolved | During and at the end of that incident |
| T5 | Ticket resolved | We believe your ticket is fixed |
| T6 | Planned maintenance | At least [5] business days before planned maintenance (LEG-05 §4.1) |
| T7 | Escalation received | You escalate a ticket (SUP-01 §6) |

Severity names in both languages:

| Severity | English | Arabic |
|---|---|---|
| S1 | Critical | حرجة |
| S2 | High | عالية |
| S3 | Medium | متوسطة |
| S4 | Low | منخفضة |

## 4. The templates

### T1 — Ticket received

**English**

> **Subject:** [{{ticket_ref}}] We have received your ticket
>
> Dear {{contact_name}},
>
> Thank you for contacting Arcus Service Desk support. We have received your
> ticket {{ticket_ref}}, "{{ticket_title}}", with severity {{severity}}.
>
> A support engineer will respond within {{response_target}} (support hours:
> {{support_hours}}). You can follow the ticket and add information at
> {{portal_link}}.
>
> If this is a critical issue (Severity 1), please also call {{hotline}} or
> mark the ticket as Severity 1 in the portal.
>
> Kind regards,
> Arcus Support team

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** [{{ticket_ref}}] تم استلام تذكرتكم
>
> السيد/السيدة {{contact_name}}،
> تحية طيبة وبعد،
>
> نشكركم على تواصلكم مع فريق دعم Arcus Service Desk. لقد استلمنا تذكرتكم رقم
> {{ticket_ref}} بعنوان "{{ticket_title}}"، بدرجة خطورة {{severity}}.
>
> سيقوم أحد مهندسي الدعم بالرد عليكم خلال {{response_target}} (ساعات الدعم:
> {{support_hours}}). يمكنكم متابعة التذكرة وإضافة أي معلومات عبر الرابط
> {{portal_link}}.
>
> إذا كانت المشكلة حرجة (درجة الخطورة 1)، يرجى أيضًا الاتصال على الرقم
> {{hotline}} أو تحديد درجة الخطورة 1 للتذكرة في البوابة.
>
> مع أطيب التحيات،
> فريق دعم Arcus

</div>

### T2 — More information needed

**English**

> **Subject:** [{{ticket_ref}}] We need more information
>
> Dear {{contact_name}},
>
> We are working on ticket {{ticket_ref}}, "{{ticket_title}}". To continue, we
> need the following from you:
>
> {{information_needed}}
>
> Please reply to this email or add the information in the portal
> ({{portal_link}}). The ticket is on hold until we hear from you. If we have
> no answer after {{days}} business days we will contact you again, and may
> then close the ticket; you can reopen it at any time by replying.
>
> Kind regards,
> Arcus Support team

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** [{{ticket_ref}}] نحتاج إلى معلومات إضافية
>
> السيد/السيدة {{contact_name}}،
> تحية طيبة وبعد،
>
> نعمل حاليًا على معالجة التذكرة رقم {{ticket_ref}} بعنوان "{{ticket_title}}"،
> ولكي نتمكن من المتابعة نحتاج منكم إلى ما يلي:
>
> {{information_needed}}
>
> يرجى الرد على هذا البريد الإلكتروني أو إضافة المعلومات عبر البوابة
> ({{portal_link}}). ستبقى التذكرة معلّقة إلى حين وصول ردكم. وإذا لم يصلنا رد
> خلال {{days}} أيام عمل فسنتواصل معكم مرة أخرى، وقد نقوم بعد ذلك بإغلاق
> التذكرة، علمًا بأنه يمكنكم إعادة فتحها في أي وقت بالرد على هذا البريد.
>
> مع أطيب التحيات،
> فريق دعم Arcus

</div>

### T3 — Service incident: first notice

**English**

> **Subject:** [Service incident {{incident_ref}}] {{service}}: {{short_description}}
>
> Dear administrator,
>
> We are investigating a problem affecting {{service}} since {{start_time}}
> GST.
>
> * **Impact:** {{impact}}
> * **What we are doing:** {{actions}}
> * **Workaround:** {{workaround_or_none}}
>
> We will send the next update by {{next_update_time}} GST, or sooner if the
> situation changes.
>
> Arcus Support team

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** [حادثة في الخدمة {{incident_ref}}] {{service}}: {{short_description}}
>
> السادة مسؤولو النظام،
> تحية طيبة وبعد،
>
> نقوم حاليًا بالتحقيق في مشكلة تؤثر على {{service}} منذ الساعة
> {{start_time}} بتوقيت الخليج.
>
> * **الأثر:** {{impact}}
> * **الإجراءات الجارية:** {{actions}}
> * **الحل المؤقت:** {{workaround_or_none}}
>
> سنرسل إليكم التحديث التالي في موعد أقصاه الساعة {{next_update_time}}
> بتوقيت الخليج، أو قبل ذلك إذا تغيّر الوضع.
>
> فريق دعم Arcus

</div>

### T4 — Service incident: update, and resolved

**English — update**

> **Subject:** [Service incident {{incident_ref}}] Update {{update_no}}: {{status}}
>
> Current status: {{status}}.
> Since the last update: {{progress}}.
> Workaround: {{workaround_or_none}}.
> Next update by {{next_update_time}} GST.

**English — resolved**

> **Subject:** [Service incident {{incident_ref}}] Resolved
>
> The incident affecting {{service}} was resolved at {{end_time}} GST, after
> {{duration}}. Preliminary cause: {{cause}}.
> {{report_sentence}}
> We apologise for the disruption.

*`{{report_sentence}}`, when the outage lasted more than [4] hours (LEG-05
§5.2): "We will send you an incident report within [5] business days." /
"سنرسل إليكم تقريرًا عن الحادثة خلال [5] أيام عمل."*

**Arabic — update**

<div dir="rtl" lang="ar">

> **الموضوع:** [حادثة في الخدمة {{incident_ref}}] التحديث رقم {{update_no}}: {{status}}
>
> الحالة الحالية: {{status}}.
> ما تم إنجازه منذ التحديث السابق: {{progress}}.
> الحل المؤقت: {{workaround_or_none}}.
> التحديث التالي في موعد أقصاه الساعة {{next_update_time}} بتوقيت الخليج.

</div>

**Arabic — resolved**

<div dir="rtl" lang="ar">

> **الموضوع:** [حادثة في الخدمة {{incident_ref}}] تم الحل
>
> تم حلّ الحادثة التي أثّرت على {{service}} في تمام الساعة {{end_time}}
> بتوقيت الخليج، بعد {{duration}}. السبب المبدئي: {{cause}}.
> {{report_sentence}}
> نعتذر عمّا سببه ذلك من إزعاج.

</div>

### T5 — Ticket resolved

**English**

> **Subject:** [{{ticket_ref}}] Resolved: {{ticket_title}}
>
> Dear {{contact_name}},
>
> We have resolved ticket {{ticket_ref}}, "{{ticket_title}}".
>
> **Resolution:** {{resolution}}
>
> If the problem is not fixed, reply to this email or reopen the ticket in
> the portal within {{reopen_days}} days. After that the ticket closes
> automatically.
>
> Kind regards,
> Arcus Support team

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** [{{ticket_ref}}] تم الحل: {{ticket_title}}
>
> السيد/السيدة {{contact_name}}،
> تحية طيبة وبعد،
>
> تم حلّ التذكرة رقم {{ticket_ref}} بعنوان "{{ticket_title}}".
>
> **الحل:** {{resolution}}
>
> إذا لم تُحلّ المشكلة، يرجى الرد على هذا البريد أو إعادة فتح التذكرة عبر
> البوابة خلال {{reopen_days}} أيام، وبعد ذلك ستُغلق التذكرة تلقائيًا.
>
> مع أطيب التحيات،
> فريق دعم Arcus

</div>

### T6 — Planned maintenance

**English**

> **Subject:** Planned maintenance of Arcus Service Desk on {{date}}
>
> Dear administrator,
>
> We will carry out planned maintenance on {{date}} from {{start}} to {{end}}
> GST.
>
> * **What changes:** {{summary}} (release notes: {{release_notes_link}})
> * **Expected effect:** {{effect}}
> * **Action needed from you:** {{action_or_none}}
>
> If you have a critical activity during this window, please reply by
> {{reply_by}}.
>
> Arcus Support team

*`{{effect}}`: "no interruption expected" / "the service will be unavailable
for up to {{minutes}} minutes" — "لا يُتوقع أي انقطاع" / "ستكون الخدمة غير
متاحة لمدة تصل إلى {{minutes}} دقيقة".*

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** صيانة مجدولة لـ Arcus Service Desk بتاريخ {{date}}
>
> السادة مسؤولو النظام،
> تحية طيبة وبعد،
>
> سنقوم بأعمال صيانة مجدولة بتاريخ {{date}} من الساعة {{start}} حتى الساعة
> {{end}} بتوقيت الخليج.
>
> * **التغييرات:** {{summary}} (ملاحظات الإصدار: {{release_notes_link}})
> * **الأثر المتوقع:** {{effect}}
> * **الإجراء المطلوب منكم:** {{action_or_none}}
>
> إذا كان لديكم نشاط حرج خلال هذه الفترة، يرجى إبلاغنا بالرد على هذا البريد
> قبل {{reply_by}}.
>
> فريق دعم Arcus

</div>

### T7 — Escalation received

**English**

> **Subject:** [{{ticket_ref}}] Your escalation has been received
>
> Dear {{contact_name}},
>
> We have received your escalation of ticket {{ticket_ref}}.
> {{escalation_owner}}, {{escalation_role}}, now oversees it and will contact
> you by {{contact_by}}.
>
> What we are doing now: {{actions}}
>
> Kind regards,
> {{escalation_owner}}
> Arcus Support

**Arabic**

<div dir="rtl" lang="ar">

> **الموضوع:** [{{ticket_ref}}] تم استلام طلب التصعيد
>
> السيد/السيدة {{contact_name}}،
> تحية طيبة وبعد،
>
> لقد استلمنا طلبكم لتصعيد التذكرة رقم {{ticket_ref}}. يتولى
> {{escalation_owner}}، {{escalation_role}}، الإشراف عليها الآن، وسيتواصل
> معكم في موعد أقصاه {{contact_by}}.
>
> الإجراءات الجارية حاليًا: {{actions}}
>
> مع أطيب التحيات،
> {{escalation_owner}}
> دعم Arcus

</div>

## 5. Internal: making it work

**Staffing.** At least **one Arabic-speaking support engineer on every
support-hours shift**, and one Arabic speaker among the level-2 and level-3
escalation contacts. For Premium out-of-hours S1 calls, either an
Arabic-speaking engineer in the on-call rota, or a named Arabic-speaking
engineer who can be called (the [60]-minute callback in section 2). *[Support
lead: confirm against the rota before approval.]*

**Routing.** In the support desk (our own Arcus Service Desk), record the
ticket language on the ticket (a custom field or a category such as
"Language: Arabic") and route Arabic tickets to the Arabic-speaking
engineers' team. Report response times by language every month, to show the
targets are met equally (SUP-01 §8).

**Writing in Arabic.** Use Modern Standard Arabic in a formal register; keep
product terms in Latin script where the screen shows them in English; dates
as `2026-12-04` or written out; times with "بتوقيت الخليج" (GST). Use the
glossary below so every engineer uses the same words.

| English | Arabic |
|---|---|
| Ticket | تذكرة |
| Incident | حادثة |
| Service request | طلب خدمة |
| Problem | مشكلة |
| Change | تغيير |
| Severity | درجة الخطورة |
| Priority | الأولوية |
| Workaround | حل مؤقت |
| Escalation | تصعيد |
| Support portal | بوابة الدعم |
| Planned maintenance | صيانة مجدولة |
| Release notes | ملاحظات الإصدار |
| Administrator | مسؤول النظام |
| Agent | موظف الدعم |
| Knowledge article | مقالة معرفية |

**Before approval**
1. A native Arabic speaker on the support team reviews every Arabic text in
   section 4 and the glossary.
2. The Support lead confirms the out-of-hours Arabic cover (section 2) or the
   line is changed.
3. Load T1, T2, T5 and T7 as response templates in the support desk; T3, T4
   and T6 in the outage-communication checklist (OPS incident process).
