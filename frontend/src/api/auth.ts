import type { Language } from '../i18n';
import { apiFetch } from './client';

export interface DecodedToken {
  userId: string;
  tenantId: string;
  isAdmin: boolean;
}

export function login(email: string, password: string): Promise<{ token: string }> {
  return apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function decodeToken(token: string): DecodedToken | null {
  try {
    const payloadBase64 = token.split('.')[1];
    const payloadJson = atob(payloadBase64.replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(payloadJson);
    return {
      userId: payload.sub,
      tenantId: payload.tenant_id,
      isAdmin: Boolean(payload.is_admin),
    };
  } catch {
    return null;
  }
}

export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return apiFetch('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  return apiFetch('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
}

export interface OwnProfile {
  email: string;
  fullName: string | null;
  // Null for somebody who never chose one.
  language: Language | null;
}

export function getProfile(): Promise<OwnProfile> {
  return apiFetch('/users/me');
}

export function updateProfile(input: { fullName?: string; newPassword?: string; currentPassword?: string; language?: Language }): Promise<unknown> {
  return apiFetch('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
