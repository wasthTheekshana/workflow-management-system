import type { InstanceSignature } from '../../api/instances';
import { locale, t } from '../../i18n';
import { SignatureImage } from './SignatureImage';

export function SignatureList({ signatures }: { signatures: InstanceSignature[] }) {
  return (
    <ul className="divide-y divide-rule">
      {signatures.map((signature) => (
        <li key={signature.id} className="min-w-0 px-4 py-3">
          <SignatureImage image={signature.image} name={signature.signerName} className={`mb-2 ${signature.isVoided ? 'opacity-40' : ''}`} />
          <p className="break-words font-medium text-ink">
            {signature.onBehalfOfName
              ? t('{person}, on behalf of {name}', { person: signature.signerName, name: signature.onBehalfOfName })
              : signature.signerName}
          </p>
          <p className="break-words text-xs text-muted">
            {signature.stageName} · {new Date(signature.signedAt).toLocaleString(locale())}
          </p>
          {signature.isVoided && (
            <p className="mt-1 text-xs text-status-due">{t('No longer counts, because the request was sent back.')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
