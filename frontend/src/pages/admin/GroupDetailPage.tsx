import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addGroupMember, getGroup, removeGroupMember, updateGroupMemberLevel } from '../../api/groups';
import { listUsers } from '../../api/users';
import { ApiError } from '../../api/client';
import { Button, EmptyState, Field, InlineError, LinkButton, PageHeader, Panel, Select, Spinner } from '../../components/ui';
import { t } from '../../i18n';

export function GroupDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedLevel, setSelectedLevel] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const { data: group, isLoading } = useQuery({
    queryKey: ['group', id],
    queryFn: () => getGroup(id!),
    enabled: Boolean(id),
  });
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: listUsers });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['group', id] });
  }

  const addMutation = useMutation({
    mutationFn: () => addGroupMember(id!, selectedUserId, selectedLevel),
    onSuccess: () => {
      setSelectedUserId('');
      setSelectedLevel(1);
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to add member')),
  });

  const updateLevelMutation = useMutation({
    mutationFn: ({ userId, level }: { userId: string; level: number }) =>
      updateGroupMemberLevel(id!, userId, level),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to update member level')),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => removeGroupMember(id!, userId),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to remove member')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    addMutation.mutate();
  }

  if (isLoading) return <Spinner />;
  if (!group) return <InlineError>{t('Group could not be loaded. Refresh to try again.')}</InlineError>;

  const memberIds = new Set(group.members.map((m) => m.id));
  const availableUsers = users?.filter((u) => u.is_active && !memberIds.has(u.id)) ?? [];

  return (
    <div className="min-w-0 max-w-2xl">
      <PageHeader
        title={group.name}
        actions={
          <LinkButton to="/admin/groups" variant="ghost">
            {t('Back to list')}
          </LinkButton>
        }
      />

      {error && (
        <div className="mb-4">
          <InlineError>{error}</InlineError>
        </div>
      )}

      <div className="space-y-5">
        <Panel title={t('Members')} padded={false}>
          {group.members.length === 0 ? (
            <EmptyState title={t('No members yet')} />
          ) : (
            <ul className="divide-y divide-rule">
              {group.members.map((member) => (
                <li key={member.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 break-words font-medium text-ink">
                    {member.full_name ? `${member.full_name} (${member.email})` : member.email}
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-muted">
                      {t('Level:')}
                      <Select
                        value={member.level}
                        onChange={(e) =>
                          updateLevelMutation.mutate({ userId: member.id, level: Number(e.target.value) })
                        }
                        disabled={updateLevelMutation.isPending}
                        className="w-auto"
                      >
                        <option value={1}>{t('Level 1')}</option>
                        <option value={2}>{t('Level 2')}</option>
                        <option value={3}>{t('Level 3')}</option>
                        <option value={4}>{t('Level 4')}</option>
                        <option value={5}>{t('Level 5')}</option>
                      </Select>
                    </label>
                    <Button
                      type="button"
                      variant="danger-ghost"
                      onClick={() => removeMutation.mutate(member.id)}
                      disabled={removeMutation.isPending}
                    >
                      {t('Remove')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('Add member')}>
          <form onSubmit={handleSubmit}>
            <Field label={t('User')}>
              <Select required value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
                <option value="">{t('Select a user')}</option>
                {availableUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.full_name ? `${user.full_name} (${user.email})` : user.email}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Level')}>
              <Select value={selectedLevel} onChange={(e) => setSelectedLevel(Number(e.target.value))}>
                <option value={1}>{t('Level 1 (Junior / Staff)')}</option>
                <option value={2}>{t('Level 2 (Senior / Reviewer)')}</option>
                <option value={3}>{t('Level 3 (Lead / Manager)')}</option>
                <option value={4}>{t('Level 4 (Director / Head)')}</option>
                <option value={5}>{t('Level 5 (Executive)')}</option>
              </Select>
            </Field>
            <Button type="submit" loading={addMutation.isPending}>
              {t('Add')}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
