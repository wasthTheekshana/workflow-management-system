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
