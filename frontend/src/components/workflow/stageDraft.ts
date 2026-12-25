import { t } from '../../i18n';
import type { AdminGroup } from '../../api/groups';
import type { AdminRole } from '../../api/roles';
import type { AdminUser } from '../../api/users';
import type { StageInput, WorkflowStage } from '../../api/workflowTemplates';
import { ConditionsDraft, newKey, readConditions, RouteQuestion, toConditionsDraft } from '../../utils/stageConditions';

export type AssigneeType = 'user' | 'role' | 'group';

// A stage while the workflow is being edited. Only saved ones have an id.
export interface StageDraft {
  key: string;
  id?: string;
  name: string;
  assigneeType: AssigneeType;
  // The person, role or group, depending on the type.
  assigneeId: string;
  groupLevel: string;
  allowedActions: string[];
  slaHours: string;
  escalationUserId: string;
  consensusType: 'single' | 'all' | 'any';
  requireSignature: boolean;
  conditions: ConditionsDraft | null;
}

export interface People {
  users: AdminUser[];
  roles: AdminRole[];
  groups: AdminGroup[];
}

export function newStage(assigneeType: AssigneeType): StageDraft {
  return {
    key: newKey(),
    name: '',
    assigneeType,
    assigneeId: '',
    groupLevel: '',
    allowedActions: ['forward', 'send_back', 'reject'],
    slaHours: '',
    escalationUserId: '',
    consensusType: 'single',
    requireSignature: false,
    conditions: null,
  };
}

export function toStageDraft(stage: WorkflowStage, { users }: People): StageDraft {
  // Someone deactivated since can no longer be told about a late document.
  const canTell = users.some((user) => user.id === stage.escalation_user_id && user.is_active);
  return {
    key: stage.id,
    id: stage.id,
    name: stage.name,
    assigneeType: stage.assignee_type,
    assigneeId: stage.assignee_user_id ?? stage.assignee_role_id ?? stage.assignee_group_id ?? '',
    groupLevel: String(stage.assignee_group_level ?? ''),
    allowedActions: stage.allowed_actions,
    slaHours: String(stage.sla_hours ?? ''),
    escalationUserId: canTell ? stage.escalation_user_id! : '',
    consensusType: stage.consensus_type ?? 'single',
    requireSignature: stage.require_signature,
    conditions: toConditionsDraft(stage.conditions),
  };
}

export function toStageInput(stage: StageDraft, questions: RouteQuestion[]): StageInput {
  const { assigneeType, assigneeId } = stage;
  return {
    id: stage.id,
    name: stage.name.trim(),
    assigneeType,
    assigneeUserId: assigneeType === 'user' ? assigneeId : undefined,
    assigneeRoleId: assigneeType === 'role' ? assigneeId : undefined,
    assigneeGroupId: assigneeType === 'group' ? assigneeId : undefined,
    assigneeGroupLevel: assigneeType === 'group' && stage.groupLevel ? Number(stage.groupLevel) : null,
    allowedActions: stage.allowedActions,
    slaHours: stage.slaHours ? Number(stage.slaHours) : null,
    escalationUserId: stage.slaHours ? stage.escalationUserId || null : null,
    consensusType: stage.consensusType,
    requireSignature: stage.requireSignature,
    conditions: readConditions(stage.conditions, questions).conditions,
  };
}

export const userName = (user: AdminUser) => user.full_name || user.email;

export function assigneeName({ assigneeType, assigneeId, groupLevel }: StageDraft, { users, roles, groups }: People): string | null {
  if (assigneeType === 'user') {
    const user = users.find((candidate) => candidate.id === assigneeId);
    return user ? userName(user) : null;
  }
  if (assigneeType === 'role') {
    const role = roles.find((candidate) => candidate.id === assigneeId);
    return role ? t('Role: {name}', { name: role.name }) : null;
  }
  const group = groups.find((candidate) => candidate.id === assigneeId);
  if (!group) return null;
  return groupLevel
    ? t('Group: {name}, level {level}', { name: group.name, level: groupLevel })
    : t('Group: {name}', { name: group.name });
}

// What still has to be filled in before the workflow can be saved, or null.
export function findProblem(stage: StageDraft, people: People, questions: RouteQuestion[]): string | null {
  if (!stage.name.trim()) return t('Give this stage a name');
  if (!assigneeName(stage, people)) {
    return { user: t('Choose who approves'), role: t('Choose a role'), group: t('Choose a group') }[stage.assigneeType];
  }
  if (stage.assigneeType === 'user' && !people.users.some((user) => user.id === stage.assigneeId && user.is_active)) {
    return t('This person has been deactivated. Choose someone else.');
  }
  if (stage.slaHours && !/^[1-9]\d{0,4}$/.test(stage.slaHours)) return t('The time limit must be a whole number of hours');
  if (!readConditions(stage.conditions, questions).isComplete) return t('Finish the condition');
  return null;
}
