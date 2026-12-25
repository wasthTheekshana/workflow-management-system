import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { getOwnSignature, removeOwnSignature, saveOwnSignature } from '../../api/signature';
import { t } from '../../i18n';
import { Button, InlineError, Panel, Spinner } from '../ui';
import { SignatureImage } from './SignatureImage';
import { SignaturePad } from './SignaturePad';

// The signature someone keeps in their profile, to sign approvals with.
export function SignatureSection() {
  const queryClient = useQueryClient();
  const { data: saved, isLoading, isError } = useQuery({ queryKey: ['ownSignature'], queryFn: getOwnSignature });
  const [isChanging, setIsChanging] = useState(false);
  const [image, setImage] = useState<string | null>(null);

  const change = useMutation({
    mutationFn: async (next: string | null) => {
      if (next) await saveOwnSignature(next);
      else await removeOwnSignature();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['ownSignature'] });
      setIsChanging(false);
      setImage(null);
    },
  });

  return (
    <Panel title={t('Signature')}>
      <p className="mb-4 text-muted">{t('Some approvals must be signed. Keep your signature here, so you do not have to draw it each time.')}</p>
      {isLoading && <Spinner />}
      {isError && <InlineError>{t('Your signature could not be loaded. Refresh the page to try again.')}</InlineError>}
      {change.error && (
        <div className="mb-4">
          <InlineError>{change.error instanceof ApiError ? change.error.message : t('Your signature could not be saved')}</InlineError>
        </div>
      )}
      {saved?.image && !isChanging && (
        <>
          <div className="mb-4 flex min-h-24 items-center justify-center rounded-control border border-rule p-3">
            <SignatureImage image={saved.image} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsChanging(true)}>
              {t('Change signature')}
            </Button>
            <Button type="button" variant="danger-ghost" onClick={() => change.mutate(null)} loading={change.isPending}>
              {t('Remove signature')}
            </Button>
          </div>
        </>
      )}
      {saved && (!saved.image || isChanging) && (
        <>
          <SignaturePad onChange={setImage} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => change.mutate(image)} disabled={!image} loading={change.isPending}>
              {t('Save signature')}
            </Button>
            {isChanging && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setIsChanging(false);
                  setImage(null);
                }}
              >
                {t('Keep the old one')}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
