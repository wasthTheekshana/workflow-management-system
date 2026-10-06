import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminUser, createUser, listUsers } from '../../api/users';
import { ApiError } from '../../api/client';
import { Badge, Button, Column, DataTable, EmptyState, Field, InlineError, Input, PageHeader, Sheet, Spinner } from '../../components/ui';

export function UsersPage() {
  const queryClient = useQueryClient();
  const { data: users, isLoading, error: loadError } = useQuery({ queryKey: ['adminUsers'], queryFn: listUsers });
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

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
    { key: 'name', header: 'Name', primary: true, cell: (u) => <span className="break-words">{u.full_name || u.email}</span> },
    { key: 'email', header: 'Email', cell: (u) => <span className="break-words text-muted">{u.email}</span> },
    { key: 'role', header: 'Role', cell: (u) => (u.is_admin ? <Badge tone="progress">Admin</Badge> : <span className="text-muted">User</span>) },
  ];

  const addButton = (
    <Button type="button" onClick={openCreate}>
      Add user
    </Button>
  );

  return (
    <div className="min-w-0">
      <PageHeader title="Users" description="People who can sign in and be assigned work." actions={addButton} />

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
