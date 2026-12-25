import { t } from '../../i18n';

export interface NavItem {
  to: string;
  label: string;
  // Administrators have a page of their own for the same thing.
  hideForAdmins?: boolean;
}
export interface NavGroup {
  label: string;
  adminOnly?: boolean;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: t('Work'),
    items: [
      { to: '/my-tasks', label: t('My tasks') },
      { to: '/instances/new', label: t('Start document') },
      { to: '/requests', label: t('Find requests'), hideForAdmins: true },
    ],
  },
  {
    label: t('Admin'),
    adminOnly: true,
    items: [
      { to: '/admin/workflow-templates', label: t('Workflows') },
      { to: '/admin/template-files', label: t('Templates') },
      { to: '/admin/document-types', label: t('Document types') },
      { to: '/admin/instances', label: t('All requests') },
      { to: '/admin/groups', label: t('Groups') },
      { to: '/admin/roles', label: t('Roles') },
      { to: '/admin/users', label: t('Users') },
      { to: '/admin/leave', label: t('Leave') },
      { to: '/admin/working-hours', label: t('Working hours') },
      { to: '/admin/analytics', label: t('Analytics') },
    ],
  },
];

const EXTRA_TITLES: Array<[string, string]> = [
  ['/profile', t('Profile')],
  ['/instances/', t('Document')],
];

export function titleForPath(pathname: string): string {
  const exact = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => pathname === i.to || pathname.startsWith(i.to + '/'))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (exact) return exact.label;
  return EXTRA_TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Workflow Engine';
}
