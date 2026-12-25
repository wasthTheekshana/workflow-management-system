import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../api/client';
import { AuthLayout } from '../components/AuthLayout';
import { Button, Field, Input, InlineError } from '../components/ui';
import { t } from '../i18n';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email, password);
      navigate('/my-tasks');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Login failed'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title={t('Sign in')}
      subtitle={t('Use your work email to continue.')}
      footer={
        <Link to="/forgot-password" className="text-accent hover:underline">
          {t('Forgot your password?')}
        </Link>
      }
    >
      <form onSubmit={handleSubmit}>
        {error && <div className="mb-4"><InlineError>{error}</InlineError></div>}
        <Field label={t('Email')}>
          <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('Password')}>
          <Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" loading={isSubmitting} className="w-full">
          {isSubmitting ? t('Signing in...') : t('Sign in')}
        </Button>
      </form>
    </AuthLayout>
  );
}
