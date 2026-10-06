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

// Note: Interactive controls inside cells (buttons, links, inputs) must call stopPropagation on click if they should not trigger onRowClick.
export function DataTable<T>({ columns, rows, rowKey, onRowClick, empty }: DataTableProps<T>) {
  if (rows.length === 0) return <>{empty}</>;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const secondary = columns.filter((c) => c !== primary && !c.hideOnMobile);

  const handleRowKeyDown = (row: T, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.key === ' ') {
        e.preventDefault();
      }
      onRowClick?.(row);
    }
  };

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
                onKeyDown={onRowClick ? (e) => handleRowKeyDown(row, e) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                role={onRowClick ? 'link' : undefined}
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
            onKeyDown={onRowClick ? (e) => handleRowKeyDown(row, e) : undefined}
            tabIndex={onRowClick ? 0 : undefined}
            role={onRowClick ? 'link' : undefined}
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
