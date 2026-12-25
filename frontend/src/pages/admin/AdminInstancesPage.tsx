import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../i18n';
import { reassignInstance, cancelInstance, getStageApprovals, AdminInstanceListItem } from '../../api/instances';
import { listUsers } from '../../api/users';
import { ApiError } from '../../api/client';
import { formatTicket } from '../../utils/ticket';
import { RequestList } from '../../components/requests/RequestList';
import { Button, Field, InlineError, Select, Sheet, Textarea } from '../../components/ui';

export function AdminInstancesPage() {
  const queryClient = useQueryClient();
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

  const { data: users } = useQuery({
    queryKey: ['users'],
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
      queryClient.invalidateQueries({ queryKey: ['requests'] });
      queryClient.invalidateQueries({ queryKey: ['stageApprovals'] });
      closeReassignModal();
    },
    onError: (err) => {
      setModalError(err instanceof ApiError ? err.message : t('Failed to reassign instance'));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ instanceId, comment }: { instanceId: string; comment?: string }) =>
      cancelInstance(instanceId, comment),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['requests'] });
      setCancellingInstance(null);
      setCancelComment('');
      setCancelModalError(null);
    },
    onError: (err) => {
      setCancelModalError(err instanceof ApiError ? err.message : t('Failed to cancel instance'));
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

  return (
    <>
      <RequestList
        title={t('All requests')}
        description={t('Every request in the company. Reassign or cancel the ones that are running.')}
        users={users}
        rowActions={(request) =>
          request.status === 'in_progress' && (
            <>
              <Button type="button" variant="secondary" onClick={() => openReassignModal(request)}>
                {t('Reassign')}
              </Button>
              <Button type="button" variant="danger-ghost" onClick={() => openCancelModal(request)}>
                {t('Cancel')}
              </Button>
            </>
          )
        }
      />

      {/* Reassignment Modal */}
      <Sheet
        open={reassigningInstance !== null}
        title={
          reassigningInstance
            ? t('Reassign Instance {ticket}', { ticket: formatTicket(reassigningInstance.ticket_number) })
            : t('Reassign Instance')
        }
        onClose={() => { if (!reassignMutation.isPending) closeReassignModal(); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeReassignModal} disabled={reassignMutation.isPending}>
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              form="reassign-instance-form"
              disabled={!targetUserId}
              loading={reassignMutation.isPending}
            >
              {reassignMutation.isPending ? t('Reassigning...') : t('Confirm Reassignment')}
            </Button>
          </>
        }
      >
        {reassigningInstance && (
          <form id="reassign-instance-form" onSubmit={handleReassignSubmit}>
            <p className="mb-4 break-words text-muted">
              {t('Document: {name} | Current Stage: {stage}', {
                name: reassigningInstance.document_type_name,
                stage: reassigningInstance.currentStage?.name || '—',
              })}
            </p>
            {isParallelStage && (
              <Field
                label={t('Instead of')}
                hint={t('Several people decide this stage. Choose who is replaced, or add one more approver.')}
                error={approversError ? t('The approvers could not be loaded. Close this and try again.') : null}
              >
                <Select value={replacedUserId} onChange={(e) => setReplacedUserId(e.target.value)}>
                  <option value="">{t('Nobody: add one more approver')}</option>
                  {approvers.filter((approver) => !approver.hasApproved).map((approver) => (
                    <option key={approver.id} value={approver.id}>
                      {nameOf(approver.id, approver.email)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t('Target Assignee')}>
              <Select required value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)}>
                <option value="">{t('Select a user...')}</option>
                {users?.filter((u) => u.is_active).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name ? `${u.full_name} (${u.email})` : u.email}
                    {u.is_admin ? ' [Admin]' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Audit Reason / Comment (Optional)')}>
              <Textarea
                rows={3}
                value={reassignComment}
                onChange={(e) => setReassignComment(e.target.value)}
                placeholder={t('e.g., Reassigned due to team member PTO / workload rebalancing')}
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
            ? t('Cancel Instance {ticket}', { ticket: formatTicket(cancellingInstance.ticket_number) })
            : t('Cancel Instance')
        }
        onClose={() => { if (!cancelMutation.isPending) closeCancelModal(); }}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeCancelModal} disabled={cancelMutation.isPending}>
              {t('Keep Active')}
            </Button>
            <Button type="submit" form="cancel-instance-form" variant="danger" loading={cancelMutation.isPending}>
              {cancelMutation.isPending ? t('Cancelling...') : t('Confirm Cancellation')}
            </Button>
          </>
        }
      >
        {cancellingInstance && (
          <form id="cancel-instance-form" onSubmit={handleCancelSubmit}>
            <p className="mb-4 break-words text-muted">
              {t('Document: {name} | Submitter: {person}', {
                name: cancellingInstance.document_type_name,
                person: cancellingInstance.creator_name || cancellingInstance.creator_email || t('User'),
              })}
            </p>
            <p className="mb-4">{t('This workflow will be permanently terminated. The submitter will be notified.')}</p>
            <Field label={t('Administrative Reason / Comment (Optional)')}>
              <Textarea
                rows={3}
                value={cancelComment}
                onChange={(e) => setCancelComment(e.target.value)}
                placeholder={t('e.g., Compliance violation, duplicate submission, or cancelled upon user request')}
              />
            </Field>
            {cancelModalError && <InlineError>{cancelModalError}</InlineError>}
          </form>
        )}
      </Sheet>
    </>
  );
}
