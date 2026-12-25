import { ChangeEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addTemplateFileContentVersion, getTemplateFile, uploadTemplateFileVersion } from '../../api/templateFiles';
import { getTemplateEditConfig } from '../../api/documentEditing';
import { DocumentPanel } from '../../components/DocumentPanel';
import { ApiError } from '../../api/client';
import { Button, buttonClass, EmptyState, InlineError, LinkButton, PageHeader, Panel, Spinner } from '../../components/ui';
import { locale, t } from '../../i18n';

export function TemplateFileDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const { data: templateFile, isLoading } = useQuery({
    queryKey: ['templateFile', id],
    queryFn: () => getTemplateFile(id!),
    enabled: Boolean(id),
  });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['templateFile', id] });
  }

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadTemplateFileVersion(id!, file),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Upload failed')),
  });

  const saveContentMutation = useMutation({
    mutationFn: (content: unknown) => addTemplateFileContentVersion(id!, content),
    onSuccess: () => {
      setError(null);
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to save')),
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    uploadMutation.mutate(file);
    event.target.value = '';
  }

  if (isLoading) return <Spinner />;
  if (!templateFile) return <InlineError>{t('Template file could not be loaded. Refresh to try again.')}</InlineError>;

  const isRichText = templateFile.content_format === 'richtext';
  const latestVersion = templateFile.versions[0];

  return (
    <div className="min-w-0">
      <PageHeader
        title={templateFile.name}
        actions={
          <LinkButton to="/admin/template-files" variant="ghost">
            {t('Back to list')}
          </LinkButton>
        }
      />
      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="min-w-0 flex-shrink-0 space-y-5 lg:w-[28rem]">
          {error && <InlineError>{error}</InlineError>}

          {!isRichText && (
            <div className="flex flex-wrap gap-2">
              <label
                className={`${buttonClass('secondary', 'cursor-pointer focus-within:ring-2 focus-within:ring-accent')} ${
                  uploadMutation.isPending ? 'pointer-events-none opacity-50' : ''
                }`}
              >
                {t('Upload new version')}
                <input
                  type="file"
                  onChange={handleFileChange}
                  className="sr-only"
                  disabled={uploadMutation.isPending}
                />
              </label>
              <Button type="button" variant="secondary" onClick={invalidate}>
                {t('Refresh status')}
              </Button>
            </div>
          )}

          <Panel title={t('Versions')} padded={false}>
            {templateFile.versions.length === 0 ? (
              <EmptyState title={t('No versions uploaded yet')} />
            ) : (
              <ul className="divide-y divide-rule">
                {templateFile.versions.map((version) => (
                  <li key={version.id} className="break-words px-4 py-3">
                    {t('v{number} — uploaded {date}', { number: version.version_number, date: new Date(version.created_at).toLocaleString(locale()) })}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-h-[70vh] flex-1">
          <DocumentPanel
            format={templateFile.content_format}
            title={templateFile.name}
            richText={
              isRichText
                ? {
                    content: latestVersion?.content ?? '',
                    editable: true,
                    saving: saveContentMutation.isPending,
                    onSave: (content) => saveContentMutation.mutate(content),
                  }
                : undefined
            }
            docxQueryKey={['templateEditConfig', id]}
            fetchDocxConfig={() => getTemplateEditConfig(id!)}
            docxEnabled={templateFile.versions.length > 0}
            onError={setError}
          />
        </div>
      </div>
    </div>
  );
}
