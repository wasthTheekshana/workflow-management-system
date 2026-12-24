import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createLeaveFor, endLeave, listAllLeave } from '../../api/leave';
import { listUsers } from '../../api/users';
import { LeaveForm, LeaveList, personName } from '../../components/LeaveCover';

export function LeavePage() {
  const queryClient = useQueryClient();
  const { data: covers, isLoading, error } = useQuery({ queryKey: ['adminLeave'], queryFn: listAllLeave });
  const { data: users } = useQuery({ queryKey: ['adminUsers'], queryFn: listUsers });
  const activeUsers = users?.filter((user) => user.is_active) ?? [];

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['adminLeave'] }),
      queryClient.invalidateQueries({ queryKey: ['myLeave'] }),
    ]);
  }

  return (
    <div className="max-w-2xl">
      <h1 className="mb-1 text-xl font-bold">Leave</h1>
      <p className="mb-4 text-sm text-gray-600">
        While someone is away, their cover sees their work and can act on it for them. The history shows who really acted.
      </p>

      <div className="mb-6 rounded border border-gray-200 bg-white p-4">
        <LeaveForm
          people={activeUsers}
          colleagues={activeUsers}
          onCreate={async (input, userId) => {
            const created = await createLeaveFor(userId, input);
            await refresh();
            return created;
          }}
        />
      </div>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">Current and planned leave</h2>
      {isLoading && <p className="text-sm text-gray-500">Loading...</p>}
      {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">Failed to load leave.</p>}
      {covers?.length === 0 && <p className="text-sm text-gray-500">Nobody has leave planned.</p>}
      {covers && covers.length > 0 && (
        <LeaveList
          covers={covers}
          describe={(cover) => `${personName(cover.user)}, covered by ${personName(cover.delegate)}`}
          onEnd={async (id) => {
            await endLeave(id);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
