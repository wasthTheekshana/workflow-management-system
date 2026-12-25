import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getWorkflowAnalytics } from '../../api/analytics';
import { useWorkingHours } from '../../api/workingHours';
import { formatLimit } from '../../utils/workingHours';
import { listWorkflowTemplates } from '../../api/workflowTemplates';
import { Badge, EmptyState, InlineError, PageHeader, Panel, Select, Spinner } from '../../components/ui';

function formatHours(hours: number): string {
  if (hours < 1) {
    const mins = Math.round(hours * 60);
    return `${mins}m`;
  }
  if (hours > 48) {
    const days = Math.round((hours / 24) * 10) / 10;
    return `${days}d (${hours}h)`;
  }
  return `${hours}h`;
}

export function AnalyticsPage() {
  const { data: workingHours } = useWorkingHours();
  // A working day is shorter than 24 hours, so these are not turned into days.
  const formatStageTime = (hours: number) => (workingHours?.enabled && hours >= 1 ? `${hours}h` : formatHours(hours));
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'bottleneck' | 'at_risk' | 'healthy'>('all');

  const { data: templates } = useQuery({
    queryKey: ['workflowTemplates'],
    queryFn: listWorkflowTemplates,
  });

  const { data: analytics, isLoading, error } = useQuery({
    queryKey: ['workflowAnalytics', selectedTemplateId],
    queryFn: () =>
      getWorkflowAnalytics({
        workflowTemplateId: selectedTemplateId || undefined,
      }),
  });

  const filteredStages = useMemo(() => {
    if (!analytics?.stageMetrics) return [];
    if (statusFilter === 'all') return analytics.stageMetrics;
    return analytics.stageMetrics.filter((s) => s.healthStatus === statusFilter);
  }, [analytics?.stageMetrics, statusFilter]);

  const bottleneckCount = useMemo(() => {
    return analytics?.stageMetrics.filter((s) => s.healthStatus === 'bottleneck').length || 0;
  }, [analytics?.stageMetrics]);

  const atRiskCount = useMemo(() => {
    return analytics?.stageMetrics.filter((s) => s.healthStatus === 'at_risk').length || 0;
  }, [analytics?.stageMetrics]);

  if (isLoading) {
    return <Spinner label="Loading analytics" />;
  }

  if (error || !analytics) {
    return <InlineError>Analytics could not be loaded. Refresh to try again.</InlineError>;
  }

  const { kpis, templateMetrics } = analytics;

  const kpiTile = 'rounded-panel border border-rule bg-surface p-3';
  const pill = (active: boolean) =>
    `min-h-11 rounded-full px-3 py-1 font-medium transition-colors sm:min-h-8 ${
      active ? 'bg-accent text-white' : 'bg-canvas text-body hover:bg-accent-soft'
    }`;
  const stickyHead = 'sticky left-0 bg-canvas px-3 py-2.5 font-semibold';
  const stickyCell = 'sticky left-0 min-w-40 break-words bg-surface px-3 py-3';

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="Analytics"
        description="Where documents are waiting, and how long stages take."
        actions={
          <div className="w-full sm:w-56">
            <Select
              aria-label="Workflow"
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
            >
              <option value="">All workflows</option>
              {templates?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className={kpiTile}>
          <div className="text-muted">Avg cycle time</div>
          <div className="text-2xl font-semibold text-ink">{formatHours(kpis.avgCycleTimeHours)}</div>
          <div className="text-sm text-muted">Median: {formatHours(kpis.medianCycleTimeHours)}</div>
        </div>

        <div className={kpiTile}>
          <div className="text-muted">In-progress tasks</div>
          <div className="text-2xl font-semibold text-ink">{kpis.inProgressInstances}</div>
          <div className="text-sm text-muted">Active in workflows</div>
        </div>

        <div className={kpiTile}>
          <div className="text-muted">Active overdue</div>
          <div className={`text-2xl font-semibold ${kpis.activeOverdueCount > 0 ? 'text-status-overdue' : 'text-ink'}`}>
            {kpis.activeOverdueCount}
          </div>
          <div className="text-sm text-muted">Overdue rate: {kpis.overdueRate}%</div>
        </div>

        <div className={kpiTile}>
          <div className="text-muted">Completion rate</div>
          <div className="text-2xl font-semibold text-ink">{kpis.completionRate}%</div>
          <div className="text-sm text-muted">
            {kpis.completedInstances} of {kpis.totalInstances} completed
          </div>
        </div>

        <div className={kpiTile}>
          <div className="text-muted">Bottleneck stages</div>
          <div className={`text-2xl font-semibold ${bottleneckCount > 0 ? 'text-status-overdue' : 'text-ink'}`}>
            {bottleneckCount}
          </div>
          <div className="text-sm text-muted">{atRiskCount} additional at risk</div>
        </div>
      </div>

      {/* Stage performance and bottlenecks */}
      <Panel
        padded={false}
        title="Stage turnaround and bottleneck diagnosis"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setStatusFilter('all')} aria-pressed={statusFilter === 'all'} className={pill(statusFilter === 'all')}>
              All ({analytics.stageMetrics.length})
            </button>
            <button type="button" onClick={() => setStatusFilter('bottleneck')} aria-pressed={statusFilter === 'bottleneck'} className={pill(statusFilter === 'bottleneck')}>
              Bottlenecks ({bottleneckCount})
            </button>
            <button type="button" onClick={() => setStatusFilter('at_risk')} aria-pressed={statusFilter === 'at_risk'} className={pill(statusFilter === 'at_risk')}>
              At risk ({atRiskCount})
            </button>
            <button type="button" onClick={() => setStatusFilter('healthy')} aria-pressed={statusFilter === 'healthy'} className={pill(statusFilter === 'healthy')}>
              Healthy
            </button>
          </div>
        }
      >
        <p className="border-b border-rule px-4 py-3 text-sm text-muted">
          Stages with active backlog queues or overdue instances are prioritized.
          {workingHours?.enabled && ' Times at a stage count working hours only.'}
        </p>
        {filteredStages.length === 0 ? (
          analytics.stageMetrics.length === 0 ? (
            <EmptyState
              title="No stage data yet"
              hint="Stage turnaround and bottlenecks appear here once documents are in progress."
            />
          ) : (
            <EmptyState title="No stages match the selected filter" />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-rule bg-canvas text-muted">
                <tr>
                  <th scope="col" className={stickyHead}>Workflow &amp; stage</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">Active queue</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">Overdue</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Avg current wait</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Avg turnaround</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">SLA target</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">SLA compliance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {filteredStages.map((stage) => {
                  const isBottleneck = stage.healthStatus === 'bottleneck';
                  const isAtRisk = stage.healthStatus === 'at_risk';

                  return (
                    <tr key={stage.stageId}>
                      <td className={stickyCell}>
                        <div className="font-medium text-ink">
                          {stage.stageOrder}. {stage.stageName}
                        </div>
                        <div className="text-muted">{stage.workflowTemplateName}</div>
                      </td>

                      <td className="px-3 py-3">
                        {isBottleneck && <Badge tone="overdue">Bottleneck</Badge>}
                        {isAtRisk && <Badge tone="due">At risk</Badge>}
                        {stage.healthStatus === 'healthy' && <Badge tone="approved">Healthy</Badge>}
                      </td>

                      <td className="px-3 py-3 text-center">
                        <span className={stage.activeQueueCount > 0 ? 'font-semibold text-ink' : 'text-muted'}>
                          {stage.activeQueueCount}
                        </span>
                      </td>

                      <td className="px-3 py-3 text-center">
                        {stage.activeOverdueCount > 0 ? (
                          <span className="font-semibold text-status-overdue">{stage.activeOverdueCount}</span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-body">
                        {stage.activeQueueCount > 0 ? formatStageTime(stage.avgActiveWaitHours) : '—'}
                      </td>

                      <td className="px-3 py-3 text-body">
                        {stage.completedTransitionsCount > 0 ? (
                          <span>
                            {formatStageTime(stage.avgTurnaroundHours)}{' '}
                            <span className="text-muted">({stage.completedTransitionsCount} items)</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>

                      <td className="px-3 py-3 text-body">
                        {stage.slaHours ? (
                          <span className="font-medium text-ink">{formatLimit(stage.slaHours, workingHours)}</span>
                        ) : (
                          <span className="text-muted">Not set</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {stage.slaComplianceRate !== null ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-rule">
                              <div
                                className={`h-1.5 rounded-full ${
                                  stage.slaComplianceRate >= 80
                                    ? 'bg-status-approved'
                                    : stage.slaComplianceRate >= 50
                                    ? 'bg-status-due'
                                    : 'bg-status-overdue'
                                }`}
                                style={{ width: `${Math.min(100, stage.slaComplianceRate)}%` }}
                              ></div>
                            </div>
                            <span className="font-medium text-body">{stage.slaComplianceRate}%</span>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Template breakdown */}
      <Panel padded={false} title="Workflow template summary">
        {templateMetrics.length === 0 ? (
          <EmptyState
            title="No workflow data yet"
            hint="Per-workflow totals appear here once documents are in progress."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-rule bg-canvas text-muted">
                <tr>
                  <th scope="col" className={stickyHead}>Workflow name</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">Total instances</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">In progress</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">Completed</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">Overdue</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Avg cycle time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {templateMetrics.map((tmpl) => (
                  <tr key={tmpl.id}>
                    <td className="sticky left-0 min-w-40 break-words bg-surface px-3 py-2.5 font-medium text-ink">{tmpl.name}</td>
                    <td className="px-3 py-2.5 text-center font-medium text-ink">{tmpl.totalInstances}</td>
                    <td className="px-3 py-2.5 text-center text-body">{tmpl.inProgressCount}</td>
                    <td className="px-3 py-2.5 text-center text-body">{tmpl.completedCount}</td>
                    <td className="px-3 py-2.5 text-center">
                      {tmpl.activeOverdueCount > 0 ? (
                        <span className="font-semibold text-status-overdue">{tmpl.activeOverdueCount}</span>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-body">{formatHours(tmpl.avgCycleTimeHours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
