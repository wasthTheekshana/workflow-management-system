import { t } from '../i18n';

export interface SlaBadgeInfo {
  label: string;
  isOverdue: boolean;
  isApproaching: boolean;
  className: string;
}

export function getSlaBadgeInfo(
  stageDueAt?: string | null,
  isOverdue?: boolean,
  status?: string,
): SlaBadgeInfo | null {
  if (status && status !== 'in_progress') {
    return null;
  }
  if (!stageDueAt) {
    return null;
  }

  const dueTime = new Date(stageDueAt).getTime();
  if (isNaN(dueTime)) {
    return null;
  }

  const now = Date.now();
  const diffMs = dueTime - now;

  if (isOverdue || diffMs <= 0) {
    const hoursOverdue = Math.max(1, Math.round(Math.abs(diffMs) / (3600 * 1000)));
    const label =
      hoursOverdue >= 24
        ? t('Overdue by {days}d {hours}h', { days: Math.floor(hoursOverdue / 24), hours: hoursOverdue % 24 })
        : t('Overdue by {hours}h', { hours: hoursOverdue });

    return {
      label,
      isOverdue: true,
      isApproaching: false,
      className: 'bg-status-overdue-bg text-status-overdue font-semibold',
    };
  }

  const hoursRemaining = Math.max(1, Math.round(diffMs / (3600 * 1000)));
  if (hoursRemaining <= 24) {
    return {
      label: t('Due in {hours}h', { hours: hoursRemaining }),
      isOverdue: false,
      isApproaching: true,
      className: 'bg-status-due-bg text-status-due font-medium',
    };
  }

  const daysRemaining = Math.round(hoursRemaining / 24);
  return {
    label: t('Due in {days}d ({hours}h)', { days: daysRemaining, hours: hoursRemaining }),
    isOverdue: false,
    isApproaching: false,
    className: 'bg-status-progress-bg text-status-progress font-medium',
  };
}

