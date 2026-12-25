import { useEffect, useState } from 'react';

const query = window.matchMedia('(min-width: 1024px)');

// Whether there is room for two columns (Tailwind's lg).
export function useIsWide(): boolean {
  const [isWide, setIsWide] = useState(query.matches);
  useEffect(() => {
    const update = () => setIsWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return isWide;
}
