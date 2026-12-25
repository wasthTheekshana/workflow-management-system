import { useRef } from 'react';
import { Button, Field, Input, Select, Textarea } from '../ui';
import { FormField, FormFieldType } from '../../utils/form';
import { t } from '../../i18n';

// A question while it is being edited; its options are one text, one per line.
export interface QuestionDraft extends Omit<FormField, 'options'> {
  optionLines: string;
}

const TYPES: Record<FormFieldType, string> = {
  text: t('Short text'),
  long_text: t('Long text'),
  number: t('Number'),
  amount: t('Amount of money'),
  date: t('Date'),
  choice: t('Choice from a list'),
  yes_no: t('Yes or no'),
};

export function toQuestionDraft({ options = [], ...field }: FormField): QuestionDraft {
  return { ...field, optionLines: options.join('\n') };
}

export function fromQuestionDraft({ optionLines, ...draft }: QuestionDraft): FormField {
  const options = optionLines.split('\n').map((option) => option.trim()).filter(Boolean);
  return draft.type === 'choice' ? { ...draft, options } : draft;
}

interface FormFieldsEditorProps {
  questions: QuestionDraft[];
  onChange: (questions: QuestionDraft[]) => void;
}

export function FormFieldsEditor({ questions, onChange }: FormFieldsEditorProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const nextKey = useRef(1);

  const update = (index: number, patch: Partial<QuestionDraft>) =>
    onChange(questions.map((question, i) => (i === index ? { ...question, ...patch } : question)));

  function move(index: number, by: 1 | -1) {
    const moved = [...questions];
    [moved[index], moved[index + by]] = [moved[index + by], moved[index]];
    onChange(moved);
  }

  function add() {
    // The server replaces this id with one of its own.
    const id = `new-${nextKey.current++}`;
    onChange([...questions, { id, label: '', type: 'text', required: true, optionLines: '' }]);
    setTimeout(() => listRef.current?.lastElementChild?.querySelector('input')?.focus());
  }

  return (
    <>
      <ol ref={listRef} className="space-y-3">
        {questions.map((question, index) => (
          <li key={question.id} className="rounded-panel border border-rule p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-ink">{t('Question {number}', { number: index + 1 })}</p>
              <div className="flex flex-wrap gap-1">
                <Button type="button" variant="ghost" disabled={index === 0} aria-label={t('Move question {number} up', { number: index + 1 })} onClick={() => move(index, -1)}>
                  {t('Up')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={index === questions.length - 1}
                  aria-label={t('Move question {number} down', { number: index + 1 })}
                  onClick={() => move(index, 1)}
                >
                  {t('Down')}
                </Button>
                <Button
                  type="button"
                  variant="danger-ghost"
                  aria-label={t('Remove question {number}', { number: index + 1 })}
                  onClick={() => onChange(questions.filter((_, i) => i !== index))}
                >
                  {t('Remove')}
                </Button>
              </div>
            </div>
            <Field label={t('Question')}>
              <Input
                type="text"
                required
                maxLength={100}
                placeholder={t('e.g. Supplier')}
                value={question.label}
                onChange={(e) => update(index, { label: e.target.value })}
              />
            </Field>
            <Field label={t('Type of answer')}>
              <Select value={question.type} onChange={(e) => update(index, { type: e.target.value as FormFieldType })}>
                {Object.entries(TYPES).map(([type, name]) => (
                  <option key={type} value={type}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
            {question.type === 'choice' && (
              <Field label={t('Options')} hint={t('One on each line.')}>
                <Textarea required rows={4} value={question.optionLines} onChange={(e) => update(index, { optionLines: e.target.value })} />
              </Field>
            )}
            {question.type === 'amount' && (
              <Field label={t('Currency (optional)')}>
                <Input
                  type="text"
                  maxLength={10}
                  placeholder={t('e.g. LKR')}
                  value={question.currency ?? ''}
                  onChange={(e) => update(index, { currency: e.target.value })}
                />
              </Field>
            )}
            <Field label={t('Help text (optional)')}>
              <Input type="text" maxLength={200} value={question.hint ?? ''} onChange={(e) => update(index, { hint: e.target.value })} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="checkbox" checked={question.required} onChange={(e) => update(index, { required: e.target.checked })} />
              {t('Must be answered')}
            </label>
          </li>
        ))}
      </ol>
      <Button type="button" variant="secondary" className={questions.length > 0 ? 'mt-3' : ''} onClick={add}>
        {t('+ Add question')}
      </Button>
    </>
  );
}
