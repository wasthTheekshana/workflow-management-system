import { forwardRef, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, useId, cloneElement, isValidElement } from 'react';

const controlBase =
  'block w-full rounded-control border bg-surface px-3 py-2 text-base text-ink placeholder:text-muted sm:text-sm disabled:bg-canvas disabled:text-muted';

const inputSelectControl = `${controlBase} min-h-11 sm:min-h-9`;

function ring(error?: boolean) {
  return error ? 'border-status-overdue' : 'border-rule';
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <input ref={ref} aria-invalid={invalid || undefined} className={`${inputSelectControl} ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Input.displayName = 'Input';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <select ref={ref} aria-invalid={invalid || undefined} className={`${inputSelectControl} ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Select.displayName = 'Select';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  ({ invalid, className = '', ...rest }, ref) => (
    <textarea ref={ref} aria-invalid={invalid || undefined} className={`${controlBase} min-h-24 ${ring(invalid)} ${className}`} {...rest} />
  ),
);
Textarea.displayName = 'Textarea';

/** Label + control + hint/error. Pass exactly one Input/Select/Textarea as child. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<any>, { id, 'aria-describedby': describedBy, invalid: Boolean(error) })
    : children;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block break-words font-medium text-ink">
        {label}
      </label>
      {control}
      {error ? (
        <p id={`${id}-err`} className="mt-1 break-words text-sm text-status-overdue">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 break-words text-sm text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
