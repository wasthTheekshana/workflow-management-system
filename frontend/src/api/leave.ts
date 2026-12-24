import { apiFetch } from './client';
import type { VisibleUser } from './users';

export interface LeaveCover {
  id: string;
  starts_at: string;
  ends_at: string;
  user: VisibleUser;
  delegate: VisibleUser & { is_active: boolean };
}

export interface OwnLeave {
  mine: LeaveCover[];
  covering: LeaveCover[];
}

export interface LeaveInput {
  delegateId: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
}

// `leftWithoutCover`: colleagues this person was covering for in that period.
export interface CreatedLeave {
  id: string;
  starts_at: string;
  ends_at: string;
  leftWithoutCover: VisibleUser[];
}

export function listMyLeave(): Promise<OwnLeave> {
  return apiFetch('/users/me/leave');
}

export function createMyLeave(input: LeaveInput): Promise<CreatedLeave> {
  return apiFetch('/users/me/leave', { method: 'POST', body: JSON.stringify(input) });
}

export function endMyLeave(id: string): Promise<void> {
  return apiFetch(`/users/me/leave/${id}`, { method: 'DELETE' });
}

export function listAllLeave(): Promise<LeaveCover[]> {
  return apiFetch('/admin/leave');
}

export function createLeaveFor(userId: string, input: LeaveInput): Promise<CreatedLeave> {
  return apiFetch('/admin/leave', { method: 'POST', body: JSON.stringify({ ...input, userId }) });
}

export function endLeave(id: string): Promise<void> {
  return apiFetch(`/admin/leave/${id}`, { method: 'DELETE' });
}
