import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createWorkflowTemplate, listWorkflowTemplates } from '../../api/workflowTemplates';
import { ApiError } from '../../api/client';
import { Button, Column, DataTable, EmptyState, Field, InlineError, Input, PageHeader, Sheet, Spinner } from '../../components/ui';
import { t } from '../../i18n';

type WorkflowTemplateRow = NonNullable<Awaited<ReturnType<typeof listWorkflowTemplates>>>[number];

export function WorkflowTemplatesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: workflowTemplates, isLoading, error: loadError } = useQuery({
    queryKey: ['workflowTemplates'],
    queryFn: listWorkflowTemplates,
  });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const createMutation = useMutation({
    mutationFn: createWorkflowTemplate,
    onSuccess: () => {
      setName('');
      setSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['workflowTemplates'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to create workflow template')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate(name);
  }

  function openCreate() {
    setError(null);
    setSheetOpen(true);
  }

  const columns: Column<WorkflowTemplateRow>[] = [
    { key: 'name', header: t('Name'), primary: true, cell: (w) => (
        <Link to={`/admin/workflow-templates/${w.id}`} onClick={(e) => e.stopPropagation()} className="break-words text-accent hover:underline">
          {w.name}
        </Link>
      ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      {t('Create workflow template')}
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title={t('Workflow Templates')} description={t('Approval flows that document types can use.')} actions={addButton} />

      {isLoading && <Spinner />}
      {loadError && <InlineError>{t('Workflow templates could not be loaded. Refresh to try again.')}</InlineError>}
      {workflowTemplates && (
        <DataTable
          rows={workflowTemplates}
          rowKey={(w) => w.id}
          columns={columns}
          onRowClick={(w) => navigate(`/admin/workflow-templates/${w.id}`)}
          empty={<EmptyState title={t('No workflow templates yet')} hint={t('Create a workflow template to get started.')} action={addButton} />}
        />
      )}

      <Sheet
        open={sheetOpen}
        title={t('Create workflow template')}
        onClose={() => { setSheetOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setSheetOpen(false); setError(null); }}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="create-workflow-template-form" loading={createMutation.isPending}>
              {t('Create')}
            </Button>
          </>
        }
      >
        <form id="create-workflow-template-form" onSubmit={handleSubmit}>
          <Field label={t('Workflow template name')}>
            <Input
              type="text"
              required
              placeholder={t('Workflow template name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>
    </div>
  );
}
