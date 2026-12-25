import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { locale, t } from '../../i18n';
import { ApiError } from '../../api/client';
import { AdminInstanceListItem, listStartableDocumentTypes } from '../../api/instances';
import { exportRequests, PAGE_SIZE, RequestFilters, RequestStatus, searchRequests } from '../../api/requests';
import type { AdminUser } from '../../api/users';
import { summarizeAnswers } from '../../utils/form';
import { saveFile } from '../../utils/saveFile';
import { getSlaBadgeInfo } from '../../utils/sla';
import { statusLabel } from '../../utils/status';
import { formatTicket } from '../../utils/ticket';
import { Badge, Button, Column, DataTable, EmptyState, Field, InlineError, Input, PageHeader, Select, Sheet, Spinner, statusTone } from '../ui';
import { useRequestFilters } from './useRequestFilters';

const STATUSES: RequestStatus[] = ['in_progress', 'overdue', 'completed', 'rejected', 'cancelled'];
const TYPING_PAUSE = 350;

interface RequestListProps {
  title: string;
  description: string;
  // For administrators, who can also filter by sender.
  users?: AdminUser[];
  rowActions?: (request: AdminInstanceListItem) => ReactNode;
}

function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const [typed, setTyped] = useState(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => setTyped(value), [value]);
  useEffect(() => {
    if (typed.trim() === value.trim()) return;
    const timer = setTimeout(() => onChangeRef.current(typed.trim()), TYPING_PAUSE);
    return () => clearTimeout(timer);
  }, [typed, value]);
  return (
    <Input
      type="search"
      maxLength={200}
      aria-label={t('Search requests')}
      placeholder={t('Ticket, name, stage or an answer')}
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
    />
  );
}

function MoreFilters({ filters, users, onChange }: { filters: RequestFilters; users?: AdminUser[]; onChange: (changes: RequestFilters) => void }) {
  const { data: documentTypes } = useQuery({ queryKey: ['startableDocumentTypes'], queryFn: listStartableDocumentTypes });
  return (
    <>
      <Field label={t('Document type')}>
        <Select value={filters.documentTypeId ?? ''} onChange={(e) => onChange({ documentTypeId: e.target.value })}>
          <option value="">{t('All document types')}</option>
          {documentTypes?.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </Select>
      </Field>
      {users && (
        <Field label={t('Sent by')}>
          <Select value={filters.createdBy ?? ''} onChange={(e) => onChange({ createdBy: e.target.value })}>
            <option value="">{t('Everyone')}</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.full_name ? `${user.full_name} (${user.email})` : user.email}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label={t('Sent from')}>
        <Input type="date" max={filters.to || '9999-12-31'} value={filters.from ?? ''} onChange={(e) => onChange({ from: e.target.value })} />
      </Field>
      <Field label={t('Sent until')}>
        <Input type="date" min={filters.from} max="9999-12-31" value={filters.to ?? ''} onChange={(e) => onChange({ to: e.target.value })} />
      </Field>
      <Field label={t('Order')}>
        <Select value={filters.sort ?? 'newest'} onChange={(e) => onChange({ sort: e.target.value as RequestFilters['sort'] })}>
          <option value="newest">{t('Newest first')}</option>
          <option value="oldest">{t('Oldest first')}</option>
          <option value="due">{t('Due soonest first')}</option>
        </Select>
      </Field>
    </>
  );
}

const formatDay = (value: string) => new Date(value).toLocaleDateString(locale(), { dateStyle: 'medium' });

function buildColumns(rowActions: RequestListProps['rowActions']): Column<AdminInstanceListItem>[] {
  const columns: Column<AdminInstanceListItem>[] = [
    {
      key: 'request',
      header: t('Request'),
      primary: true,
      cell: (request) => {
        const answers = summarizeAnswers(request.form_fields, request.form_values);
        return (
          <div className="min-w-0 sm:min-w-[12rem]">
            <Link to={`/instances/${request.id}`} className="break-words font-medium text-accent hover:underline">
              {formatTicket(request.ticket_number)} · {request.document_type_name}
            </Link>
            {answers && <p className="mt-0.5 break-words font-normal text-body sm:line-clamp-2">{answers}</p>}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: t('Status'),
      cell: (request) => {
        const sla = getSlaBadgeInfo(request.stage_due_at, request.is_overdue, request.status);
        return (
          <div className="flex flex-col items-end gap-1 sm:items-start">
            <Badge tone={statusTone(request.status)}>{statusLabel(request.status)}</Badge>
            {request.status === 'in_progress' && request.currentStage && <span className="break-words">{request.currentStage.name}</span>}
            {sla && <span className={`w-fit rounded-full px-2 py-0.5 text-xs ${sla.className}`}>{sla.label}</span>}
          </div>
        );
      },
    },
    {
      key: 'sender',
      header: t('Sent by'),
      cell: (request) => (
        <span className="break-words" title={request.creator_email ?? undefined}>
          {request.creator_name || request.creator_email}
        </span>
      ),
    },
    {
      key: 'date',
      header: t('Dates'),
      cell: (request) => (
        <div className="sm:whitespace-nowrap">
          <p>{t('Sent {date}', { date: formatDay(request.created_at) })}</p>
          {request.finished_at && <p className="text-muted">{t('Finished {date}', { date: formatDay(request.finished_at) })}</p>}
        </div>
      ),
    },
  ];
  if (rowActions) {
    columns.push({
      key: 'actions',
      header: t('Actions'),
      align: 'right',
      cell: (request) => <div className="flex flex-wrap justify-end gap-1 lg:flex-nowrap">{rowActions(request)}</div>,
    });
  }
  return columns;
}

export function RequestList({ title, description, users, rowActions }: RequestListProps) {
  const { filters, page, update, clear } = useRequestFilters();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ['requests', filters, page],
    queryFn: () => searchRequests(filters, page),
    placeholderData: keepPreviousData,
  });

  const exportMutation = useMutation({
    mutationFn: () => exportRequests(filters),
    onSuccess: (file) => saveFile(file, `${t('requests')}-${new Date().toLocaleDateString('en-CA')}.xlsx`),
  });

  const pageCount = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  // The last page can empty itself, for example after another filter elsewhere.
  useEffect(() => {
    if (data && !isPlaceholderData && page > pageCount) update({ page: pageCount });
  });

  const extraFilters = [filters.documentTypeId, filters.createdBy, filters.from, filters.to].filter(Boolean).length;
  const isFiltered = extraFilters > 0 || Boolean(filters.q || filters.status);
  const problem = exportMutation.error;
  const statusOptions: [RequestStatus | undefined, string][] = [[undefined, t('All')], ...STATUSES.map((status) => [status, statusLabel(status)] as [RequestStatus, string])];

  return (
    <div className="min-w-0">
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button type="button" variant="secondary" loading={exportMutation.isPending} disabled={!data?.total} onClick={() => exportMutation.mutate()}>
            {exportMutation.isPending ? t('Preparing the file…') : t('Export to Excel')}
          </Button>
        }
      />
      {problem && (
        <div className="mb-4">
          <InlineError>{problem instanceof ApiError ? problem.message : t('The Excel file could not be made. Try again.')}</InlineError>
        </div>
      )}

      <div className="mb-4 rounded-panel border border-rule bg-surface p-3 sm:p-4">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchBox value={filters.q ?? ''} onChange={(q) => update({ q })} />
          </div>
          <Button type="button" variant="secondary" className="lg:hidden" onClick={() => setIsSheetOpen(true)}>
            {extraFilters > 0 ? t('Filters ({count})', { count: extraFilters }) : t('Filters')}
          </Button>
        </div>
        <div className="mt-3 hidden gap-x-3 lg:grid lg:grid-cols-5 [&>*]:mb-0">
          <MoreFilters filters={filters} users={users} onChange={update} />
        </div>
        <div className="-mx-3 mt-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
          {statusOptions.map(([status, label]) => {
            const isActive = filters.status === status;
            const count = data?.counts[status ?? 'all'];
            return (
              <button
                key={status ?? 'all'}
                type="button"
                aria-pressed={isActive}
                onClick={() => update({ status })}
                className={`min-h-11 shrink-0 rounded-full px-3 font-medium sm:min-h-8 ${isActive ? 'bg-accent text-white' : 'bg-canvas text-muted hover:text-ink'}`}
              >
                {label}
                {count !== undefined && <span className={`ml-1.5 ${status === 'overdue' && count > 0 && !isActive ? 'text-status-overdue' : ''}`}>{count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading && <Spinner />}
      {error && <InlineError>{error instanceof ApiError ? error.message : t('The requests could not be loaded. Refresh to try again.')}</InlineError>}
      {data && !error && (
        <div aria-busy={isPlaceholderData} className={isPlaceholderData ? 'opacity-60' : ''}>
          <DataTable
            rows={data.items}
            rowKey={(request) => request.id}
            columns={buildColumns(rowActions)}
            empty={
              <EmptyState
                title={isFiltered ? t('Nothing matches this search') : t('No requests yet')}
                hint={isFiltered ? t('Try fewer words or another filter.') : t('Requests appear here once somebody sends one.')}
                action={
                  isFiltered ? (
                    <Button type="button" variant="secondary" onClick={clear}>
                      {t('Clear filters')}
                    </Button>
                  ) : undefined
                }
              />
            }
          />
          {data.total > 0 && (
            <nav aria-label={t('Pages')} className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-muted">
                {t('{first}–{last} of {total}', {
                  first: (page - 1) * PAGE_SIZE + 1,
                  last: Math.min(page * PAGE_SIZE, data.total),
                  total: data.total,
                })}
              </p>
              {pageCount > 1 && (
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>
                    {t('Previous')}
                  </Button>
                  <Button type="button" variant="secondary" disabled={page >= pageCount} onClick={() => update({ page: page + 1 })}>
                    {t('Next')}
                  </Button>
                </div>
              )}
            </nav>
          )}
        </div>
      )}

      <Sheet
        open={isSheetOpen}
        title={t('Filters')}
        onClose={() => setIsSheetOpen(false)}
        footer={
          <Button type="button" onClick={() => setIsSheetOpen(false)}>
            {data ? t('Show {count} requests', { count: data.total }) : t('Done')}
          </Button>
        }
      >
        <MoreFilters filters={filters} users={users} onChange={update} />
      </Sheet>
    </div>
  );
}
