import { PointerEvent as ReactPointerEvent, RefObject, useEffect, useRef, useState } from 'react';

const START_DISTANCE = 6;
const EDGE = 90;
const SIDE_ROOM = 48;

interface Drag<T> {
  item: T;
  x: number;
  y: number;
  // Where it lands when let go: before the stage at this position. Null
  // outside the flow, where letting go changes nothing.
  slot: number | null;
}

// Drags stages within the flow and new blocks into it, with a mouse, a pen or
// a finger. Stages are the elements with data-stage inside `flowRef`.
export function useFlowDrag<T>(flowRef: RefObject<HTMLElement>, onDrop: (item: T, slot: number) => void) {
  const [drag, setDrag] = useState<Drag<T> | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const wasDragged = useRef(false);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  useEffect(() => () => stop.current?.(), []);

  function slotAt(x: number, y: number): number | null {
    const flow = flowRef.current;
    if (!flow) return null;
    const area = flow.getBoundingClientRect();
    if (y < area.top || y > area.bottom || x < area.left - SIDE_ROOM || x > area.right + SIDE_ROOM) return null;
    const middles = [...flow.querySelectorAll('[data-stage]')].map((stage) => {
      const box = stage.getBoundingClientRect();
      return box.top + box.height / 2;
    });
    return middles.filter((middle) => middle < y).length;
  }

  function begin(event: ReactPointerEvent<HTMLElement>, item: T) {
    if (event.button !== 0 || !event.isPrimary) return;
    stop.current?.();
    const { pointerId, clientX: startX, clientY: startY } = event;
    const pointer = { x: startX, y: startY };
    let isDragging = false;
    let frame = 0;
    wasDragged.current = false;

    const show = () => setDrag({ item, ...pointer, slot: slotAt(pointer.x, pointer.y) });

    // Near the top or bottom of the window the page moves along.
    function scrollAtEdge() {
      const below = pointer.y - (window.innerHeight - EDGE);
      const above = EDGE + 56 - pointer.y;
      const by = below > 0 ? below / 6 : above > 0 ? -above / 6 : 0;
      if (by) {
        window.scrollBy(0, by);
        show();
      }
      frame = requestAnimationFrame(scrollAtEdge);
    }

    function move(moved: PointerEvent) {
      if (moved.pointerId !== pointerId) return;
      pointer.x = moved.clientX;
      pointer.y = moved.clientY;
      if (!isDragging) {
        if (Math.hypot(pointer.x - startX, pointer.y - startY) < START_DISTANCE) return;
        isDragging = true;
        wasDragged.current = true;
        frame = requestAnimationFrame(scrollAtEdge);
      }
      show();
    }

    function finish(ended?: PointerEvent) {
      if (ended && ended.pointerId !== pointerId) return;
      stop.current?.();
      const slot = isDragging && ended?.type === 'pointerup' ? slotAt(pointer.x, pointer.y) : null;
      if (slot !== null) onDropRef.current(item, slot);
    }

    const cancel = (key: KeyboardEvent) => key.key === 'Escape' && finish();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', cancel);
    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', cancel);
      cancelAnimationFrame(frame);
      stop.current = null;
      setDrag(null);
    };
  }

  // The browser sends a click after a drag as well; that one means nothing.
  function isClick() {
    const result = !wasDragged.current;
    wasDragged.current = false;
    return result;
  }

  return { drag, begin, isClick };
}
