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
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to create document type'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, name: newName }: { id: string; name: string }) => updateDocumentType(id, { name: newName }),
    onSuccess: () => {
      setEditingId(null);
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to update document type'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocumentType,
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to delete document type'),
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
      header: 'Name',
      primary: true,
      cell: (dt) =>
        editingId === dt.id ? (
          <Input
            type="text"
            aria-label="Document type name"
            value={editingName}
            onChange={(e) => setEditingName(e.target.value)}
          />
        ) : (
          <span className="break-words">{dt.name}</span>
        ),
    },
    {
      key: 'content',
      header: 'Content',
      cell: (dt) => {
        if (dt.form_fields.length === 0) {
          return dt.template_file_id ? 'Document' : <Badge tone="due">No questions yet</Badge>;
        }
        return `${dt.template_file_id ? 'Document and form' : 'Form'} with ${countQuestions(dt.form_fields)}`;
      },
    },
    {
      key: 'mode',
      header: 'Workflow',
      cell: (dt) => <Badge tone="neutral">{dt.workflow_mode === 'adhoc' ? 'Ad-hoc' : 'Predefined'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (dt) => (
        <div className="flex flex-wrap justify-end gap-2">
          {editingId === dt.id ? (
            <Button type="button" variant="secondary" onClick={() => saveEdit(dt.id)}>
              Save
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => startEditing(dt.id, dt.name)}>
              Edit
            </Button>
          )}
          <LinkButton to={`/admin/document-types/${dt.id}`} variant="secondary" aria-label={`Form of ${dt.name}`}>
            Form
          </LinkButton>
          <Button type="button" variant="danger-ghost" onClick={() => deleteMutation.mutate(dt.id)}>
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      Add document type
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title="Document Types" description="The kinds of documents people can submit, and how each one is approved." actions={addButton} />

      {error && !sheetOpen && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      {isLoading && <Spinner />}
      {loadError && <InlineError>Document types could not be loaded. Refresh to try again.</InlineError>}
      {documentTypes && (
        <DataTable
          rows={documentTypes}
          rowKey={(dt) => dt.id}
          columns={columns}
          empty={<EmptyState title="No document types yet" hint="Add a document type to let people start requests." action={addButton} />}
        />
      )}

      <Sheet
        open={sheetOpen}
        title="Add document type"
        onClose={() => { setSheetOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setSheetOpen(false); setError(null); }}>
              Cancel
            </Button>
            <Button type="submit" form="create-document-type-form" loading={createMutation.isPending}>
              Create
            </Button>
          </>
        }
      >
        <form id="create-document-type-form" onSubmit={handleCreate}>
          <Field label="Name">
            <Input type="text" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label="Template file"
            hint={
              templateFileId === FORM_ONLY
                ? 'You add the questions next.'
                : 'People can also fill in a form with the document. Add its questions after creating the type.'
            }
          >
            <Select required value={templateFileId} onChange={(e) => setTemplateFileId(e.target.value)}>
              <option value="">Select a template file</option>
              <option value={FORM_ONLY}>No document, only a form</option>
              {templateFiles?.map((tf) => (
                <option key={tf.id} value={tf.id}>
                  {tf.name}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-1 font-medium text-ink">Workflow</legend>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" checked={workflowMode === 'predefined'} onChange={() => setWorkflowMode('predefined')} />
              Predefined workflow
            </label>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" checked={workflowMode === 'adhoc'} onChange={() => setWorkflowMode('adhoc')} />
              Users define the workflow when they start it
            </label>
          </fieldset>
          {workflowMode === 'predefined' && (
            <Field label="Workflow template">
              <Select required value={workflowTemplateId} onChange={(e) => setWorkflowTemplateId(e.target.value)}>
                <option value="">Select a workflow template</option>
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
