import { t } from '../i18n';
import { formatAnswer, FormField, FormValue, readAnswer } from './form';

export type RuleOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'is' | 'is_not';

export interface StageRule {
  fieldId: string;
  operator: RuleOperator;
  value: FormValue;
}

export interface StageConditions {
  match: 'all' | 'any';
  rules: StageRule[];
}

// A question of a form that follows the workflow, which conditions can use.
export interface RouteQuestion extends Pick<FormField, 'id' | 'label' | 'options' | 'currency'> {
  type: 'number' | 'amount' | 'choice' | 'yes_no';
  documentTypeId: string;
  documentTypeName: string;
}

// A condition while it is being edited: the value is what was typed or chosen.
export interface RuleDraft {
  key: string;
  fieldId: string;
  operator: RuleOperator;
  typed: string;
}

export interface ConditionsDraft {
  match: 'all' | 'any';
  rules: RuleDraft[];
}

const NUMBER_OPERATORS: RuleOperator[] = ['gt', 'gte', 'lt', 'lte'];
export const OPERATORS: Record<RouteQuestion['type'], RuleOperator[]> = {
  number: NUMBER_OPERATORS,
  amount: NUMBER_OPERATORS,
  choice: ['is', 'is_not'],
  yes_no: ['is'],
};

export function operatorLabel(operator: RuleOperator): string {
  return {
    gt: t('is more than'),
    gte: t('is at least'),
    lt: t('is less than'),
    lte: t('is at most'),
    is: t('is'),
    is_not: t('is not'),
  }[operator];
}

// Whole sentences: other languages put the words in another order.
function describeRule({ fieldId, operator, value }: StageRule, fields: FormField[]): string {
  const field = fields.find((candidate) => candidate.id === fieldId);
  if (!field) return t('a question that is no longer on the form');
  const words = { question: field.label, value: formatAnswer(field, value) };
  return {
    gt: t('{question} is more than {value}', words),
    gte: t('{question} is at least {value}', words),
    lt: t('{question} is less than {value}', words),
    lte: t('{question} is at most {value}', words),
    is: t('{question} is {value}', words),
    is_not: t('{question} is not {value}', words),
  }[operator];
}

export function describeConditions({ match, rules }: StageConditions, fields: FormField[]): string {
  return rules.map((rule) => describeRule(rule, fields)).join(match === 'all' ? ` ${t('and')} ` : ` ${t('or')} `);
}

// Questions as the fields that answers are read and shown with.
export const toField = ({ id, label, type, options, currency }: RouteQuestion): FormField => ({
  id,
  label,
  type,
  options,
  currency,
  required: true,
});

let nextKey = 1;
export const newKey = () => `new-${nextKey++}`;

export function newRule(question: RouteQuestion): RuleDraft {
  return { key: newKey(), fieldId: question.id, operator: OPERATORS[question.type][0], typed: '' };
}

export function toConditionsDraft(conditions: StageConditions | null): ConditionsDraft | null {
  return (
    conditions && {
      match: conditions.match,
      rules: conditions.rules.map(({ fieldId, operator, value }) => ({
        key: newKey(),
        fieldId,
        operator,
        typed: typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value),
      })),
    }
  );
}

export function readRule(rule: RuleDraft, questions: RouteQuestion[]): { rule?: StageRule; problem?: string } {
  const question = questions.find((candidate) => candidate.id === rule.fieldId);
  if (!question) return { problem: t('This question is no longer on the form. Choose another one or remove the condition.') };
  const { value, problem } = readAnswer(toField(question), rule.typed);
  if (value === undefined) return { problem };
  return { rule: { fieldId: rule.fieldId, operator: rule.operator, value } };
}

export function readConditions(draft: ConditionsDraft | null, questions: RouteQuestion[]) {
  if (!draft) return { conditions: null, isComplete: true };
  const rules = draft.rules.map((rule) => readRule(rule, questions).rule);
  const complete = rules.filter((rule): rule is StageRule => rule !== undefined);
  return {
    conditions: { match: draft.match, rules: complete },
    isComplete: complete.length > 0 && complete.length === rules.length,
  };
}
