import { FormEvent, useState } from 'react';
import { ApiError } from '../api/client';
import type { CreatedLeave, LeaveCover, LeaveInput } from '../api/leave';
import type { VisibleUser } from '../api/users';
import { Badge, Button, ConfirmSheet, Field, InlineError, Input, Select } from './ui';
import { locale, t } from '../i18n';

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
  return `${new Date(cover.starts_at).toLocaleDateString(locale())} – ${lastDay.toLocaleDateString(locale())}`;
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
      setError(errorText(err, t('Failed to save the leave')));
    } finally {
      setIsSaving(false);
    }
  }

  const options = (users: VisibleUser[], exceptId: string) =>
    users
      .filter((user) => user.id !== exceptId)
      .map((user) => (
        <option key={user.id} value={user.id}>
          {user.full_name ? `${user.full_name} (${user.email})` : user.email}
        </option>
      ));

  return (
    <form onSubmit={handleSubmit}>
      {people && (
        <Field label={t('Person on leave')}>
          <Select required value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">{t('Choose a person')}</option>
            {options(people, delegateId)}
          </Select>
        </Field>
      )}
      <Field label={t('Covered by')}>
        <Select required value={delegateId} onChange={(e) => setDelegateId(e.target.value)}>
          <option value="">{t('Choose a colleague')}</option>
          {options(colleagues, userId)}
        </Select>
      </Field>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label={t('First day')}>
          <Input
            type="date"
            required
            min={today()}
            max={LATEST_DAY}
            value={firstDay}
            onChange={(e) => setFirstDay(e.target.value)}
          />
        </Field>
        <Field label={t('Last day')}>
          <Input
            type="date"
            required
            min={firstDay || today()}
            max={LATEST_DAY}
            value={lastDay}
            onChange={(e) => setLastDay(e.target.value)}
          />
        </Field>
      </div>
      {error && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      {created && (
        <p role="status" className="mb-4 rounded-control bg-status-approved-bg px-3 py-2 text-status-approved">
          {t('Leave saved. The colleague has been notified.')}
        </p>
      )}
      {created && created.leftWithoutCover.length > 0 && (
        <p role="status" className="mb-4 rounded-control bg-status-due-bg px-3 py-2 text-status-due">
          {t('The person on leave was covering for {names} during this time. Those colleagues need someone else.', {
            names: created.leftWithoutCover.map(personName).join(', '),
          })}
        </p>
      )}
      <Button type="submit" loading={isSaving}>
        {isSaving ? t('Saving...') : t('Save leave')}
      </Button>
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
  const [toEnd, setToEnd] = useState<LeaveCover | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasStarted = (cover: LeaveCover) => new Date(cover.starts_at) <= new Date();

  async function handleEnd(cover: LeaveCover) {
    if (!onEnd) return;
    setToEnd(null);
    setError(null);
    setEndingId(cover.id);
    try {
      await onEnd(cover.id);
    } catch (err) {
      setError(errorText(err, t('Failed to end the leave')));
    } finally {
      setEndingId(null);
    }
  }

  return (
    <>
      {error && (
        <div className="p-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      <ul className="divide-y divide-rule">
        {covers.map((cover) => (
          <li key={cover.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 break-words">
              <span className="font-medium text-ink">{describe(cover)}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-2 text-muted">
                {formatPeriod(cover)}
                {hasStarted(cover) && <Badge tone="approved">{t('Active now')}</Badge>}
              </span>
              {!cover.delegate.is_active && (
                <span className="block text-status-due">
                  {t('{name} is deactivated, so nobody is covering.', { name: personName(cover.delegate) })}
                </span>
              )}
            </div>
            {onEnd && (
              <Button
                type="button"
                variant="danger-ghost"
                className="shrink-0"
                onClick={() => setToEnd(cover)}
                disabled={endingId === cover.id}
              >
                {hasStarted(cover) ? t('End now') : t('Cancel')}
              </Button>
            )}
          </li>
        ))}
      </ul>

      <ConfirmSheet
        open={toEnd !== null}
        title={toEnd && hasStarted(toEnd) ? t('End leave') : t('Cancel leave')}
        message={toEnd && hasStarted(toEnd) ? t('End this leave now? The cover stops at once.') : t('Cancel this leave? The cover stops at once.')}
        confirmLabel={toEnd && hasStarted(toEnd) ? t('End now') : t('Cancel leave')}
        destructive
        onCancel={() => setToEnd(null)}
        onConfirm={() => toEnd && handleEnd(toEnd)}
      />
    </>
  );
}
