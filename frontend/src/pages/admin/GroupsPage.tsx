import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminGroup, createGroup, deleteGroup, listGroups, renameGroup } from '../../api/groups';
import { ApiError } from '../../api/client';
import {
  Button,
  Column,
  ConfirmSheet,
  DataTable,
  EmptyState,
  Field,
  InlineError,
  Input,
  PageHeader,
  Sheet,
  Spinner,
} from '../../components/ui';
import { t } from '../../i18n';

export function GroupsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: groups, isLoading, error: loadError } = useQuery({ queryKey: ['groups'], queryFn: listGroups });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleting, setDeleting] = useState<AdminGroup | null>(null);

  const createMutation = useMutation({
    mutationFn: createGroup,
    onSuccess: () => {
      setName('');
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to create group')),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name: newName }: { id: string; name: string }) => renameGroup(id, newName),
    onSuccess: () => {
      setEditingId(null);
      setEditingName('');
      queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to rename group')),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteGroup,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to delete group')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate(name);
  }

  function startEditing(group: AdminGroup) {
    setError(null);
    setEditingId(group.id);
    setEditingName(group.name);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditingName('');
  }

  function handleRenameSubmit(event: FormEvent) {
    event.preventDefault();
    if (!editingId) return;
    setError(null);
    renameMutation.mutate({ id: editingId, name: editingName });
  }

  function handleDelete(group: AdminGroup) {
    setError(null);
    deleteMutation.mutate(group.id);
  }

  function openCreate() {
    setError(null);
    setCreateOpen(true);
  }

  const columns: Column<AdminGroup>[] = [
    { key: 'name', header: t('Group'), primary: true, cell: (g) => (
        <Link to={`/admin/groups/${g.id}`} onClick={(e) => e.stopPropagation()} className="break-words text-accent hover:underline">
          {g.name}
        </Link>
      ),
    },
    { key: 'members', header: t('Members'), cell: (g) => <span className="text-muted">{t('{count} members', { count: g.memberCount })}</span> },
    {
      key: 'actions',
      header: t('Actions'),
      align: 'right',
      cell: (g) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              startEditing(g);
            }}
          >
            {t('Rename')}
          </Button>
          <Button
            type="button"
            variant="danger-ghost"
            disabled={deleteMutation.isPending}
            onClick={(e) => {
              e.stopPropagation();
              setDeleting(g);
            }}
          >
            {t('Delete')}
          </Button>
        </div>
      ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      {t('Create group')}
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title={t('Groups')} description={t('Sets of people that can be assigned to workflow steps.')} actions={addButton} />

      {error && !createOpen && editingId === null && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      {isLoading && <Spinner />}
      {loadError && <InlineError>{t('Groups could not be loaded. Refresh to try again.')}</InlineError>}
      {groups && (
        <DataTable
          rows={groups}
          rowKey={(g) => g.id}
          columns={columns}
          onRowClick={(g) => navigate(`/admin/groups/${g.id}`)}
          empty={<EmptyState title={t('No groups yet')} hint={t('Create a group to assign people together.')} action={addButton} />}
        />
      )}

      <Sheet
        open={createOpen}
        title={t('Create group')}
        onClose={() => { setCreateOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setCreateOpen(false); setError(null); }}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="create-group-form" loading={createMutation.isPending}>
              {t('Create')}
            </Button>
          </>
        }
      >
        <form id="create-group-form" onSubmit={handleSubmit}>
          <Field label={t('Group name')}>
            <Input type="text" required placeholder={t('Group name')} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>

      <Sheet
        open={editingId !== null}
        title={t('Rename group')}
        onClose={cancelEditing}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={cancelEditing}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="rename-group-form" loading={renameMutation.isPending}>
              {t('Save')}
            </Button>
          </>
        }
      >
        <form id="rename-group-form" onSubmit={handleRenameSubmit}>
          <Field label={t('Group name')}>
            <Input type="text" required autoFocus value={editingName} onChange={(e) => setEditingName(e.target.value)} />
          </Field>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>

      <ConfirmSheet
        open={deleting !== null}
        title={t('Delete group')}
        message={deleting ? t('Delete group "{name}"? This cannot be undone.', { name: deleting.name }) : ''}
        confirmLabel={t('Delete group')}
        destructive
        loading={deleteMutation.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) handleDelete(deleting);
          setDeleting(null);
        }}
      />
    </div>
  );
}
