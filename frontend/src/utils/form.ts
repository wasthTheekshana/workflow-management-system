import { locale, NUMBER_LOCALE, t } from '../i18n';

export type FormFieldType = 'text' | 'long_text' | 'number' | 'amount' | 'date' | 'choice' | 'yes_no';

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  hint?: string;
  options?: string[];
  currency?: string;
}

export type FormValue = string | number | boolean;
// Answers by question id. Questions without an answer are left out.
export type FormValues = Record<string, FormValue>;
// The same, as typed: every input holds text.
export type FormDraft = Record<string, string>;

export const MAX_ANSWER_LENGTH = { text: 500, long_text: 5000 };

// A plain number, or one with commas between the thousands.
const NUMBER = /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/;

interface Answer {
  value?: FormValue;
  problem?: string;
}

export function readAnswer(field: FormField, typed = ''): Answer {
  const text = typed.trim();
  const missing: Answer = field.required ? { problem: t('This needs an answer') } : {};
  if (!text) return missing;

  switch (field.type) {
    case 'number':
    case 'amount': {
      if (!NUMBER.test(text)) return { problem: t('Enter a number, such as 1500.50') };
      const value = Number(text.replace(/,/g, ''));
      if (field.type === 'amount' && value < 0) return { problem: t('An amount cannot be below zero') };
      if (field.type === 'amount' && Math.round(value * 100) / 100 !== value) return { problem: t('Use at most two decimals') };
      return { value };
    }
    case 'choice':
      return field.options?.includes(text) ? { value: text } : missing;
    case 'yes_no':
      return text === 'yes' || text === 'no' ? { value: text === 'yes' } : missing;
    default:
      return { value: text };
  }
}

export function readForm(fields: FormField[], draft: FormDraft) {
  const values: FormValues = {};
  const problems: Record<string, string> = {};
  for (const field of fields) {
    const { value, problem } = readAnswer(field, draft[field.id]);
    if (value !== undefined) values[field.id] = value;
    if (problem) problems[field.id] = problem;
  }
  return { values, problems, isComplete: Object.keys(problems).length === 0 };
}

// The answers given before, for questions still asked in the same way.
export function draftFrom(fields: FormField[], asked: FormField[], values: FormValues): FormDraft {
  const draft: FormDraft = {};
  for (const field of fields) {
    const value = values[field.id];
    if (value !== undefined && asked.find((old) => old.id === field.id)?.type === field.type) {
      draft[field.id] = typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value);
    }
  }
  return draft;
}

export function formatAnswer(field: FormField, value: FormValue): string {
  switch (field.type) {
    case 'amount': {
      const amount = Number(value).toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return field.currency ? `${field.currency} ${amount}` : amount;
    }
    case 'number':
      return Number(value).toLocaleString(NUMBER_LOCALE, { maximumFractionDigits: 20 });
    case 'date':
      return new Date(`${value}T00:00:00`).toLocaleDateString(locale(), { dateStyle: 'medium' });
    case 'yes_no':
      return value ? t('Yes') : t('No');
    default:
      return String(value);
  }
}

// The first few answers in one line, to tell requests apart in a list.
export function summarizeAnswers(fields: FormField[], values: FormValues): string {
  return fields
    .filter((field) => field.type !== 'long_text' && values[field.id] !== undefined)
    .slice(0, 3)
    .map((field) => `${field.label}: ${formatAnswer(field, values[field.id])}`)
    .join(' · ');
}

export function countQuestions(fields: FormField[]): string {
  return fields.length === 1 ? '1 question' : t('{count} questions', { count: fields.length });
}
