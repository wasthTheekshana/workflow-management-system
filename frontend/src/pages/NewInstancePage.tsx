import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AdhocStageInput,
  listStartableDocumentTypes,
  startInstance,
  startInstanceFromOwnDocument,
} from '../api/instances';
import { listVisibleUsers } from '../api/users';
import { listVisibleGroups } from '../api/groups';
import { ApiError } from '../api/client';
import { emptyStageRow, StageBuilder, StageRow } from '../components/StageBuilder';
import { RichTextEditor } from '../components/RichTextEditor';
import { FormAnswers } from '../components/form/FormAnswers';
import { FormFields } from '../components/form/FormFields';
import { FormDraft, readForm } from '../utils/form';
import { Button, Field, InlineError, Input, PageHeader, Panel, Select, Spinner } from '../components/ui';
import { t } from '../i18n';

type StartMode = 'existing' | 'own-document';

function toStageInput(row: StageRow): AdhocStageInput {
  return {
    name: row.name,
    assigneeType: row.assigneeType,
    assigneeId: row.assigneeId,
    assigneeGroupLevel: row.assigneeGroupLevel,
    slaHours: row.slaHours,
    requireSignature: row.requireSignature,
  };
}

export function NewInstancePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: documentTypes, isLoading, isError: typesFailed } = useQuery({
    queryKey: ['startableDocumentTypes'],
    queryFn: listStartableDocumentTypes,
  });
  const { data: visibleUsers, isError: usersFailed } = useQuery({ queryKey: ['visibleUsers'], queryFn: listVisibleUsers });
  const { data: visibleGroups, isError: groupsFailed } = useQuery({ queryKey: ['visibleGroups'], queryFn: listVisibleGroups });

  const [mode, setMode] = useState<StartMode>('existing');
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [attempts, setAttempts] = useState(0);
  const attempted = attempts > 0;
  const errorRef = useRef<HTMLDivElement>(null);

  // "Use an existing document type" mode
  const [documentTypeId, setDocumentTypeId] = useState('');
  const [stageRows, setStageRows] = useState<StageRow[]>([emptyStageRow()]);
  const [formDraft, setFormDraft] = useState<FormDraft>({});

  // "Start from my own document" mode
  const [ownName, setOwnName] = useState('');
  const [ownContentFormat, setOwnContentFormat] = useState<'docx' | 'richtext'>('docx');
  const [ownFile, setOwnFile] = useState<File | null>(null);
  const [ownContent, setOwnContent] = useState<unknown>({});
  const [ownStageRows, setOwnStageRows] = useState<StageRow[]>([emptyStageRow()]);

  const selectedDocumentType = documentTypes?.find((dt) => dt.id === documentTypeId);
  const isAdhoc = selectedDocumentType?.workflow_mode === 'adhoc';
  const formFields = selectedDocumentType?.form_fields ?? [];
  const hasForm = formFields.length > 0;
  const form = readForm(formFields, formDraft);

  const startMutation = useMutation({
    mutationFn: () =>
      startInstance(documentTypeId, isAdhoc ? stageRows.map(toStageInput) : undefined, hasForm ? form.values : undefined),
    onSuccess: (instance) => navigate(`/instances/${instance.id}`),
    onError: async (err) => {
      // The form may have been changed meanwhile: show it as it is now, with
      // the answers already given.
      await queryClient.invalidateQueries({ queryKey: ['startableDocumentTypes'] });
      if (err instanceof ApiError && (err.status === 400 || err.status === 409)) goTo(2);
      setError(err instanceof ApiError ? err.message : t('Failed to start document'));
    },
  });

  const startFromOwnDocumentMutation = useMutation({
    mutationFn: () =>
      startInstanceFromOwnDocument({
        name: ownName,
        contentFormat: ownContentFormat,
        file: ownContentFormat === 'docx' ? ownFile ?? undefined : undefined,
        content: ownContentFormat === 'richtext' ? ownContent : undefined,
        stages: ownStageRows.map(toStageInput),
      }),
    onSuccess: (instance) => navigate(`/instances/${instance.id}`),
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to start document')),
  });

  function handleExistingSubmit() {
    setError(null);
    startMutation.mutate();
  }

  function handleOwnDocumentSubmit() {
    setError(null);
    startFromOwnDocumentMutation.mutate();
  }

  function updateRow(rows: StageRow[], setRows: (rows: StageRow[]) => void, index: number, patch: Partial<StageRow>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  const canSubmitExisting =
    Boolean(selectedDocumentType) &&
    form.isComplete &&
    (!isAdhoc || stageRows.every((row) => row.name.trim().length > 0 && row.assigneeId.length > 0));

  const canSubmitOwnDocument =
    ownName.trim().length > 0 &&
    (ownContentFormat === 'docx' ? Boolean(ownFile) : true) &&
    ownStageRows.every((row) => row.name.trim().length > 0 && row.assigneeId.length > 0);

  const stagesValid = (rows: StageRow[]) => rows.every((row) => row.name.trim().length > 0 && row.assigneeId.length > 0);
  const canAdvance =
    step === 1
      ? mode === 'own-document' || Boolean(documentTypeId)
      : mode === 'existing'
        ? canSubmitExisting
        : canSubmitOwnDocument;
  const canSubmit = mode === 'existing' ? canSubmitExisting : canSubmitOwnDocument;
  const isSubmitting = mode === 'existing' ? startMutation.isPending : startFromOwnDocumentMutation.isPending;
  const stagesMessage = t('Give every stage a name and choose who handles it.');

  function goTo(next: 1 | 2 | 3) {
    setStep(next);
    setAttempts(0);
    setError(null);
  }

  function handleContinue() {
    if (!canAdvance) {
      setAttempts(attempts + 1);
      return;
    }
    goTo((step + 1) as 2 | 3);
  }

  function handleSubmit() {
    if (!canSubmit || isSubmitting) return;
    if (mode === 'existing') handleExistingSubmit();
    else handleOwnDocumentSubmit();
  }

  function assigneeLabel(row: StageRow) {
    if (row.assigneeType === 'user') {
      const u = visibleUsers?.find((x) => x.id === row.assigneeId);
      return t('Person: {name}', { name: u ? u.full_name || u.email : t('Unknown') });
    }
    const g = visibleGroups?.find((x) => x.id === row.assigneeId);
    const name = g ? g.name : t('Unknown');
    return row.assigneeGroupLevel
      ? t('Group: {name}, level {level}', { name, level: row.assigneeGroupLevel })
      : t('Group: {name}, any level', { name });
  }

  function renderStageReview(rows: StageRow[]) {
    return (
      <div>
        <dt className="text-sm text-muted">{t('Approval stages')}</dt>
        <dd>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {rows.map((row, i) => (
              <li key={i}>
                <span className="font-medium text-ink">{row.name}</span>
                <span className="block text-sm text-muted">{assigneeLabel(row)}</span>
              </li>
            ))}
          </ol>
        </dd>
      </div>
    );
  }

  // The sticky action bar can cover the error banner on phones, so bring it into view when it appears.
  useEffect(() => {
    if (!error) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    errorRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [error]);

  const radioLabel = 'flex min-h-11 items-center gap-2 sm:min-h-9';

  return (
    <div className="pb-28 sm:pb-0">
      <PageHeader title={t('Start document')} description={t('Choose a type, add details, then submit for review.')} />
      <ol className="mb-5 flex max-w-2xl gap-2" aria-label={t('Progress')}>
        {[t('Type'), t('Details'), t('Review')].map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? 'step' : undefined}
            className={`flex-1 border-t-2 pt-2 text-sm ${step >= i + 1 ? 'border-accent text-ink' : 'border-rule text-muted'}`}
          >
            {label}
          </li>
        ))}
      </ol>

      {isLoading && <Spinner label={t('Loading document types')} />}
      {typesFailed && (
        <div className="mb-3 max-w-2xl">
          <InlineError>{t('Document types could not be loaded. Refresh the page to try again.')}</InlineError>
        </div>
      )}
      {(usersFailed || groupsFailed) && (
        <div className="mb-3 max-w-2xl">
          <InlineError>{t('The list of people and groups could not be loaded. Refresh the page to try again.')}</InlineError>
        </div>
      )}
      {error && (
        <div ref={errorRef} className="mb-3 max-w-2xl">
          <InlineError>{error}</InlineError>
        </div>
      )}

      <form onSubmit={(e) => e.preventDefault()} noValidate>
        <Panel className="max-w-2xl">
          {step === 1 && (
            <>
              <fieldset className="mb-4">
                <legend className="mb-1 font-medium text-ink">{t('How do you want to start?')}</legend>
                <label className={radioLabel}>
                  <input type="radio" name="startMode" checked={mode === 'existing'} onChange={() => setMode('existing')} />
                  {t('Use an existing document type')}
                </label>
                <label className={radioLabel}>
                  <input
                    type="radio"
                    name="startMode"
                    checked={mode === 'own-document'}
                    onChange={() => setMode('own-document')}
                  />
                  {t('Start from my own document')}
                </label>
              </fieldset>
              {mode === 'existing' ? (
                <Field label={t('Document type')} error={attempted && !documentTypeId ? t('Choose a document type') : null}>
                  <Select
                    value={documentTypeId}
                    onChange={(e) => {
                      setDocumentTypeId(e.target.value);
                      setStageRows([emptyStageRow()]);
                    }}
                  >
                    <option value="">{t('Select a document type')}</option>
                    {documentTypes?.map((dt) => {
                      const isEmpty = !dt.template_file_id && dt.form_fields.length === 0;
                      return (
                        <option key={dt.id} value={dt.id} disabled={isEmpty}>
                          {isEmpty ? t('{name} (has no questions yet)', { name: dt.name }) : dt.name}
                        </option>
                      );
                    })}
                  </Select>
                </Field>
              ) : (
                <p className="text-muted">{t('Next you will name the document, add its content, and set who approves it.')}</p>
              )}
            </>
          )}

          {step === 2 && mode === 'existing' && (
            <>
              {hasForm && (
                <FormFields
                  fields={formFields}
                  draft={formDraft}
                  onChange={(id, typed) => setFormDraft((current) => ({ ...current, [id]: typed }))}
                  attempts={attempts}
                />
              )}
              {isAdhoc ? (
                <>
                  <StageBuilder
                    stageRows={stageRows}
                    visibleUsers={visibleUsers}
                    visibleGroups={visibleGroups}
                    onUpdateRow={(index, patch) => updateRow(stageRows, setStageRows, index, patch)}
                    onAddRow={() => setStageRows([...stageRows, emptyStageRow()])}
                    onRemoveRow={(index) =>
                      setStageRows(stageRows.length > 1 ? stageRows.filter((_, i) => i !== index) : stageRows)
                    }
                  />
                  {attempted && !stagesValid(stageRows) && (
                    <p role="alert" className="mt-2 text-sm text-status-overdue">{stagesMessage}</p>
                  )}
                </>
              ) : !hasForm && (
                <p className="text-muted">
                  {t('{name} follows a fixed workflow, so there is nothing more to add. Continue to review.', {
                    name: selectedDocumentType?.name ?? t('This document type'),
                  })}
                </p>
              )}
            </>
          )}

          {step === 2 && mode === 'own-document' && (
            <>
              <Field label={t('Document title')} error={attempted && ownName.trim().length === 0 ? t('Enter a document title') : null}>
                <Input type="text" value={ownName} onChange={(e) => setOwnName(e.target.value)} />
              </Field>

              <fieldset className="mb-4">
                <legend className="mb-1 font-medium text-ink">{t('Content')}</legend>
                <label className={radioLabel}>
                  <input
                    type="radio"
                    name="ownContentFormat"
                    checked={ownContentFormat === 'docx'}
                    onChange={() => setOwnContentFormat('docx')}
                  />
                  {t('Upload a Word document')}
                </label>
                <label className={radioLabel}>
                  <input
                    type="radio"
                    name="ownContentFormat"
                    checked={ownContentFormat === 'richtext'}
                    onChange={() => setOwnContentFormat('richtext')}
                  />
                  {t('Write rich text')}
                </label>
              </fieldset>

              {ownContentFormat === 'docx' ? (
                <Field
                  label={t('File')}
                  hint={ownFile ? t('Selected: {name}', { name: ownFile.name }) : t('Word documents (.docx) only.')}
                  error={attempted && !ownFile ? t('Choose a .docx file to upload') : null}
                >
                  <Input type="file" accept=".docx" onChange={(e) => setOwnFile(e.target.files?.[0] ?? null)} />
                </Field>
              ) : (
                <div className="mb-4" style={{ minHeight: '30vh' }}>
                  <RichTextEditor
                    title={ownName || t('New document')}
                    initialContent={ownContent}
                    editable
                    onChange={setOwnContent}
                  />
                </div>
              )}

              <StageBuilder
                stageRows={ownStageRows}
                visibleUsers={visibleUsers}
                visibleGroups={visibleGroups}
                onUpdateRow={(index, patch) => updateRow(ownStageRows, setOwnStageRows, index, patch)}
                onAddRow={() => setOwnStageRows([...ownStageRows, emptyStageRow()])}
                onRemoveRow={(index) =>
                  setOwnStageRows(ownStageRows.length > 1 ? ownStageRows.filter((_, i) => i !== index) : ownStageRows)
                }
              />
              {attempted && !stagesValid(ownStageRows) && (
                <p role="alert" className="mt-2 text-sm text-status-overdue">{stagesMessage}</p>
              )}
            </>
          )}

          {step === 3 && (
            <dl className="space-y-4">
              {mode === 'existing' ? (
                <>
                  <div>
                    <dt className="text-sm text-muted">{t('Document type')}</dt>
                    <dd className="break-words font-medium text-ink">{selectedDocumentType?.name}</dd>
                  </div>
                  {hasForm && (
                    <div>
                      <dt className="mb-2 text-sm text-muted">{t('Your answers')}</dt>
                      <dd className="rounded-control border border-rule p-4">
                        <FormAnswers fields={formFields} values={form.values} />
                      </dd>
                    </div>
                  )}
                  {isAdhoc ? (
                    renderStageReview(stageRows)
                  ) : (
                    <div>
                      <dt className="text-sm text-muted">{t('Approval stages')}</dt>
                      <dd>{t('Set by the workflow of this document type.')}</dd>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <dt className="text-sm text-muted">{t('Document title')}</dt>
                    <dd className="font-medium text-ink">{ownName}</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">{t('Content')}</dt>
                    <dd>
                      {ownContentFormat === 'docx' ? t('Word document: {name}', { name: ownFile?.name ?? '' }) : t('Rich text written in the editor')}
                    </dd>
                  </div>
                  {renderStageReview(ownStageRows)}
                </>
              )}
            </dl>
          )}
        </Panel>

        <div className="sticky bottom-0 -mx-4 mt-4 flex max-w-2xl gap-2 border-t border-rule bg-surface px-4 py-3 pb-safe sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0">
          {step > 1 && (
            <Button type="button" variant="secondary" disabled={isSubmitting} onClick={() => goTo((step - 1) as 1 | 2)}>
              {t('Back')}
            </Button>
          )}
          {step < 3 ? (
            <Button type="button" onClick={handleContinue} aria-disabled={!canAdvance || undefined}>
              {t('Continue')}
            </Button>
          ) : (
            <Button type="button" loading={isSubmitting} disabled={!canSubmit} onClick={handleSubmit}>
              {t('Submit for review')}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
