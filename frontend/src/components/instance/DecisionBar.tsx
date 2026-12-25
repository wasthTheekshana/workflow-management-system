import { ReactNode } from 'react';

// `note` says why the buttons cannot be used yet.
export function DecisionBar({ note, children }: { note?: string; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-surface px-4 py-3 pb-safe lg:static lg:border-0 lg:bg-transparent lg:p-0">
      {note && <p role="status" className="mb-2 text-xs text-muted">{note}</p>}
      <div className="flex flex-nowrap gap-2 overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap lg:flex-wrap lg:overflow-visible">
        {children}
      </div>
    </div>
  );
}
