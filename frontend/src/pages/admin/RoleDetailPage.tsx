import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addRoleMember, getRole, removeRoleMember } from '../../api/roles';
import { listUsers } from '../../api/users';
import { ApiError } from '../../api/client';

export function RoleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: role, isLoading } = useQuery({
    queryKey: ['role', id],
    queryFn: () => getRole(id!),
    enabled: Boolean(id),
  });
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: listUsers });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['role', id] });
    queryClient.invalidateQueries({ queryKey: ['roles'] });
  }

  const addMutation = useMutation({
    mutationFn: () => addRoleMember(id!, selectedUserId),
    onSuccess: () => {
      setSelectedUserId('');
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to add member'),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => removeRoleMember(id!, userId),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to remove member'),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    addMutation.mutate();
  }

  if (isLoading) return <p className="text-sm text-gray-500">Loading...</p>;
  if (!role) return <p className="text-sm text-red-700">Role not found.</p>;

  const memberIds = new Set(role.members.map((m) => m.id));
  const availableUsers = users?.filter((u) => u.is_active && !memberIds.has(u.id)) ?? [];

  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-xl font-bold">{role.name}</h1>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">Members</h2>
      <ul className="mb-6 divide-y divide-gray-200 rounded border border-gray-200 bg-white">
        {role.members.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
            <span className="font-medium text-gray-900">
              {member.full_name ? `${member.full_name} (${member.email})` : member.email}
              {!member.is_active && <span className="ml-2 text-xs font-normal text-gray-500">Deactivated</span>}
            </span>
            <button
              onClick={() => removeMutation.mutate(member.id)}
              disabled={removeMutation.isPending}
              className="text-sm text-red-700 hover:underline"
            >
              Remove
            </button>
          </li>
        ))}
        {role.members.length === 0 && <li className="px-4 py-3 text-sm text-gray-500">No members yet.</li>}
      </ul>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">Add member</h2>
      <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
        <select
          required
          aria-label="User to add"
          value={selectedUserId}
          onChange={(e) => setSelectedUserId(e.target.value)}
          className="min-w-[200px] flex-1 rounded border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="">Select a user</option>
          {availableUsers.map((user) => (
            <option key={user.id} value={user.id}>
              {user.full_name ? `${user.full_name} (${user.email})` : user.email}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={addMutation.isPending}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Add
        </button>
      </form>
      {error && <p className="mt-4 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
