import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listAdminInstances, reassignInstance, cancelInstance, getStageApprovals, AdminInstanceListItem } from '../../api/instances';
import { listDocumentTypes } from '../../api/documentTypes';
import { listUsers } from '../../api/users';
import { ApiError } from '../../api/client';
import { useWorkingHours } from '../../api/workingHours';
import { formatLimit } from '../../utils/workingHours';
import { getSlaBadgeInfo } from '../../utils/sla';
import { formatTicket } from '../../utils/ticket';
import {
  Badge,
  Button,
  Column,
  DataTable,
  EmptyState,
  Field,
  InlineError,
  Input,
  LinkButton,
  PageHeader,
  Select,
  Sheet,
  Spinner,
  Textarea,
  statusTone,
} from '../../components/ui';

export function AdminInstancesPage() {
  const { data: workingHours } = useWorkingHours();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [docTypeFilter, setDocTypeFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [filtersOpen, setFiltersOpen] = useState(false);

  // Reassignment Modal state
  const [reassigningInstance, setReassigningInstance] = useState<AdminInstanceListItem | null>(null);
  const [targetUserId, setTargetUserId] = useState<string>('');
  const [replacedUserId, setReplacedUserId] = useState<string>('');
  const [reassignComment, setReassignComment] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);

  // Cancellation Modal state
  const [cancellingInstance, setCancellingInstance] = useState<AdminInstanceListItem | null>(null);
  const [cancelComment, setCancelComment] = useState<string>('');
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);

  const {
    data: instances,
    isLoading: isInstancesLoading,
    error: instancesError,
  } = useQuery({
    queryKey: ['adminInstances', statusFilter, docTypeFilter],
    queryFn: () =>
      listAdminInstances({
        status: statusFilter !== 'all' && statusFilter !== 'overdue' ? statusFilter : undefined,
        isOverdue: statusFilter === 'overdue' ? true : undefined,
        documentTypeId: docTypeFilter || undefined,
      }),
  });

  const { data: documentTypes } = useQuery({
    queryKey: ['documentTypes'],
    queryFn: listDocumentTypes,
  });

  const { data: users } = useQuery({
    queryKey: ['adminUsers'],
    queryFn: listUsers,
  });

  // Where several people decide, one of them is replaced or somebody is added.
  const consensusType = reassigningInstance?.currentStage?.consensus_type;
  const isParallelStage = consensusType === 'all' || consensusType === 'any';
  const { data: stageApprovals, error: approversError } = useQuery({
    queryKey: ['stageApprovals', reassigningInstance?.id],
    queryFn: () => getStageApprovals(reassigningInstance!.id),
    enabled: isParallelStage,
    staleTime: 0,
  });
  const approvers = stageApprovals?.eligibleApprovers ?? [];
  const nameOf = (userId: string, email: string) => users?.find((user) => user.id === userId)?.full_name || email;

  const reassignMutation = useMutation({
    mutationFn: ({ instanceId, userId, comment, fromUserId }: {
      instanceId: string;
      userId: string;
      comment?: string;
      fromUserId?: string;
    }) => reassignInstance(instanceId, userId, comment, fromUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminInstances'] });
      queryClient.invalidateQueries({ queryKey: ['stageApprovals'] });
      closeReassignModal();
    },
    onError: (err) => {
      setModalError(err instanceof ApiError ? err.message : 'Failed to reassign instance');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ instanceId, comment }: { instanceId: string; comment?: string }) =>
      cancelInstance(instanceId, comment),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminInstances'] });
      setCancellingInstance(null);
      setCancelComment('');
      setCancelModalError(null);
    },
    onError: (err) => {
      setCancelModalError(err instanceof ApiError ? err.message : 'Failed to cancel instance');
    },
  });

  function openReassignModal(instance: AdminInstanceListItem) {
    setReassigningInstance(instance);
    setReplacedUserId('');
    setTargetUserId(instance.claimed_by || '');
    setReassignComment('');
    setModalError(null);
  }

  function closeReassignModal() {
    setReassigningInstance(null);
    setTargetUserId('');
    setReassignComment('');
    setModalError(null);
  }

  function handleReassignSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reassigningInstance || !targetUserId) return;
    setModalError(null);
    reassignMutation.mutate({
      instanceId: reassigningInstance.id,
      userId: targetUserId,
      comment: reassignComment.trim() || undefined,
      fromUserId: (isParallelStage && replacedUserId) || undefined,
    });
  }

  function handleCancelSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cancellingInstance) return;
    setCancelModalError(null);
    cancelMutation.mutate({
      instanceId: cancellingInstance.id,
      comment: cancelComment.trim() || undefined,
    });
  }

  const filteredInstances = useMemo(() => {
    if (!instances) return [];
    if (!searchQuery.trim()) return instances;

    const query = searchQuery.toLowerCase().trim();
    return instances.filter((inst) => {
      const ticket = formatTicket(inst.ticket_number).toLowerCase();
      const docName = (inst.document_type_name || '').toLowerCase();
      const creator = `${inst.creator_name || ''} ${inst.creator_email || ''}`.toLowerCase();
      const claimant = `${inst.claimant_name || ''} ${inst.claimant_email || ''}`.toLowerCase();
      const stage = (inst.currentStage?.name || '').toLowerCase();

      return (
        ticket.includes(query) ||
        docName.includes(query) ||
        creator.includes(query) ||
        claimant.includes(query) ||
        stage.includes(query)
      );
    });
  }, [instances, searchQuery]);

  const stats = useMemo(() => {
    if (!instances) return { total: 0, inProgress: 0, overdue: 0, completed: 0, rejected: 0, cancelled: 0 };
    return {
      total: instances.length,
      inProgress: instances.filter((i) => i.status === 'in_progress').length,
      overdue: instances.filter((i) => i.is_overdue).length,
      completed: instances.filter((i) => i.status === 'completed').length,
      rejected: instances.filter((i) => i.status === 'rejected').length,
      cancelled: instances.filter((i) => i.status === 'cancelled').length,
    };
  }, [instances]);


  const statusLabels: Record<string, string> = {
    all: 'All Statuses',
    in_progress: 'In Progress',
    overdue: 'Overdue',
    completed: 'Completed',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
  };

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) + (docTypeFilter ? 1 : 0) + (searchQuery.trim() ? 1 : 0);

  function clearFilters() {
    setStatusFilter('all');
    setDocTypeFilter('');
    setSearchQuery('');
  }

  function openCancelModal(inst: AdminInstanceListItem) {
    setCancellingInstance(inst);
    setCancelComment('');
    setCancelModalError(null);
  }

  function closeCancelModal() {
    setCancellingInstance(null);
    setCancelComment('');
    setCancelModalError(null);
  }

  const kpiTile = 'rounded-panel border border-rule bg-surface p-3';

  const filtersJsx = (
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'in_progress', 'overdue', 'completed', 'rejected', 'cancelled'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            aria-pressed={statusFilter === st}
            className={`min-h-11 rounded-full px-3 text-sm font-medium transition-colors sm:min-h-8 ${
              statusFilter === st
                ? st === 'overdue'
                  ? 'bg-status-overdue text-white'
                  : 'bg-accent text-white'
                : 'bg-canvas text-muted hover:text-ink'
            }`}
          >
            {statusLabels[st]}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
        <Select
          aria-label="Document type"
          value={docTypeFilter}
          onChange={(e) => setDocTypeFilter(e.target.value)}
        >
          <option value="">All Document Types</option>
          {documentTypes?.map((dt) => (
            <option key={dt.id} value={dt.id}>
              {dt.name}
            </option>
          ))}
        </Select>
        <Input
          type="text"
          aria-label="Search instances"
          placeholder="Search ticket, name, user..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>
    </div>
  );

  const columns: Column<AdminInstanceListItem>[] = [
    {
      key: 'ticket',
      header: 'Ticket',
      primary: true,
      cell: (inst) => (
        <Link
          to={`/instances/${inst.id}`}
          onClick={(e) => e.stopPropagation()}
          className="break-words text-accent hover:underline"
        >
          {formatTicket(inst.ticket_number)}
        </Link>
      ),
    },
    {
      key: 'documentType',
      header: 'Document Type',
      cell: (inst) => <span className="break-words text-ink">{inst.document_type_name}</span>,
    },
    {
      key: 'stage',
      header: 'Current Stage',
      cell: (inst) =>
        inst.currentStage ? (
          <div className="flex flex-col items-end gap-1 sm:items-start">
            <span className="break-words font-medium text-ink">{inst.currentStage.name}</span>
            <div className="flex flex-wrap items-center gap-1">
              {inst.currentStage.assignee_type === 'group' && inst.currentStage.assignee_group_level && (
                <Badge tone="consensus">Level {inst.currentStage.assignee_group_level}</Badge>
              )}
              {inst.currentStage.sla_hours && (
                <Badge tone="neutral">SLA: {formatLimit(inst.currentStage.sla_hours, workingHours)}</Badge>
              )}
            </div>
            {inst.status === 'in_progress' && inst.stage_due_at && (() => {
              const sla = getSlaBadgeInfo(inst.stage_due_at, inst.is_overdue, inst.status);
              return sla ? (
                <span className={`inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs ${sla.className}`}>
                  {sla.label}
                </span>
              ) : null;
            })()}
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (inst) => (
        <Badge tone={statusTone(inst.status)}>
          {inst.status === 'in_progress'
            ? 'In Progress'
            : inst.status === 'completed'
            ? 'Completed'
            : inst.status === 'rejected'
            ? 'Rejected'
            : 'Cancelled'}
        </Badge>
      ),
    },
    {
      key: 'submittedBy',
      header: 'Submitted By',
      cell: (inst) => (
        <div className="flex min-w-0 flex-col">
          <span className="break-words font-medium text-ink">{inst.creator_name || 'User'}</span>
          <span className="break-all text-xs text-muted">{inst.creator_email || '—'}</span>
        </div>
      ),
    },
    {
      key: 'claimant',
      header: 'Assigned / Claimant',
      cell: (inst) =>
        inst.claimant_email ? (
          <div className="flex min-w-0 flex-col">
            <span className="break-words font-medium text-ink">{inst.claimant_name || 'Claimant'}</span>
            <span className="break-all text-xs text-muted">{inst.claimant_email}</span>
          </div>
        ) : (
          <span className="italic text-muted">Unclaimed</span>
        ),
    },
    {
      key: 'date',
      header: 'Date',
      hideOnMobile: true,
      cell: (inst) => (
        <span className="whitespace-nowrap text-xs text-muted">
          {new Date(inst.created_at).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (inst) => (
        <div className="flex flex-wrap justify-end gap-2">
          <LinkButton to={`/instances/${inst.id}`} variant="secondary" onClick={(e) => e.stopPropagation()}>
            View
          </LinkButton>
          {inst.status === 'in_progress' && (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  openReassignModal(inst);
                }}
              >
                Reassign
              </Button>
              <Button
                type="button"
                variant="danger-ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  openCancelModal(inst);
                }}
              >
                Cancel
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="min-w-0">
      <PageHeader
        title="Workflow Instances"
        description="Monitor all workflows across the tenant and manage reassignments."
      />

      {/* Quick Stats */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-6">
        <div className={kpiTile}>
          <div className="text-muted">Total Filtered</div>
          <div className="text-2xl font-semibold text-ink">{stats.total}</div>
        </div>
        <div className={kpiTile}>
          <div className="text-muted">In Progress</div>
          <div className="text-2xl font-semibold text-ink">{stats.inProgress}</div>
        </div>
        <div className={kpiTile}>
          <div className="text-muted">Overdue</div>
          <div className={`text-2xl font-semibold ${stats.overdue > 0 ? 'text-status-overdue' : 'text-ink'}`}>
            {stats.overdue}
          </div>
        </div>
        <div className={kpiTile}>
          <div className="text-muted">Completed</div>
          <div className="text-2xl font-semibold text-ink">{stats.completed}</div>
        </div>
        <div className={kpiTile}>
          <div className="text-muted">Rejected</div>
          <div className="text-2xl font-semibold text-status-overdue">{stats.rejected}</div>
        </div>
        <div className={kpiTile}>
          <div className="text-muted">Cancelled</div>
          <div className="text-2xl font-semibold text-ink">{stats.cancelled}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4 hidden rounded-panel border border-rule bg-surface p-3 sm:block">{filtersJsx}</div>
      <div className="mb-4 sm:hidden">
        <Button type="button" variant="secondary" onClick={() => setFiltersOpen(true)}>
          Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>
      <Sheet
        open={filtersOpen}
        title="Filters"
        onClose={() => setFiltersOpen(false)}
        footer={
          <Button type="button" onClick={() => setFiltersOpen(false)}>
            Done
          </Button>
        }
      >
        {filtersJsx}
      </Sheet>

      {/* Main Table */}
      {isInstancesLoading && <Spinner />}
      {instancesError && <InlineError>Instances could not be loaded. Refresh to try again.</InlineError>}
      {!isInstancesLoading && !instancesError && (
        <DataTable
          rows={filteredInstances}
          rowKey={(inst) => inst.id}
          columns={columns}
          empty={
            <EmptyState
              title="No workflow instances found"
              hint="No instances match your criteria. Filters may be hiding results."
              action={
                activeFilterCount > 0 ? (
                  <Button type="button" variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          }
        />
      )}

      {/* Reassignment Modal */}
      <Sheet
        open={reassigningInstance !== null}
        title={
          reassigningInstance
            ? `Reassign Instance ${formatTicket(reassigningInstance.ticket_number)}`
            : 'Reassign Instance'
        }
        onClose={() => { if (!reassignMutation.isPending) closeReassignModal(); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeReassignModal} disabled={reassignMutation.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="reassign-instance-form"
              disabled={!targetUserId}
              loading={reassignMutation.isPending}
            >
              {reassignMutation.isPending ? 'Reassigning...' : 'Confirm Reassignment'}
            </Button>
          </>
        }
      >
        {reassigningInstance && (
          <form id="reassign-instance-form" onSubmit={handleReassignSubmit}>
            <p className="mb-4 break-words text-muted">
              Document: {reassigningInstance.document_type_name} | Current Stage:{' '}
              {reassigningInstance.currentStage?.name || 'N/A'}
            </p>
            {isParallelStage && (
              <Field
                label="Instead of"
                hint="Several people decide this stage. Choose who is replaced, or add one more approver."
                error={approversError ? 'The approvers could not be loaded. Close this and try again.' : null}
              >
                <Select value={replacedUserId} onChange={(e) => setReplacedUserId(e.target.value)}>
                  <option value="">Nobody: add one more approver</option>
                  {approvers.filter((approver) => !approver.hasApproved).map((approver) => (
                    <option key={approver.id} value={approver.id}>
                      {nameOf(approver.id, approver.email)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Target Assignee">
              <Select required value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)}>
                <option value="">Select a user...</option>
                {users?.filter((u) => u.is_active).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name ? `${u.full_name} (${u.email})` : u.email}
                    {u.is_admin ? ' [Admin]' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Audit Reason / Comment (Optional)">
              <Textarea
                rows={3}
                value={reassignComment}
                onChange={(e) => setReassignComment(e.target.value)}
                placeholder="e.g., Reassigned due to team member PTO / workload rebalancing"
              />
            </Field>
            {modalError && <InlineError>{modalError}</InlineError>}
          </form>
        )}
      </Sheet>

      {/* Cancellation Modal */}
      <Sheet
        open={cancellingInstance !== null}
        title={
          cancellingInstance
            ? `Cancel Instance ${formatTicket(cancellingInstance.ticket_number)}`
            : 'Cancel Instance'
        }
        onClose={() => { if (!cancelMutation.isPending) closeCancelModal(); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeCancelModal} disabled={cancelMutation.isPending}>
              Keep Active
            </Button>
            <Button type="submit" form="cancel-instance-form" variant="danger" loading={cancelMutation.isPending}>
              {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancellation'}
            </Button>
          </>
        }
      >
        {cancellingInstance && (
          <form id="cancel-instance-form" onSubmit={handleCancelSubmit}>
            <p className="mb-4 break-words text-muted">
              Document: {cancellingInstance.document_type_name} | Submitter:{' '}
              {cancellingInstance.creator_name || cancellingInstance.creator_email || 'User'}
            </p>
            <p className="mb-4">This workflow will be permanently terminated. The submitter will be notified.</p>
            <Field label="Administrative Reason / Comment (Optional)">
              <Textarea
                rows={3}
                value={cancelComment}
                onChange={(e) => setCancelComment(e.target.value)}
                placeholder="e.g., Compliance violation, duplicate submission, or cancelled upon user request"
              />
            </Field>
            {cancelModalError && <InlineError>{cancelModalError}</InlineError>}
          </form>
        )}
      </Sheet>
    </div>
  );
}
