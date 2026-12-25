import { apiFetch } from './client';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string | null;
  is_admin: boolean;
  is_active: boolean;
}

export function listUsers(): Promise<AdminUser[]> {
  return apiFetch('/admin/users');
}

export interface CreateUserInput {
  email: string;
  password: string;
  fullName?: string;
  isAdmin?: boolean;
}

export function createUser(input: CreateUserInput): Promise<AdminUser> {
  return apiFetch('/admin/users', { method: 'POST', body: JSON.stringify(input) });
}

export function setUserActive(id: string, isActive: boolean): Promise<AdminUser & { blockedInstanceCount: number }> {
  return apiFetch(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
}

export interface VisibleUser {
  id: string;
  email: string;
  full_name: string | null;
}

export function listVisibleUsers(): Promise<VisibleUser[]> {
  return apiFetch('/users/visible');
}
