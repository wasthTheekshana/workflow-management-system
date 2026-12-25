import { t } from '../../i18n';

export function AuditTimeline<T extends { id: string | number }>({
  entries,
  render,
  emptyText = t('No activity yet.'),
}: {
  entries: T[];
  render: (entry: T) => { actor?: string; action: string; at: string; note?: string | null };
  emptyText?: string;
}) {
  if (entries.length === 0) return <p className="text-muted">{emptyText}</p>;
  return (
    <ol className="relative ml-2 border-l border-rule">
      {entries.map((e) => {
        const { actor, action, at, note } = render(e);
        return (
          <li key={e.id} className="mb-4 ml-4 min-w-0">
            <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-accent" aria-hidden />
            <p className="break-words text-ink">
              {actor && <span className="font-medium">{actor} </span>}
              {actor ? action : <span className="font-medium">{action}</span>}
            </p>
            <p className="text-xs text-muted">{at}</p>
            {note && <p className="mt-1 break-words rounded-control bg-canvas px-3 py-2">{note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
