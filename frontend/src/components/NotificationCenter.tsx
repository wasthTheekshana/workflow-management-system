import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  listNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  InAppNotification,
} from '../api/notifications';
import { formatTicket } from '../utils/ticket';
import { t } from '../i18n';

function formatTimeAgo(isoString: string): string {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSec < 60) return t('Just now');
  if (diffMin < 60) return t('{count}m ago', { count: diffMin });
  if (diffHours < 24) return t('{count}h ago', { count: diffHours });
  if (diffDays === 1) return t('Yesterday');
  return t('{count}d ago', { count: diffDays });
}

export function NotificationCenter() {
  const [isOpen, setIsOpen] = useState(false);
  const [filterUnread, setFilterUnread] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Query unread count with a 15-second polling interval
  const { data: countData } = useQuery({
    queryKey: ['notificationsUnreadCount'],
    queryFn: getUnreadNotificationCount,
    refetchInterval: 15000,
  });

  // Query notification list when popover is open
  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ['notificationsList', filterUnread],
    queryFn: () => listNotifications({ unreadOnly: filterUnread, limit: 40 }),
    enabled: isOpen,
    refetchInterval: isOpen ? 10000 : false,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationAsRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notificationsUnreadCount'] });
      queryClient.invalidateQueries({ queryKey: ['notificationsList'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllNotificationsAsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notificationsUnreadCount'] });
      queryClient.invalidateQueries({ queryKey: ['notificationsList'] });
    },
  });

  const unreadCount = countData?.unreadCount ?? 0;

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  const handleNotificationClick = (notification: InAppNotification) => {
    if (!notification.is_read) {
      markReadMutation.mutate(notification.id);
    }
    setIsOpen(false);
    if (notification.workflow_instance_id) {
      navigate(`/instances/${notification.workflow_instance_id}`);
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={t('Notifications')}
        className="relative flex h-11 w-11 items-center justify-center rounded-full text-body hover:bg-canvas sm:h-9 sm:w-9"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-status-overdue px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-surface animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="fixed inset-x-2 top-14 z-30 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 max-h-[70vh] overflow-y-auto rounded-panel border border-rule bg-surface">
          {/* Panel Header */}
          <div className="flex items-center justify-between border-b border-rule bg-canvas px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-ink">{t('Notifications')}</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                  {t('{count} new', { count: unreadCount })}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button type="button"
                  onClick={() => markAllReadMutation.mutate()}
                  disabled={markAllReadMutation.isPending}
                  className="text-xs font-medium text-accent hover:text-accent-hover hover:underline"
                >
                  {t('Mark all read')}
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex gap-2 border-b border-rule bg-surface px-4 py-1.5 text-xs">
            <button type="button"
              onClick={() => setFilterUnread(false)}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                !filterUnread ? 'bg-canvas font-semibold text-ink' : 'text-muted hover:bg-canvas'
              }`}
            >
              {t('All')}
            </button>
            <button type="button"
              onClick={() => setFilterUnread(true)}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                filterUnread ? 'bg-accent font-semibold text-white' : 'text-muted hover:bg-canvas'
              }`}
            >
              {t('Unread')} {unreadCount > 0 && `(${unreadCount})`}
            </button>
          </div>

          {/* Notifications List */}
          <div className="max-h-96 overflow-y-auto divide-y divide-rule">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-muted">{t('Loading notifications...')}</div>
            ) : notifications.length === 0 ? (
              <div className="space-y-1 p-8 text-center text-xs text-muted">
                <div className="text-xl">🔔</div>
                <div className="font-medium text-body">{t('No notifications')}</div>
                <div className="text-muted">{t("You're all caught up!")}</div>
              </div>
            ) : (
              notifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={`group relative flex items-start gap-3 p-3.5 text-left transition-colors cursor-pointer ${
                    notif.is_read ? 'bg-surface hover:bg-canvas' : 'bg-accent-soft/60 hover:bg-accent-soft'
                  }`}
                >
                  {/* Unread indicator dot */}
                  <div className="pt-1 flex-shrink-0">
                    {!notif.is_read ? (
                      <span className="block h-2 w-2 rounded-full bg-accent ring-2 ring-accent-soft"></span>
                    ) : (
                      <span className="block h-2 w-2 rounded-full bg-rule"></span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <div className="truncate text-xs font-semibold text-ink">
                        {notif.subject}
                      </div>
                      <span className="whitespace-nowrap text-[10px] text-muted">
                        {formatTimeAgo(notif.created_at)}
                      </span>
                    </div>

                    <p className="mt-0.5 line-clamp-2 text-xs text-body">{notif.body}</p>

                    {notif.ticket_number && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="inline-flex items-center rounded bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-body">
                          {formatTicket(notif.ticket_number)}
                        </span>
                        {notif.document_type_name && (
                          <span className="truncate text-[10px] text-muted">
                            {notif.document_type_name}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Mark as read button */}
                  {!notif.is_read && (
                    <button type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markReadMutation.mutate(notif.id);
                      }}
                      title={t('Mark as read')}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 text-muted hover:text-accent rounded transition-opacity"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                      </svg>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

