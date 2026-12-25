import { t } from '../../i18n';
import {
  ConditionsDraft,
  newRule,
  operatorLabel,
  OPERATORS,
  readRule,
  RouteQuestion,
  RuleDraft,
  RuleOperator,
} from '../../utils/stageConditions';
import { Button, Field, Input, Select } from '../ui';

interface ConditionFieldsProps {
  conditions: ConditionsDraft | null;
  questions: RouteQuestion[];
  onChange: (conditions: ConditionsDraft | null) => void;
}

const radio = 'flex min-h-11 items-center gap-2 sm:min-h-8';

function ValueField({ rule, question, onChange }: { rule: RuleDraft; question: RouteQuestion; onChange: (typed: string) => void }) {
  if (question.type === 'number' || question.type === 'amount') {
    return (
      <Field
        label={question.currency ? t('Value ({currency})', { currency: question.currency }) : t('Value')}
        error={rule.typed ? readRule(rule, [question]).problem : null}
      >
        <Input
          type="text"
          inputMode={question.type === 'amount' ? 'decimal' : undefined}
          autoComplete="off"
          placeholder={question.type === 'amount' ? t('e.g. 50,000') : undefined}
          value={rule.typed}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
    );
  }
  const options = question.type === 'yes_no' ? ['yes', 'no'] : question.options ?? [];
  return (
    <Field label={t('Value')}>
      <Select value={options.includes(rule.typed) ? rule.typed : ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Choose an answer')}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {question.type === 'choice' ? option : option === 'yes' ? t('Yes') : t('No')}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function ConditionFields({ conditions, questions, onChange }: ConditionFieldsProps) {
  const forms = [...new Map(questions.map((question) => [question.documentTypeId, question.documentTypeName]))];
  const rules = conditions?.rules ?? [];

  const setRules = (next: RuleDraft[]) => onChange(next.length > 0 ? { match: conditions?.match ?? 'all', rules: next } : null);
  const update = (key: string, patch: Partial<RuleDraft>) =>
    setRules(rules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)));

  function changeQuestion(rule: RuleDraft, fieldId: string) {
    const question = questions.find((candidate) => candidate.id === fieldId);
    if (question) update(rule.key, { fieldId, operator: OPERATORS[question.type][0], typed: '' });
  }

  return (
    <fieldset className="mb-4 min-w-0 border-t border-rule pt-4">
      <legend className="float-left mb-1 w-full font-medium text-ink">{t('When is this stage needed?')}</legend>
      <div className="clear-both" />
      <label className={radio}>
        <input type="radio" name="stage-needed" checked={!conditions} onChange={() => onChange(null)} />
        {t('Always')}
      </label>
      <label className={`${radio} ${questions.length === 0 && !conditions ? 'text-muted' : ''}`}>
        <input
          type="radio"
          name="stage-needed"
          checked={Boolean(conditions)}
          disabled={questions.length === 0 && !conditions}
          onChange={() => setRules([newRule(questions[0])])}
        />
        {t('Only for some answers')}
      </label>
      {questions.length === 0 && (
        <p className="mt-1 text-sm text-muted">
          {t(
            'To send requests different ways, first add a number, amount, choice or yes/no question to the form of a document type that uses this workflow.',
          )}
        </p>
      )}

      {rules.length > 1 && (
        <div className="mt-3">
          <Field label={t('The stage is needed when')}>
            <Select value={conditions!.match} onChange={(e) => onChange({ rules, match: e.target.value as 'all' | 'any' })}>
              <option value="all">{t('all of these are true')}</option>
              <option value="any">{t('at least one of these is true')}</option>
            </Select>
          </Field>
        </div>
      )}

      <ul className="mt-3 space-y-3">
        {rules.map((rule, index) => {
          const question = questions.find((candidate) => candidate.id === rule.fieldId);
          return (
            <li key={rule.key} className="rounded-control border border-rule p-3">
              <Field label={t('Question')} error={question ? null : readRule(rule, questions).problem}>
                <Select value={question ? rule.fieldId : ''} onChange={(e) => changeQuestion(rule, e.target.value)}>
                  {!question && <option value="">{t('Choose a question')}</option>}
                  {forms.map(([formId, formName]) => (
                    <optgroup key={formId} label={formName}>
                      {questions
                        .filter((candidate) => candidate.documentTypeId === formId)
                        .map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
              </Field>
              {question && (
                <>
                  <Field label={t('Comparison')}>
                    <Select value={rule.operator} onChange={(e) => update(rule.key, { operator: e.target.value as RuleOperator })}>
                      {OPERATORS[question.type].map((operator) => (
                        <option key={operator} value={operator}>
                          {operatorLabel(operator)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <ValueField rule={rule} question={question} onChange={(typed) => update(rule.key, { typed })} />
                </>
              )}
              <Button
                type="button"
                variant="danger-ghost"
                className="-mb-1 -ml-3"
                aria-label={t('Remove condition {number}', { number: index + 1 })}
                onClick={() => setRules(rules.filter((other) => other.key !== rule.key))}
              >
                {t('Remove condition')}
              </Button>
            </li>
          );
        })}
      </ul>
      {conditions && questions.length > 0 && rules.length < 10 && (
        <Button type="button" variant="secondary" className="mt-3" onClick={() => setRules([...rules, newRule(questions[0])])}>
          {t('+ Add condition')}
        </Button>
      )}
      {conditions && (
        <p className="mt-3 text-sm text-muted">
          {t('If the question was left empty, the stage is kept.')}
          {forms.length > 1 && ` ${t('Each form only follows the conditions on its own questions.')}`}
        </p>
      )}
    </fieldset>
  );
}
