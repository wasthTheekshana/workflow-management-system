import { apiFetch, apiFetchBlob } from './client';
import type { AdminInstanceListItem } from './instances';

export type RequestStatus = 'in_progress' | 'overdue' | 'completed' | 'rejected' | 'cancelled';

export interface RequestFilters {
  q?: string;
  status?: RequestStatus;
  documentTypeId?: string;
  createdBy?: string;
  // Days such as 2027-01-31, both included.
  from?: string;
  to?: string;
  sort?: 'newest' | 'oldest' | 'due';
}

export interface RequestPage {
  items: AdminInstanceListItem[];
  total: number;
  // For the same filters without the status.
  counts: Record<RequestStatus | 'all', number>;
}

export const PAGE_SIZE = 25;

// A day starts at midnight where the user is.
function startOfDay(day: string, daysLater = 0): string | undefined {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() + daysLater);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function toQuery({ from, to, ...filters }: RequestFilters, extra: Record<string, string>): string {
  const all = { ...filters, from: from && startOfDay(from), to: to && startOfDay(to, 1), ...extra };
  return String(new URLSearchParams(Object.entries(all).filter((entry): entry is [string, string] => Boolean(entry[1]))));
}

export function searchRequests(filters: RequestFilters, page: number): Promise<RequestPage> {
  return apiFetch(`/instances/search?${toQuery(filters, { limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })}`);
}

export function exportRequests(filters: RequestFilters): Promise<Blob> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return apiFetchBlob(`/instances/search/export?${toQuery(filters, { timeZone })}`);
}
