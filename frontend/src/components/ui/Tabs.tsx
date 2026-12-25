import { KeyboardEvent, useId } from 'react';

interface Tab {
  id: string;
  label: string;
  count?: number;
}

export function tabPanelProps(idPrefix: string, id: string) {
  return {
    role: 'tabpanel' as const,
    id: `${idPrefix}-panel-${id}`,
    'aria-labelledby': `${idPrefix}-tab-${id}`,
  };
}

interface TabsProps {
  tabs: Tab[];
  active: string;
  onChange: (id: string) => void;
  idPrefix?: string;
}

export function Tabs({ tabs, active, onChange, idPrefix }: TabsProps) {
  const generated = useId();
  const prefix = idPrefix ?? generated;

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (tabs.length === 0) return;
    const current = tabs.findIndex((t) => t.id === active);
    let next: number;
    switch (e.key) {
      case 'ArrowRight':
        next = (current + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        next = (current - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const target = tabs[next];
    onChange(target.id);
    document.getElementById(`${prefix}-tab-${target.id}`)?.focus();
  }

  return (
    <div role="tablist" onKeyDown={handleKeyDown} className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-rule">
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${prefix}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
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
