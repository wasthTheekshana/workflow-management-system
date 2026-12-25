import { useSearchParams } from 'react-router-dom';
import type { RequestFilters } from '../../api/requests';

const KEYS = ['q', 'status', 'documentTypeId', 'createdBy', 'from', 'to', 'sort'] as const;

// The filters live in the address, so Back returns to the same list and a
// link to it can be shared.
export function useRequestFilters() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(KEYS.map((key) => [key, params.get(key) || undefined])) as RequestFilters;
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '', 10) || 1);

  function update(changes: Partial<RequestFilters> & { page?: number }) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        // Another filter means another list, which starts at its first page.
        for (const [key, value] of Object.entries({ page: undefined, ...changes })) {
          if (value && value !== 1) next.set(key, String(value));
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }

  return { filters, page, update, clear: () => setParams({}, { replace: true }) };
}
