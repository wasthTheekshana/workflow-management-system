import { t } from '../i18n';

export function statusLabel(status: string): string {
  switch (status) {
    case 'in_progress':
      return t('In progress');
    case 'overdue':
      return t('Overdue');
    case 'completed':
      return t('Completed');
    case 'rejected':
      return t('Rejected');
    case 'cancelled':
      return t('Cancelled');
    default:
      return status;
  }
}
