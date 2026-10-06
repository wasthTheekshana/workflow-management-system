# UI/UX Redesign: Design Spec

Date: 2026-10-06
Scope: `frontend/` only. Presentation layer. No changes to routes, API modules, auth, or data flow.

## 1. Goal and success criteria

A modern, clean, mobile-friendly UI for the workflow/document-approval app, used by two audiences: approvers/requesters (daily, often on phones) and admins (configuration and SLA monitoring).

Success:
- One consistent visual language across all pages, driven by design tokens.
- Navigation that scales to the admin menu (9+ links) on every screen size.
- Clear task and status hierarchy; SLA urgency visible at a glance.
- Fully usable on phones (360px and up): touch-friendly, no sideways page scroll, thumb-reach primary actions.
- Visible keyboard focus, WCAG AA contrast, reduced-motion respected.

Non-goals: dark mode, new features, backend changes, new UI library, restyling Tiptap/diff-viewer internals beyond containers and toolbars.

## 2. Design tokens (Tailwind theme, `tailwind.config.js`)

| Token | Hex | Use |
|---|---|---|
| `ink` | `#16223B` | Sidebar, headings |
| `accent` | `#2547D0` | Primary buttons, links, active nav, focus ring |
| `canvas` | `#F4F6F8` | App background |
| `surface` | `#FFFFFF` | Panels, tables, forms |
| `rule` | `#E1E6EC` | Borders, dividers |
| `body` | `#3A4658` | Body text (secondary `#6B7788`) |

Status tokens (text / tint): overdue `#B4281E`/`#FCEDEB`, due-soon `#9A6200`/`#FBF1DC`, approved `#1F7A4D`/`#E4F4EB`, in-progress/waiting `#4A5B73`/`#E9EDF3`, consensus tags `#5B3FC0`/`#EFEAFB`.

Type: one family (Inter or Public Sans), defined scale. Radii: 6px controls, 10px panels. Shadows near-absent; 1px rules separate panels. Sentence-case labels; no tracked all-caps.

## 3. App shell

- Left sidebar (ink navy, 248px) with groups "Work" (My Tasks, Start Document) and "Admin" (Workflows, Templates, Document Types, All Instances, Groups, Users, Analytics; admins only). Active item: cobalt marker + lighter fill.
- Top bar: page title/breadcrumb left; NotificationCenter and profile menu (Profile, Sign out) right.
- Below 1024px the sidebar is a slide-in drawer (menu button, focus trap, Escape closes, reduced-motion safe).
- Public pages (login, forgot/reset password): split layout, ink brand panel + form; form only on mobile.

## 4. Shared UI kit (`frontend/src/components/ui/`)

Button, Input, Select, Textarea, Badge (status/SLA/consensus), Panel, PageHeader, DataTable (cards on phones), EmptyState, Spinner, Tabs, Sheet (modal on desktop, bottom sheet on phone), ConfirmSheet (replaces `window.confirm`). Pages consume these instead of repeating utility strings.

## 5. Mobile rules (apply everywhere)

- Touch targets at least 44px; input text 16px (prevents iOS zoom).
- Single column below 640px, 16px gutters, no page-level horizontal scroll.
- Primary actions in a sticky bottom bar on phones.
- Modals become bottom sheets; native `window.confirm` replaced.
- Wide tables become stacked cards (title, status, 1-2 key fields). Analytics tables scroll horizontally with the first column pinned.
- Verify at 360, 390, 768, 1280px.

## 6. Page designs

- **My Tasks:** compact cards (`WF-000123 · Type`, SLA badge, stage, consensus tag); left urgency edge (red overdue, amber due soon); tabs Assigned to me (default, with count) / Waiting on others / Completed; actionable empty states.
- **Instance Detail:** desktop two columns (document + version history left; status, stage timeline, attachments, comments right). Mobile: sticky header (ticket, status), tabs Document / Activity / Files, decision buttons pinned bottom. Audit log as vertical timeline. Send back and Cancel as sheets requiring a reason; Reject keeps its irreversible warning. Diff viewer scrolls inside its container.
- **Start Document:** stepped form (type, details, review and submit), full-width fields, inline validation that says how to fix the problem.
- **Admin lists** (Instances, Users, Groups, Document Types, Template Files, Workflows): shared DataTable with search, filters (behind a Filters button on phones), status badges.
- **Workflow Template Detail / StageBuilder:** stacked stage cards; on phones controls collapse into expandable cards.
- **Analytics:** KPI tiles 2-column on phones; overdue and bottleneck stages first; tables scroll with pinned first column.
- **Editors:** restyle containers and toolbars only; toolbar scrolls horizontally on phones.

## 7. Implementation approach

1. Foundation: tokens, font, base styles, UI kit.
2. Shell: Layout (sidebar, top bar, drawer), public-page layout, login/forgot/reset/profile.
3. My Tasks, Start Document.
4. Instance Detail.
5. Admin pages and Analytics.
6. Cross-cutting pass: focus states, contrast, reduced motion, responsive check at the four widths.

Each step keeps the app building (`npm run build`) and behaviour unchanged.

## 8. Testing and verification

- `npm run build` (tsc + vite) passes after each step.
- Manual walkthrough of every route at the four widths; keyboard-only pass through shell, drawer and sheets.
- No existing API or route behaviour changes; confirm via the existing flows (login, start document, approve, reject, send back, cancel, admin CRUD).
