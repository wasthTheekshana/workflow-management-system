import { ChangeEvent, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addInstanceContentVersion,
  cancelInstance,
  claimInstance,
  downloadCertificate,
  downloadCurrentFile,
  forwardInstance,
  getCurrentContent,
  getInstance,
  getInstanceHistory,
  InstanceReference,
  listStartableDocumentTypes,
  rejectInstance,
  resubmitInstance,
  sendBackInstance,
  unclaimInstance,
  uploadInstanceVersion,
} from '../api/instances';
import { saveOwnSignature } from '../api/signature';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../api/client';
import { getInstanceEditConfig } from '../api/documentEditing';
import { addComment, listComments } from '../api/comments';
import {
  deleteAttachment,
  downloadAttachment,
  InstanceAttachment,
  listAttachments,
  uploadAttachment,
} from '../api/attachments';
import { useWorkingHours } from '../api/workingHours';
import { formatLimit } from '../utils/workingHours';
import { getSlaBadgeInfo } from '../utils/sla';
import { locale, t } from '../i18n';
import { describeConditions } from '../utils/stageConditions';
import { saveFile } from '../utils/saveFile';
import { formatTicket } from '../utils/ticket';
import { actionLabel, historyNote, statusLabel } from '../utils/status';
import { DocumentPanel } from '../components/DocumentPanel';
import { DocumentDiffViewer } from '../components/DocumentDiffViewer';
import {
  Badge,
  Button,
  ConfirmSheet,
  Field,
  InlineError,
  Input,
  PageHeader,
  Panel,
  Select,
  Sheet,
  Spinner,
  Tabs,
  Textarea,
  buttonClass,
  statusTone,
  tabPanelProps,
} from '../components/ui';
import { AuditTimeline } from '../components/instance/AuditTimeline';
import { SignatureList } from '../components/signature/SignatureList';
import { Signing, SignSheet } from '../components/signature/SignSheet';
import { DecisionBar } from '../components/instance/DecisionBar';
import { FormAnswers } from '../components/form/FormAnswers';
import { ResubmitSheet } from '../components/form/ResubmitSheet';
import type { FormValues } from '../utils/form';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function ResubmissionNote({ text, to, canOpen }: { text: string; to: InstanceReference; canOpen: boolean }) {
  const ticket = formatTicket(to.ticket_number);
  return (
    <p className="mb-4 rounded-control border border-rule bg-surface px-3 py-2 text-muted">
      {text}{' '}
      {canOpen ? (
        <Link to={`/instances/${to.id}`} className="font-medium text-accent hover:underline">
          {ticket}
        </Link>
      ) : (
        ticket
      )}
      .
    </p>
  );
}

const DETAIL_TABS_PREFIX = 'instance-detail';

// A fresh page for each document, so nothing typed for one can end up in another.
export function InstanceDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <InstanceDetail key={id} id={id!} />;
}

function InstanceDetail({ id }: { id: string }) {
  const { decoded } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: workingHours } = useWorkingHours();
  const [comment, setComment] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isSendBackModalOpen, setIsSendBackModalOpen] = useState(false);
  const [targetStageOrder, setTargetStageOrder] = useState<number | null>(null);
  const [sendBackComment, setSendBackComment] = useState('');
  const [isDiffModalOpen, setIsDiffModalOpen] = useState(false);
  const [tab, setTab] = useState<'document' | 'activity' | 'files'>('document');
  const [confirmReject, setConfirmReject] = useState(false);
  const [attachmentToDelete, setAttachmentToDelete] = useState<InstanceAttachment | null>(null);
  const [hasUnsentEdits, setHasUnsentEdits] = useState(false);
  const [isResubmitOpen, setIsResubmitOpen] = useState(false);
  const [isSignOpen, setIsSignOpen] = useState(false);
  const unsavedText = useRef<unknown>(null);

  const {
    data: detail,
    isLoading,
    error: detailError,
  } = useQuery({
    queryKey: ['instance', id],
    queryFn: () => getInstance(id),
    // A refusal (403/404) will not change on retry; show it straight away.
    retry: (failureCount, err) => !(err instanceof ApiError) && failureCount < 3,
  });
  const { data: history, isLoading: isHistoryLoading } = useQuery({
    queryKey: ['instanceHistory', id],
    queryFn: () => getInstanceHistory(id),
  });
  const { data: instanceComments, error: instanceCommentsError } = useQuery({
    queryKey: ['instanceComments', id],
    queryFn: () => listComments(id),
    retry: false,
  });
  const isRichText = detail?.contentFormat === 'richtext';
  const canResubmit =
    (detail?.status === 'rejected' || detail?.status === 'cancelled') &&
    detail.created_by === decoded?.userId &&
    !detail.resubmittedAs;
  // Resubmitting answers the form as it is now, not as it was.
  const {
    data: documentTypes,
    isLoading: isFormLoading,
    isError: formFailed,
  } = useQuery({
    queryKey: ['startableDocumentTypes'],
    queryFn: listStartableDocumentTypes,
    enabled: canResubmit,
  });
  const formNow = documentTypes?.find((type) => type.id === detail?.document_type_id)?.form_fields ?? [];
  const { data: currentContent, error: contentError } = useQuery({
    queryKey: ['instanceContent', id],
    queryFn: () => getCurrentContent(id),
    enabled: isRichText,
  });
  const { data: attachments } = useQuery({
    queryKey: ['instanceAttachments', id],
    queryFn: () => listAttachments(id),
  });

  // Returned from onSuccess, so an action counts as pending until the page
  // shows its result and nobody can act on, or type into, the old state.
  function invalidateAll() {
    return Promise.all(
      [
        ['instance', id],
        ['instanceHistory', id],
        ['instanceContent', id],
        ['instanceEditConfig', id],
        ['instanceComments', id],
        ['instanceAttachments', id],
        ['myTasks'],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  const latestVersionNumber = history && Math.max(0, ...history.versions.map((version) => version.version_number));
  function seenState() {
    return { expectedStageOrder: detail!.current_stage_order, expectedVersionNumber: latestVersionNumber };
  }

  function onError(err: unknown, fallback: string) {
    setError(err instanceof ApiError ? err.message : fallback);
    // Even a refused action may have stored open online edits as a new version.
    invalidateAll();
  }

  async function saveText(content: unknown) {
    await addInstanceContentVersion(id, content);
    // Anything typed while this was being saved is still unsaved.
    if (unsavedText.current === content) unsavedText.current = null;
  }

  // Before the document leaves the user's hands. If the text cannot be saved,
  // the action does not happen.
  async function saveUnsavedText() {
    if (unsavedText.current !== null) await saveText(unsavedText.current);
  }

  const claimMutation = useMutation({
    mutationFn: () => claimInstance(id),
    onSuccess: invalidateAll,
    onError: (err) => onError(err, t('Failed to claim')),
  });
  const unclaimMutation = useMutation({
    mutationFn: async () => {
      await saveUnsavedText();
      return unclaimInstance(id);
    },
    onSuccess: invalidateAll,
    onError: (err) => onError(err, t('Failed to release/unclaim task')),
  });
  const cancelMutation = useMutation({
    mutationFn: () => cancelInstance(id, cancelReason.trim() || undefined),
    onSuccess: () => {
      setIsCancelModalOpen(false);
      setCancelReason('');
      invalidateAll();
    },
    onError: (err) => onError(err, t('Failed to cancel workflow')),
  });
  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadInstanceVersion(id, file),
    onSuccess: invalidateAll,
    onError: (err) => onError(err, t('Upload failed')),
  });
  const forwardMutation = useMutation({
    mutationFn: async (signing?: Signing) => {
      await saveUnsavedText();
      if (signing?.keep && signing.image) {
        await saveOwnSignature(signing.image);
        queryClient.invalidateQueries({ queryKey: ['ownSignature'] });
      }
      return forwardInstance(id, seenState(), comment || undefined, signing && { password: signing.password, image: signing.image });
    },
    onSuccess: () => {
      setIsSignOpen(false);
      setComment('');
      return invalidateAll();
    },
    onError: (err) => onError(err, t('Failed to forward')),
  });
  const sendBackMutation = useMutation({
    mutationFn: async () => {
      await saveUnsavedText();
      return sendBackInstance(
        id,
        seenState(),
        sendBackComment.trim() || undefined,
        targetStageOrder !== null ? targetStageOrder : undefined,
      );
    },
    onSuccess: () => {
      setIsSendBackModalOpen(false);
      setSendBackComment('');
      setComment('');
      return invalidateAll();
    },
    onError: (err) => onError(err, t('Failed to send back')),
  });
  const rejectMutation = useMutation({
    mutationFn: async () => {
      await saveUnsavedText();
      return rejectInstance(id, seenState(), comment || undefined);
    },
    onSuccess: () => {
      setComment('');
      return invalidateAll();
    },
    onError: (err) => onError(err, t('Failed to reject')),
  });
  const resubmitMutation = useMutation({
    mutationFn: (values?: FormValues) => resubmitInstance(id, values),
    onSuccess: (created) => {
      setIsResubmitOpen(false);
      setTab('document');
      invalidateAll();
      navigate(`/instances/${created.id}`);
    },
    onError: (err) => {
      onError(err, t('Failed to resubmit'));
      queryClient.invalidateQueries({ queryKey: ['startableDocumentTypes'] });
    },
  });
  const downloadMutation = useMutation({
    mutationFn: () => downloadCurrentFile(id),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'current-file.docx';
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: (err) => onError(err, t('Download failed')),
  });
  const certificateMutation = useMutation({
    mutationFn: () => downloadCertificate(id),
    onSuccess: (blob) => saveFile(blob, `${formatTicket(detail!.ticket_number)}.pdf`),
    onError: (err) => onError(err, t('The certificate could not be made')),
  });
  const saveContentMutation = useMutation({
    mutationFn: (content: unknown) => {
      unsavedText.current = content;
      return saveText(content);
    },
    onSuccess: invalidateAll,
    onError: (err) => onError(err, t('Failed to save')),
  });
  const addCommentMutation = useMutation({
    mutationFn: (body: string) => addComment(id, body),
    onSuccess: () => {
      setCommentBody('');
      queryClient.invalidateQueries({ queryKey: ['instanceComments', id] });
    },
    onError: (err) => {
      onError(err, t('Failed to post comment'));
      queryClient.invalidateQueries({ queryKey: ['instanceComments', id] });
    },
  });
  const uploadAttachmentMutation = useMutation({
    mutationFn: (file: File) => uploadAttachment(id, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['instanceAttachments', id] });
      queryClient.invalidateQueries({ queryKey: ['instanceHistory', id] });
    },
    onError: (err) => onError(err, t('Failed to upload attachment')),
  });
  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) => deleteAttachment(id, attachmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['instanceAttachments', id] });
      queryClient.invalidateQueries({ queryKey: ['instanceHistory', id] });
    },
    onError: (err) => onError(err, t('Failed to delete attachment')),
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    uploadMutation.mutate(file);
    event.target.value = '';
  }

  function handleForward() {
    setError(null);
    if (detail!.currentStage.require_signature) setIsSignOpen(true);
    else forwardMutation.mutate(undefined);
  }

  function handleResubmit() {
    setError(null);
    if (formFailed) setError(t('The form could not be loaded. Refresh the page to try again.'));
    else if (formNow.length > 0) setIsResubmitOpen(true);
    else resubmitMutation.mutate(undefined);
  }

  function handleAttachmentUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    uploadAttachmentMutation.mutate(file);
    event.target.value = '';
  }

  if (isLoading) return <Spinner />;
  if (!detail) {
    return (
      <InlineError>
        {detailError instanceof ApiError && detailError.status === 403
          ? t('You do not have access to this document. Only its submitter, its approvers and administrators can open it.')
          : detailError instanceof ApiError && detailError.status === 404
            ? t('Document not found.')
            : t('The document could not be loaded. Refresh the page to try again.')}
      </InlineError>
    );
  }

  const instance = detail;
  const hasDocument = detail.contentFormat !== null;
  const isDocx = detail.contentFormat === 'docx';
  const hasForm = instance.form_fields.length > 0;
  const currentStage = detail.currentStage;
  const userId = decoded?.userId ?? '';
  // While covering for a colleague on leave, their assignment and claims apply.
  const actingId = detail.actingFor?.id ?? userId;
  const stageApprovals = detail.stageApprovals;
  const isConsensusStage = currentStage?.consensus_type === 'all' || currentStage?.consensus_type === 'any';
  const myApproval = stageApprovals?.eligibleApprovers?.find((ea) => ea.id === actingId);
  const hasAlreadyApproved = Boolean(myApproval?.hasApproved);

  const isDeciding =
    forwardMutation.isPending || sendBackMutation.isPending || rejectMutation.isPending || unclaimMutation.isPending;
  const cannotDecideYet = isDeciding || hasUnsentEdits;

  const canUnclaim =
    instance.status === 'in_progress' &&
    (currentStage.assignee_type === 'role' || currentStage.assignee_type === 'group') &&
    currentStage.consensus_type !== 'all' &&
    !!instance.claimed_by &&
    (instance.claimed_by === actingId || decoded?.isAdmin);
  // Approvers of one of the two need not have access to the other.
  const canOpenResubmission = instance.created_by === userId || !!decoded?.isAdmin;
  const canCancel =
    instance.status === 'in_progress' &&
    (instance.created_by === userId || !!decoded?.isAdmin);

  const { canDecide, canEdit, canClaim } = detail;

  const allStages = detail.workflowStages;
  const previousStages = allStages.filter((s) => s.applies && s.stage_order < instance.current_stage_order);

  const ticketLabel = formatTicket(instance.ticket_number);
  const sla = getSlaBadgeInfo(instance.stage_due_at, instance.is_overdue, instance.status);
  const showForward = canDecide && currentStage.allowed_actions.includes('forward');
  const showSendBack =
    canDecide && currentStage.allowed_actions.includes('send_back') && previousStages.length > 0;
  const showReject = canDecide && currentStage.allowed_actions.includes('reject');
  const hasDecisionButtons =
    canClaim || canUnclaim || canCancel || canResubmit || showForward || showSendBack || showReject;
  const timeFormat: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' };
  const docIcon = (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
  const show = (name: 'document' | 'activity' | 'files') => (tab === name ? '' : 'hidden lg:block');
  // Several sections share the 'document' tab: only the first carries the panel id that the tab's aria-controls targets.
  const panel = (name: 'document' | 'activity' | 'files', primary = false) => {
    const { id, ...rest } = tabPanelProps(DETAIL_TABS_PREFIX, name);
    return primary ? { id, ...rest } : rest;
  };

  return (
    <div className="pb-24 lg:pb-0">
      <PageHeader
        title={`${ticketLabel} — ${history?.documentType.name ?? t('Instance')}`}
        description={
          currentStage?.assignee_type === 'group' && currentStage.assignee_group_level
            ? t('Stage: {name} (Group Level {level})', { name: currentStage.name, level: currentStage.assignee_group_level })
            : t('Stage: {name}', { name: currentStage?.name ?? '—' })
        }
        actions={
          <>
            <Badge tone={statusTone(instance.status)}>{statusLabel(instance.status)}</Badge>
            {currentStage?.consensus_type === 'all' && <Badge tone="consensus">{t('AND Consensus')}</Badge>}
            {currentStage?.consensus_type === 'any' && <Badge tone="consensus">{t('OR Consensus')}</Badge>}
            {sla && (
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs ${sla.className}`}>
                {sla.label}
              </span>
            )}
          </>
        }
      />

      {detail.actingFor && (
        <p className="mb-4 rounded-control bg-status-due-bg px-3 py-2 text-status-due">
          {t('{name} is on leave. You are covering, and the history will show that you acted for them.', {
            name: detail.actingFor.full_name || detail.actingFor.email,
          })}
        </p>
      )}

      {detail.resubmittedAs && <ResubmissionNote text={t('Sent again as')} to={detail.resubmittedAs} canOpen={canOpenResubmission} />}
      {detail.resubmittedFrom && (
        <ResubmissionNote text={t('This replaces')} to={detail.resubmittedFrom} canOpen={canOpenResubmission} />
      )}

      {error && !isResubmitOpen && !isSignOpen && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}

      <div className="lg:hidden">
        <Tabs
          idPrefix={DETAIL_TABS_PREFIX}
          tabs={[
            { id: 'document', label: hasDocument ? t('Document') : t('Request') },
            { id: 'activity', label: t('Activity') },
            { id: 'files', label: t('Files'), count: attachments?.length },
          ]}
          active={tab}
          onChange={(name) => setTab(name as 'document' | 'activity' | 'files')}
        />
      </div>

      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-5">
          <div {...panel('document', true)} className={`min-w-0 ${show('document')}`}>
            {hasForm && (
              <Panel title={t('Request details')} className="mb-4">
                <FormAnswers fields={instance.form_fields} values={instance.form_values} />
              </Panel>
            )}
            <div className="mb-4 flex flex-wrap gap-2">
              {instance.status === 'completed' && (
                <Button type="button" onClick={() => certificateMutation.mutate()} loading={certificateMutation.isPending}>
                  {certificateMutation.isPending ? t('Making the certificate…') : t('Download certificate')}
                </Button>
              )}
              {isDocx && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => downloadMutation.mutate()}
                  disabled={downloadMutation.isPending}
                >
                  {t('Download current file')}
                </Button>
              )}
              {!isRichText && (
                <Button type="button" variant="secondary" onClick={() => invalidateAll()}>
                  {t('Refresh status')}
                </Button>
              )}
              {hasDocument && (
                <Button type="button" variant="secondary" onClick={() => setIsDiffModalOpen(true)}>
                  {docIcon}
                  {t('Compare Revisions')}
                </Button>
              )}
              {canEdit && isDocx && (
                <label className={`${buttonClass('secondary')} cursor-pointer`}>
                  {t('Upload new version')}
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className="hidden"
                    disabled={uploadMutation.isPending}
                  />
                </label>
              )}
            </div>

            {canDecide && (
              <Panel>
                <Field label={t('Comment (optional)')}>
                  <Input type="text" value={comment} onChange={(e) => setComment(e.target.value)} />
                </Field>
                <p className="-mt-2 text-xs text-muted">{t('Included with your approve, send back or reject decision.')}</p>
              </Panel>
            )}
          </div>

          {hasDecisionButtons && (
          <DecisionBar note={hasUnsentEdits && !isDeciding ? t('Saving your edits… you can decide in a moment.') : undefined}>
            {showForward && (
              <Button type="button" onClick={handleForward} disabled={cannotDecideYet}>
                {currentStage.require_signature ? t('Approve and sign') : isConsensusStage ? t('Approve Stage') : t('Forward')}
              </Button>
            )}
            {canClaim && (
              <Button type="button" onClick={() => claimMutation.mutate()} disabled={claimMutation.isPending}>
                {t('Claim')}
              </Button>
            )}
            {canResubmit && (
              <Button type="button" onClick={handleResubmit} disabled={resubmitMutation.isPending || isFormLoading}>
                {t('Resubmit')}
              </Button>
            )}
            {showSendBack && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setTargetStageOrder(previousStages[previousStages.length - 1].stage_order);
                  setSendBackComment(comment);
                  setIsSendBackModalOpen(true);
                }}
                disabled={cannotDecideYet}
              >
                {t('Send Back')}
              </Button>
            )}
            {canUnclaim && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => unclaimMutation.mutate()}
                disabled={cannotDecideYet}
              >
                {t('Release / Unclaim')}
              </Button>
            )}
            {showReject && (
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirmReject(true)}
                disabled={cannotDecideYet}
              >
                {t('Reject')}
              </Button>
            )}
            {canCancel && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCancelReason('');
                  setIsCancelModalOpen(true);
                }}
              >
                {t('Cancel Workflow')}
              </Button>
            )}
          </DecisionBar>
          )}

          {detail.contentFormat && (
          <div {...panel('document')} className={`min-w-0 ${show('document')}`}>
            <div className="min-h-[70vh] min-w-0">
              <DocumentPanel
                format={detail.contentFormat}
                title={history?.documentType.name ?? t('Instance')}
                richText={
                  currentContent
                    ? {
                        content: currentContent.content,
                        editable: canEdit,
                        unsavedText,
                        saving: saveContentMutation.isPending,
                        onSave: canEdit ? (content) => saveContentMutation.mutate(content) : undefined,
                      }
                    : undefined
                }
                richTextError={contentError ? t('Failed to load the document. Refresh the page to try again.') : undefined}
                // Who may edit, or what they see, changes with each of these.
                docxQueryKey={[
                  'instanceEditConfig',
                  id,
                  instance.status,
                  instance.stage_entered_at,
                  instance.claimed_by,
                  latestVersionNumber,
                ]}
                // The history says which version is the latest, so the editor waits for it.
                fetchDocxConfig={isHistoryLoading ? undefined : () => getInstanceEditConfig(id)}
                onError={setError}
                onUnsentEditsChange={setHasUnsentEdits}
                lockedMessage={isDeciding ? t('Saving the document before your decision…') : undefined}
              />
            </div>
          </div>
          )}

          {hasDocument && (
          <div {...panel('document')} className={`min-w-0 ${show('document')}`}>
            <Panel
              title={t('Version History')}
              padded={false}
              actions={
                <Button type="button" variant="secondary" onClick={() => setIsDiffModalOpen(true)}>
                  {docIcon}
                  {t('Compare Revisions / Redline Diff')}
                </Button>
              }
            >
              <ul className="divide-y divide-rule">
                {history?.versions.map((version) => (
                  <li key={version.id} className="break-words px-4 py-3">
                    v{version.version_number} — {new Date(version.created_at).toLocaleString(locale())}
                  </li>
                ))}
                {history?.versions.length === 0 && (
                  <li className="px-4 py-3 text-muted">{t('No versions uploaded yet.')}</li>
                )}
              </ul>
            </Panel>
          </div>
          )}
        </div>

        <div className="contents min-w-0 lg:flex lg:flex-col lg:gap-5">
          {instance.status === 'in_progress' && (currentStage?.sla_hours || instance.stage_due_at) && (
            <div {...panel('document')} className={`order-first min-w-0 lg:order-none ${show('document')}`}>
              <Panel
                title={t('Stage SLA Tracking')}
                actions={
                  currentStage?.sla_hours ? (
                    <Badge tone="due">{t('Target: {limit}', { limit: formatLimit(currentStage.sla_hours, workingHours) })}</Badge>
                  ) : undefined
                }
              >
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
                  {instance.stage_entered_at && (
                    <span>{t('Started: {time}', { time: new Date(instance.stage_entered_at).toLocaleTimeString(locale(), timeFormat) })}</span>
                  )}
                  {instance.stage_due_at && (
                    <span>{t('Due: {time}', { time: new Date(instance.stage_due_at).toLocaleTimeString(locale(), timeFormat) })}</span>
                  )}
                </div>
              </Panel>
            </div>
          )}

          {instance.status === 'in_progress' && isConsensusStage && stageApprovals && (
            <div {...panel('document')} className={`order-first min-w-0 lg:order-none ${show('document')}`}>
              <Panel
                title={stageApprovals.consensusType === 'all' ? t('Parallel AND Consensus') : t('Parallel OR Consensus')}
                actions={
                  <Badge tone="consensus">
                    {t('{count} / {total} Approved', { count: stageApprovals.approvedCount, total: stageApprovals.totalRequired })}
                  </Badge>
                }
              >
                <p className="mb-2 text-xs text-muted">
                  {stageApprovals.consensusType === 'all' ? t('All members required') : t('Any 1 member required')}
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-status-consensus-bg">
                  <div
                    className="h-full bg-status-consensus transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((stageApprovals.approvedCount / Math.max(1, stageApprovals.totalRequired)) * 100))}%`,
                    }}
                  />
                </div>

                <ul className="mt-3 divide-y divide-rule">
                  {stageApprovals.eligibleApprovers.map((approver) => (
                    <li key={approver.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Badge tone={approver.hasApproved ? 'approved' : 'due'}>
                          {approver.hasApproved ? '✓' : '⏳'}
                        </Badge>
                        <span className="min-w-0 break-words font-medium">{approver.email}</span>
                        {approver.level && <Badge tone="consensus">{t('Lv {level}', { level: approver.level })}</Badge>}
                      </div>
                      {approver.hasApproved ? (
                        <span className="text-xs font-semibold text-status-approved">
                          {approver.actedByEmail ? t('Approved by {name}', { name: approver.actedByEmail }) : t('Approved')}{' '}
                          {approver.approvedAt
                            ? `(${new Date(approver.approvedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })})`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-xs text-status-due">{t('Pending Approval')}</span>
                      )}
                    </li>
                  ))}
                </ul>

                {hasAlreadyApproved && (
                  <p className="mt-3 rounded-control bg-status-approved-bg px-3 py-2 text-xs font-medium text-status-approved">
                    {t('✓ You have approved this stage. Waiting for remaining required members.')}
                  </p>
                )}
              </Panel>
            </div>
          )}

          {allStages.length > 0 && (
            <div {...panel('document')} className={`min-w-0 ${show('document')}`}>
              <Panel title={t('Stages')}>
                <ol className="flex flex-col gap-2">
                  {allStages.map((s) => {
                    const isCurrent = instance.status === 'in_progress' && s.stage_order === instance.current_stage_order;
                    const isDone =
                      s.applies &&
                      (s.stage_order < instance.current_stage_order ||
                        (instance.status === 'completed' && s.stage_order === instance.current_stage_order));
                    return (
                      <li key={s.id} className="flex min-w-0 items-baseline gap-2">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            isCurrent ? 'bg-accent' : isDone ? 'bg-status-approved' : 'bg-rule'
                          }`}
                          aria-hidden
                        />
                        <span className={`min-w-0 break-words ${isCurrent ? 'font-medium text-ink' : 'text-muted'}`}>
                          {s.stage_order}. {s.name}
                          {s.applies && s.require_signature && !isDone && <span className="block text-xs">{t('Must be signed')}</span>}
                          {!s.applies && (
                            <span className="block text-xs">
                              {t('Not needed here: only when {condition}', {
                                condition: describeConditions(s.conditions!, instance.form_fields),
                              })}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </Panel>
            </div>
          )}

          {instance.signatures.length > 0 && (
            <div {...panel('document')} className={`min-w-0 ${show('document')}`}>
              <Panel title={t('Signatures')} padded={false}>
                <SignatureList signatures={instance.signatures} />
              </Panel>
            </div>
          )}

          <div {...panel('files', true)} className={`min-w-0 ${show('files')}`}>
            <Panel
              title={`${t('Supporting Attachments')} ${attachments && attachments.length > 0 ? `(${attachments.length})` : ''}`}
              padded={false}
              actions={
                instance.status === 'in_progress' && detail.canAddFiles ? (
                  <label className={`${buttonClass('secondary')} cursor-pointer`}>
                    {t('+ Add File')}
                    <input
                      type="file"
                      onChange={handleAttachmentUpload}
                      disabled={uploadAttachmentMutation.isPending}
                      className="hidden"
                    />
                  </label>
                ) : undefined
              }
            >
              {uploadAttachmentMutation.isPending && (
                <p className="px-4 pt-3 text-xs text-muted animate-pulse">{t('Uploading attachment...')}</p>
              )}
              <ul className="divide-y divide-rule">
                {attachments?.map((att) => {
                  const canDelete =
                    instance.status === 'in_progress' &&
                    (att.uploaded_by === decoded?.userId || decoded?.isAdmin);

                  return (
                    <li key={att.id} className="flex min-w-0 flex-col gap-1.5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words font-medium">{att.file_name}</span>
                        <span className="shrink-0 rounded-control bg-canvas px-1.5 py-0.5 font-mono text-xs text-muted">
                          {formatBytes(att.file_size_bytes)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                        <span className="min-w-0 break-words">
                          {att.uploader_name || att.uploader_email || t('User')} • {new Date(att.created_at).toLocaleDateString(locale())}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => downloadAttachment(instance.id, att.id, att.file_name)}
                          >
                            {t('Download')}
                          </Button>
                          {canDelete && (
                            <Button
                              type="button"
                              variant="danger-ghost"
                              onClick={() => setAttachmentToDelete(att)}
                              disabled={deleteAttachmentMutation.isPending}
                            >
                              {t('Delete')}
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
                {(!attachments || attachments.length === 0) && (
                  <li className="px-4 py-3 text-muted">{t('No supporting attachments uploaded yet.')}</li>
                )}
              </ul>
            </Panel>
          </div>

          <div {...panel('activity', true)} className={`flex min-w-0 flex-col gap-5 ${tab === 'activity' ? '' : 'hidden lg:flex'}`}>
            {instanceCommentsError instanceof ApiError && instanceCommentsError.status !== 403 && (
              <InlineError>{t('Could not load comments.')}</InlineError>
            )}
            {instanceComments && (
              <Panel title={t('Comments')} padded={false}>
                <ul className="divide-y divide-rule">
                  {instanceComments.map((c) => (
                    <li key={c.id} className="min-w-0 px-4 py-3">
                      <span className="font-medium">{c.author_name}</span>
                      {' — '}
                      <span className="text-muted">{new Date(c.created_at).toLocaleString(locale())}</span>
                      <p className="mt-1 whitespace-pre-wrap break-words text-body">{c.body}</p>
                    </li>
                  ))}
                  {instanceComments.length === 0 && <li className="px-4 py-3 text-muted">{t('No comments yet.')}</li>}
                </ul>
                <div className="flex gap-2 border-t border-rule p-3">
                  <Input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder={t('Add a comment')}
                    className="min-w-0 flex-1"
                    aria-label={t('Add a comment')}
                  />
                  <Button
                    type="button"
                    onClick={() => addCommentMutation.mutate(commentBody)}
                    disabled={addCommentMutation.isPending || commentBody.trim().length === 0}
                  >
                    {t('Post')}
                  </Button>
                </div>
              </Panel>
            )}

            <Panel title={t('Audit Log')}>
              <AuditTimeline
                entries={history?.auditLog ?? []}
                emptyText={t('No actions recorded yet.')}
                render={(action) => ({
                  action: actionLabel(action.action_type),
                  at: [
                    action.on_behalf_of_name
                      ? t('{person}, on behalf of {name}', { person: action.actor_name ?? '', name: action.on_behalf_of_name })
                      : action.actor_name,
                    new Date(action.created_at).toLocaleString(locale()),
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  note: action.comment ? `"${historyNote(action.action_type, action.comment)}"` : null,
                })}
              />
            </Panel>
          </div>
        </div>
      </div>

      {isSignOpen && (
        <SignSheet
          ticket={ticketLabel}
          error={error}
          loading={forwardMutation.isPending}
          onSubmit={(signing) => {
            setError(null);
            forwardMutation.mutate(signing);
          }}
          onClose={() => {
            setIsSignOpen(false);
            setError(null);
          }}
        />
      )}

      {isResubmitOpen && (
        <ResubmitSheet
          fields={formNow}
          askedBefore={instance.form_fields}
          answersBefore={instance.form_values}
          error={error}
          loading={resubmitMutation.isPending}
          onSubmit={(values) => {
            setError(null);
            resubmitMutation.mutate(values);
          }}
          onClose={() => {
            setIsResubmitOpen(false);
            setError(null);
          }}
        />
      )}

      <ConfirmSheet
        open={confirmReject}
        title={hasDocument ? t('Reject document') : t('Reject request')}
        message={hasDocument ? t('Reject this document? This cannot be undone.') : t('Reject this request? This cannot be undone.')}
        confirmLabel={hasDocument ? t('Reject document') : t('Reject request')}
        destructive
        loading={rejectMutation.isPending}
        onCancel={() => setConfirmReject(false)}
        onConfirm={() => {
          setConfirmReject(false);
          rejectMutation.mutate();
        }}
      />

      <ConfirmSheet
        open={attachmentToDelete !== null}
        title={t('Delete file')}
        message={t('Delete "{name}"? This cannot be undone.', { name: attachmentToDelete?.file_name ?? '' })}
        confirmLabel={t('Delete file')}
        destructive
        loading={deleteAttachmentMutation.isPending}
        onCancel={() => setAttachmentToDelete(null)}
        onConfirm={() => {
          if (attachmentToDelete) {
            deleteAttachmentMutation.mutate(attachmentToDelete.id);
          }
          setAttachmentToDelete(null);
        }}
      />

      <Sheet
        open={isCancelModalOpen}
        title={t('Cancel Workflow Instance')}
        onClose={() => setIsCancelModalOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCancelModalOpen(false)}
              disabled={cancelMutation.isPending}
            >
              {t('Keep Active')}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => cancelMutation.mutate()}
              disabled={cancelMutation.isPending}
            >
              {cancelMutation.isPending ? t('Cancelling...') : t('Confirm Cancellation')}
            </Button>
          </>
        }
      >
        <p className="mb-4 break-words text-muted">
          {t('Are you sure you want to cancel {ticket}? This workflow will be terminated immediately.', { ticket: ticketLabel })}
        </p>
        <Field label={t('Cancellation Reason (Optional)')}>
          <Textarea
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder={t('e.g., Request abandoned or submitted by mistake')}
          />
        </Field>
      </Sheet>

      <Sheet
        open={isSendBackModalOpen}
        title={t('Send Back Document')}
        onClose={() => setIsSendBackModalOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsSendBackModalOpen(false)}
              disabled={sendBackMutation.isPending}
            >
              {t('Cancel')}
            </Button>
            <Button type="button" onClick={() => sendBackMutation.mutate()} disabled={sendBackMutation.isPending}>
              {sendBackMutation.isPending ? t('Sending Back...') : t('Confirm Send Back')}
            </Button>
          </>
        }
      >
        <p className="mb-4 text-muted">{t('Select which previous stage you want to return this document to.')}</p>
        {previousStages.length > 0 && (
          <Field label={t('Target Stage')}>
            <Select
              value={targetStageOrder ?? ''}
              onChange={(e) => setTargetStageOrder(Number(e.target.value))}
            >
              {previousStages.map((s) => (
                <option key={s.id} value={s.stage_order}>
                  {t('Stage {number}: {name}', { number: s.stage_order, name: s.name })}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('Feedback / Reason for Return (Optional)')}>
          <Textarea
            rows={3}
            value={sendBackComment}
            onChange={(e) => setSendBackComment(e.target.value)}
            placeholder={t('Explain what needs to be changed or corrected...')}
          />
        </Field>
      </Sheet>

      <DocumentDiffViewer
        instanceId={id}
        isOpen={isDiffModalOpen}
        onClose={() => setIsDiffModalOpen(false)}
      />
    </div>
  );
}
