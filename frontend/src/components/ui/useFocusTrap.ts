import { RefObject, useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const stack: symbol[] = [];

export function useFocusTrap(active: boolean, containerRef: RefObject<HTMLElement>, onEscape: () => void) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const trapIdRef = useRef<symbol>();

  useEffect(() => {
    if (!active) return;
    const node = containerRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const items = () => Array.from(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (items()[0] ?? node)?.focus();

    const trapId = Symbol('trap');
    trapIdRef.current = trapId;
    stack.push(trapId);

    function onKey(e: KeyboardEvent) {
      if (stack[stack.length - 1] !== trapId) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        escapeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    const isFirstTrap = stack.length === 1;
    const prevOverflow = isFirstTrap ? document.body.style.overflow : null;
    if (isFirstTrap) {
      document.body.style.overflow = 'hidden';
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const index = stack.indexOf(trapId);
      if (index !== -1) {
        stack.splice(index, 1);
      }
      if (isFirstTrap) {
        document.body.style.overflow = prevOverflow ?? '';
      }
      previous?.focus();
    };
  }, [active, containerRef]);
}
