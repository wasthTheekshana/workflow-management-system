import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DocumentType, getDocumentType, updateDocumentType } from '../../api/documentTypes';
import { ApiError } from '../../api/client';
import { FormFields } from '../../components/form/FormFields';
import { FormFieldsEditor, fromQuestionDraft, QuestionDraft, toQuestionDraft } from '../../components/form/FormFieldsEditor';
import { FormDraft } from '../../utils/form';
import { Button, InlineError, LinkButton, PageHeader, Panel, Spinner } from '../../components/ui';
import { t } from '../../i18n';

function FormEditor({ documentType }: { documentType: DocumentType }) {
  const queryClient = useQueryClient();
  const [questions, setQuestions] = useState<QuestionDraft[]>(documentType.form_fields.map(toQuestionDraft));
  const [state, setState] = useState<'saved' | 'changed' | null>(null);
  const [preview, setPreview] = useState<FormDraft>({});

  const saveMutation = useMutation({
    mutationFn: () => updateDocumentType(documentType.id, { formFields: questions.map(fromQuestionDraft) }),
    onSuccess: (saved) => {
      setQuestions(saved.form_fields.map(toQuestionDraft));
      setState('saved');
      queryClient.setQueryData(['documentType', documentType.id], saved);
      queryClient.invalidateQueries({ queryKey: ['documentTypes'] });
      queryClient.invalidateQueries({ queryKey: ['startableDocumentTypes'] });
    },
  });
  const { error } = saveMutation;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    saveMutation.mutate();
  }

  return (
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:items-start">
      <Panel title={t('Questions')} className="min-w-0">
        <form onSubmit={handleSubmit}>
          <p className="mb-4 text-muted">
            {documentType.template_file_id
              ? t('People answer these before they send the document. Leave it empty if the document is enough.')
              : t('People answer these to send a request. It needs at least one question.')}{' '}
            {t('Requests already sent keep the questions they were sent with.')}
          </p>
          <fieldset disabled={saveMutation.isPending} className="min-w-0">
            <FormFieldsEditor
              questions={questions}
              onChange={(changed) => {
                setQuestions(changed);
                setState('changed');
              }}
            />
          </fieldset>
          {error && (
            <div className="mt-4">
              <InlineError>{error instanceof ApiError ? error.message : t('The form could not be saved. Try again.')}</InlineError>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-rule pt-4">
            <Button type="submit" loading={saveMutation.isPending}>
              {t('Save form')}
            </Button>
            <p role="status" className={state === 'saved' ? 'text-status-approved' : 'text-muted'}>
              {state === 'saved' ? t('Form saved') : state === 'changed' ? t('Not saved yet') : ''}
            </p>
          </div>
        </form>
      </Panel>

      <Panel title={t('Preview')} className="min-w-0">
        {questions.length === 0 ? (
          <p className="text-muted">{t('The form appears here as you add questions.')}</p>
        ) : (
          <FormFields
            fields={questions.map((question) => {
              const field = fromQuestionDraft(question);
              return { ...field, label: field.label.trim() || t('New question') };
            })}
            draft={preview}
            onChange={(id, typed) => setPreview((current) => ({ ...current, [id]: typed }))}
            attempts={0}
          />
        )}
      </Panel>
    </div>
  );
}

export function DocumentTypeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: documentType, isLoading } = useQuery({
    queryKey: ['documentType', id],
    queryFn: () => getDocumentType(id!),
    enabled: Boolean(id),
  });

  if (isLoading) return <Spinner />;
  if (!documentType) return <InlineError>{t('The document type could not be loaded. Refresh to try again.')}</InlineError>;

  return (
    <div className="min-w-0">
      <PageHeader
        title={documentType.name}
        description={t('The form people fill in for this document type.')}
        actions={
          <LinkButton to="/admin/document-types" variant="ghost">
            {t('Back to list')}
          </LinkButton>
        }
      />
      <FormEditor key={documentType.id} documentType={documentType} />
    </div>
  );
}
