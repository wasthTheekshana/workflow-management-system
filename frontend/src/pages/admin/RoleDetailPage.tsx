import { FormEvent, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addRoleMember, getRole, removeRoleMember } from '../../api/roles';
import { listUsers } from '../../api/users';
import { ApiError } from '../../api/client';
import { Badge, Button, EmptyState, Field, InlineError, LinkButton, PageHeader, Panel, Select, Spinner } from '../../components/ui';
import { t } from '../../i18n';

export function RoleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: role, isLoading } = useQuery({
    queryKey: ['role', id],
    queryFn: () => getRole(id!),
    enabled: Boolean(id),
  });
  const { data: users } = useQuery({ queryKey: ['users'], queryFn: listUsers });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['role', id] });
    queryClient.invalidateQueries({ queryKey: ['roles'] });
  }

  const addMutation = useMutation({
    mutationFn: () => addRoleMember(id!, selectedUserId),
    onSuccess: () => {
      setSelectedUserId('');
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to add member')),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => removeRoleMember(id!, userId),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('Failed to remove member')),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    addMutation.mutate();
  }

  if (isLoading) return <Spinner />;
  if (!role) return <InlineError>{t('Role could not be loaded. Refresh to try again.')}</InlineError>;

  const memberIds = new Set(role.members.map((m) => m.id));
  const availableUsers = users?.filter((u) => u.is_active && !memberIds.has(u.id)) ?? [];

  return (
    <div className="min-w-0 max-w-2xl">
      <PageHeader
        title={role.name}
        actions={
          <LinkButton to="/admin/roles" variant="ghost">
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
          {role.members.length === 0 ? (
            <EmptyState title={t('No members yet')} />
          ) : (
            <ul className="divide-y divide-rule">
              {role.members.map((member) => (
                <li key={member.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0 break-words font-medium text-ink">
                    {member.full_name ? `${member.full_name} (${member.email})` : member.email}{' '}
                    {!member.is_active && <Badge tone="neutral">{t('Deactivated')}</Badge>}
                  </span>
                  <Button
                    type="button"
                    variant="danger-ghost"
                    onClick={() => {
                      setError(null);
                      removeMutation.mutate(member.id);
                    }}
                    disabled={removeMutation.isPending}
                  >
                    {t('Remove')}
                  </Button>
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
            <Button type="submit" loading={addMutation.isPending}>
              {t('Add')}
            </Button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
