import { t } from '../../i18n';
import { useWorkingHours } from '../../api/workingHours';
import { describeInWorkingDays } from '../../utils/workingHours';
import type { RouteQuestion } from '../../utils/stageConditions';
import { Field, Input, Select } from '../ui';
import { ConditionFields } from './ConditionFields';
import { AssigneeType, People, StageDraft, userName } from './stageDraft';

interface StageFieldsProps {
  stage: StageDraft;
  people: People;
  questions: RouteQuestion[];
  onChange: (patch: Partial<StageDraft>) => void;
}

function UserOptions({ people }: { people: People }) {
  return (
    <>
      {people.users
        .filter((user) => user.is_active)
        .map((user) => (
          <option key={user.id} value={user.id}>
            {user.full_name ? `${user.full_name} (${user.email})` : user.email}
          </option>
        ))}
    </>
  );
}

export function StageFields({ stage, people, questions, onChange }: StageFieldsProps) {
  const { data: workingHours } = useWorkingHours();
  const hours = Number(stage.slaHours);
  // Shown so an administrator sees who it was before choosing someone else.
  const deactivated = people.users.find((user) => user.id === stage.assigneeId && !user.is_active);

  function changeType(assigneeType: AssigneeType) {
    const isPerson = assigneeType === 'user';
    onChange({ assigneeType, assigneeId: '', groupLevel: '', consensusType: isPerson ? 'single' : stage.consensusType });
  }

  function toggleAction(action: string) {
    const has = stage.allowedActions.includes(action);
    onChange({ allowedActions: has ? stage.allowedActions.filter((other) => other !== action) : [...stage.allowedActions, action] });
  }

  return (
    <>
      <Field label={t('Stage name')}>
        <Input
          type="text"
          maxLength={255}
          placeholder={t('e.g. Finance check')}
          value={stage.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </Field>
      <Field label={t('Who approves')}>
        <Select value={stage.assigneeType} onChange={(e) => changeType(e.target.value as AssigneeType)}>
          <option value="user">{t('One person')}</option>
          <option value="role">{t('People with a role')}</option>
          <option value="group">{t('People in a group')}</option>
        </Select>
      </Field>
      {stage.assigneeType === 'user' && (
        <Field label={t('Person')}>
          <Select value={stage.assigneeId} onChange={(e) => onChange({ assigneeId: e.target.value })}>
            <option value="">{t('Choose a person')}</option>
            {deactivated && (
              <option value={deactivated.id} disabled>
                {t('{name} (deactivated)', { name: userName(deactivated) })}
              </option>
            )}
            <UserOptions people={people} />
          </Select>
        </Field>
      )}
      {stage.assigneeType === 'role' && (
        <Field label={t('Role')}>
          <Select value={stage.assigneeId} onChange={(e) => onChange({ assigneeId: e.target.value })}>
            <option value="">{t('Choose a role')}</option>
            {people.roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {stage.assigneeType === 'group' && (
        <>
          <Field label={t('Group')}>
            <Select value={stage.assigneeId} onChange={(e) => onChange({ assigneeId: e.target.value })}>
              <option value="">{t('Choose a group')}</option>
              {people.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Level in the group')}>
            <Select value={stage.groupLevel} onChange={(e) => onChange({ groupLevel: e.target.value })}>
              <option value="">{t('Any level')}</option>
              <option value="1">{t('Level 1 (Junior / Staff)')}</option>
              <option value="2">{t('Level 2 (Senior / Reviewer)')}</option>
              <option value="3">{t('Level 3 (Lead / Manager)')}</option>
              <option value="4">{t('Level 4 (Director / Head)')}</option>
              <option value="5">{t('Level 5 (Executive)')}</option>
              {Number(stage.groupLevel) > 5 && <option value={stage.groupLevel}>{t('Level {level}', { level: stage.groupLevel })}</option>}
            </Select>
          </Field>
        </>
      )}
      {(stage.assigneeType !== 'user' || stage.consensusType !== 'single') && (
        <Field label={t('How many must approve')}>
          <Select value={stage.consensusType} onChange={(e) => onChange({ consensusType: e.target.value as StageDraft['consensusType'] })}>
            <option value="single">{t('One person, who claims it first')}</option>
            <option value="any">{t('Anyone: the first approval is enough')}</option>
            <option value="all">{t('Everyone must approve')}</option>
          </Select>
        </Field>
      )}

      <fieldset className="mb-4">
        <legend className="mb-1 font-medium text-ink">{t('Besides approving, they can')}</legend>
        <div className="flex flex-wrap gap-x-5">
          {[
            ['send_back', t('Send back')],
            ['reject', t('Reject')],
          ].map(([action, label]) => (
            <label key={action} className="flex min-h-11 items-center gap-2 sm:min-h-8">
              <input type="checkbox" checked={stage.allowedActions.includes(action)} onChange={() => toggleAction(action)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <Field label={t('Signature')} hint={stage.requireSignature ? t('Approving this stage takes a drawn signature and the password.') : undefined}>
        <Select value={stage.requireSignature ? 'yes' : 'no'} onChange={(e) => onChange({ requireSignature: e.target.value === 'yes' })}>
          <option value="no">{t('Not needed')}</option>
          <option value="yes">{t('Must sign to approve')}</option>
        </Select>
      </Field>

      <Field
        label={t('Time limit in hours (optional)')}
        hint={[
          t('Whoever has to act is reminded before the time is up.'),
          !workingHours?.enabled
            ? t('Nights and weekends count too, unless you turn on Working hours.')
            : hours > 0
              ? t('Only working hours count, so this is {days}.', { days: describeInWorkingDays(hours, workingHours.days) })
              : t('Only working hours count.'),
        ].join(' ')}
      >
        <Input
          type="text"
          inputMode="numeric"
          maxLength={5}
          placeholder={t('e.g. 24')}
          value={stage.slaHours}
          onChange={(e) => onChange({ slaHours: e.target.value.replace(/\D/g, '') })}
        />
      </Field>
      {stage.slaHours && (
        <Field
          label={t('If it is overdue, tell')}
          hint={t(
            'This person can open the document while it is late. If they are on leave or are the one who is late, administrators are told instead.',
          )}
        >
          <Select value={stage.escalationUserId} onChange={(e) => onChange({ escalationUserId: e.target.value })}>
            <option value="">{t('Administrators')}</option>
            <UserOptions people={people} />
          </Select>
        </Field>
      )}

      <ConditionFields conditions={stage.conditions} questions={questions} onChange={(conditions) => onChange({ conditions })} />
    </>
  );
}
