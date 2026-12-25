import { t } from '../i18n';
import type { WorkingDay, WorkingHours } from '../api/workingHours';

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

const lengthInHours = ({ from, to }: WorkingDay) => ((toMinutes(to) || 24 * 60) - toMinutes(from)) / 60;

// Says which hours a time limit counts: "24h" or "24 working hours".
export function formatLimit(hours: number, workingHours?: WorkingHours): string {
  if (!workingHours?.enabled) return t('{count}h', { count: hours });
  return hours === 1 ? t('1 working hour') : t('{count} working hours', { count: hours });
}

export function describeInWorkingDays(hours: number, days: WorkingDay[]): string {
  const hoursPerDay = days.reduce((total, day) => total + lengthInHours(day), 0) / days.length;
  const count = Math.round((hours / hoursPerDay) * 10) / 10;
  if (count < 1) return t('less than one working day');
  return count === 1 ? t('about 1 working day') : t('about {count} working days', { count });
}
