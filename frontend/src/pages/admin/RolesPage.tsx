import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminRole, createRole, deleteRole, listRoles, renameRole } from '../../api/roles';
import { ApiError } from '../../api/client';

export function RolesPage() {
  const queryClient = useQueryClient();
  const { data: roles, isLoading } = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const createMutation = useMutation({
    mutationFn: createRole,
    onSuccess: () => {
      setName('');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to create role'),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name: newName }: { id: string; name: string }) => renameRole(id, newName),
    onSuccess: () => {
      setEditingId(null);
      setEditingName('');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to rename role'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to delete role'),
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

  function handleRenameSubmit(event: FormEvent, id: string) {
    event.preventDefault();
    setError(null);
    renameMutation.mutate({ id, name: editingName });
  }

  function handleDelete(role: AdminRole) {
    if (window.confirm(`Delete role "${role.name}"? This cannot be undone.`)) {
      setError(null);
      deleteMutation.mutate(role.id);
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-xl font-bold">Roles</h1>

      <form onSubmit={handleSubmit} className="mb-6 flex gap-2">
        <input
          type="text"
          required
          placeholder="Role name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 rounded border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Create
        </button>
      </form>
      {error && <p className="mb-4 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}

      {isLoading && <p className="text-sm text-gray-500">Loading...</p>}
      <ul className="divide-y divide-gray-200 rounded border border-gray-200 bg-white">
        {roles?.map((role) => (
          <li key={role.id} className="flex items-center justify-between px-4 py-3 text-sm">
            {editingId === role.id ? (
              <form onSubmit={(e) => handleRenameSubmit(e, role.id)} className="flex flex-1 items-center gap-2">
                <input
                  type="text"
                  required
                  autoFocus
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
                />
                <button
                  type="submit"
                  disabled={renameMutation.isPending}
                  className="text-sm text-blue-700 hover:underline"
                >
                  Save
                </button>
                <button type="button" onClick={cancelEditing} className="text-sm text-gray-500 hover:underline">
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <span>
                  <Link to={`/admin/roles/${role.id}`} className="text-blue-700 hover:underline">
                    {role.name}
                  </Link>
                  <span className="ml-2 text-gray-500">({role.memberCount} members)</span>
                </span>
                <span className="flex gap-3">
                  <button onClick={() => startEditing(role)} className="text-sm text-blue-700 hover:underline">
                    Rename
                  </button>
                  <button
                    onClick={() => handleDelete(role)}
                    disabled={deleteMutation.isPending}
                    className="text-sm text-red-700 hover:underline"
                  >
                    Delete
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
