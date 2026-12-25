import { apiFetch } from './client';

// A picture (PNG) as a data URL, or null when none is saved.
export interface OwnSignature {
  image: string | null;
}

export function getOwnSignature(): Promise<OwnSignature> {
  return apiFetch('/users/me/signature');
}

export function saveOwnSignature(image: string): Promise<OwnSignature> {
  return apiFetch('/users/me/signature', { method: 'PUT', body: JSON.stringify({ image }) });
}

export function removeOwnSignature(): Promise<void> {
  return apiFetch('/users/me/signature', { method: 'DELETE' });
}
