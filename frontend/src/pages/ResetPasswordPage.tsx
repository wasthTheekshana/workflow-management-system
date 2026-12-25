import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../api/auth';
import { ApiError } from '../api/client';
import { AuthLayout } from '../components/AuthLayout';
import { Button, Field, Input, InlineError } from '../components/ui';
import { t } from '../i18n';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError(t('Passwords do not match'));
      return;
    }
    setIsSubmitting(true);
    try {
      await resetPassword(token, newPassword);
      navigate('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Failed to reset password'));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!token) {
    return (
      <AuthLayout
        title={t('Choose a new password')}
        footer={
          <Link to="/forgot-password" className="text-accent hover:underline">
            {t('Request a new link')}
          </Link>
        }
      >
        <InlineError>{t('This reset link is missing its token. Request a new one.')}</InlineError>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('Choose a new password')}>
      <form onSubmit={handleSubmit}>
        {error && <div className="mb-4"><InlineError>{error}</InlineError></div>}
        <Field label={t('New password')}>
          <Input type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </Field>
        <Field label={t('Confirm new password')}>
          <Input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        </Field>
        <Button type="submit" loading={isSubmitting} className="w-full">
          {isSubmitting ? t('Resetting...') : t('Reset password')}
        </Button>
      </form>
    </AuthLayout>
  );
}
