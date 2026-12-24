import { apiFetch } from './client';

export interface AdminRole {
  id: string;
  name: string;
  memberCount: number;
}

export interface RoleMember {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
}

export interface AdminRoleDetail {
  id: string;
  name: string;
  members: RoleMember[];
}

export function listRoles(): Promise<AdminRole[]> {
  return apiFetch('/admin/roles');
}

export function getRole(id: string): Promise<AdminRoleDetail> {
  return apiFetch(`/admin/roles/${id}`);
}

export function createRole(name: string): Promise<{ id: string; name: string }> {
  return apiFetch('/admin/roles', { method: 'POST', body: JSON.stringify({ name }) });
}

export function renameRole(id: string, name: string): Promise<{ id: string; name: string }> {
  return apiFetch(`/admin/roles/${id}`, { method: 'PUT', body: JSON.stringify({ name }) });
}

export function deleteRole(id: string): Promise<void> {
  return apiFetch(`/admin/roles/${id}`, { method: 'DELETE' });
}

export function addRoleMember(id: string, userId: string): Promise<void> {
  return apiFetch(`/admin/roles/${id}/members`, { method: 'POST', body: JSON.stringify({ userId }) });
}

export function removeRoleMember(id: string, userId: string): Promise<void> {
  return apiFetch(`/admin/roles/${id}/members/${userId}`, { method: 'DELETE' });
}
