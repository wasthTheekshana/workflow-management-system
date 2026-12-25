import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDocumentType,
  deleteDocumentType,
  listDocumentTypes,
  updateDocumentType,
  WorkflowMode,
} from '../../api/documentTypes';
import { listTemplateFiles } from '../../api/templateFiles';
import { listWorkflowTemplates } from '../../api/workflowTemplates';
import { ApiError } from '../../api/client';
import { countQuestions } from '../../utils/form';
import {
  Badge,
  Button,
  Column,
  DataTable,
  EmptyState,
  Field,
  InlineError,
  Input,
  LinkButton,
  PageHeader,
  Select,
  Sheet,
  Spinner,
} from '../../components/ui';
import { t } from '../../i18n';

type DocumentTypeRow = NonNullable<Awaited<ReturnType<typeof listDocumentTypes>>>[number];

// Chosen instead of a template file for types that are only a form.
const FORM_ONLY = 'form-only';

export function DocumentTypesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: documentTypes, isLoading, error: loadError } = useQuery({ queryKey: ['documentTypes'], queryFn: listDocumentTypes });
  const { data: templateFiles } = useQuery({ queryKey: ['templateFiles'], queryFn: listTemplateFiles });
  const { data: workflowTemplates } = useQuery({ queryKey: ['workflowTemplates'], queryFn: listWorkflowTemplates });

  const [name, setName] = useState('');
  const [templateFileId, setTemplateFileId] = useState('');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('predefined');
  const [workflowTemplateId, setWorkflowTemplateId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['documentTypes'] });
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createDocumentType({
        name,
        ...(templateFileId === FORM_ONLY ? { formFields: [] } : { templateFileId }),
        workflowMode,
        workflowTemplateId: workflowMode === 'predefined' ? workflowTemplateId : undefined,
      }),
    onSuccess: (created) => {
      setName('');
      setTemplateFileId('');
      setWorkflowMode('predefined');
      setWorkflowTemplateId('');
      setSheetOpen(false);
      invalidate();
      // A form needs its questions before anyone can use it.
      if (!created.template_file_id) navigate(`/admin/document-types/${created.id}`);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to create document type')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, name: newName }: { id: string; name: string }) => updateDocumentType(id, { name: newName }),
    onSuccess: () => {
      setEditingId(null);
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to update document type')),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocumentType,
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to delete document type')),
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate();
  }

  function startEditing(id: string, currentName: string) {
    setEditingId(id);
    setEditingName(currentName);
  }

  function saveEdit(id: string) {
    updateMutation.mutate({ id, name: editingName });
  }

  function openCreate() {
    setError(null);
    setSheetOpen(true);
  }

  const columns: Column<DocumentTypeRow>[] = [
    {
      key: 'name',
      header: t('Name'),
      primary: true,
      cell: (dt) =>
        editingId === dt.id ? (
          <Input
            type="text"
            aria-label={t('Document type name')}
            value={editingName}
            onChange={(e) => setEditingName(e.target.value)}
          />
        ) : (
          <span className="break-words">{dt.name}</span>
        ),
    },
    {
      key: 'content',
      header: t('Content'),
      cell: (dt) => {
        if (dt.form_fields.length === 0) {
          return dt.template_file_id ? t('Document') : <Badge tone="due">{t('No questions yet')}</Badge>;
        }
        return `${dt.template_file_id ? t('Document and form') : t('Form')} (${countQuestions(dt.form_fields)})`;
      },
    },
    {
      key: 'mode',
      header: t('Workflow'),
      cell: (dt) => <Badge tone="neutral">{dt.workflow_mode === 'adhoc' ? t('Ad-hoc') : t('Predefined')}</Badge>,
    },
    {
      key: 'actions',
      header: t('Actions'),
      align: 'right',
      cell: (dt) => (
        <div className="flex flex-wrap justify-end gap-2">
          {editingId === dt.id ? (
            <Button type="button" variant="secondary" onClick={() => saveEdit(dt.id)}>
              {t('Save')}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => startEditing(dt.id, dt.name)}>
              {t('Edit')}
            </Button>
          )}
          <LinkButton to={`/admin/document-types/${dt.id}`} variant="secondary" aria-label={t('Form of {name}', { name: dt.name })}>
            {t('Form')}
          </LinkButton>
          <Button type="button" variant="danger-ghost" onClick={() => deleteMutation.mutate(dt.id)}>
            {t('Delete')}
          </Button>
        </div>
      ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      {t('Add document type')}
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title={t('Document Types')} description={t('The kinds of documents people can submit, and how each one is approved.')} actions={addButton} />

      {error && !sheetOpen && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      {isLoading && <Spinner />}
      {loadError && <InlineError>{t('Document types could not be loaded. Refresh to try again.')}</InlineError>}
      {documentTypes && (
        <DataTable
          rows={documentTypes}
          rowKey={(dt) => dt.id}
          columns={columns}
          empty={<EmptyState title={t('No document types yet')} hint={t('Add a document type to let people start requests.')} action={addButton} />}
        />
      )}

      <Sheet
        open={sheetOpen}
        title={t('Add document type')}
        onClose={() => { setSheetOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setSheetOpen(false); setError(null); }}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="create-document-type-form" loading={createMutation.isPending}>
              {t('Create')}
            </Button>
          </>
        }
      >
        <form id="create-document-type-form" onSubmit={handleCreate}>
          <Field label={t('Name')}>
            <Input type="text" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label={t('Template file')}
            hint={
              templateFileId === FORM_ONLY
                ? t('You add the questions next.')
                : t('People can also fill in a form with the document. Add its questions after creating the type.')
            }
          >
            <Select required value={templateFileId} onChange={(e) => setTemplateFileId(e.target.value)}>
              <option value="">{t('Select a template file')}</option>
              <option value={FORM_ONLY}>{t('No document, only a form')}</option>
              {templateFiles?.map((tf) => (
                <option key={tf.id} value={tf.id}>
                  {tf.name}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-1 font-medium text-ink">{t('Workflow')}</legend>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" checked={workflowMode === 'predefined'} onChange={() => setWorkflowMode('predefined')} />
              {t('Predefined workflow')}
            </label>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" checked={workflowMode === 'adhoc'} onChange={() => setWorkflowMode('adhoc')} />
              {t('Users define the workflow when they start it')}
            </label>
          </fieldset>
          {workflowMode === 'predefined' && (
            <Field label={t('Workflow template')}>
              <Select required value={workflowTemplateId} onChange={(e) => setWorkflowTemplateId(e.target.value)}>
                <option value="">{t('Select a workflow template')}</option>
                {workflowTemplates?.map((wt) => (
                  <option key={wt.id} value={wt.id}>
                    {wt.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>
    </div>
  );
}
