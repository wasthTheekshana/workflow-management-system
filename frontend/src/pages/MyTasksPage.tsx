import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getMyTasks, TaskListItem } from '../api/instances';
import { useWorkingHours } from '../api/workingHours';
import { formatLimit } from '../utils/workingHours';
import { getSlaBadgeInfo } from '../utils/sla';
import { summarizeAnswers } from '../utils/form';
import { formatTicket } from '../utils/ticket';
import { statusLabel } from '../utils/status';
import { Badge, EmptyState, InlineError, LinkButton, PageHeader, Spinner, Tabs, statusTone, tabPanelProps } from '../components/ui';
import { t } from '../i18n';

function TaskCard({ task }: { task: TaskListItem }) {
  const { data: workingHours } = useWorkingHours();
  const sla = getSlaBadgeInfo(task.stage_due_at, task.is_overdue, task.status);
  const answers = summarizeAnswers(task.form_fields, task.form_values);
  const edge = sla?.isOverdue ? 'border-l-status-overdue' : sla?.isApproaching ? 'border-l-status-due' : 'border-l-transparent';
  return (
    <Link
      to={`/instances/${task.id}`}
      className={`block rounded-panel border border-l-4 border-rule bg-surface p-4 transition-colors hover:border-y-accent hover:border-r-accent ${edge}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 break-words font-medium text-ink">
          {formatTicket(task.ticket_number)} · {task.document_type_name}
        </div>
        {sla && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${sla.className}`}>{sla.label}</span>}
      </div>
      {answers && <p className="mt-1 truncate text-body">{answers}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-muted">
        <span>{task.currentStage ? task.currentStage.name : t('No active stage')}</span>
        <Badge tone={statusTone(task.status)}>{statusLabel(task.status)}</Badge>
        {task.currentStage?.consensus_type === 'all' && <Badge tone="consensus">{t('All must approve')}</Badge>}
        {task.currentStage?.consensus_type === 'any' && <Badge tone="consensus">{t('Any can approve')}</Badge>}
        {task.covering_for && (
          <Badge tone="due">{t('Covering for {name}', { name: task.covering_for.full_name || task.covering_for.email })}</Badge>
        )}
        {task.has_approved && <Badge tone="approved">{t('You approved')}</Badge>}
        {task.currentStage?.sla_hours ? (
          <span className="ml-auto text-xs">{t('Target: {limit}', { limit: formatLimit(task.currentStage.sla_hours, workingHours) })}</span>
        ) : null}
      </div>
    </Link>
  );
}

type TabId = 'assigned' | 'waiting' | 'completed';

export function MyTasksPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['myTasks'], queryFn: getMyTasks });
  const [tab, setTab] = useState<TabId>('assigned');

  const lists: Record<TabId, TaskListItem[]> = {
    assigned: data?.assignedToMe ?? [],
    waiting: data?.waitingOnOthers ?? [],
    completed: data?.completed ?? [],
  };
  const empty: Record<TabId, { title: string; hint: string }> = {
    assigned: { title: t('Nothing needs your action'), hint: t('Tasks assigned to you will appear here.') },
    waiting: { title: t('Nothing is waiting on others'), hint: t('Documents you have acted on will show here until they move on.') },
    completed: { title: t('No completed documents yet'), hint: t('Finished documents will be listed here.') },
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={t('My tasks')}
        actions={<LinkButton to="/instances/new">{t('Start document')}</LinkButton>}
      />
      {isLoading && <Spinner label={t('Loading your tasks')} />}
      {error && <InlineError>{t('Your tasks could not be loaded. Refresh the page to try again.')}</InlineError>}
      {data && (
        <>
          <Tabs
            idPrefix="my-tasks"
            active={tab}
            onChange={(id) => setTab(id as TabId)}
            tabs={[
              { id: 'assigned', label: t('Assigned to me'), count: lists.assigned.length },
              { id: 'waiting', label: t('Waiting on others'), count: lists.waiting.length },
              { id: 'completed', label: t('Completed'), count: lists.completed.length },
            ]}
          />
          <div {...tabPanelProps('my-tasks', tab)}>
            {lists[tab].length === 0 ? (
              <EmptyState
                {...empty[tab]}
                action={tab === 'assigned' ? <LinkButton to="/instances/new" variant="secondary">{t('Start a document')}</LinkButton> : undefined}
              />
            ) : (
              <div className="space-y-2">
                {lists[tab].map((t) => (
                  <TaskCard key={t.id} task={t} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
