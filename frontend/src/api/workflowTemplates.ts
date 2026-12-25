import { apiFetch } from './client';
import type { RouteQuestion, StageConditions } from '../utils/stageConditions';

export interface WorkflowTemplate {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface WorkflowStage {
  id: string;
  workflow_template_id: string;
  stage_order: number;
  name: string;
  assignee_type: 'user' | 'role' | 'group';
  assignee_user_id: string | null;
  assignee_role_id: string | null;
  assignee_group_id: string | null;
  assignee_group_level: number | null;
  allowed_actions: string[];
  sla_hours?: number | null;
  // Who hears about an overdue document; administrators when empty.
  escalation_user_id: string | null;
  consensus_type?: 'single' | 'all' | 'any';
  // Approving takes a drawn signature and the password.
  require_signature: boolean;
  // When a request passes this stage; always when null.
  conditions: StageConditions | null;
  created_at: string;
}

export interface WorkflowTemplateDetail extends WorkflowTemplate {
  stages: WorkflowStage[];
  questions: RouteQuestion[];
}

export function listWorkflowTemplates(): Promise<WorkflowTemplate[]> {
  return apiFetch('/admin/workflow-templates');
}

export function getWorkflowTemplate(id: string): Promise<WorkflowTemplateDetail> {
  return apiFetch(`/admin/workflow-templates/${id}`);
}

export function createWorkflowTemplate(name: string): Promise<WorkflowTemplate> {
  return apiFetch('/admin/workflow-templates', { method: 'POST', body: JSON.stringify({ name }) });
}

export interface StageInput {
  // Set for a stage that exists already, so it stays the same one.
  id?: string;
  name: string;
  assigneeType: 'user' | 'role' | 'group';
  assigneeUserId?: string;
  assigneeRoleId?: string;
  assigneeGroupId?: string;
  assigneeGroupLevel: number | null;
  allowedActions: string[];
  slaHours: number | null;
  escalationUserId: string | null;
  consensusType: 'single' | 'all' | 'any';
  requireSignature: boolean;
  conditions: StageConditions | null;
}

// Saves the whole list in this order; stages left out are removed.
export function saveWorkflowStages(
  { id, updated_at }: WorkflowTemplate,
  stages: StageInput[],
): Promise<WorkflowTemplateDetail> {
  return apiFetch(`/admin/workflow-templates/${id}/stages`, {
    method: 'PUT',
    body: JSON.stringify({ stages, expectedUpdatedAt: updated_at }),
  });
}
