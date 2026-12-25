import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createLeaveFor, endLeave, listAllLeave } from '../../api/leave';
import { listUsers } from '../../api/users';
import { LeaveForm, LeaveList, personName } from '../../components/LeaveCover';
import { EmptyState, InlineError, PageHeader, Panel, Spinner } from '../../components/ui';
import { t } from '../../i18n';

export function LeavePage() {
  const queryClient = useQueryClient();
  const { data: covers, isLoading, error } = useQuery({ queryKey: ['adminLeave'], queryFn: listAllLeave });
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: listUsers });
  const activeUsers = users?.filter((user) => user.is_active) ?? [];

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['adminLeave'] }),
      queryClient.invalidateQueries({ queryKey: ['myLeave'] }),
    ]);
  }

  return (
    <div className="min-w-0 max-w-2xl">
      <PageHeader
        title={t('Leave')}
        description={t('While someone is away, their cover sees their work and can act on it for them. The history shows who really acted.')}
      />

      <div className="space-y-5">
        <Panel title={t('Add leave')}>
          <LeaveForm
            people={activeUsers}
            colleagues={activeUsers}
            onCreate={async (input, userId) => {
              const created = await createLeaveFor(userId, input);
              await refresh();
              return created;
            }}
          />
        </Panel>

        {isLoading && <Spinner />}
        {error && <InlineError>{t('Failed to load leave.')}</InlineError>}
        {covers && (
          <Panel title={t('Current and planned leave')} padded={false}>
            {covers.length === 0 ? (
              <EmptyState title={t('Nobody has leave planned')} />
            ) : (
              <LeaveList
                covers={covers}
                describe={(cover) => t('{person}, covered by {name}', { person: personName(cover.user), name: personName(cover.delegate) })}
                onEnd={async (id) => {
                  await endLeave(id);
                  await refresh();
                }}
              />
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
