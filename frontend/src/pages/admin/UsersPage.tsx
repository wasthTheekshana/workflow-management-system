import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminUser, createUser, listUsers, setUserActive } from '../../api/users';
import { ApiError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, Column, ConfirmSheet, DataTable, EmptyState, Field, InlineError, Input, PageHeader, Sheet, Spinner } from '../../components/ui';

export function UsersPage() {
  const queryClient = useQueryClient();
  const { decoded } = useAuth();
  const { data: users, isLoading, error: loadError } = useQuery({ queryKey: ['adminUsers'], queryFn: listUsers });
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [listMessage, setListMessage] = useState<{ kind: 'error' | 'warning'; text: string } | null>(null);
  const [userToDeactivate, setUserToDeactivate] = useState<AdminUser | null>(null);

  const createMutation = useMutation({
    mutationFn: () => createUser({ email, password, fullName: fullName || undefined, isAdmin }),
    onSuccess: () => {
      setEmail('');
      setFullName('');
      setPassword('');
      setIsAdmin(false);
      setSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to create user'),
  });

  const activeMutation = useMutation({
    mutationFn: ({ user, isActive }: { user: AdminUser; isActive: boolean }) => setUserActive(user.id, isActive),
    onSuccess: ({ blockedInstanceCount }, { user }) => {
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      queryClient.invalidateQueries({ queryKey: ['users'] });
      if (blockedInstanceCount > 0) {
        setListMessage({
          kind: 'warning',
          text: `${blockedInstanceCount} running document(s) were waiting on ${user.full_name || user.email}. Reassign them from All Instances.`,
        });
      }
    },
    onError: (err) =>
      setListMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Failed to update user' }),
  });

  function handleSetActive(user: AdminUser, isActive: boolean) {
    setUserToDeactivate(null);
    setListMessage(null);
    activeMutation.mutate({ user, isActive });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    createMutation.mutate();
  }

  function openCreate() {
    setError(null);
    setSheetOpen(true);
  }

  const columns: Column<AdminUser>[] = [
    { key: 'name', header: 'Name', primary: true, cell: (u) => <span className={`break-words ${u.is_active ? '' : 'text-muted'}`}>{u.full_name || u.email}</span> },
    { key: 'email', header: 'Email', cell: (u) => <span className="break-words text-muted">{u.email}</span> },
    { key: 'role', header: 'Role', cell: (u) => (u.is_admin ? <Badge tone="progress">Admin</Badge> : <span className="text-muted">User</span>) },
    {
      key: 'status',
      header: 'Status',
      cell: (u) => (u.is_active ? <Badge tone="approved">Active</Badge> : <Badge tone="neutral">Deactivated</Badge>),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (u) =>
        u.id === decoded?.userId ? (
          <span className="text-muted">You</span>
        ) : (
          <Button
            type="button"
            variant={u.is_active ? 'danger-ghost' : 'secondary'}
            disabled={activeMutation.isPending}
            onClick={() => (u.is_active ? setUserToDeactivate(u) : handleSetActive(u, true))}
          >
            {u.is_active ? 'Deactivate' : 'Reactivate'}
          </Button>
        ),
    },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      Add user
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title="Users" description="People who can sign in and be assigned work." actions={addButton} />

      {listMessage && (
        <div className="mb-4">
          {listMessage.kind === 'error' ? (
            <InlineError>{listMessage.text}</InlineError>
          ) : (
            <p role="status" className="rounded-control bg-status-due-bg px-3 py-2 text-status-due">
              {listMessage.text}
            </p>
          )}
        </div>
      )}

      {isLoading && <Spinner />}
      {loadError && <InlineError>Users could not be loaded. Refresh to try again.</InlineError>}
      {users && (
        <DataTable
          rows={users}
          rowKey={(u) => String(u.id)}
          columns={columns}
          empty={<EmptyState title="No users yet" hint="Add the first user to get started." action={addButton} />}
        />
      )}

      <ConfirmSheet
        open={userToDeactivate !== null}
        title="Deactivate user"
        message={`Deactivate ${userToDeactivate?.full_name || userToDeactivate?.email}? They will be signed out and unable to log in.`}
        confirmLabel="Deactivate"
        destructive
        onCancel={() => setUserToDeactivate(null)}
        onConfirm={() => userToDeactivate && handleSetActive(userToDeactivate, false)}
      />

      <Sheet
        open={sheetOpen}
        title="Add user"
        onClose={() => { setSheetOpen(false); setError(null); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => { setSheetOpen(false); setError(null); }}>
              Cancel
            </Button>
            <Button type="submit" form="create-user-form" loading={createMutation.isPending}>
              Create user
            </Button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleSubmit}>
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Full name">
            <Input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field label="Password">
            <Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <label className="mb-4 flex min-h-11 items-center gap-2 sm:min-h-0">
            <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
            Admin
          </label>
          {error && <InlineError>{error}</InlineError>}
        </form>
      </Sheet>
    </div>
  );
}
