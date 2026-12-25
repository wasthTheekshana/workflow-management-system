import { ChangeEvent, PointerEvent, useRef, useState } from 'react';
import { t } from '../../i18n';
import { drawPicture, exportInk, PAD } from '../../utils/signatureImage';
import { Button, buttonClass, InlineError } from '../ui';

const INK = '#16223B';

interface SignaturePadProps {
  // The signature as a picture, or null while there is none.
  onChange: (image: string | null) => void;
}

export function SignaturePad({ onChange }: SignaturePadProps) {
  const padRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function pointOf(event: { clientX: number; clientY: number }) {
    const box = padRef.current!.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * PAD.width, y: ((event.clientY - box.top) / box.height) * PAD.height };
  }

  function lineTo(to: { x: number; y: number }) {
    const context = padRef.current!.getContext('2d')!;
    context.strokeStyle = INK;
    context.lineWidth = 6;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(last.current!.x, last.current!.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    last.current = to;
  }

  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setError(null);
    setIsEmpty(false);
    last.current = pointOf(event);
    // A tap leaves a dot.
    lineTo(last.current);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!last.current || !event.isPrimary) return;
    // All the points since the last event, for a smooth line.
    const points = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const point of points.length > 0 ? points : [event]) lineTo(pointOf(point));
  }

  function end() {
    if (!last.current) return;
    last.current = null;
    onChange(exportInk(padRef.current!));
  }

  function clear() {
    padRef.current!.getContext('2d')!.clearRect(0, 0, PAD.width, PAD.height);
    setIsEmpty(true);
    setError(null);
    onChange(null);
  }

  async function choosePicture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      await drawPicture(padRef.current!, file);
    } catch {
      setError(t('This file is not a picture that can be opened.'));
      return;
    }
    const image = exportInk(padRef.current!);
    setIsEmpty(!image);
    if (!image) setError(t('No signature was found in this picture. Use a dark pen on white paper.'));
    onChange(image);
  }

  return (
    <div className="mb-4">
      <div className="relative overflow-hidden rounded-control border border-muted/60 bg-surface">
        <canvas
          ref={padRef}
          width={PAD.width}
          height={PAD.height}
          role="img"
          aria-label={t('Drawing area for your signature')}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="block aspect-[3/1] w-full cursor-crosshair touch-none"
        />
        <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-[22%] border-b border-dashed border-muted/50" />
        {isEmpty && (
          <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-muted">
            {t('Sign here with your finger or mouse')}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={clear} disabled={isEmpty}>
          {t('Clear')}
        </Button>
        <label className={`${buttonClass('secondary')} cursor-pointer focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-2`}>
          {t('Use a picture instead')}
          <input type="file" accept="image/*" onChange={choosePicture} className="sr-only" />
        </label>
      </div>
      {error && (
        <div className="mt-2">
          <InlineError>{error}</InlineError>
        </div>
      )}
    </div>
  );
}
