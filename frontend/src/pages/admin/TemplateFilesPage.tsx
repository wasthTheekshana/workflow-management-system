import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ContentFormat, createTemplateFile, listTemplateFiles } from '../../api/templateFiles';
import { ApiError } from '../../api/client';
import { Button, Column, DataTable, EmptyState, Field, InlineError, Input, PageHeader, Sheet, Spinner } from '../../components/ui';
import { t } from '../../i18n';

type TemplateFileRow = NonNullable<Awaited<ReturnType<typeof listTemplateFiles>>>[number];

export function TemplateFilesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: templateFiles, isLoading, error: loadError } = useQuery({ queryKey: ['templateFiles'], queryFn: listTemplateFiles });
  const [name, setName] = useState('');
  const [contentFormat, setContentFormat] = useState<ContentFormat>('richtext');
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const createMutation = useMutation({
    mutationFn: () => createTemplateFile(name, contentFormat),
    onSuccess: () => {
      setName('');
      setContentFormat('richtext');
      setSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['templateFiles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to create template file')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate();
  }

  function openCreate() {
    setError(null);
    setSheetOpen(true);
  }

  const columns: Column<TemplateFileRow>[] = [
    { key: 'name', header: t('Name'), primary: true, cell: (t) => (
        <Link to={`/admin/template-files/${t.id}`} onClick={(e) => e.stopPropagation()} className="break-words text-accent hover:underline">
          {t.name}
        </Link>
      ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      {t('Create template file')}
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title={t('Template Files')} description={t('Document templates that document types are based on.')} actions={addButton} />

      {isLoading && <Spinner />}
      {loadError && <InlineError>{t('Template files could not be loaded. Refresh to try again.')}</InlineError>}
      {templateFiles && (
        <DataTable
          rows={templateFiles}
          rowKey={(t) => t.id}
          columns={columns}
          onRowClick={(t) => navigate(`/admin/template-files/${t.id}`)}
          empty={<EmptyState title={t('No template files yet')} hint={t('Create a template file to get started.')} action={addButton} />}
        />
      )}

      <Sheet
        open={sheetOpen}
        title={t('Create template file')}
        onClose={() => { setSheetOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setSheetOpen(false); setError(null); }}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="create-template-file-form" loading={createMutation.isPending}>
              {t('Create')}
            </Button>
          </>
        }
      >
        <form id="create-template-file-form" onSubmit={handleSubmit}>
          <Field label={t('Template file name')}>
            <Input type="text" required placeholder={t('Template file name')} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-1 font-medium text-ink">{t('Format')}</legend>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" name="contentFormat" checked={contentFormat === 'docx'} onChange={() => setContentFormat('docx')} />
              {t('Word document (.docx)')}
            </label>
            <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
              <input type="radio" name="contentFormat" checked={contentFormat === 'richtext'} onChange={() => setContentFormat('richtext')} />
              {t('Rich text')}
            </label>
          </fieldset>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>
    </div>
  );
}
