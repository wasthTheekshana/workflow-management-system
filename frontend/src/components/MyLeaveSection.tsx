import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createMyLeave, endMyLeave, listMyLeave } from '../api/leave';
import { listVisibleUsers } from '../api/users';
import { useAuth } from '../context/AuthContext';
import { LeaveForm, LeaveList, personName } from './LeaveCover';

export function MyLeaveSection() {
  const queryClient = useQueryClient();
  const { decoded } = useAuth();
  const { data: leave, error } = useQuery({ queryKey: ['myLeave'], queryFn: listMyLeave });
  const { data: visibleUsers } = useQuery({ queryKey: ['visibleUsers'], queryFn: listVisibleUsers });
  const colleagues = visibleUsers?.filter((user) => user.id !== decoded?.userId);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['myLeave'] });

  return (
    <section className="space-y-4 rounded border border-gray-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-700">Leave</h2>
        <p className="mt-1 text-sm text-gray-600">
          While you are away, a colleague sees your work in their My Tasks and can act on it for you. You can still act yourself.
        </p>
      </div>
      {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">Failed to load your leave.</p>}

      {leave && leave.mine.length > 0 && (
        <LeaveList
          covers={leave.mine}
          describe={(cover) => `Covered by ${personName(cover.delegate)}`}
          onEnd={async (id) => {
            await endMyLeave(id);
            await refresh();
          }}
        />
      )}

      {colleagues?.length === 0 ? (
        <p className="text-sm text-gray-600">
          You share no group with a colleague yet. Ask an administrator to set your leave.
        </p>
      ) : (
        <LeaveForm
          colleagues={colleagues ?? []}
          onCreate={async (input) => {
            const created = await createMyLeave(input);
            await refresh();
            return created;
          }}
        />
      )}

      {leave && leave.covering.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-700">You are covering for</h3>
          <LeaveList covers={leave.covering} describe={(cover) => personName(cover.user)} />
        </div>
      )}
    </section>
  );
}
