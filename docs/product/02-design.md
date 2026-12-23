# Arcus ITSM — Design

**Audience:** product owners, designers, customers evaluating the user experience, and frontend engineers · **Last updated:** 2026-12-03 · **Based on commit** `711c578a`

## At a glance

- **One product, one look.** Every screen — the public landing page, sign-in, the end-user portal and the staff app — shares one visual language: a near-black canvas with a violet accent, glassy rounded cards and the Inter typeface. A lavender-white light version is designed alongside it, not generated from it.
- **Simple for occasional users, complete for experts.** The portal asks plain questions ("What is it about?", "How urgent is it?"). The staff app reaches every record in the system, with purpose-built screens for the daily work.
- **If you can see it, it works.** The menus are generated from a list of finished modules. There are no greyed-out "coming soon" links and no dead buttons by design.
- **Readable by everyone.** Text contrast meets the WCAG 2.1 AA standard in both light and dark looks. Status is never shown by colour alone. Everything works with a keyboard, and automated accessibility checks run on every pull request.
- **Arabic and right-to-left.** The portal, sign-in, the staff shell, the dashboard and customer administration are translated into Arabic. Choosing Arabic mirrors the whole layout.
- **Each customer's own brand.** An administrator can set the product name, logo and accent colour for their organisation. The product adjusts the colour automatically so it stays readable.
- **Works on a phone.** Below laptop width, the sidebar becomes a drawer and tables scroll sideways. Every design was captured at desktop and phone sizes (`docs/design/`).

## Contents

- [Design principles](#design-principles)
- [The design system](#the-design-system)
  - [Tokens](#tokens)
  - [Colour](#colour)
  - [Typography](#typography)
  - [Shape, elevation and motion](#shape-elevation-and-motion)
  - [Components](#components)
  - [Charts](#charts)
- [The public look and the staff look](#the-public-look-and-the-staff-look)
- [Navigation model](#navigation-model)
- [Main user flows](#main-user-flows)
- [Accessibility](#accessibility)
- [Right-to-left and Arabic](#right-to-left-and-arabic)
- [Tenant branding](#tenant-branding)
- [Dark mode](#dark-mode)
- [Responsive behaviour](#responsive-behaviour)
- [Design references](#design-references)
- [Known design gaps](#known-design-gaps)
- [Related documents](#related-documents)

---

## Design principles

These come from `frontend/docs/ui-guidelines.md`, the comments in `frontend/src/styles/`, and the module registry. They exist so that modules built by different people read as one product.

| # | Principle | What it means in practice | Enforced by |
|---|---|---|---|
| 1 | **Users never meet iTop** | No iTop vocabulary on screen: no OQL, no class codes, no iTop status codes, no "iTop" name | The BFF translates; root `README.md` non-negotiables; PR #56 |
| 2 | **Honest navigation** | A module is registered only once it is built; links to unbuilt screens are hidden, not disabled | `frontend/src/config/modules.ts`, `isModuleRegistered()` |
| 3 | **Never write a raw colour** | Components use token utilities (`bg-surface`, `text-ink`), never hex values | `frontend/docs/ui-guidelines.md` §1 |
| 4 | **Light and dark are both designed** | Each token has an independently chosen dark step; adding a token means adding both | `globals.css`, `public-theme.css` |
| 5 | **Status is never colour alone** | Every status pairs colour with a dot or icon and a text label; status colours are never reused for chart series | `StatusPill`, `PriorityBadge`; unit tests |
| 6 | **States are part of the feature** | Every data surface has loading (skeleton shaped like the content), empty, error and loaded states | `Skeleton`, `EmptyState`, `ErrorBoundary` |
| 7 | **One page composition** | Every routed screen opens with `PageHeader` (breadcrumbs, title, description, actions); filters sit in one row above the content; modules never draw chrome | `AgentLayout`, `PageHeader` |
| 8 | **Accessibility is a floor, not a feature** | Real buttons and links, labelled icon buttons, one visible focus treatment, landmarks, tabular numbers in tables | `a11y.test.tsx`, `tests/journeys/a11y.spec.ts` |
| 9 | **Plain words** | Labels describe the user's task ("Take it", "Raise a request", "Is the problem solved?"), not the system's | `frontend/src/lib/i18n/locales/en.ts` |

---

## The design system

### Tokens

All raw values are CSS custom properties prefixed `--arcus-`. Tailwind CSS 4 maps them onto utilities with `@theme inline`, so a theme switch is a single attribute flip on `<html>` and nothing re-renders.

| File | Role |
|---|---|
| `frontend/src/styles/globals.css` | The base token set (light and dark), the Tailwind mapping, base styles (focus ring, tables, scrollbars, reduced motion) |
| `frontend/src/styles/public-theme.css` | The product look: the same tokens re-pointed under `[data-public-theme]` (dark, light, or `follow`) |
| `frontend/src/theme/tokens.ts`, `charts.ts` | `var()` references for code that must hand a colour to a library (Recharts) and the chart palette rules |
| `frontend/src/lib/branding/palette.ts` | Turns a tenant's accent colour into contrast-safe brand tokens |

Token families:

| Family | Tokens | Utility examples |
|---|---|---|
| Surfaces | `canvas`, `surface`, `surface-raised`, `surface-sunken`, `surface-hover` | `bg-canvas`, `bg-surface` |
| Ink | `ink`, `ink-secondary`, `ink-muted`, `ink-inverse` | `text-ink`, `text-ink-muted` |
| Lines | `line`, `line-strong`, `grid` | `border-line` |
| Brand | `brand`, `brand-hover`, `brand-active`, `brand-soft`, `brand-soft-hover`, `brand-ink`, `ring`, `on-brand` | `bg-brand`, `bg-brand-soft text-brand-ink` |
| Status (reserved) | `good`, `warning`, `serious`, `critical`, `neutral`, `info`, each with `-soft` and `-ink` | via `StatusPill`, `Badge` |
| Chart series | `series-1` … `series-8` (fixed, validated order) | via `createSeriesScale()` |
| Sequential ramp | `seq-100` … `seq-700` | magnitude encodings |
| Elevation | `shadow-xs` … `shadow-lg` | `shadow-card`, `shadow-overlay` |
| Shape | `radius-control`, `radius-card`, `radius-panel`, `radius-pill` | `rounded-card` |
| Layout | sidebar width, collapsed rail (72 px), topbar (56 px) | `ps-sidebar`, `pt-topbar` |

### Colour

The product look (`public-theme.css`), used by every screen:

| Role | Dark (default) | Light |
|---|---|---|
| Canvas | `#050507` near-black | `#f6f5fb` lavender-white |
| Card surface | `#0f0f14` | `#ffffff` |
| Primary text | `#ffffff` | `#0d0b1a` |
| Brand accent | `#6d4aff` violet | `#6d4aff` violet |
| Lines | white at 9% opacity (hairline) | soft lavender grey |

Contrast promises written into the token file: every ink step is at least 4.5:1 on canvas, surface and raised surface in its own mode; white on the brand fill (and on both ends of the brand gradient) is at least 4.5:1; input borders are at least 3:1. Violet *text* always uses `brand-ink`, never `brand`.

The base set in `globals.css` (a blue accent, `#2563eb`) predates the redesign. It remains the fallback for anything rendered outside a `[data-public-theme]` scope; in practice every layout sets the scope.

**Status colours** are reserved roles: good (green), warning (amber), serious (orange), critical (red), neutral (slate) and info (blue). They are never used as a chart series, so a red mark in a chart can never be mistaken for "critical priority".

### Typography

| Use | Setting |
|---|---|
| Typeface | **Inter Variable** (`@fontsource-variable/inter`), with **Noto Sans Arabic Variable** for Arabic glyphs; the Arabic files download only when Arabic text is on the page (unicode-range) |
| Fallbacks | Segoe UI, system-ui, -apple-system, sans-serif |
| Font features | `cv11`, `ss01` in the product look (stylistic alternates for clearer digits and letters) |
| Numbers | Table cells and `.tabular` use tabular figures so columns line up; hero figures stay proportional |
| Sizes | Body text 13–14 px in dense staff screens (`text-[13.5px]` nav items, 13 px tables, 12 px table headers); larger display sizes on the landing page and portal |

### Shape, elevation and motion

| Element | Staff base | Product look |
|---|---|---|
| Controls (buttons, inputs, chips) | 10 px radius | 12 px radius |
| Cards and panels | 14 px | 20 px |
| Modals and drawers | 16 px | 20 px |
| Status badges | pill | pill |

Shadows step from `xs` to `lg`; dark mode uses deeper, more opaque shadows. Motion is short (150–200 ms colour and padding transitions, a page-in fade). Under `prefers-reduced-motion: reduce`, animations and transitions are cut to near zero (`globals.css`). Charts never animate.

### Components

The shared library lives in `frontend/src/components/`. Anything used by two or more modules is promoted here rather than copied; `components/` never imports from `features/`.

| Folder | Components | Notes |
|---|---|---|
| `ui/` | `Button` (primary, secondary, ghost, subtle, danger, link; sm/md/lg; loading), `IconButton` (requires `label`), `Input`, `Select`, `Tabs`, `Card` (+ header, body, footer), `Avatar`, `Badge`, `Skeleton` | `buttonClasses()` gives a link the look of a button, so a link is never nested in a button |
| `data-display/` | `DataTable` (TanStack Table: sorting, row click, loading rows, density), `Pagination` and `usePagedRows` (one shared pager, PR #49), `StatusPill`, `PriorityBadge`, `OperationalStatusPill`, `PendingNote`, `KpiCard`, `Sparkline`, `TrendChart`, `DonutChart`, `ChartTooltip` | Status components pair colour with a dot and a label |
| `feedback/` | `EmptyState`, `ErrorBoundary` (with retry), `Spinner`, `RouteFallback` | A module crash stays inside the content well |
| `layout/` | `Sidebar`, `ItopNavigation`, `Topbar`, `PageHeader`, `Breadcrumbs`, `Logo` | Owned by the shell; modules never render chrome |
| `overlays/` | `CommandPalette` | Ctrl/⌘ + K |
| `public/` | `PublicTheme`, `PublicParts`, `Reveal`, `SkipLink` | The product look scope and shared public pieces |

A hand-written table that must look like `DataTable` uses the `.ui-table` and `.ui-table-frame` classes in `globals.css`.

Feature-specific components stay in their feature (for example `features/records/components/TransitionDialog.tsx`, `features/changes/components/RiskCard.tsx`). The exhaustive, screen-by-screen inventory is `frontend/docs/ui-inventory.md` (note: it was generated at an earlier commit; see [Known design gaps](#known-design-gaps)).

### Charts

Rules from `frontend/docs/ui-guidelines.md` §3 and `frontend/src/theme/charts.ts`:

- Pick the form from the data's job; sometimes the answer is a stat tile, not a chart.
- **One y-axis, never two.**
- Series colours are assigned in a **fixed slot order and never cycled**; colour follows the entity, so filtering a series never repaints the others. The order was chosen by a palette validator for colour-vision-deficiency separation in both modes.
- At most eight series; fold the rest into "Other".
- A legend for two or more series, and direct labels with four or fewer.
- Hairline horizontal gridlines only; every chart has a hover layer; no animation.

---

## The public look and the staff look

The product went through three visual stages, all in October 2026:

```mermaid
timeline
  title How the look evolved
  2026-10-06 : First staff shell, blue accent on light and dark tokens
  2026-10-21 : Public look for the landing page, sign-in and portal (PR #17)
             : Staff app moved into the public look (PR #20)
  2026-10-29 : Redesign - near-black and violet, new landing page, restyled sign-in, staff app and portal (PR #38)
  2026-10-30 : Tenant branding, Arabic and right-to-left, accessibility pass (PR #44)
```

Today both audiences share the same tokens; they differ in layout and in how the theme is chosen.

| | Public look | Staff look |
|---|---|---|
| **Screens** | Landing page (`/`), sign-in, register, forgot and reset password, the portal (`/portal/*`) | Everything under the staff shell (`AgentLayout`): dashboard, records, queues, administration |
| **Theme scope** | `data-public-theme="dark"` (default) or `"light"`, switchable by the visitor | `data-public-theme="follow"`: dark or light from the staff theme preference on `<html data-theme>` |
| **Layout** | Top header with logo, centred content, large type, generous spacing (`PortalLayout`) | Fixed sidebar, fixed 56 px topbar, content well up to 1600 px wide |
| **Density** | Low: cards, plain questions, one task per screen | High: tables, tabs, filters, bulk actions |
| **Navigation** | A few tabs: Home, My requests, New request, Knowledge base, Approvals, My profile | Sidebar by module, command palette, breadcrumbs |
| **Images** | [`docs/design/public-look/`](../design/public-look/) | [`docs/design/staff-look/`](../design/staff-look/) |

Before and after the redesign, at 1440 px and 390 px: [`docs/screenshots/ui-redesign/before/`](../screenshots/ui-redesign/before/) and [`docs/screenshots/ui-redesign/after/`](../screenshots/ui-redesign/after/) — for example [dashboard after](../screenshots/ui-redesign/after/dashboard-1440.png), [portal after](../screenshots/ui-redesign/after/portal-1440.png).

| Public look | Staff look |
|---|---|
| ![Portal home, dark](../design/public-look/portal-home-desktop-dark.png) | ![Dashboard, dark](../design/staff-look/dashboard-desktop-dark.png) |
| ![Sign-in, light](../design/public-look/sign-in-desktop-light.png) | ![Record detail, light](../design/staff-look/record-detail-desktop-light.png) |

---

## Navigation model

### The module registry

`frontend/src/config/modules.ts` is the single source of truth for what the staff app contains. The sidebar, the route table (`frontend/src/app/router/routes.tsx`) and the command palette are all generated from it; none has its own list. The backend has a twin registry (`backend/src/config/modules.ts`), reported by `GET /api/meta/modules`.

Each entry declares:

| Field | Purpose |
|---|---|
| `id`, `label`, `path`, `icon`, `description` | Identity, sidebar label, route, icon (lucide-react), palette line |
| `group` | `operations`, `resources` or `administration` |
| `home` | The sidebar module the page sits in (for example `ChangeManagement`); without one, the page is listed on its own at the top |
| `feature` | The licence feature that unlocks it; outside the edition, the page leaves the menus and its route shows "Not included in your edition" (`EditionGate`) |
| `badgeKey` | Which counter feeds a sidebar badge (for example pending approvals) |
| `hidden` | Routable but not in the menus (the generic record screens, dashboards, Incidents) |
| `adminOnly`, `operatorOnly` | Offered only to administrators, or to platform operators on the platform's own address; the BFF refuses the API to anyone else |
| `component`, `children` | Lazily loaded screen and its nested routes (`:id`, `new`, `import`…) |

### The sidebar

```mermaid
flowchart TD
  R["modules.ts<br/>(our pages)"] --> SB["Sidebar"]
  N["GET /api/meta/navigation<br/>(iTop's menu groups, from the extracted schema)"] --> SB
  L["Licence features + role<br/>(edition, admin, operator)"] --> SB
  SB --> T["Top: standalone pages<br/>Dashboard, Approvals, My team's queue,<br/>My drafts, Time logged, Queries"]
  SB --> G["Modules: Configuration management, Helpdesk,<br/>Incident, Problem, Change, Service management,<br/>Data administration, Administration"]
  G --> E["iTop's entries first<br/>(Overview, New…, Search…, lists)"]
  G --> P["Then our pages for that module<br/>(e.g. Awaiting CAB, Change calendar, PIR due)"]
```

- iTop's menu groups come from the BFF (`GET /api/meta/navigation`), so installing an iTop module and re-extracting the schema makes its group appear without frontend changes (`ItopNavigation.tsx`).
- Our pages are merged into their home module after iTop's entries (PR #59, "Sidebar organised by module").
- Where one of our pages replaces an iTop entry (user accounts, audit categories, customer contracts, SLAs, SLTs), the iTop entry is dropped — but only when the replacement is offered to that user, so nobody loses a way in.
- The active item has a brand-coloured marker *shape* as well as a tinted background, so "which page am I on" is not colour-only.
- The group containing the current page opens automatically; the sidebar collapses to a 72 px icon rail.

### Other ways to move around

| Mechanism | Where | Behaviour |
|---|---|---|
| **Command palette** | Ctrl/⌘ + K, or the topbar search button | A flat, typed list of every built module and every iTop sidebar entry; arrow keys and Enter. It navigates; it does not yet search inside records |
| **Breadcrumbs** | Every `PageHeader` | Home › module › record |
| **Cross-links** | Dashboard cards ("View all →") | Shown only when the target module is registered |
| **Record links** | Any reference field or related list | Opens the generic record screen `/records/:className/:id` |
| **Notification bell** | Topbar | Unread in-app notifications; each opens its record |

---

## Main user flows

### 1. Raise a request in the portal

```mermaid
sequenceDiagram
  actor U as End user
  participant P as Portal (/portal/new)
  participant B as The BFF
  participant I as iTop
  actor A as Approver
  actor G as Agent
  U->>P: Choose a service, then "More precisely" (subcategory)
  P->>B: GET /api/portal/request-form
  B-->>P: The extra questions for that service
  U->>P: Title, description, urgency, answers
  P->>B: POST /api/portal/requests
  B->>I: Create the request for the caller's organisation
  I-->>B: Reference and target date
  B-->>P: Request page with "Expected to be resolved by…"
  opt An approval rule applies to the subcategory
    I->>A: Email and bell notification
    A->>P: /portal/approvals/:id - Approve or Reject
    P->>B: POST /api/me/approvals/:id/approve
    B->>I: Answer as the approver (recorded in their name)
  end
  G->>B: Takes it from the team queue, works it, resolves it
  B-->>U: Status and messages on /portal/requests/:id
  U->>P: "Is the problem solved?" - confirm with a rating, or Reopen
```

Screens: [new request](../design/public-look/portal-new-desktop-dark.png), [my requests](../design/public-look/portal-requests-desktop-dark.png), [a request](../design/public-look/portal-request-desktop-dark.png). End users add files once the request exists; they can also cancel an open request.

### 2. Handle an incident

```mermaid
flowchart TD
  A1["Email to the support mailbox"] --> N
  A2["Agent: New incident<br/>(/incidents/new, drafts kept)"] --> N
  N["New incident"] --> R{"Assignment rules<br/>(service, subcategory,<br/>organisation, category)"}
  R --> Q["Team queue<br/>(/team-queue)"]
  Q -->|"Take it"| W["Agent works it on the record screen<br/>case log, duplicates suggested,<br/>priority override with a reason, worklogs"]
  W --> H{"Waiting on someone?"}
  H -->|yes| P["Pending, with a next-action date"] --> W
  W --> M{"Wide impact?"}
  M -->|yes| MI["Major incident tab:<br/>stakeholder updates, child incidents"] --> W
  W --> S["Resolved"]
  S -->|"Caller confirms in the portal"| C["Closed"]
  S -->|"No answer: reminder, then auto-close<br/>after the tenant's delay"| C
```

Screens: [new incident](../design/staff-look/incident-new-desktop-dark.png), [record detail](../design/staff-look/record-detail-desktop-dark.png), [lifecycle transition dialog](../design/staff-look/transition-dialog-desktop-dark.png). Lifecycle buttons follow iTop's own rights for the user (PR #32).

### 3. A change through the CAB

```mermaid
flowchart LR
  C["New change<br/>routine, normal or emergency"] --> PL["Plans the type requires<br/>(implementation, rollback, test)"]
  PL --> RK["Risk questionnaire<br/>score 0-100, low/medium/high"]
  RK -->|"High-risk routine change"| X["Refused: raise it as a<br/>normal change"]
  RK --> PN["Planned"]
  PN -->|"Normal or emergency"| CAB["Awaiting CAB queue<br/>(/cab)"]
  CAB --> D{"CAB decision<br/>(meeting date, attendees,<br/>conditions)"}
  D -->|approved| CAL["Change calendar<br/>clashes and blackouts flagged"]
  D -->|deferred| CAB
  D -->|rejected| END1["Not approved"]
  PN -->|"Routine"| CAL
  CAL --> IM["Implemented"]
  IM --> PIR["PIR due (/pir-due)<br/>outcome, lessons, incidents caused"]
  PIR --> CL["Closed"]
```

Plans, risk and CAB decisions are on the change's **CAB & plans** tab. The BFF refuses the Plan or Implement step until the required plans exist and the risk rules are met (`backend/src/modules/changes/changes.service.ts`).

### 4. An administrator imports data

```mermaid
sequenceDiagram
  actor Ad as Administrator
  participant W as Data import (/data-import)
  participant B as The BFF
  participant I as iTop
  Ad->>W: Choose what to load (people, organisations, teams, locations, CIs, software)
  Ad->>W: Upload a file (Excel, CSV, LibreOffice, JSON, XML, Word or PDF table)
  W->>B: POST /api/admin/data-import/read
  B-->>W: Headings and rows (converted, nothing kept)
  Ad->>W: Map columns to fields, choose the matching keys
  W->>B: POST /api/admin/data-import/:class/preview
  B-->>W: Per row: create, update, unchanged or error
  Ad->>W: Run
  W->>B: POST /api/admin/data-import/:class/run
  B->>I: Writes through the REST API, row by row
  B-->>W: Report (kept, downloadable)
```

For feeds that must stay in step with another system, the administrator defines a **sync source** (`/data-import/sync-sources`), backed by iTop Data Synchro, and runs it with a file (a simulate option rolls the run back). Screen: [import](../design/staff-look/import-desktop-dark.png).

---

## Accessibility

| Area | What the product does | Where |
|---|---|---|
| Contrast | Ink at least 4.5:1 and input borders at least 3:1 on every surface in both looks; focus ring 5.2:1 on white in the base set | `globals.css`, `public-theme.css` comments |
| Keyboard | Skip-to-content link; one visible focus outline everywhere; command palette fully keyboard driven; Escape closes the mobile drawer and dialogs | `SkipLink`, `:focus-visible` rule, `AgentLayout` |
| Semantics | Real `<button>` and `<a>` elements; landmark labels on the landmark; icon-only buttons must have a label; decorative icons hidden from screen readers | `IconButton`, guidelines §7 |
| Not colour alone | Status pills and priority badges carry a dot and a label; the active nav item has a marker shape | `StatusPill`, `PriorityBadge`, `Sidebar` |
| Motion | Respects `prefers-reduced-motion`; charts do not animate | `globals.css` |
| Testing | axe-core (WCAG 2.0/2.1 A and AA) on shared components in unit tests; a Playwright journey scans the sign-in, staff shell, dashboard, records, users, organisation admin and portal screens in the dark, light and Arabic right-to-left looks, including colour contrast | `frontend/src/components/ui/a11y.test.tsx`, `frontend/tests/journeys/a11y.spec.ts` |

The accessibility pass landed with PR #44.

---

## Right-to-left and Arabic

- **Languages:** English and Arabic (`frontend/src/lib/i18n/locales/en.ts`, `ar.ts`, i18next).
- **Choosing a language:** the language picker is on the sign-in page, in the portal header and in the staff topbar. It sets `<html lang dir>`, is saved on the device, and is saved on the account (`PUT /api/auth/language`) so it follows the user.
- **Mirroring:** the product look is written with logical CSS properties (`ms-`/`me-`, `ps-`/`pe-`, `start`/`end`, `border-s`), and arrows flip with Tailwind's `rtl:` variant, so `dir="rtl"` mirrors the layout with no other change. Table headers align to the start edge in both directions.
- **Arabic type:** Noto Sans Arabic, loaded only when Arabic text appears.
- **Coverage:** translated today — the shell (sidebar, topbar, menus), sign-in and password screens, the portal, the dashboard and Organisation admin. Other staff screens (record screens, administration pages) mirror correctly but their labels are in English, and iTop's own field labels come from the schema in English.

Screens in right-to-left: [landing](../design/public-look/rtl-landing-desktop-dark.png), [portal home](../design/public-look/rtl-portal-home-desktop-dark.png), [record list](../design/staff-look/record-list-desktop-dark-rtl.png), [dashboard](../design/staff-look/dashboard-desktop-dark-rtl.png).

---

## Tenant branding

On a multi-customer platform, each customer's administrator sets their look in **Organisation admin → Branding** (`/organisation`, `features/tenant-admin`):

| Setting | Detail |
|---|---|
| Product name | Replaces the default name in the logo lockup and the browser tab title |
| Accent colour | Colour well and hex field |
| Logo | PNG, JPEG, WebP or SVG, up to 200 KB; replaces the default mark and the favicon |
| Preview | Live preview in the dark and light looks, with contrast fixes applied; "Back to the default look" resets it |

The frontend reads `GET /api/branding` (`features/branding/BrandingProvider.tsx`). The accent colour re-points the brand tokens: `lib/branding/palette.ts` walks each derived token lighter or darker until white text on the brand fill is at least 4.5:1, brand-coloured text on the page is at least 4.5:1, and the focus ring is at least 3:1 — in both looks. A colour that already passes is used as it is.

Installation-wide names (for example IRAOPS) are runtime settings rather than tenant branding: nginx serves `/config.js` from `APP_NAME`, `PLATFORM_NAME`, `COMPANY_NAME` and `BRAND_MARK` (`intertec` or `iraops`), so one build runs under any name (`frontend/src/config/env.ts`).

---

## Dark mode

- **Staff:** a light/dark toggle in the topbar. The preference is stored on the device (`arcus.theme`) and applied to `<html data-theme>` before first paint, so there is no white flash (`ThemeProvider.tsx`). The store also supports following the operating system setting.
- **Public pages:** dark by default, with a light variant the visitor can switch to.
- **Designed, not inverted:** every token has its own dark value; chart series are re-stepped for dark surfaces and re-validated as a set.
- **Native controls:** dropdown option lists take the theme's raised surface and ink, so they are readable in dark mode on Windows (PR #62).

---

## Responsive behaviour

| Width | Staff app | Public pages |
|---|---|---|
| ≥ 1024 px (`lg`) | Fixed sidebar (collapsible to a 72 px rail) and topbar; content up to 1600 px with wide gutters | Full header, multi-column cards |
| < 1024 px | Sidebar becomes a drawer opened from the topbar's menu button, over a scrim; it closes on navigation or Escape | Single column |
| Phone (~390 px) | Some topbar controls (language picker, help) are hidden; tables scroll horizontally; page padding shrinks | Stacked cards, full-width buttons |

Every design in `docs/design/` was captured at desktop and phone sizes (files ending `-phone-dark.png`), for example [the phone menu](../design/staff-look/menu-phone-dark.png) and [portal home on a phone](../design/public-look/portal-home-phone-dark.png).

---

## Design references

| Folder | Contents |
|---|---|
| [`docs/design/public-look/`](../design/public-look/) | Landing, sign-in, forgot and reset password, every portal screen; dark, light, phone and right-to-left |
| [`docs/design/staff-look/`](../design/staff-look/) | Dashboard, records (list, detail, new, edit, history), advanced search, bulk actions, export, import, impact graph, transition dialog, queries, notifications, users, audit, command palette, bell, user menu |
| [`docs/design/nav-dashboards/`](../design/nav-dashboards/) | Sidebar states and the overview dashboards (configuration, incidents, welcome) |
| [`docs/screenshots/ui-redesign/`](../screenshots/ui-redesign/) | Before and after the October redesign (PR #38) at 1440 and 390 px |
| `frontend/docs/frontend-architecture.png`, `frontend-structure.png` | Frontend architecture and folder structure diagrams |

---

## Known design gaps

| Gap | Status |
|---|---|
| The topbar **Help** button has no destination yet | 🟡 Partly built |
| The command palette navigates but does not search inside records, although the topbar placeholder mentions incidents, requests, assets and articles | 🟡 Partly built |
| Arabic labels cover the shell, sign-in, portal, dashboard and Organisation admin; other staff screens are English only | 🟡 Partly built |
| `frontend/docs/ui-inventory.md` describes an earlier commit (for example a `/` redirect and placeholder menus that are now wired) | Documentation to refresh |

---

## Related documents

- [01-product.md](01-product.md) — product overview, personas and editions
- [03-architecture.md](03-architecture.md) — how the frontend, the BFF and iTop fit together
- [05-api.md](05-api.md) — the endpoints the screens call
- [09-features.md](09-features.md) — every feature with its screen and status
- [13-testing-qa.md](13-testing-qa.md) — unit, accessibility and browser tests
- `frontend/README.md` — [Theme](../../frontend/README.md#theme), [Adding a module](../../frontend/README.md#adding-a-module)
- `frontend/docs/ui-guidelines.md` — the design system rules
- `frontend/docs/ui-inventory.md` — screen-by-screen component inventory
- [Documentation index](README.md)
