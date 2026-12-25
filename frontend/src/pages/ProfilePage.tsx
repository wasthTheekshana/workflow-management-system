import { FormEvent, useEffect, useState } from 'react';
import { getProfile, updateProfile } from '../api/auth';
import { ApiError } from '../api/client';
import { MyLeaveSection } from '../components/MyLeaveSection';
import { SignatureSection } from '../components/signature/SignatureSection';
import { Button, Field, Input, InlineError, PageHeader, Panel } from '../components/ui';
import { t } from '../i18n';

export function ProfilePage() {
  const [fullName, setFullName] = useState('');
  const [nameMessage, setNameMessage] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSavingName, setIsSavingName] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  useEffect(() => {
    // Without an answer the field stays empty, and a name can still be typed.
    getProfile()
      .then((profile) => setFullName((typed) => typed || (profile.fullName ?? '')))
      .catch(() => {});
  }, []);

  async function handleNameSubmit(event: FormEvent) {
    event.preventDefault();
    setNameError(null);
    setNameMessage(null);
    setIsSavingName(true);
    try {
      await updateProfile({ fullName });
      setNameMessage(t('Display name updated.'));
    } catch (err) {
      setNameError(err instanceof ApiError ? err.message : t('Failed to update display name'));
    } finally {
      setIsSavingName(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);
    if (newPassword !== confirmPassword) {
      setPasswordError(t('Passwords do not match'));
      return;
    }
    setIsSavingPassword(true);
    try {
      await updateProfile({ newPassword, currentPassword });
      setPasswordMessage(t('Password updated.'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : t('Failed to update password'));
    } finally {
      setIsSavingPassword(false);
    }
  }

  return (
    <div className="max-w-xl">
      <PageHeader title={t('Profile')} />
      <div className="space-y-6">
        <Panel title={t('Display name')}>
          <form onSubmit={handleNameSubmit}>
            {nameMessage && (
              <div role="status" className="mb-4 rounded-control bg-status-approved-bg px-3 py-2 text-status-approved">{nameMessage}</div>
            )}
            {nameError && <div className="mb-4"><InlineError>{nameError}</InlineError></div>}
            <Field label={t('Name')}>
              <Input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Button type="submit" loading={isSavingName}>
              {isSavingName ? t('Saving...') : t('Save name')}
            </Button>
          </form>
        </Panel>

        <Panel title={t('Change password')}>
          <form onSubmit={handlePasswordSubmit}>
            {passwordMessage && (
              <div role="status" className="mb-4 rounded-control bg-status-approved-bg px-3 py-2 text-status-approved">{passwordMessage}</div>
            )}
            {passwordError && <div className="mb-4"><InlineError>{passwordError}</InlineError></div>}
            <Field label={t('Current password')}>
              <Input type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </Field>
            <Field label={t('New password')}>
              <Input type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </Field>
            <Field label={t('Confirm new password')}>
              <Input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </Field>
            <Button type="submit" loading={isSavingPassword}>
              {isSavingPassword ? t('Saving...') : t('Save password')}
            </Button>
          </form>
        </Panel>

        <SignatureSection />

        <MyLeaveSection />
      </div>
    </div>
  );
}
