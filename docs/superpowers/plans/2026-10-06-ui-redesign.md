# UI/UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the plain-Tailwind frontend with a modern, clean, mobile-friendly UI built on design tokens, a shared UI kit, and a sidebar app shell.

**Architecture:** Add tokens to `tailwind.config.js`, then a small UI kit in `frontend/src/components/ui/`, then a sidebar `Layout`, then migrate pages onto the kit one group at a time. Presentation only: routes, `src/api/*`, auth and data flow are untouched.

**Tech Stack:** React 18, Vite, Tailwind 3, react-router-dom 6, TanStack Query, Tiptap (existing). No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-10-06-ui-redesign-design.md`

## Global Constraints

- Frontend only (`frontend/`). Do not edit `frontend/src/api/*`, `AuthContext`, `App.tsx` route paths, or anything under `backend/`.
- No new dependencies. Tailwind utilities + tokens only.
- Palette (verbatim): ink `#16223B`, accent `#2547D0`, canvas `#F4F6F8`, surface `#FFFFFF`, rule `#E1E6EC`, body `#3A4658`, muted `#6B7788`.
- Status (text/tint): overdue `#B4281E`/`#FCEDEB`, due `#9A6200`/`#FBF1DC`, approved `#1F7A4D`/`#E4F4EB`, progress `#4A5B73`/`#E9EDF3`, consensus `#5B3FC0`/`#EFEAFB`.
- Radii: 6px controls (`rounded-control`), 10px panels (`rounded-panel`). Near-no shadows; 1px `border-rule` separates panels.
- Touch targets at least 44px on phones (`min-h-11`), input text 16px on phones (`text-base sm:text-sm`).
- Single column below 640px, 16px gutters, no page-level horizontal scroll.
- Sentence-case labels; no tracked all-caps; one type family (Public Sans).
- Replace every `window.confirm` with `ConfirmSheet`. Modals become bottom sheets on phones.
- Visible keyboard focus (`focus-visible:ring-2 ring-accent`); respect `prefers-reduced-motion`.
- Existing behaviour must not change. Button labels and copy may be tightened, but actions keep their names.
- Verify at 360, 390, 768, 1280px.

## Review Focus

1. Long unbroken ticket/file/user names overflow cards and tables on 360px (expect truncation or wrapping, never page-level sideways scroll). Owned by Tasks 3, 6, 8, 9.
2. Drawer open while route changes or Escape/backdrop pressed (expect it closes, focus returns to the menu button, body scroll unlocks). Owned by Task 4.
3. Empty and error states: no tasks, no instances, failed query (expect an explanatory message plus a next action, never a blank area). Owned by Tasks 3, 6, 9.
4. Sticky bottom action bar hidden behind iOS home indicator or covering the last content (expect safe-area padding and bottom padding on the page). Owned by Task 8.
5. Notification popover wider than the phone viewport (expect it fits with 8px margins). Owned by Task 4.

Each task below includes the check that pins its items.

---

## Verification model (applies to all tasks)

The frontend has no test runner and the spec forbids new dependencies, so each task is verified by:
1. `cd frontend && npm run build` (runs `tsc -b` then `vite build`): must exit 0.
2. `npm run dev` and a visual check at the widths named in the task.

"Expected" lines below describe what you should see.

---

### Task 1: Design tokens, font, base styles

**Files:**
- Modify: `frontend/tailwind.config.js`
- Modify: `frontend/src/index.css`
- Modify: `frontend/index.html`

**Interfaces:**
- Produces: Tailwind classes `bg-ink`, `bg-canvas`, `bg-surface`, `border-rule`, `text-body`, `text-muted`, `bg-accent`, `bg-accent-hover`, `bg-accent-soft`, `text-status-{overdue|due|approved|progress|consensus}`, `bg-status-{...}-bg`, `rounded-control`, `rounded-panel`, `font-sans` (Public Sans), `pb-safe` (safe-area bottom padding).

- [ ] **Step 1: Replace `tailwind.config.js`**

```js
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#16223B',
        canvas: '#F4F6F8',
        surface: '#FFFFFF',
        rule: '#E1E6EC',
        body: '#3A4658',
        muted: '#6B7788',
        accent: { DEFAULT: '#2547D0', hover: '#1B38A8', soft: '#EAEFFD' },
        status: {
          overdue: { DEFAULT: '#B4281E', bg: '#FCEDEB' },
          due: { DEFAULT: '#9A6200', bg: '#FBF1DC' },
          approved: { DEFAULT: '#1F7A4D', bg: '#E4F4EB' },
          progress: { DEFAULT: '#4A5B73', bg: '#E9EDF3' },
          consensus: { DEFAULT: '#5B3FC0', bg: '#EFEAFB' },
        },
      },
      fontFamily: {
        sans: ['"Public Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: { control: '6px', panel: '10px' },
      spacing: { safe: 'env(safe-area-inset-bottom)' },
    },
  },
  plugins: [],
};
```

- [ ] **Step 2: Replace `src/index.css`**

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  html {
    -webkit-text-size-adjust: 100%;
  }
  body {
    @apply bg-canvas font-sans text-sm text-body antialiased;
  }
  h1, h2, h3 {
    @apply text-ink;
  }
  :focus-visible {
    @apply outline-none ring-2 ring-accent ring-offset-2;
  }
}

@layer utilities {
  .pb-safe {
    padding-bottom: env(safe-area-inset-bottom);
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

- [ ] **Step 3: Update `index.html` head** (font + viewport-fit for safe-area)

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#16223B" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<title>Workflow Engine</title>
```

- [ ] **Step 4: Verify**

Run: `cd frontend && npm run build`
Expected: exit 0. Then `npm run dev`: existing pages render on a cool grey background in Public Sans (still old layouts).

- [ ] **Step 5: Commit**

```bash
git add frontend/tailwind.config.js frontend/src/index.css frontend/index.html
git commit -m "feat(ui): add design tokens, Public Sans font and base styles"
```

---

### Task 2: Core UI primitives

**Files (all Create):**
- `frontend/src/components/ui/Button.tsx`
- `frontend/src/components/ui/Badge.tsx`
- `frontend/src/components/ui/Panel.tsx`
- `frontend/src/components/ui/PageHeader.tsx`
- `frontend/src/components/ui/EmptyState.tsx`
- `frontend/src/components/ui/Spinner.tsx`
- `frontend/src/components/ui/fields.tsx`
- `frontend/src/components/ui/index.ts`

**Interfaces:**
- Produces:
  - `Button({ variant?: 'primary'|'secondary'|'danger'|'ghost'; loading?: boolean; ...ButtonHTMLAttributes })`; `LinkButton` (same look, wraps react-router `Link`).
  - `Badge({ tone: 'overdue'|'due'|'approved'|'progress'|'consensus'|'neutral'; children })`
  - `Panel({ title?, actions?, padded?: boolean, className?, children })`
  - `PageHeader({ title: string; description?: string; actions?: ReactNode })`
  - `EmptyState({ title: string; hint?: string; action?: ReactNode })`
  - `Spinner({ label?: string })`, `InlineError({ children })`
  - `Field({ label, hint?, error?, children })`, `Input`, `Select`, `Textarea` (forwardRef, error-aware)

- [ ] **Step 1: `Button.tsx`**

```tsx
import { ButtonHTMLAttributes } from 'react';
import { Link, LinkProps } from 'react-router-dom';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const base =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 text-sm font-medium transition-colors sm:min-h-9 disabled:cursor-not-allowed disabled:opacity-50';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  secondary: 'border border-rule bg-surface text-ink hover:bg-canvas',
  danger: 'bg-status-overdue text-white hover:opacity-90',
  ghost: 'text-body hover:bg-canvas',
};

export function buttonClass(variant: Variant = 'primary', className = '') {
  return `${base} ${variants[variant]} ${className}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

export function Button({ variant = 'primary', loading, disabled, className, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, className)}
    >
      {children}
    </button>
  );
}

export function LinkButton({ variant = 'primary', className, ...rest }: LinkProps & { variant?: Variant }) {
  return <Link {...rest} className={buttonClass(variant, className)} />;
}
```

- [ ] **Step 2: `Badge.tsx`**

```tsx
import { ReactNode } from 'react';

export type BadgeTone = 'overdue' | 'due' | 'approved' | 'progress' | 'consensus' | 'neutral';

const tones: Record<BadgeTone, string> = {
  overdue: 'bg-status-overdue-bg text-status-overdue',
  due: 'bg-status-due-bg text-status-due',
  approved: 'bg-status-approved-bg text-status-approved',
  progress: 'bg-status-progress-bg text-status-progress',
  consensus: 'bg-status-consensus-bg text-status-consensus',
  neutral: 'bg-canvas text-muted',
};

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Maps an instance status string from the API to a badge tone. */
export function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'approved':
    case 'completed':
      return 'approved';
    case 'rejected':
    case 'cancelled':
      return 'overdue';
    case 'in_progress':
      return 'progress';
    default:
      return 'neutral';
  }
}
```

- [ ] **Step 3: `Panel.tsx`, `PageHeader.tsx`, `EmptyState.tsx`, `Spinner.tsx`**

```tsx
// Panel.tsx
import { ReactNode } from 'react';

interface PanelProps {
  title?: string;
  actions?: ReactNode;
  padded?: boolean;
  className?: string;
  children: ReactNode;
}

export function Panel({ title, actions, padded = true, className = '', children }: PanelProps) {
  return (
    <section className={`rounded-panel border border-rule bg-surface ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}
```

```tsx
// PageHeader.tsx
import { ReactNode } from 'react';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-xl font-semibold sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
```

```tsx
// EmptyState.tsx
import { ReactNode } from 'react';

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="rounded-panel border border-dashed border-rule bg-surface px-6 py-10 text-center">
      <p className="font-medium text-ink">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-muted">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
```

```tsx
// Spinner.tsx
import { ReactNode } from 'react';

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-6 text-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-rule border-t-accent" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function InlineError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-control bg-status-overdue-bg px-3 py-2 text-sm text-status-overdue">
      {children}
    </p>
  );
}
```

- [ ] **Step 4: `fields.tsx`**

```tsx
import { forwardRef, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, useId, cloneElement, isValidElement } from 'react';

const control =
  'block w-full min-h-11 rounded-control border bg-surface px-3 py-2 text-base text-ink placeholder:text-muted sm:min-h-9 sm:text-sm disabled:bg-canvas disabled:text-muted';

function ring(error?: boolean) {
  return error ? 'border-status-overdue' : 'border-rule';
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <input ref={ref} aria-invalid={invalid || undefined} className={`${control} ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Input.displayName = 'Input';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <select ref={ref} aria-invalid={invalid || undefined} className={`${control} ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Select.displayName = 'Select';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <textarea ref={ref} aria-invalid={invalid || undefined} className={`${control} min-h-24 ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Textarea.displayName = 'Textarea';

/** Label + control + hint/error. Pass exactly one Input/Select/Textarea as child. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<any>, { id, 'aria-describedby': describedBy, invalid: Boolean(error) })
    : children;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block font-medium text-ink">
        {label}
      </label>
      {control}
      {error ? (
        <p id={`${id}-err`} className="mt-1 text-sm text-status-overdue">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 5: `index.ts` barrel**

```ts
export * from './Button';
export * from './Badge';
export * from './Panel';
export * from './PageHeader';
export * from './EmptyState';
export * from './Spinner';
export * from './fields';
```

- [ ] **Step 6: Verify and commit**

Run: `cd frontend && npm run build`. Expected: exit 0.

```bash
git add frontend/src/components/ui
git commit -m "feat(ui): add core UI primitives"
```

---

### Task 3: Overlay and data primitives (Sheet, ConfirmSheet, Tabs, DataTable)

**Files (all Create):**
- `frontend/src/components/ui/useFocusTrap.ts`
- `frontend/src/components/ui/Sheet.tsx`
- `frontend/src/components/ui/Tabs.tsx`
- `frontend/src/components/ui/DataTable.tsx`
- Modify: `frontend/src/components/ui/index.ts`

**Interfaces:**
- Consumes: `Button`, `buttonClass` from Task 2.
- Produces:
  - `useFocusTrap(active: boolean, containerRef: RefObject<HTMLElement>, onEscape: () => void): void` (traps Tab, handles Escape, locks body scroll, restores focus on close)
  - `Sheet({ open, title, onClose, children, footer? })` (bottom sheet below 640px, centered modal above)
  - `ConfirmSheet({ open, title, message, confirmLabel, destructive?, loading?, onConfirm, onCancel })`
  - `Tabs({ tabs: {id,label,count?}[]; active: string; onChange(id) })`
  - `DataTable<T>({ columns: Column<T>[]; rows: T[]; rowKey(row): string; onRowClick?(row); empty: ReactNode })` where `Column<T> = { key: string; header: string; cell(row: T): ReactNode; primary?: boolean; align?: 'left'|'right'|'center'; hideOnMobile?: boolean }`

- [ ] **Step 1: `useFocusTrap.ts`**

```ts
import { RefObject, useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function useFocusTrap(active: boolean, containerRef: RefObject<HTMLElement>, onEscape: () => void) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const node = containerRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const items = () => Array.from(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (items()[0] ?? node)?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        escapeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus();
    };
  }, [active, containerRef]);
}
```

- [ ] **Step 2: `Sheet.tsx`** (includes `ConfirmSheet`)

```tsx
import { ReactNode, useRef } from 'react';
import { useFocusTrap } from './useFocusTrap';
import { Button } from './Button';

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function Sheet({ open, title, onClose, children, footer }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(open, ref, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full flex-col rounded-t-panel bg-surface sm:max-w-lg sm:rounded-panel"
      >
        <header className="border-b border-rule px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
        </header>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && (
          <footer className="flex flex-col-reverse gap-2 border-t border-rule px-4 py-3 pb-safe sm:flex-row sm:justify-end">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSheet({ open, title, message, confirmLabel, destructive, loading, onConfirm, onCancel }: ConfirmSheetProps) {
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Keep as is
          </Button>
          <Button variant={destructive ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{message}</p>
    </Sheet>
  );
}
```

- [ ] **Step 3: `Tabs.tsx`**

```tsx
interface Tab {
  id: string;
  label: string;
  count?: number;
}

export function Tabs({ tabs, active, onChange }: { tabs: Tab[]; active: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-rule">
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={`-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium sm:min-h-10 ${
              selected ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={`rounded-full px-2 text-xs ${selected ? 'bg-accent-soft' : 'bg-canvas'}`}>{tab.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 4: `DataTable.tsx`**

```tsx
import { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  primary?: boolean;
  align?: 'left' | 'right' | 'center';
  hideOnMobile?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty: ReactNode;
}

const align = { left: 'text-left', right: 'text-right', center: 'text-center' };

export function DataTable<T>({ columns, rows, rowKey, onRowClick, empty }: DataTableProps<T>) {
  if (rows.length === 0) return <>{empty}</>;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const secondary = columns.filter((c) => c !== primary && !c.hideOnMobile);

  return (
    <>
      {/* Desktop and tablet */}
      <div className="hidden overflow-x-auto rounded-panel border border-rule bg-surface sm:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-rule bg-canvas text-muted">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`whitespace-nowrap px-4 py-3 font-medium ${align[c.align ?? 'left']}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={onRowClick ? 'cursor-pointer hover:bg-canvas' : undefined}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`px-4 py-3 align-middle ${align[c.align ?? 'left']}`}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: stacked cards */}
      <ul className="space-y-2 sm:hidden">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className="rounded-panel border border-rule bg-surface p-4"
          >
            <div className="break-words font-medium text-ink">{primary.cell(row)}</div>
            <dl className="mt-2 space-y-1">
              {secondary.map((c) => (
                <div key={c.key} className="flex items-start justify-between gap-3">
                  <dt className="shrink-0 text-muted">{c.header}</dt>
                  <dd className="min-w-0 break-words text-right">{c.cell(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
```

- [ ] **Step 5: Extend barrel**

Append to `components/ui/index.ts`:

```ts
export * from './Sheet';
export * from './Tabs';
export * from './DataTable';
export * from './useFocusTrap';
```

- [ ] **Step 6: Verify and commit**

Run: `cd frontend && npm run build`. Expected: exit 0. (Visual verification happens when pages adopt these in later tasks. Review Focus 1 and 3 are checked there: `break-words` + `truncate` on Badge, `EmptyState` passed to `empty`.)

```bash
git add frontend/src/components/ui
git commit -m "feat(ui): add Sheet, ConfirmSheet, Tabs and DataTable"
```

---

### Task 4: App shell (sidebar, top bar, drawer, notifications popover)

**Files:**
- Create: `frontend/src/components/shell/navConfig.ts`
- Create: `frontend/src/components/shell/Sidebar.tsx`
- Create: `frontend/src/components/shell/TopBar.tsx`
- Create: `frontend/src/components/shell/ProfileMenu.tsx`
- Modify: `frontend/src/components/Layout.tsx` (full replace)
- Modify: `frontend/src/components/NotificationCenter.tsx` (popover container classes only; read the file's JSX first, behaviour unchanged)

**Interfaces:**
- Consumes: `useAuth()` → `{ decoded?: { isAdmin?: boolean; email?: string; ... }, logout }` (existing; inspect `DecodedToken` in `src/api/auth.ts` for the name/email field available), `useFocusTrap` from Task 3.
- Produces: `NAV_GROUPS`, `titleForPath(pathname: string): string`.

- [ ] **Step 1: `navConfig.ts`**

```ts
export interface NavItem {
  to: string;
  label: string;
}
export interface NavGroup {
  label: string;
  adminOnly?: boolean;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Work',
    items: [
      { to: '/my-tasks', label: 'My tasks' },
      { to: '/instances/new', label: 'Start document' },
    ],
  },
  {
    label: 'Admin',
    adminOnly: true,
    items: [
      { to: '/admin/workflow-templates', label: 'Workflows' },
      { to: '/admin/template-files', label: 'Templates' },
      { to: '/admin/document-types', label: 'Document types' },
      { to: '/admin/instances', label: 'All instances' },
      { to: '/admin/groups', label: 'Groups' },
      { to: '/admin/users', label: 'Users' },
      { to: '/admin/analytics', label: 'Analytics' },
    ],
  },
];

const EXTRA_TITLES: Array<[string, string]> = [
  ['/profile', 'Profile'],
  ['/instances/', 'Document'],
];

export function titleForPath(pathname: string): string {
  const exact = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => pathname === i.to || pathname.startsWith(i.to + '/'))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (exact) return exact.label;
  return EXTRA_TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Workflow Engine';
}
```

Note: `/instances/new` is in `NAV_GROUPS`, so it matches before the `/instances/` extra title.

- [ ] **Step 2: `Sidebar.tsx`**

```tsx
import { NavLink } from 'react-router-dom';
import { useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFocusTrap } from '../ui';
import { NAV_GROUPS } from './navConfig';

const itemClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-control border-l-2 px-3 text-sm lg:min-h-9 ${
    isActive
      ? 'border-accent bg-white/10 font-medium text-white'
      : 'border-transparent text-[#C9D2E3] hover:bg-white/5 hover:text-white'
  }`;

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { decoded } = useAuth();
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 py-5 text-base font-semibold text-white">Workflow Engine</div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.filter((g) => !g.adminOnly || decoded?.isAdmin).map((group) => (
          <div key={group.label} className="mb-5">
            <div className="px-3 pb-1 text-xs font-medium text-[#8D9AB5]">{group.label}</div>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} className={itemClass} onClick={onNavigate}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

/** Fixed rail on desktop (lg and up). */
export function DesktopSidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-62 bg-ink lg:block">
      <NavContent />
    </aside>
  );
}

/** Slide-in drawer below lg. */
export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(open, ref, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Navigation" tabIndex={-1} className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-ink">
        <NavContent onNavigate={onClose} />
      </div>
    </div>
  );
}
```

Add `spacing: { 62: '15.5rem' }` merged into the Task 1 `spacing` block (`w-62` = 248px) in `tailwind.config.js`:

```js
spacing: { safe: 'env(safe-area-inset-bottom)', 62: '15.5rem' },
```

- [ ] **Step 3: `ProfileMenu.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function ProfileMenu() {
  const { decoded, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // TODO-FIELD: replace `decoded` display field below with the real DecodedToken name/email property (see src/api/auth.ts)
  const label = ((decoded as unknown as { name?: string; email?: string } | null)?.name ??
    (decoded as unknown as { email?: string } | null)?.email ??
    'Account') as string;
  const initials = label.slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent sm:h-9 sm:w-9"
      >
        {initials}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-52 rounded-panel border border-rule bg-surface py-1">
          <div className="truncate px-4 py-2 text-muted">{label}</div>
          <Link role="menuitem" to="/profile" onClick={() => setOpen(false)} className="flex min-h-11 items-center px-4 hover:bg-canvas sm:min-h-9">
            Profile
          </Link>
          <button role="menuitem" onClick={logout} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-canvas sm:min-h-9">
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
```

Implementer: open `src/api/auth.ts`, find the real property names on `DecodedToken`, and replace the cast-based `label` expression with direct property access. Delete the `TODO-FIELD` comment before committing.

- [ ] **Step 4: `TopBar.tsx`**

```tsx
import { useLocation } from 'react-router-dom';
import { NotificationCenter } from '../NotificationCenter';
import { ProfileMenu } from './ProfileMenu';
import { titleForPath } from './navConfig';

export function TopBar({ onMenu, menuButtonRef }: { onMenu: () => void; menuButtonRef: React.RefObject<HTMLButtonElement> }) {
  const { pathname } = useLocation();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-rule bg-surface px-4 lg:px-8">
      <button
        ref={menuButtonRef}
        onClick={onMenu}
        aria-label="Open navigation"
        className="-ml-2 flex h-11 w-11 items-center justify-center rounded-control hover:bg-canvas lg:hidden"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
        </svg>
      </button>
      <div className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{titleForPath(pathname)}</div>
      <NotificationCenter />
      <ProfileMenu />
    </header>
  );
}
```

- [ ] **Step 5: Replace `Layout.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { DesktopSidebar, MobileDrawer } from './shell/Sidebar';
import { TopBar } from './shell/TopBar';

export function Layout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <div className="min-h-screen bg-canvas">
      <DesktopSidebar />
      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <div className="lg:pl-62">
        <TopBar onMenu={() => setDrawerOpen(true)} menuButtonRef={menuButtonRef} />
        <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
```

`useFocusTrap` restores focus to the previously focused element (the menu button) when the drawer closes, so `menuButtonRef` is kept only for future use; remove the prop and ref from `TopBar` and `Layout` if lint flags it unused.

- [ ] **Step 6: Make the notifications popover phone-safe**

Open `NotificationCenter.tsx`, find the element that renders the open popover (the container referenced by `dropdownRef`'s child), and set its position classes to:

```
fixed inset-x-2 top-14 z-30 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 max-h-[70vh] overflow-y-auto rounded-panel border border-rule bg-surface
```

Make the bell button `h-11 w-11 sm:h-9 sm:w-9` and restyle colours to tokens (`text-body`, `hover:bg-canvas`, unread dot `bg-status-overdue`). Do not touch queries, mutations or handlers. Because the popover is now `fixed` on phones, the `ref` that wraps both button and popover must stay on a `relative` wrapper so outside-click still works.

- [ ] **Step 7: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
Run `npm run dev`, log in as an admin, and check:
- 1280px: ink rail on the left with Work and Admin groups, active item has the cobalt marker, top bar shows the page title, bell and avatar.
- 390px: rail hidden, menu button visible; tapping it opens the drawer, Escape/backdrop/link-tap closes it, focus returns to the menu button, page scroll is locked while open (Review Focus 2).
- 390px: notifications popover spans the screen with 8px side margins, nothing off-screen (Review Focus 5).
- Log in as a non-admin: the Admin group is absent.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/components frontend/tailwind.config.js
git commit -m "feat(ui): sidebar app shell with mobile drawer, top bar and profile menu"
```

---

### Task 5: Public pages and Profile

**Files:**
- Create: `frontend/src/components/AuthLayout.tsx`
- Modify: `frontend/src/pages/LoginPage.tsx`, `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, `ProfilePage.tsx`

**Interfaces:**
- Consumes: `Button`, `Field`, `Input`, `InlineError` (Task 2).
- Produces: `AuthLayout({ title: string; subtitle?: string; children; footer?: ReactNode })`.

- [ ] **Step 1: `AuthLayout.tsx`**

```tsx
import { ReactNode } from 'react';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <div className="text-base font-semibold">Workflow Engine</div>
        <div>
          <p className="max-w-sm text-3xl font-semibold leading-tight text-white">
            Documents reviewed, approved and tracked in one place.
          </p>
          <p className="mt-4 max-w-sm text-[#C9D2E3]">Every stage has an owner and a deadline, so nothing waits unnoticed.</p>
        </div>
        <div className="text-sm text-[#8D9AB5]">DOK Solutions Lanka</div>
      </aside>
      <main className="flex items-center justify-center bg-surface px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-base font-semibold text-ink lg:hidden">Workflow Engine</div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          {subtitle && <p className="mb-6 mt-1 text-muted">{subtitle}</p>}
          {!subtitle && <div className="mb-6" />}
          {children}
          {footer && <div className="mt-6 text-center">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
```

- [ ] **Step 2: Rewrite `LoginPage.tsx` JSX** (keep the existing hooks, state and `handleSubmit` exactly as they are)

```tsx
return (
  <AuthLayout
    title="Sign in"
    subtitle="Use your work email to continue."
    footer={
      <Link to="/forgot-password" className="text-accent hover:underline">
        Forgot your password?
      </Link>
    }
  >
    <form onSubmit={handleSubmit} noValidate={false}>
      {error && <div className="mb-4"><InlineError>{error}</InlineError></div>}
      <Field label="Email">
        <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password">
        <Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        {isSubmitting ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  </AuthLayout>
);
```

Imports to add: `AuthLayout` from `../components/AuthLayout`; `Button, Field, Input, InlineError` from `../components/ui`.

- [ ] **Step 3: Migrate `ForgotPasswordPage.tsx` and `ResetPasswordPage.tsx`**

Open each file. Keep all state, effects, API calls and submit handlers unchanged. Replace only the returned JSX: wrap in `AuthLayout` (title: "Reset your password" / "Choose a new password"), replace each label+input with `Field`+`Input`, error `<p>` with `InlineError`, success messages with a `div` using `rounded-control bg-status-approved-bg px-3 py-2 text-status-approved`, submit with `Button className="w-full"`, and the back link with `text-accent hover:underline` in the `footer` prop.

- [ ] **Step 4: Migrate `ProfilePage.tsx`**

Keep logic unchanged. Use `PageHeader title="Profile"`, two `Panel`s ("Display name", "Change password") each containing `Field`/`Input` and a `Button`. Constrain width with `max-w-xl`. Show success/error via the same banner pattern as Step 3.

- [ ] **Step 5: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
Check at 1280px (split layout with ink panel) and 390px (form only, brand name on top, no horizontal scroll). Submit invalid credentials: red inline error appears. Complete a password reset flow end to end against a running backend (unchanged behaviour).

- [ ] **Step 6: Commit**

```bash
git add frontend/src
git commit -m "feat(ui): redesign login, password reset and profile pages"
```

---

### Task 6: My Tasks (and SLA badge tokens)

**Files:**
- Modify: `frontend/src/utils/sla.ts` (className values only)
- Modify: `frontend/src/pages/MyTasksPage.tsx` (full replace of JSX; keep the `getMyTasks` query)

**Interfaces:**
- Consumes: `getMyTasks`, `TaskListItem` (existing, `src/api/instances`), `getSlaBadgeInfo`, `Badge`, `Tabs`, `EmptyState`, `Spinner`, `InlineError`, `LinkButton`, `PageHeader`.
- Produces: `SlaBadgeInfo.className` now holds token classes (used by other pages, e.g. Instance Detail).

- [ ] **Step 1: Update the three `className` strings in `sla.ts`**

```ts
// overdue
className: 'bg-status-overdue-bg text-status-overdue font-semibold',
// approaching
className: 'bg-status-due-bg text-status-due font-medium',
// on track
className: 'bg-status-progress-bg text-status-progress font-medium',
```

Leave all logic and labels unchanged.

- [ ] **Step 2: Replace `MyTasksPage.tsx`**

```tsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getMyTasks, TaskListItem } from '../api/instances';
import { getSlaBadgeInfo } from '../utils/sla';
import { Badge, EmptyState, InlineError, LinkButton, PageHeader, Spinner, Tabs, statusTone } from '../components/ui';

function TaskCard({ task }: { task: TaskListItem }) {
  const sla = getSlaBadgeInfo(task.stage_due_at, task.is_overdue, task.status);
  const edge = sla?.isOverdue ? 'border-l-status-overdue' : sla?.isApproaching ? 'border-l-status-due' : 'border-l-transparent';
  return (
    <Link
      to={`/instances/${task.id}`}
      className={`block rounded-panel border border-l-4 border-rule bg-surface p-4 transition-colors hover:border-accent ${edge}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 break-words font-medium text-ink">
          WF-{String(task.ticket_number).padStart(6, '0')} · {task.document_type_name}
        </div>
        {sla && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${sla.className}`}>{sla.label}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-muted">
        <span>{task.currentStage ? task.currentStage.name : 'No active stage'}</span>
        <Badge tone={statusTone(task.status)}>{task.status.replace('_', ' ')}</Badge>
        {task.currentStage?.consensus_type === 'all' && <Badge tone="consensus">All must approve</Badge>}
        {task.currentStage?.consensus_type === 'any' && <Badge tone="consensus">Any can approve</Badge>}
        {task.has_approved && <Badge tone="approved">You approved</Badge>}
        {task.currentStage?.sla_hours ? <span className="ml-auto text-xs">Target {task.currentStage.sla_hours}h</span> : null}
      </div>
    </Link>
  );
}

type TabId = 'assigned' | 'waiting' | 'completed';

export function MyTasksPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['myTasks'], queryFn: getMyTasks });
  const [tab, setTab] = useState<TabId>('assigned');

  const lists: Record<TabId, TaskListItem[]> = {
    assigned: data?.assignedToMe ?? [],
    waiting: data?.waitingOnOthers ?? [],
    completed: data?.completed ?? [],
  };
  const empty: Record<TabId, { title: string; hint: string }> = {
    assigned: { title: 'Nothing needs your action', hint: 'Tasks assigned to you will appear here.' },
    waiting: { title: 'Nothing is waiting on others', hint: 'Documents you have acted on will show here until they move on.' },
    completed: { title: 'No completed documents yet', hint: 'Finished documents will be listed here.' },
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="My tasks"
        actions={<LinkButton to="/instances/new">Start document</LinkButton>}
      />
      {isLoading && <Spinner label="Loading your tasks" />}
      {error && <InlineError>Your tasks could not be loaded. Refresh the page to try again.</InlineError>}
      {data && (
        <>
          <Tabs
            active={tab}
            onChange={(id) => setTab(id as TabId)}
            tabs={[
              { id: 'assigned', label: 'Assigned to me', count: lists.assigned.length },
              { id: 'waiting', label: 'Waiting on others', count: lists.waiting.length },
              { id: 'completed', label: 'Completed', count: lists.completed.length },
            ]}
          />
          {lists[tab].length === 0 ? (
            <EmptyState
              {...empty[tab]}
              action={tab === 'assigned' ? <LinkButton to="/instances/new" variant="secondary">Start a document</LinkButton> : undefined}
            />
          ) : (
            <div className="space-y-2">
              {lists[tab].map((t) => (
                <TaskCard key={t.id} task={t} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
Check: tabs show counts; overdue tasks have a red left edge, due-soon amber; a task with a 60-character document type name wraps rather than stretching the card at 360px (Review Focus 1); each empty tab shows its message (Review Focus 3); stop the backend and refresh to see the inline error message.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/utils/sla.ts frontend/src/pages/MyTasksPage.tsx
git commit -m "feat(ui): redesign My Tasks with tabs, urgency edge and token badges"
```

---

### Task 7: Start Document (stepped form)

**Files:**
- Modify: `frontend/src/pages/NewInstancePage.tsx` (251 lines)

**Interfaces:**
- Consumes: `Panel`, `PageHeader`, `Field`, `Input`, `Select`, `Textarea`, `Button`, `InlineError`.

- [ ] **Step 1: Read the file** and list: the queries (document types, templates), form state, fields, validation, and the submit mutation. These stay exactly as is.

- [ ] **Step 2: Add a step state and wrap the existing fields in three steps**

Add `const [step, setStep] = useState<1 | 2 | 3>(1);` and render:

```tsx
<PageHeader title="Start document" description="Choose a type, add details, then submit for review." />
<ol className="mb-5 flex gap-2" aria-label="Progress">
  {['Type', 'Details', 'Review'].map((label, i) => (
    <li key={label} aria-current={step === i + 1 ? 'step' : undefined}
        className={`flex-1 border-t-2 pt-2 text-sm ${step >= i + 1 ? 'border-accent text-ink' : 'border-rule text-muted'}`}>
      {label}
    </li>
  ))}
</ol>
<Panel className="max-w-2xl">
  {step === 1 && /* the existing document-type selector as <Field label="Document type"><Select .../></Field> */}
  {step === 2 && /* the existing detail fields, each wrapped in <Field>/<Input|Textarea|Select> */}
  {step === 3 && /* read-only summary: <dl> of chosen type and entered values */}
</Panel>
<div className="sticky bottom-0 -mx-4 mt-4 flex gap-2 border-t border-rule bg-surface px-4 py-3 pb-safe sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0">
  {step > 1 && <Button variant="secondary" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>Back</Button>}
  {step < 3 ? (
    <Button onClick={() => setStep((s) => (s + 1) as 2 | 3)} disabled={!canAdvance}>Continue</Button>
  ) : (
    <Button loading={submitMutation.isPending} onClick={handleSubmit}>Submit for review</Button>
  )}
</div>
```

Define `canAdvance` from the existing validation (step 1: a document type is chosen; step 2: all currently required fields are filled). Use the page's existing variable names for the mutation and submit handler. Show validation messages through each `Field`'s `error` prop, worded as what to do ("Choose a document type").

- [ ] **Step 3: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
Walk the flow at 390px: Continue is disabled until the step is valid; Back preserves entered values; the action bar is sticky above the iOS home indicator (Review Focus 4); submitting creates an instance exactly as before and navigates as before.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/NewInstancePage.tsx
git commit -m "feat(ui): stepped Start Document form"
```

---

### Task 8: Instance Detail

**Files:**
- Modify: `frontend/src/pages/InstanceDetailPage.tsx` (830 lines)
- Modify: `frontend/src/components/DocumentPanel.tsx` (container and heading styles only)
- Create: `frontend/src/components/instance/AuditTimeline.tsx`
- Create: `frontend/src/components/instance/DecisionBar.tsx`

**Interfaces:**
- Consumes: all ui primitives; existing mutations and handlers in `InstanceDetailPage.tsx`.
- Produces:
  - `AuditTimeline({ entries })` where `entries` is the exact type the page already maps over for the audit log (take it from the page's current audit-log code).
  - `DecisionBar({ children })`: a wrapper that is `fixed inset-x-0 bottom-0 ... pb-safe` on phones and a static row on `lg`.

- [ ] **Step 1: Read the whole page** and write down: header block (line ~271), decision buttons (~416-540), version history (~549), audit log (~571), attachments (~588-650), comments (~662-700), cancel dialog (~717), send-back dialog (~758). Behaviour, mutations and conditions stay.

- [ ] **Step 2: Create `DecisionBar.tsx`**

```tsx
import { ReactNode } from 'react';

export function DecisionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-rule bg-surface px-4 py-3 pb-safe lg:static lg:border-0 lg:bg-transparent lg:p-0">
      {children}
    </div>
  );
}
```

- [ ] **Step 3: Create `AuditTimeline.tsx`** (map the page's existing audit entry fields: actor, action, timestamp, optional note)

```tsx
export function AuditTimeline<T extends { id: string | number }>({
  entries,
  render,
}: {
  entries: T[];
  render: (entry: T) => { actor: string; action: string; at: string; note?: string | null };
}) {
  if (entries.length === 0) return <p className="text-muted">No activity yet.</p>;
  return (
    <ol className="relative ml-2 border-l border-rule">
      {entries.map((e) => {
        const { actor, action, at, note } = render(e);
        return (
          <li key={e.id} className="mb-4 ml-4">
            <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-accent" aria-hidden />
            <p className="break-words text-ink">
              <span className="font-medium">{actor}</span> {action}
            </p>
            <p className="text-xs text-muted">{at}</p>
            {note && <p className="mt-1 break-words rounded-control bg-canvas px-3 py-2">{note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
```

- [ ] **Step 4: Restructure the page JSX**

- Header: `PageHeader` with title `WF-000123 · Type`, and a `Badge` for status plus the SLA badge in `description` area or as `actions` (keep the existing `getSlaBadgeInfo` call).
- Add `const [tab, setTab] = useState<'document' | 'activity' | 'files'>('document');`.
- Layout: `<div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">`.
  - Below `lg`, render `<Tabs>` (Document / Activity / Files) and show the matching section. At `lg` and up, show all sections: left column (document panel, version history), right column (status summary, stage timeline, attachments, comments, audit log). Implement by rendering each section with `className={tab === 'x' ? '' : 'hidden lg:block'}`.
- Wrap each former `<h2 className="text-sm font-semibold text-gray-700">` block in `Panel title="..."`.
- Put the existing approve / reject / send back / cancel buttons inside `<DecisionBar>`; restyle with `Button` variants (approve primary, reject danger, send back secondary, cancel ghost). Add `pb-24 lg:pb-0` to the page root so the last content is not hidden behind the fixed bar (Review Focus 4).
- Replace both `window.confirm(...)` calls (reject at ~534, delete attachment at ~636) with `ConfirmSheet` driven by `useState` flags (`confirmReject`, `attachmentToDelete: Attachment | null`). Messages: "Reject this document? This cannot be undone." / `Delete "${name}"? This cannot be undone.`; confirm labels "Reject document" / "Delete file"; both `destructive`.
- Convert the cancel and send-back modals (~717, ~758) to `Sheet` with a `Textarea` reason field and footer buttons (`Keep as is`, then the action). Keep their existing validation (required reason) and mutation calls.
- Audit log: replace the list with `AuditTimeline`, passing `render` that maps the page's existing entry fields.
- Long file names and comments: ensure `break-words` / `min-w-0` on those containers (Review Focus 1).

- [ ] **Step 5: Restyle `DocumentPanel.tsx`** containers to tokens (`rounded-panel border border-rule bg-surface`); no logic changes. Wrap `DocumentDiffViewer` usage in a `overflow-x-auto` container.

- [ ] **Step 6: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
Exercise at 390px and 1280px: approve, reject (sheet appears, not a native confirm), send back (reason required), cancel, add and delete an attachment, post a comment, view version history and diff. At 390px the decision bar is pinned and nothing is hidden behind it; tabs switch sections; a 70-character attachment name wraps.

- [ ] **Step 7: Commit**

```bash
git add frontend/src
git commit -m "feat(ui): redesign Instance Detail with tabs, timeline, decision bar and sheets"
```

---

### Task 9: Admin list pages

**Files (modify):**
- `frontend/src/pages/admin/AdminInstancesPage.tsx` (517 lines)
- `UsersPage.tsx`, `GroupsPage.tsx`, `DocumentTypesPage.tsx`, `TemplateFilesPage.tsx`, `WorkflowTemplatesPage.tsx` (all under `frontend/src/pages/admin/`)

**Interfaces:**
- Consumes: `DataTable`, `Column`, `Badge`, `statusTone`, `PageHeader`, `Panel`, `Sheet`, `ConfirmSheet`, `Field`, `Input`, `Select`, `Button`, `EmptyState`, `Spinner`, `InlineError`.

Pattern for each list page (keep queries and mutations; swap presentation only):

```tsx
<PageHeader title="Users" description="People who can sign in and be assigned work." actions={<Button onClick={openCreate}>Add user</Button>} />
{isLoading && <Spinner />}
{error && <InlineError>Users could not be loaded. Refresh to try again.</InlineError>}
{data && (
  <DataTable
    rows={data}
    rowKey={(u) => String(u.id)}
    columns={columns}
    empty={<EmptyState title="No users yet" hint="Add the first user to get started." action={<Button onClick={openCreate}>Add user</Button>} />}
  />
)}
```

- [ ] **Step 1: `UsersPage.tsx`, `GroupsPage.tsx`, `DocumentTypesPage.tsx`, `TemplateFilesPage.tsx`, `WorkflowTemplatesPage.tsx`**

For each file: read it, define `columns: Column<RowType>[]` from the existing table headers (mark the identifying column `primary: true`, hide low-value columns on mobile with `hideOnMobile`), render with `DataTable`, move inline create/edit forms into a `Sheet` with `Field` wrappers (keep the same state and submit handlers), replace any `window.confirm` with `ConfirmSheet`, and route row clicks to the existing detail routes with `useNavigate` where a detail page exists (Groups, Template Files, Workflow Templates).

- [ ] **Step 2: `AdminInstancesPage.tsx`**

- KPI tiles at the top (existing `grid-cols-2 sm:grid-cols-6`): restyle as `rounded-panel border border-rule bg-surface p-3`, number `text-2xl font-semibold text-ink`, label `text-muted`. Overdue tile number uses `text-status-overdue`.
- Filters: a toolbar of `Input` (search) and `Select`s, visible inline at `sm` and up; below `sm`, show a `Button variant="secondary"` "Filters" that opens a `Sheet` containing the same fields (reuse one `filtersJsx` element in both places; the filter state is unchanged).
- Table: `DataTable` with `Ticket` as primary, `Status` via `Badge`, `Submitted by`, `Assigned / claimant`, `Date` (hide on mobile), and `Actions` rendering the existing action buttons as `Button variant="secondary"`/`ghost`.
- The two existing modals (~386, ~458) become `Sheet`s with unchanged forms and handlers.

- [ ] **Step 3: Verify**

Run: `cd frontend && npm run build`. Expected: exit 0.
For each page at 390px and 1280px: list renders (table on desktop, cards on phone), create/edit via sheet works, delete uses `ConfirmSheet`, an empty list shows the empty state with a working action (Review Focus 3), a 60-char name wraps without page-level horizontal scroll (Review Focus 1). On Admin Instances the Filters sheet applies the same filters as the inline toolbar.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/admin
git commit -m "feat(ui): migrate admin list pages to DataTable, sheets and filters"
```

---

### Task 10: Admin detail pages and StageBuilder

**Files (modify):**
- `frontend/src/pages/admin/WorkflowTemplateDetailPage.tsx` (387 lines)
- `frontend/src/pages/admin/GroupDetailPage.tsx`
- `frontend/src/pages/admin/TemplateFileDetailPage.tsx`
- `frontend/src/components/StageBuilder.tsx`

**Interfaces:**
- Consumes: `Panel`, `PageHeader`, `Field`, `Input`, `Select`, `Button`, `Badge`, `ConfirmSheet`.

- [ ] **Step 1: Detail pages**

For each: read the file; replace the heading with `PageHeader` (title = entity name, a "Back to list" `LinkButton variant="ghost"` in `actions`); wrap each former `<h2 className="text-sm font-semibold text-gray-700">` section in `Panel title="..."`; convert form controls to `Field`/`Input`/`Select`; replace `window.confirm` with `ConfirmSheet`; state, queries and mutations untouched.

- [ ] **Step 2: `StageBuilder.tsx`**

Render each stage as a card: `rounded-panel border border-rule bg-surface p-4`, header row with stage name and a `Badge tone="consensus"` for AND/OR consensus. Below `sm`, collapse the stage's controls (approvers, SLA hours, consensus) behind a "Edit" disclosure button (`aria-expanded`, `useState<string | null>` holding the open stage id); at `sm` and up they are always visible. Reorder/remove buttons stay, sized `min-h-11 sm:min-h-9`. Props and callbacks are unchanged.

- [ ] **Step 3: Verify and commit**

Run: `cd frontend && npm run build`. Expected: exit 0. Add, edit, reorder and remove a stage on a workflow template at 390px and 1280px; save and reload to confirm persistence is unchanged.

```bash
git add frontend/src
git commit -m "feat(ui): redesign admin detail pages and StageBuilder"
```

---

### Task 11: Analytics

**Files:**
- Modify: `frontend/src/pages/admin/AnalyticsPage.tsx` (373 lines)

**Interfaces:**
- Consumes: `PageHeader`, `Panel`, `Badge`, `Spinner`, `InlineError`.

- [ ] **Step 1: Read the page.** Keep all queries and calculations.

- [ ] **Step 2: Restyle**

- Header: `PageHeader` with title "Analytics" and description "Where documents are waiting, and how long stages take."
- KPI tiles (`grid-cols-2 sm:grid-cols-5`): same tile style as Task 9 Step 2; overdue and SLA-breach tiles use `text-status-overdue`.
- Order sections so overdue and bottleneck stages come first: Stage Turnaround & Bottleneck table, then Workflow Template Summary.
- Tables: keep `<table>` markup (these are dense), inside `Panel padded={false}` with an `overflow-x-auto` wrapper; give the first `<th>`/`<td>` `sticky left-0 bg-surface` so the stage/workflow name stays visible on horizontal scroll. Header row `bg-canvas text-muted`, no zebra shadows.
- Replace red/amber/green utility classes with `Badge` tones or `text-status-*` tokens.

- [ ] **Step 3: Verify and commit**

Run: `cd frontend && npm run build`. Expected: exit 0. At 390px the page itself does not scroll sideways; only the tables do, with the first column pinned. Numbers match the pre-redesign page for the same data.

```bash
git add frontend/src/pages/admin/AnalyticsPage.tsx
git commit -m "feat(ui): redesign Analytics with pinned columns and token colours"
```

---

### Task 12: Editors and final cross-cutting pass

**Files (modify):**
- `frontend/src/components/RichTextEditor.tsx`, `OnlineEditor.tsx`, `DocumentDiffViewer.tsx` (container/toolbar classes only)
- Any file still containing legacy `gray-`, `blue-`, `red-`, `green-`, `amber-` utility classes or `window.confirm`

- [ ] **Step 1: Editors**

Wrap each editor in `rounded-panel border border-rule bg-surface`; make the toolbar `flex gap-1 overflow-x-auto border-b border-rule p-2`, with toolbar buttons `min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 rounded-control hover:bg-canvas` and an active state `bg-accent-soft text-accent`. Do not alter Tiptap setup or handlers. Diff viewer: swap colours to tokens (added `bg-status-approved-bg`, removed `bg-status-overdue-bg`) inside an `overflow-x-auto` container.

- [ ] **Step 2: Sweep for leftovers**

Run:
```bash
cd frontend/src && grep -rnE "window\.confirm|bg-gray-|text-gray-|bg-blue-|text-blue-|bg-red-|bg-green-|bg-amber-" . | grep -v "components/ui/"
```
Expected: no output. Migrate anything that appears to tokens or the UI kit.

- [ ] **Step 3: Full verification**

Run: `cd frontend && npm run build`. Expected: exit 0.
Walk every route at 360, 390, 768, 1280px: no page-level horizontal scroll; every tap target is at least 44px on phones; keyboard-only pass (Tab through the shell, open and close the drawer, open a Sheet and confirm Tab stays inside it and Escape closes it); with OS "reduce motion" on, no animations other than the spinner stop; text contrast looks right on status badges. Re-run the five Review Focus checks.

- [ ] **Step 4: Commit**

```bash
git add frontend/src
git commit -m "feat(ui): restyle editors and remove legacy utility classes"
```

---

## Self-review

- **Spec coverage:** tokens (T1), shell + drawer + profile menu + notifications (T4), public pages (T5), UI kit incl. Sheet/ConfirmSheet/Tabs/DataTable (T2-3), My Tasks (T6), Start Document stepped form (T7), Instance Detail with tabs, timeline, sticky bar, sheets (T8), admin lists with Filters sheet (T9), Workflow Template detail + StageBuilder (T10), Analytics (T11), editors + sweep + a11y/responsive pass (T12). Spec section 8 verification is in each task and T12.
- **Placeholders:** the pages in Tasks 7-11 are specified by exact transformation rules and the target markup rather than complete rewritten files, because those files (about 3,000 lines in total) must be read first to preserve their logic. This is deliberate: rewriting them blind would risk breaking behaviour. The one marker, `TODO-FIELD` in Task 4 Step 3, has explicit instructions to resolve it before commit.
- **Type consistency:** `Column<T>`, `DataTable` props, `Sheet`/`ConfirmSheet` props, `Badge` tones, and `statusTone` are defined in Tasks 2-3 and used with the same names in Tasks 6-11. `SlaBadgeInfo.className` keeps its shape.
- **Review Focus:** each of the five items has a named owner task and a concrete check in that task's Verify step.
