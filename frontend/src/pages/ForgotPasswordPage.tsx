import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestPasswordReset } from '../api/auth';
import { ApiError } from '../api/client';
import { AuthLayout } from '../components/AuthLayout';
import { Button, Field, Input, InlineError } from '../components/ui';
import { t } from '../i18n';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await requestPasswordReset(email);
      setMessage(result.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Failed to request password reset'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title={t('Reset your password')}
      footer={
        <Link to="/login" className="text-accent hover:underline">
          {t('Back to sign in')}
        </Link>
      }
    >
      {message ? (
        <div role="status" className="rounded-control bg-status-approved-bg px-3 py-2 text-status-approved">{message}</div>
      ) : (
        <form onSubmit={handleSubmit}>
          {error && <div className="mb-4"><InlineError>{error}</InlineError></div>}
          <Field label={t('Email')}>
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" loading={isSubmitting} className="w-full">
            {isSubmitting ? t('Sending...') : t('Send reset link')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
