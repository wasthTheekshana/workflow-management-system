import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './client';

// `day` counts from 0, Sunday. 00:00 as closing time is midnight.
export interface WorkingDay {
  day: number;
  from: string;
  to: string;
}

export interface Holiday {
  date: string;
  name: string;
}

export interface WorkingHours {
  enabled: boolean;
  timeZone: string | null;
  days: WorkingDay[];
  holidays: Holiday[];
}

export const WORKING_HOURS_KEY = ['workingHours'];

export function useWorkingHours() {
  return useQuery({
    queryKey: WORKING_HOURS_KEY,
    queryFn: () => apiFetch<WorkingHours>('/working-hours'),
    staleTime: 60 * 1000,
  });
}

export function saveWorkingHours(input: WorkingHours): Promise<WorkingHours & { movedDocuments: number }> {
  return apiFetch('/admin/working-hours', { method: 'PUT', body: JSON.stringify(input) });
}
