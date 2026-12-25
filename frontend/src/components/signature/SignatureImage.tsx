import { t } from '../../i18n';

export function SignatureImage({ image, name, className = '' }: { image: string; name?: string; className?: string }) {
  return (
    <img
      src={image}
      alt={name ? t('Signature of {name}', { name }) : t('Your signature')}
      className={`max-h-20 max-w-full object-contain ${className}`}
    />
  );
}
