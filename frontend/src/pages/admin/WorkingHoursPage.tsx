import { FormEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { Holiday, saveWorkingHours, useWorkingHours, WORKING_HOURS_KEY, WorkingHours } from '../../api/workingHours';
import { describeInWorkingDays } from '../../utils/workingHours';

const WEEK = [
  { day: 1, name: 'Monday' },
  { day: 2, name: 'Tuesday' },
  { day: 3, name: 'Wednesday' },
  { day: 4, name: 'Thursday' },
  { day: 5, name: 'Friday' },
  { day: 6, name: 'Saturday' },
  { day: 0, name: 'Sunday' },
];

const fieldClass = 'rounded border border-gray-300 bg-white px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400';

// Shown as the person would write it; noon avoids slipping into the day before.
function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function WorkingHoursPage() {
  const { data, isLoading, error } = useWorkingHours();

  return (
    <div className="max-w-2xl">
      <h1 className="mb-1 text-xl font-bold">Working Hours</h1>
      <p className="mb-4 text-sm text-gray-600">
        When this is on, deadlines count only your working hours. Nights, days off and holidays are skipped, and nobody is
        reminded on a day off.
      </p>
      {isLoading && <p className="text-sm text-gray-500">Loading...</p>}
      {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">Failed to load the working hours.</p>}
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
    setMessage({ isError: false, text: 'Press Save to keep your changes.' });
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
        movedDocuments === 1 ? ' 1 running document has a new deadline.' : ` ${movedDocuments} running documents have a new deadline.`;
      setMessage({ isError: false, text: `Saved.${movedDocuments > 0 ? moved : ''}` });
    } catch (err) {
      setMessage({ isError: true, text: err instanceof ApiError ? err.message : 'Failed to save the working hours' });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-4 rounded border border-gray-200 bg-white p-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setMessage(null);
              setEnabled(e.target.checked);
            }}
          />
          Count only working hours for deadlines
        </label>
        {enabled && days.length > 0 && days.every(({ from, to }) => from && to) && (
          <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
            With these hours, a limit of 24 hours is {describeInWorkingDays(24, days)}. Check the limits in your workflows.
          </p>
        )}

        <label className="block text-sm">
          Time zone
          <select
            value={timeZone}
            onChange={(e) => {
              setMessage(null);
              setTimeZone(e.target.value);
            }}
            className={`mt-1 w-full ${fieldClass}`}
          >
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm">Working days</legend>
          {week.map(({ day, name, isOpen, from, to }) => (
            <div key={day} className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex w-32 items-center gap-2">
                <input type="checkbox" checked={isOpen} onChange={(e) => changeDay(day, { isOpen: e.target.checked })} />
                {name}
              </label>
              <input
                type="time"
                required
                disabled={!isOpen}
                aria-label={`${name} from`}
                value={from}
                onChange={(e) => changeDay(day, { from: e.target.value })}
                className={fieldClass}
              />
              <span className="text-gray-500">to</span>
              <input
                type="time"
                required
                disabled={!isOpen}
                aria-label={`${name} to`}
                value={to}
                onChange={(e) => changeDay(day, { to: e.target.value })}
                className={fieldClass}
              />
            </div>
          ))}
        </fieldset>
      </div>

      <div className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-gray-700">Holidays</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            Date
            <input
              type="date"
              max="9999-12-31"
              value={newHoliday.date}
              onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })}
              className={`mt-1 block ${fieldClass}`}
            />
          </label>
          <label className="block min-w-[10rem] flex-1 text-sm">
            Name (optional)
            <input
              type="text"
              maxLength={100}
              value={newHoliday.name}
              onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
              className={`mt-1 block w-full ${fieldClass}`}
            />
          </label>
          <button
            type="button"
            disabled={!newHoliday.date}
            onClick={() => {
              changeHolidays(withNewHoliday());
              setNewHoliday({ date: '', name: '' });
            }}
            className="rounded border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
          >
            Add
          </button>
        </div>
        {holidays.length === 0 ? (
          <p className="text-sm text-gray-500">No holidays yet.</p>
        ) : (
          <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto">
            {holidays.map((holiday) => (
              <li key={holiday.date} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  {formatDate(holiday.date)}
                  {holiday.name && <span className="text-gray-500"> · {holiday.name}</span>}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${formatDate(holiday.date)}`}
                  onClick={() => changeHolidays(holidays.filter((other) => other.date !== holiday.date))}
                  className="text-xs text-red-700 hover:underline"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {message && (
        <p
          role={message.isError ? 'alert' : 'status'}
          className={`rounded p-2 text-sm ${message.isError ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}
        >
          {message.text}
        </p>
      )}
      <button
        type="submit"
        disabled={isSaving}
        className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {isSaving ? 'Saving...' : 'Save'}
      </button>
      <p className="text-xs text-gray-500">Saving also moves the deadlines of documents that are already running.</p>
    </form>
  );
}
