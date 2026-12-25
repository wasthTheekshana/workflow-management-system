import { t } from '../../i18n';
import { ReactNode } from 'react';

export function Spinner({ label = t('Loading') }: { label?: string }) {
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
