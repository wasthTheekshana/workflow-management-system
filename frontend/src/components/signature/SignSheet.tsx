import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getOwnSignature } from '../../api/signature';
import { t } from '../../i18n';
import { Button, Field, InlineError, Input, Sheet, Spinner } from '../ui';
import { SignatureImage } from './SignatureImage';
import { SignaturePad } from './SignaturePad';

export interface Signing {
  password: string;
  // Left out to sign with the saved signature.
  image?: string;
  // Save the picture for next time.
  keep: boolean;
}

interface SignSheetProps {
  ticket: string;
  error: string | null;
  loading: boolean;
  onSubmit: (signing: Signing) => void;
  onClose: () => void;
}

export function SignSheet({ ticket, error, loading, onSubmit, onClose }: SignSheetProps) {
  const formId = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const { data: saved, isLoading } = useQuery({ queryKey: ['ownSignature'], queryFn: getOwnSignature });
  const [isDrawing, setIsDrawing] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [keep, setKeep] = useState(true);
  const [password, setPassword] = useState('');
  const useSaved = Boolean(saved?.image) && !isDrawing;

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (useSaved) onSubmit({ password, keep: false });
    else if (image) onSubmit({ password, image, keep });
  }

  return (
    <Sheet
      open
      title={t('Approve and sign {ticket}', { ticket })}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} loading={loading} disabled={!password || !(useSaved || image)}>
            {loading ? t('Signing…') : t('Approve and sign')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        {error && (
          <div ref={errorRef} className="mb-4">
            <InlineError>{error}</InlineError>
          </div>
        )}
        <p className="mb-1 font-medium text-ink">{t('Your signature')}</p>
        {isLoading ? (
          <Spinner />
        ) : useSaved ? (
          <div className="mb-4">
            <div className="flex min-h-24 items-center justify-center rounded-control border border-rule p-3">
              <SignatureImage image={saved!.image!} />
            </div>
            <Button type="button" variant="ghost" className="mt-1" onClick={() => setIsDrawing(true)}>
              {t('Sign in another way')}
            </Button>
          </div>
        ) : (
          <>
            <SignaturePad onChange={setImage} />
            <label className="mb-4 flex min-h-11 items-center gap-2 sm:min-h-8">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              {t('Keep this signature for next time')}
            </label>
          </>
        )}
        <Field label={t('Your password')} hint={t('To confirm that it is really you. It is the one you sign in with.')}>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </form>
    </Sheet>
  );
}
