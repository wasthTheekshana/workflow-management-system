import { useEffect, useRef } from 'react';
import { Field, Input, Select, Textarea } from '../ui';
import { FormDraft, FormField, MAX_ANSWER_LENGTH, readForm } from '../../utils/form';
import { t } from '../../i18n';

interface FormFieldsProps {
  fields: FormField[];
  draft: FormDraft;
  onChange: (id: string, typed: string) => void;
  // How often the person has tried to go on. From the first time problems are
  // shown, and each time the first one gets the focus.
  attempts: number;
}

function control(field: FormField, value: string, onChange: (typed: string) => void) {
  switch (field.type) {
    case 'long_text':
      return <Textarea rows={4} maxLength={MAX_ANSWER_LENGTH.long_text} value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'choice':
    case 'yes_no': {
      const options = field.type === 'choice' ? field.options ?? [] : ['yes', 'no'];
      return (
        <Select value={options.includes(value) ? value : ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t('Choose an answer')}</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {field.type === 'choice' ? option : option === 'yes' ? t('Yes') : t('No')}
            </option>
          ))}
        </Select>
      );
    }
    case 'date':
      return <Input type="date" max="9999-12-31" value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'amount':
      return <Input type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
      // No number keypad: on iPhones it has no minus sign.
      return <Input type="text" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />;
    default:
      return <Input type="text" maxLength={MAX_ANSWER_LENGTH.text} value={value} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function FormFields({ fields, draft, onChange, attempts }: FormFieldsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const problems = attempts > 0 ? readForm(fields, draft).problems : {};
  useEffect(() => {
    if (attempts > 0) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempts]);

  return (
    <div ref={ref}>
      {fields.map((field) => (
        <Field
          key={field.id}
          label={`${field.label}${field.type === 'amount' && field.currency ? ` (${field.currency})` : ''}${field.required ? '' : ' (optional)'}`}
          hint={field.hint}
          error={problems[field.id]}
        >
          {control(field, draft[field.id] ?? '', (typed) => onChange(field.id, typed))}
        </Field>
      ))}
    </div>
  );
}
