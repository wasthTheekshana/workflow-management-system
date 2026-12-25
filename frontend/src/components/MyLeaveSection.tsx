import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createMyLeave, endMyLeave, listMyLeave } from '../api/leave';
import { listVisibleUsers } from '../api/users';
import { useAuth } from '../context/AuthContext';
import { LeaveForm, LeaveList, personName } from './LeaveCover';
import { InlineError, Panel } from './ui';
import { t } from '../i18n';

export function MyLeaveSection() {
  const queryClient = useQueryClient();
  const { decoded } = useAuth();
  const { data: leave, error } = useQuery({ queryKey: ['myLeave'], queryFn: listMyLeave });
  const { data: visibleUsers } = useQuery({ queryKey: ['visibleUsers'], queryFn: listVisibleUsers });
  const colleagues = visibleUsers?.filter((user) => user.id !== decoded?.userId);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['myLeave'] });

  return (
    <Panel title={t('Leave')} padded={false}>
      <div className="space-y-4 p-4">
        <p className="text-muted">
          {t('While you are away, a colleague sees your work in their My Tasks and can act on it for you. You can still act yourself.')}
        </p>
        {error && <InlineError>{t('Failed to load your leave.')}</InlineError>}
        {colleagues?.length === 0 ? (
          <p className="text-muted">{t('You share no group with a colleague yet. Ask an administrator to set your leave.')}</p>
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
      </div>

      {leave && leave.mine.length > 0 && (
        <div className="border-t border-rule">
          <h3 className="px-4 pt-4 font-semibold text-ink">{t('Your leave')}</h3>
          <LeaveList
            covers={leave.mine}
            describe={(cover) => t('Covered by {name}', { name: personName(cover.delegate) })}
            onEnd={async (id) => {
              await endMyLeave(id);
              await refresh();
            }}
          />
        </div>
      )}

      {leave && leave.covering.length > 0 && (
        <div className="border-t border-rule">
          <h3 className="px-4 pt-4 font-semibold text-ink">{t('You are covering for')}</h3>
          <LeaveList covers={leave.covering} describe={(cover) => personName(cover.user)} />
        </div>
      )}
    </Panel>
  );
}
