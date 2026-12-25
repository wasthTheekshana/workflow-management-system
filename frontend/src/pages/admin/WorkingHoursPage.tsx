import { FormEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { Holiday, saveWorkingHours, useWorkingHours, WORKING_HOURS_KEY, WorkingHours } from '../../api/workingHours';
import { describeInWorkingDays } from '../../utils/workingHours';
import { Button, Field, InlineError, Input, PageHeader, Panel, Select, Spinner } from '../../components/ui';
import { locale, t } from '../../i18n';

const WEEK = [
  { day: 1, name: t('Monday') },
  { day: 2, name: t('Tuesday') },
  { day: 3, name: t('Wednesday') },
  { day: 4, name: t('Thursday') },
  { day: 5, name: t('Friday') },
  { day: 6, name: t('Saturday') },
  { day: 0, name: t('Sunday') },
];

// Shown as the person would write it; noon avoids slipping into the day before.
function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(locale(), {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function WorkingHoursPage() {
  const { data, isLoading, error } = useWorkingHours();

  return (
    <div className="min-w-0 max-w-2xl">
      <PageHeader
        title={t('Working hours')}
        description={t('When this is on, deadlines count only your working hours. Nights, days off and holidays are skipped, and nobody is reminded on a day off.')}
      />
      {isLoading && <Spinner />}
      {error && <InlineError>{t('Failed to load the working hours.')}</InlineError>}
      {data && <WorkingHoursForm saved={data} />}
    </div>
  );
}

function WorkingHoursForm({ saved }: { saved: WorkingHours }) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(saved.enabled);
  const [timeZone, setTimeZone] = useState(saved.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [week, setWeek] = useState(() =>
    WEEK.map(({ day, name }) => {
      const hours = saved.days.find((entry) => entry.day === day);
      return { day, name, isOpen: Boolean(hours), from: hours?.from ?? '09:00', to: hours?.to ?? '17:00' };
    }),
  );
  const [holidays, setHolidays] = useState<Holiday[]>(saved.holidays);
  const [newHoliday, setNewHoliday] = useState<Holiday>({ date: '', name: '' });
  const [message, setMessage] = useState<{ isError: boolean; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const days = week.filter((entry) => entry.isOpen).map(({ day, from, to }) => ({ day, from, to }));
  const timeZones = [...new Set([timeZone, ...Intl.supportedValuesOf('timeZone')])].sort();

  // Adding a date again changes its name.
  const withNewHoliday = () =>
    newHoliday.date
      ? [...holidays.filter((holiday) => holiday.date !== newHoliday.date), newHoliday].sort((a, b) =>
          a.date.localeCompare(b.date),
        )
      : holidays;

  function changeDay(day: number, change: Partial<(typeof week)[number]>) {
    setMessage(null);
    setWeek(week.map((entry) => (entry.day === day ? { ...entry, ...change } : entry)));
  }

  function changeHolidays(next: Holiday[]) {
    setMessage({ isError: false, text: t('Press Save to keep your changes.') });
    setHolidays(next);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setIsSaving(true);
    try {
      // A holiday that was typed but not added is saved too.
      const { movedDocuments, ...result } = await saveWorkingHours({ enabled, timeZone, days, holidays: withNewHoliday() });
      setHolidays(result.holidays);
      setNewHoliday({ date: '', name: '' });
      queryClient.setQueryData(WORKING_HOURS_KEY, result);
      const moved =
        movedDocuments === 1
          ? t('1 running document has a new deadline.')
          : t('{count} running documents have a new deadline.', { count: movedDocuments });
      setMessage({ isError: false, text: movedDocuments > 0 ? `${t('Saved.')} ${moved}` : t('Saved.') });
    } catch (err) {
      setMessage({ isError: true, text: err instanceof ApiError ? err.message : t('Failed to save the working hours') });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Panel title={t('Working time')}>
        <label className="mb-4 flex min-h-11 items-center gap-2 font-medium text-ink sm:min-h-0">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setMessage(null);
              setEnabled(e.target.checked);
            }}
          />
          {t('Count only working hours for deadlines')}
        </label>
        {enabled && days.length > 0 && days.every(({ from, to }) => from && to) && (
          <p className="mb-4 rounded-control bg-status-due-bg px-3 py-2 text-status-due">
            {t('With these hours, a limit of 24 hours is {days}. Check the limits in your workflows.', { days: describeInWorkingDays(24, days) })}
          </p>
        )}

        <Field label={t('Time zone')}>
          <Select
            value={timeZone}
            onChange={(e) => {
              setMessage(null);
              setTimeZone(e.target.value);
            }}
          >
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
        </Field>

        <fieldset className="min-w-0 divide-y divide-rule sm:divide-y-0">
          <legend className="mb-1 font-medium text-ink">{t('Working days')}</legend>
          {week.map(({ day, name, isOpen, from, to }) => (
            <div key={day} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-3 sm:py-1">
              <label className="flex min-h-11 items-center gap-2 sm:min-h-0 sm:w-32">
                <input type="checkbox" checked={isOpen} onChange={(e) => changeDay(day, { isOpen: e.target.checked })} />
                {name}
              </label>
              <div className="flex items-center gap-3">
                <Input
                  type="time"
                  required
                  disabled={!isOpen}
                  aria-label={t('{day} from', { day: name })}
                  value={from}
                  onChange={(e) => changeDay(day, { from: e.target.value })}
                  className="min-w-0 sm:w-36"
                />
                <span className="text-muted">{t('to')}</span>
                <Input
                  type="time"
                  required
                  disabled={!isOpen}
                  aria-label={t('{day} to', { day: name })}
                  value={to}
                  onChange={(e) => changeDay(day, { to: e.target.value })}
                  className="min-w-0 sm:w-36"
                />
              </div>
            </div>
          ))}
        </fieldset>
      </Panel>

      <Panel title={t('Holidays')}>
        <div className="grid gap-x-3 sm:grid-cols-[11rem_1fr]">
          <Field label={t('Date')}>
            <Input
              type="date"
              max="9999-12-31"
              value={newHoliday.date}
              onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })}
            />
          </Field>
          <Field label={t('Name (optional)')}>
            <Input
              type="text"
              maxLength={100}
              value={newHoliday.name}
              onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
            />
          </Field>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={!newHoliday.date}
          onClick={() => {
            changeHolidays(withNewHoliday());
            setNewHoliday({ date: '', name: '' });
          }}
        >
          {t('Add holiday')}
        </Button>
        {holidays.length === 0 ? (
          <p className="mt-4 text-muted">{t('No holidays yet.')}</p>
        ) : (
          <ul className="mt-4 max-h-72 divide-y divide-rule overflow-y-auto border-t border-rule">
            {holidays.map((holiday) => (
              <li key={holiday.date} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words">
                  {formatDate(holiday.date)}
                  {holiday.name && <span className="text-muted"> · {holiday.name}</span>}
                </span>
                <Button
                  type="button"
                  variant="danger-ghost"
                  className="shrink-0"
                  aria-label={t('Remove {name}', { name: formatDate(holiday.date) })}
                  onClick={() => changeHolidays(holidays.filter((other) => other.date !== holiday.date))}
                >
                  {t('Remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {message &&
        (message.isError ? (
          <InlineError>{message.text}</InlineError>
        ) : (
          <p role="status" className="rounded-control bg-status-approved-bg px-3 py-2 text-status-approved">
            {message.text}
          </p>
        ))}
      <div>
        <Button type="submit" loading={isSaving}>
          {isSaving ? t('Saving...') : t('Save')}
        </Button>
        <p className="mt-2 text-xs text-muted">{t('Saving also moves the deadlines of documents that are already running.')}</p>
      </div>
    </form>
  );
}
