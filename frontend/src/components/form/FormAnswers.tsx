import { FormField, formatAnswer, FormValues } from '../../utils/form';
import { t } from '../../i18n';

export function FormAnswers({ fields, values }: { fields: FormField[]; values: FormValues }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {fields.map((field) => {
        const value = values[field.id];
        return (
          <div key={field.id} className={`min-w-0 ${field.type === 'long_text' ? 'sm:col-span-2' : ''}`}>
            <dt className="break-words text-sm text-muted">{field.label}</dt>
            <dd className={`whitespace-pre-wrap break-words ${value === undefined ? 'text-muted' : 'font-medium text-ink'}`}>
              {value === undefined ? t('No answer') : formatAnswer(field, value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
