import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminRole, createRole, deleteRole, listRoles, renameRole } from '../../api/roles';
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

export function RolesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: roles, isLoading, error: loadError } = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleting, setDeleting] = useState<AdminRole | null>(null);

  const createMutation = useMutation({
    mutationFn: createRole,
    onSuccess: () => {
      setName('');
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to create role')),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name: newName }: { id: string; name: string }) => renameRole(id, newName),
    onSuccess: () => {
      setEditingId(null);
      setEditingName('');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to rename role')),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to delete role')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate(name);
  }

  function startEditing(role: AdminRole) {
    setError(null);
    setEditingId(role.id);
    setEditingName(role.name);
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

  function handleDelete(role: AdminRole) {
    setError(null);
    deleteMutation.mutate(role.id);
  }

  function openCreate() {
    setError(null);
    setCreateOpen(true);
  }

  const columns: Column<AdminRole>[] = [
    { key: 'name', header: t('Role'), primary: true, cell: (r) => (
        <Link to={`/admin/roles/${r.id}`} onClick={(e) => e.stopPropagation()} className="break-words text-accent hover:underline">
          {r.name}
        </Link>
      ),
    },
    { key: 'members', header: t('Members'), cell: (r) => <span className="text-muted">{t('{count} members', { count: r.memberCount })}</span> },
    {
      key: 'actions',
      header: t('Actions'),
      align: 'right',
      cell: (r) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              startEditing(r);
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
              setDeleting(r);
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
      {t('Create role')}
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title={t('Roles')} description={t('Jobs such as Finance Manager. A workflow step can be assigned to everyone with a role.')} actions={addButton} />

      {error && !createOpen && editingId === null && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}
      {isLoading && <Spinner />}
      {loadError && <InlineError>{t('Roles could not be loaded. Refresh to try again.')}</InlineError>}
      {roles && (
        <DataTable
          rows={roles}
          rowKey={(r) => r.id}
          columns={columns}
          onRowClick={(r) => navigate(`/admin/roles/${r.id}`)}
          empty={<EmptyState title={t('No roles yet')} hint={t('Create a role, then add the people who have it.')} action={addButton} />}
        />
      )}

      <Sheet
        open={createOpen}
        title={t('Create role')}
        onClose={() => { setCreateOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setCreateOpen(false); setError(null); }}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="create-role-form" loading={createMutation.isPending}>
              {t('Create')}
            </Button>
          </>
        }
      >
        <form id="create-role-form" onSubmit={handleSubmit}>
          <Field label={t('Role name')}>
            <Input type="text" required placeholder={t('Role name')} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>

      <Sheet
        open={editingId !== null}
        title={t('Rename role')}
        onClose={cancelEditing}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={cancelEditing}>
              {t('Cancel')}
            </Button>
            <Button type="submit" form="rename-role-form" loading={renameMutation.isPending}>
              {t('Save')}
            </Button>
          </>
        }
      >
        <form id="rename-role-form" onSubmit={handleRenameSubmit}>
          <Field label={t('Role name')}>
            <Input type="text" required autoFocus value={editingName} onChange={(e) => setEditingName(e.target.value)} />
          </Field>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>

      <ConfirmSheet
        open={deleting !== null}
        title={t('Delete role')}
        message={deleting ? t('Delete role "{name}"? This cannot be undone.', { name: deleting.name }) : ''}
        confirmLabel={t('Delete role')}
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
