import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addWorkflowStage,
  getWorkflowTemplate,
  updateWorkflowStage,
  WorkflowStage,
} from '../../api/workflowTemplates';
import { listUsers } from '../../api/users';
import { listRoles } from '../../api/roles';
import { listGroups } from '../../api/groups';
import { useWorkingHours } from '../../api/workingHours';
import { describeInWorkingDays, formatLimit } from '../../utils/workingHours';
import { ApiError } from '../../api/client';
import { Badge, Button, EmptyState, Field, InlineError, Input, LinkButton, PageHeader, Panel, Select, Spinner } from '../../components/ui';

const ALL_ACTIONS = ['forward', 'send_back', 'reject'] as const;

export function WorkflowTemplateDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { data: workingHours } = useWorkingHours();

  const { data: workflowTemplate, isLoading } = useQuery({
    queryKey: ['workflowTemplate', id],
    queryFn: () => getWorkflowTemplate(id!),
    enabled: Boolean(id),
  });
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: listUsers });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const { data: groups } = useQuery({ queryKey: ['groups'], queryFn: listGroups });

  const [editingStageOrder, setEditingStageOrder] = useState<number | null>(null);
  const [stageOrder, setStageOrder] = useState(1);
  const [stageName, setStageName] = useState('');
  const [assigneeType, setAssigneeType] = useState<'user' | 'role' | 'group'>('user');
  const [assigneeUserId, setAssigneeUserId] = useState('');
  const [assigneeRoleId, setAssigneeRoleId] = useState('');
  const [assigneeGroupId, setAssigneeGroupId] = useState('');
  const [assigneeGroupLevel, setAssigneeGroupLevel] = useState<number | ''>('');
  const [slaHours, setSlaHours] = useState<number | ''>('');
  const [escalationUserId, setEscalationUserId] = useState('');
  const [consensusType, setConsensusType] = useState<'single' | 'all' | 'any'>('single');
  const [allowedActions, setAllowedActions] = useState<string[]>([...ALL_ACTIONS]);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setEditingStageOrder(null);
    setStageName('');
    setAssigneeType('user');
    setAssigneeUserId('');
    setAssigneeRoleId('');
    setAssigneeGroupId('');
    setAssigneeGroupLevel('');
    setSlaHours('');
    setEscalationUserId('');
    setConsensusType('single');
    setAllowedActions([...ALL_ACTIONS]);
  }

  const addStageMutation = useMutation({
    mutationFn: () =>
      addWorkflowStage(id!, {
        stageOrder,
        name: stageName,
        assigneeType,
        assigneeUserId: assigneeType === 'user' ? assigneeUserId : undefined,
        assigneeRoleId: assigneeType === 'role' ? assigneeRoleId : undefined,
        assigneeGroupId: assigneeType === 'group' ? assigneeGroupId : undefined,
        assigneeGroupLevel: assigneeType === 'group' && assigneeGroupLevel ? Number(assigneeGroupLevel) : null,
        allowedActions,
        slaHours: slaHours ? Number(slaHours) : null,
        escalationUserId: slaHours ? escalationUserId || null : null,
        consensusType,
      }),
    onSuccess: () => {
      resetForm();
      setStageOrder((workflowTemplate?.stages.length ?? 0) + 2);
      queryClient.invalidateQueries({ queryKey: ['workflowTemplate', id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to add stage'),
  });

  const updateStageMutation = useMutation({
    mutationFn: () =>
      updateWorkflowStage(id!, editingStageOrder!, {
        name: stageName,
        assigneeType,
        assigneeUserId: assigneeType === 'user' ? assigneeUserId : undefined,
        assigneeRoleId: assigneeType === 'role' ? assigneeRoleId : undefined,
        assigneeGroupId: assigneeType === 'group' ? assigneeGroupId : undefined,
        assigneeGroupLevel: assigneeType === 'group' && assigneeGroupLevel ? Number(assigneeGroupLevel) : null,
        allowedActions,
        slaHours: slaHours ? Number(slaHours) : null,
        escalationUserId: slaHours ? escalationUserId || null : null,
        consensusType,
      }),
    onSuccess: () => {
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['workflowTemplate', id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to update stage'),
  });

  function toggleAction(action: string) {
    setAllowedActions((current) =>
      current.includes(action) ? current.filter((a) => a !== action) : [...current, action],
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (editingStageOrder !== null) {
      updateStageMutation.mutate();
    } else {
      addStageMutation.mutate();
    }
  }

  function startEditingStage(stage: WorkflowStage) {
    setError(null);
    setEditingStageOrder(stage.stage_order);
    setStageName(stage.name);
    setAssigneeType(stage.assignee_type);
    setAssigneeUserId(stage.assignee_user_id ?? '');
    setAssigneeRoleId(stage.assignee_role_id ?? '');
    setAssigneeGroupId(stage.assignee_group_id ?? '');
    setAssigneeGroupLevel(stage.assignee_group_level ?? '');
    setSlaHours(stage.sla_hours ?? '');
    // Someone deactivated since can no longer be chosen.
    const canTell = users?.some((user) => user.id === stage.escalation_user_id && user.is_active);
    setEscalationUserId(canTell ? stage.escalation_user_id! : '');
    setConsensusType(stage.consensus_type ?? 'single');
    setAllowedActions(stage.allowed_actions);
  }

  function escalationLabel(stage: WorkflowStage): string {
    const user = users?.find((u) => u.id === stage.escalation_user_id);
    return user?.is_active ? user.full_name || user.email : 'administrators';
  }

  function assigneeLabel(stage: WorkflowStage): string {
    if (stage.assignee_type === 'user') {
      const user = users?.find((u) => u.id === stage.assignee_user_id);
      return user ? `user: ${user.full_name || user.email}` : 'assigned user';
    }
    if (stage.assignee_type === 'role') {
      const role = roles?.find((r) => r.id === stage.assignee_role_id);
      return role ? `role: ${role.name}` : 'assigned role';
    }
    const group = groups?.find((g) => g.id === stage.assignee_group_id);
    const groupName = group ? group.name : 'assigned group';
    return stage.assignee_group_level
      ? `group: ${groupName} (Lv ${stage.assignee_group_level})`
      : `group: ${groupName}`;
  }

  const isSaving = addStageMutation.isPending || updateStageMutation.isPending;

  if (isLoading) return <Spinner />;
  if (!workflowTemplate) return <InlineError>Workflow template could not be loaded. Refresh to try again.</InlineError>;

  const radioLabel = 'flex min-h-11 items-center gap-2 sm:min-h-0';

  return (
    <div className="min-w-0 max-w-2xl">
      <PageHeader
        title={workflowTemplate.name}
        actions={
          <LinkButton to="/admin/workflow-templates" variant="ghost">
            Back to list
          </LinkButton>
        }
      />

      <div className="space-y-5">
        <Panel title="Stages" padded={false}>
          <p className="border-b border-rule px-4 py-3 text-muted">
            Changes apply to documents started from now on. Documents already running keep the stages they started with; use
            All instances to reassign one of those.
          </p>
          {workflowTemplate.stages.length === 0 ? (
            <EmptyState title="No stages configured yet" />
          ) : (
            <ul className="divide-y divide-rule">
              {workflowTemplate.stages.map((stage) => (
                <li
                  key={stage.id}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="break-words">
                      <span className="font-medium text-ink">
                        {stage.stage_order}. {stage.name}
                      </span>{' '}
                      — {assigneeLabel(stage)} — actions: {stage.allowed_actions.join(', ')}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {stage.consensus_type === 'all' && <Badge tone="consensus">AND Consensus (All Approvers)</Badge>}
                      {stage.consensus_type === 'any' && <Badge tone="consensus">OR Consensus (Any Approver)</Badge>}
                      {stage.sla_hours ? (
                        <Badge tone="progress">
                          SLA: {formatLimit(stage.sla_hours, workingHours)}, then tell {escalationLabel(stage)}
                        </Badge>
                      ) : (
                        <Badge tone="neutral">No SLA</Badge>
                      )}
                    </div>
                  </div>
                  <Button type="button" variant="secondary" onClick={() => startEditingStage(stage)}>
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={editingStageOrder !== null ? `Edit stage ${editingStageOrder}` : 'Add stage'}>
          <form onSubmit={handleSubmit}>
            {editingStageOrder === null && (
              <Field label="Stage order">
                <Input
                  type="number"
                  min={1}
                  required
                  value={stageOrder}
                  onChange={(e) => setStageOrder(Number(e.target.value))}
                />
              </Field>
            )}
            <Field label="Stage name">
              <Input type="text" required value={stageName} onChange={(e) => setStageName(e.target.value)} />
            </Field>
            <div className="mb-4 flex flex-wrap gap-x-4">
              <label className={radioLabel}>
                <input
                  type="radio"
                  name="assigneeType"
                  checked={assigneeType === 'user'}
                  onChange={() => setAssigneeType('user')}
                />
                Assign to user
              </label>
              <label className={radioLabel}>
                <input
                  type="radio"
                  name="assigneeType"
                  checked={assigneeType === 'role'}
                  onChange={() => setAssigneeType('role')}
                />
                Assign to role
              </label>
              <label className={radioLabel}>
                <input
                  type="radio"
                  name="assigneeType"
                  checked={assigneeType === 'group'}
                  onChange={() => setAssigneeType('group')}
                />
                Assign to group
              </label>
            </div>
            {assigneeType === 'user' ? (
              <Field label="User">
                <Select required value={assigneeUserId} onChange={(e) => setAssigneeUserId(e.target.value)}>
                  <option value="">Select a user</option>
                  {users?.filter((user) => user.is_active).map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name ? `${user.full_name} (${user.email})` : user.email}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : assigneeType === 'role' ? (
              <Field label="Role">
                <Select required value={assigneeRoleId} onChange={(e) => setAssigneeRoleId(e.target.value)}>
                  <option value="">Select a role</option>
                  {roles?.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <>
                <Field label="Group">
                  <Select required value={assigneeGroupId} onChange={(e) => setAssigneeGroupId(e.target.value)}>
                    <option value="">Select a group</option>
                    {groups?.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Required Group Level (optional)">
                  <Select
                    value={assigneeGroupLevel}
                    onChange={(e) => setAssigneeGroupLevel(e.target.value ? Number(e.target.value) : '')}
                  >
                    <option value="">Any Level (all group members can claim)</option>
                    <option value={1}>Level 1 (Junior / Staff)</option>
                    <option value={2}>Level 2 (Senior / Reviewer)</option>
                    <option value={3}>Level 3 (Lead / Manager)</option>
                    <option value={4}>Level 4 (Director / Head)</option>
                    <option value={5}>Level 5 (Executive)</option>
                  </Select>
                </Field>
              </>
            )}

            <Field
              label="SLA Target in Hours (optional)"
              hint={`Expected turnaround time for this stage before it is marked overdue. Whoever has to act is reminded when a quarter of the time is left, at most 24 hours of it.${
                workingHours?.enabled
                  ? ` Only working hours count${slaHours ? `, so this is ${describeInWorkingDays(slaHours, workingHours.days)}` : ''}.`
                  : ' Nights and weekends count too, unless you turn on Working hours.'
              }`}
            >
              <Input
                type="number"
                min={1}
                value={slaHours}
                onChange={(e) => setSlaHours(e.target.value ? Number(e.target.value) : '')}
                placeholder="e.g. 24 (leave blank for no SLA)"
              />
            </Field>

            {slaHours !== '' && (
              <Field
                label="If it is overdue, tell"
                hint="This person can open the document while it is late. If they are on leave or are the one who is late, administrators are told instead."
              >
                <Select value={escalationUserId} onChange={(e) => setEscalationUserId(e.target.value)}>
                  <option value="">Administrators</option>
                  {users?.filter((user) => user.is_active).map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name ? `${user.full_name} (${user.email})` : user.email}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field
              label="Consensus Policy"
              hint="Controls whether this stage advances on a single claim, requires unanimous group approval (AND), or accepts the first approval (OR)."
            >
              <Select
                value={consensusType}
                onChange={(e) => setConsensusType(e.target.value as 'single' | 'all' | 'any')}
              >
                <option value="single">Single Assignee (Standard sequential claim & forward)</option>
                <option value="all">AND Consensus (Require ALL eligible approvers to approve)</option>
                <option value="any">OR Consensus (Require ANY single eligible approver to approve)</option>
              </Select>
            </Field>

            <fieldset className="mb-4">
              <legend className="mb-1 font-medium text-ink">Allowed actions</legend>
              <div className="flex flex-wrap gap-x-4">
                {ALL_ACTIONS.map((action) => (
                  <label key={action} className={radioLabel}>
                    <input
                      type="checkbox"
                      checked={allowedActions.includes(action)}
                      onChange={() => toggleAction(action)}
                    />
                    {action}
                  </label>
                ))}
              </div>
            </fieldset>
            {error && <InlineError>{error}</InlineError>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={isSaving}>
                {editingStageOrder !== null ? 'Save changes' : 'Add stage'}
              </Button>
              {editingStageOrder !== null && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    resetForm();
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
