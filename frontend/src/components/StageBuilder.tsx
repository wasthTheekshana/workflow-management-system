import { useEffect, useId, useRef, useState } from 'react';
import { VisibleUser } from '../api/users';
import { VisibleGroup } from '../api/groups';
import { t } from '../i18n';
import { useWorkingHours } from '../api/workingHours';
import { describeInWorkingDays } from '../utils/workingHours';
import { Button, Field, Input, Select } from './ui';

export interface StageRow {
  name: string;
  assigneeType: 'user' | 'group';
  assigneeId: string;
  assigneeGroupLevel?: number | null;
  slaHours?: number | null;
  requireSignature?: boolean;
}

export function emptyStageRow(): StageRow {
  return { name: '', assigneeType: 'user', assigneeId: '', assigneeGroupLevel: null, slaHours: null };
}

interface StageBuilderProps {
  stageRows: StageRow[];
  visibleUsers?: VisibleUser[];
  visibleGroups?: VisibleGroup[];
  onUpdateRow: (index: number, patch: Partial<StageRow>) => void;
  onAddRow: () => void;
  onRemoveRow: (index: number) => void;
}

export function StageBuilder({
  stageRows,
  visibleUsers,
  visibleGroups,
  onUpdateRow,
  onAddRow,
  onRemoveRow,
}: StageBuilderProps) {
  const { data: workingHours } = useWorkingHours();
  // Index of the stage whose controls are expanded on phones (no stable ids exist, so index-keyed).
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const uid = useId();

  // Invalid events fire once per invalid control in tree order; collect the lowest stage index of the burst,
  // then open that stage and surface the native message on its first invalid control.
  const pendingInvalid = useRef<number | null>(null);
  const revealInvalid = useRef<number | null>(null);
  const [revealTick, setRevealTick] = useState(0);
  const revealing = useRef(false);
  const invalidTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (invalidTimer.current !== null) clearTimeout(invalidTimer.current);
    },
    [],
  );

  function handleInvalid(index: number) {
    // reportValidity() below re-fires invalid events on the control; ignore those.
    if (revealing.current) return;
    if (pendingInvalid.current !== null) {
      pendingInvalid.current = Math.min(pendingInvalid.current, index);
      return;
    }
    pendingInvalid.current = index;
    invalidTimer.current = setTimeout(() => {
      invalidTimer.current = null;
      const lowest = pendingInvalid.current;
      pendingInvalid.current = null;
      if (lowest === null) return;
      revealInvalid.current = lowest;
      setOpenIndex(lowest);
      setRevealTick((tick) => tick + 1);
    }, 0);
  }

  useEffect(() => {
    const index = revealInvalid.current;
    if (index === null) return;
    revealInvalid.current = null;
    const control = document.getElementById(`${uid}-stage-${index}-controls`)?.querySelector<HTMLElement>(':invalid');
    if (control) {
      revealing.current = true;
      try {
        control.focus();
        (control as HTMLInputElement).reportValidity?.();
      } finally {
        revealing.current = false;
      }
    }
  }, [revealTick]);

  function handleAdd() {
    // Open the new stage so it is ready to fill in on phones.
    setOpenIndex(stageRows.length);
    onAddRow();
  }

  function handleRemove(index: number) {
    setOpenIndex((current) => {
      if (current === null || current === index) return null;
      return current > index ? current - 1 : current;
    });
    onRemoveRow(index);
  }

  function assigneeSummary(row: StageRow): string {
    if (!row.assigneeId) return t('No approver selected');
    if (row.assigneeType === 'user') {
      const u = visibleUsers?.find((x) => x.id === row.assigneeId);
      return u ? u.full_name || u.email : t('Selected person');
    }
    const g = visibleGroups?.find((x) => x.id === row.assigneeId);
    return g ? g.name : t('Selected group');
  }

  return (
    <div className="space-y-3">
      <p className="font-medium text-ink">{t('Build the approval steps')}</p>
      {stageRows.map((row, index) => {
        const open = openIndex === index;
        const missing = !row.assigneeId;
        return (
          <div
            key={index}
            className="rounded-panel border border-rule bg-surface p-4"
            // A required control hidden inside a collapsed stage would block submit silently on phones; open the stage instead.
            onInvalidCapture={() => handleInvalid(index)}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words font-medium text-ink">{row.name.trim() || t('Stage {number}', { number: index + 1 })}</p>
                <p className={`break-words text-sm sm:hidden ${missing ? 'text-status-overdue' : 'text-muted'}`}>
                  {assigneeSummary(row)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="sm:hidden"
                  aria-expanded={open}
                  aria-controls={`${uid}-stage-${index}-controls`}
                  onClick={() => setOpenIndex(open ? null : index)}
                >
                  {open ? t('Done') : t('Edit')}
                </Button>
                {stageRows.length > 1 && (
                  <Button type="button" variant="danger-ghost" onClick={() => handleRemove(index)}>
                    {t('Remove stage')}
                  </Button>
                )}
              </div>
            </div>

            <div id={`${uid}-stage-${index}-controls`} className={`mt-3 ${open ? 'block' : 'hidden sm:block'}`}>
              <Field label={t('Stage {number} name', { number: index + 1 })}>
                <Input
                  type="text"
                  required
                  value={row.name}
                  onChange={(e) => onUpdateRow(index, { name: e.target.value })}
                />
              </Field>
              <div className="mb-4 flex gap-4">
                <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
                  <input
                    type="radio"
                    name={`${uid}-stage-${index}-assignee-type`}
                    checked={row.assigneeType === 'user'}
                    onChange={() => onUpdateRow(index, { assigneeType: 'user', assigneeId: '', assigneeGroupLevel: null })}
                  />
                  {t('Person')}
                </label>
                <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
                  <input
                    type="radio"
                    name={`${uid}-stage-${index}-assignee-type`}
                    checked={row.assigneeType === 'group'}
                    onChange={() => onUpdateRow(index, { assigneeType: 'group', assigneeId: '', assigneeGroupLevel: null })}
                  />
                  {t('Group')}
                </label>
              </div>
              <Field label={row.assigneeType === 'user' ? t('Person') : t('Group')}>
                <Select required value={row.assigneeId} onChange={(e) => onUpdateRow(index, { assigneeId: e.target.value })}>
                  <option value="">{row.assigneeType === 'user' ? t('Select a person') : t('Select a group')}</option>
                  {row.assigneeType === 'user'
                    ? visibleUsers?.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name || u.email}
                        </option>
                      ))
                    : visibleGroups?.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                </Select>
              </Field>
              {row.assigneeType === 'group' && (
                <Field label={t('Group level')}>
                  <Select
                    value={row.assigneeGroupLevel ?? ''}
                    onChange={(e) =>
                      onUpdateRow(index, {
                        assigneeGroupLevel: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  >
                    <option value="">{t('Any Level')}</option>
                    <option value={1}>{t('Level 1 (Junior / Staff)')}</option>
                    <option value={2}>{t('Level 2 (Senior / Reviewer)')}</option>
                    <option value={3}>{t('Level 3 (Lead / Manager)')}</option>
                    <option value={4}>{t('Level 4 (Director / Head)')}</option>
                    <option value={5}>{t('Level 5 (Executive)')}</option>
                  </Select>
                </Field>
              )}
              <Field
                label={t('SLA Target in Hours (optional)')}
                hint={
                  workingHours?.enabled && row.slaHours
                    ? t('Only working hours count, so this is {days}.', { days: describeInWorkingDays(row.slaHours, workingHours.days) })
                    : undefined
                }
              >
                <Input
                  type="number"
                  min={1}
                  value={row.slaHours ?? ''}
                  onChange={(e) =>
                    onUpdateRow(index, {
                      slaHours: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="e.g. 24"
                />
              </Field>
              <label className="flex min-h-11 items-center gap-2 sm:min-h-8">
                <input
                  type="checkbox"
                  checked={row.requireSignature ?? false}
                  onChange={(e) => onUpdateRow(index, { requireSignature: e.target.checked })}
                />
                {t('Must sign to approve')}
              </label>
            </div>
          </div>
        );
      })}
      <Button type="button" variant="secondary" onClick={handleAdd}>
        {t('+ Add stage')}
      </Button>
    </div>
  );
}
