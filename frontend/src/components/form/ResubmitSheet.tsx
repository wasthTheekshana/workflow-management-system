import { useEffect, useRef, useState } from 'react';
import { Button, InlineError, Sheet } from '../ui';
import { draftFrom, FormDraft, FormField, FormValues, readForm } from '../../utils/form';
import { FormFields } from './FormFields';
import { t } from '../../i18n';

interface ResubmitSheetProps {
  // What the form asks now, which can differ from what was asked before.
  fields: FormField[];
  askedBefore: FormField[];
  answersBefore: FormValues;
  error: string | null;
  loading: boolean;
  onSubmit: (values: FormValues) => void;
  onClose: () => void;
}

export function ResubmitSheet({ fields, askedBefore, answersBefore, error, loading, onSubmit, onClose }: ResubmitSheetProps) {
  const [typed, setTyped] = useState<FormDraft>({});
  const [attempts, setAttempts] = useState(0);
  const errorRef = useRef<HTMLDivElement>(null);
  const draft = { ...draftFrom(fields, askedBefore, answersBefore), ...typed };
  const { values, isComplete } = readForm(fields, draft);

  function submit() {
    if (isComplete) onSubmit(values);
    else setAttempts(attempts + 1);
  }

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  return (
    <Sheet
      open
      title={t('Change and resubmit')}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            {t('Cancel')}
          </Button>
          <Button type="button" onClick={submit} loading={loading}>
            {t('Resubmit')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-muted">{t('This sends a new request with these answers. The old one stays as it is.')}</p>
      {error && (
        <div ref={errorRef} className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      <FormFields
        fields={fields}
        draft={draft}
        onChange={(id, value) => setTyped((current) => ({ ...current, [id]: value }))}
        attempts={attempts}
      />
    </Sheet>
  );
}
