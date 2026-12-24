import { FormEvent, useState } from 'react';
import { ApiError } from '../api/client';
import type { CreatedLeave, LeaveCover, LeaveInput } from '../api/leave';
import type { VisibleUser } from '../api/users';

export const personName = (user: { full_name: string | null; email: string }) => user.full_name || user.email;

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

// Without a limit, browsers let people type a six-digit year.
const LATEST_DAY = '9999-12-31';

// Midnight in the user's own time zone at the start of a day picked in a date field.
function startOfDay(day: string, offsetDays = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date + offsetDays);
}

function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

// Leave ends at midnight after its last day, so that day is a moment earlier.
function formatPeriod(cover: LeaveCover): string {
  const lastDay = new Date(new Date(cover.ends_at).getTime() - 1);
  return `${new Date(cover.starts_at).toLocaleDateString()} – ${lastDay.toLocaleDateString()}`;
}

interface LeaveFormProps {
  colleagues: VisibleUser[];
  // Given to administrators, who choose who is on leave.
  people?: VisibleUser[];
  onCreate: (input: LeaveInput, userId: string) => Promise<CreatedLeave>;
}

export function LeaveForm({ colleagues, people, onCreate }: LeaveFormProps) {
  const [userId, setUserId] = useState('');
  const [delegateId, setDelegateId] = useState('');
  const [firstDay, setFirstDay] = useState('');
  const [lastDay, setLastDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedLeave | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCreated(null);
    setIsSaving(true);
    try {
      const startsAt = startOfDay(firstDay).toISOString();
      const endsAt = startOfDay(lastDay, 1).toISOString();
      const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
      setCreated(await onCreate({ delegateId, startsAt, endsAt, timeZone }, userId));
      setUserId('');
      setDelegateId('');
      setFirstDay('');
      setLastDay('');
    } catch (err) {
      setError(errorText(err, 'Failed to save the leave'));
    } finally {
      setIsSaving(false);
    }
  }

  const fieldClass = 'mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2';
  const options = (users: VisibleUser[], exceptId: string) =>
    users
      .filter((user) => user.id !== exceptId)
      .map((user) => (
        <option key={user.id} value={user.id}>
          {user.full_name ? `${user.full_name} (${user.email})` : user.email}
        </option>
      ));

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {people && (
        <label className="block text-sm">
          Person on leave
          <select required value={userId} onChange={(e) => setUserId(e.target.value)} className={fieldClass}>
            <option value="">Choose a person</option>
            {options(people, delegateId)}
          </select>
        </label>
      )}
      <label className="block text-sm">
        Covered by
        <select required value={delegateId} onChange={(e) => setDelegateId(e.target.value)} className={fieldClass}>
          <option value="">Choose a colleague</option>
          {options(colleagues, userId)}
        </select>
      </label>
      <div className="flex gap-3">
        <label className="block flex-1 text-sm">
          First day
          <input
            type="date"
            required
            min={today()}
            max={LATEST_DAY}
            value={firstDay}
            onChange={(e) => setFirstDay(e.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="block flex-1 text-sm">
          Last day
          <input
            type="date"
            required
            min={firstDay || today()}
            max={LATEST_DAY}
            value={lastDay}
            onChange={(e) => setLastDay(e.target.value)}
            className={fieldClass}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {created && (
        <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-700">
          Leave saved. The colleague has been notified.
        </p>
      )}
      {created && created.leftWithoutCover.length > 0 && (
        <p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-800">
          The person on leave was covering for {created.leftWithoutCover.map(personName).join(', ')} during this time. Those
          colleagues need someone else.
        </p>
      )}
      <button
        type="submit"
        disabled={isSaving}
        className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {isSaving ? 'Saving...' : 'Save leave'}
      </button>
    </form>
  );
}

interface LeaveListProps {
  covers: LeaveCover[];
  describe: (cover: LeaveCover) => string;
  onEnd?: (id: string) => Promise<void>;
}

export function LeaveList({ covers, describe, onEnd }: LeaveListProps) {
  const [endingId, setEndingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleEnd(cover: LeaveCover, hasStarted: boolean) {
    const question = hasStarted ? 'End this leave now?' : 'Cancel this leave?';
    if (!onEnd || !window.confirm(`${question} The cover stops at once.`)) return;
    setError(null);
    setEndingId(cover.id);
    try {
      await onEnd(cover.id);
    } catch (err) {
      setError(errorText(err, 'Failed to end the leave'));
    } finally {
      setEndingId(null);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="mb-2 rounded bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <ul className="divide-y divide-gray-200 rounded border border-gray-200 bg-white">
        {covers.map((cover) => {
          const hasStarted = new Date(cover.starts_at) <= new Date();
          return (
            <li key={cover.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>
                {describe(cover)}
                <span className="block text-gray-600">
                  {formatPeriod(cover)}
                  {hasStarted && <span className="ml-2 font-medium text-green-700">Active now</span>}
                </span>
                {!cover.delegate.is_active && (
                  <span className="block text-amber-800">
                    {personName(cover.delegate)} is deactivated, so nobody is covering.
                  </span>
                )}
              </span>
              {onEnd && (
                <button
                  type="button"
                  onClick={() => handleEnd(cover, hasStarted)}
                  disabled={endingId === cover.id}
                  className="shrink-0 text-sm text-red-700 hover:underline disabled:opacity-50"
                >
                  {hasStarted ? 'End now' : 'Cancel'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
