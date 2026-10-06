import { ReactNode } from 'react';

export function DecisionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 flex flex-nowrap gap-2 overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap lg:flex-wrap lg:overflow-visible border-t border-rule bg-surface px-4 py-3 pb-safe lg:static lg:border-0 lg:bg-transparent lg:p-0">
      {children}
    </div>
  );
}
