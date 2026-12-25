export interface NavItem {
  to: string;
  label: string;
}
export interface NavGroup {
  label: string;
  adminOnly?: boolean;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Work',
    items: [
      { to: '/my-tasks', label: 'My tasks' },
      { to: '/instances/new', label: 'Start document' },
    ],
  },
  {
    label: 'Admin',
    adminOnly: true,
    items: [
      { to: '/admin/workflow-templates', label: 'Workflows' },
      { to: '/admin/template-files', label: 'Templates' },
      { to: '/admin/document-types', label: 'Document types' },
      { to: '/admin/instances', label: 'All instances' },
      { to: '/admin/groups', label: 'Groups' },
      { to: '/admin/roles', label: 'Roles' },
      { to: '/admin/users', label: 'Users' },
      { to: '/admin/leave', label: 'Leave' },
      { to: '/admin/working-hours', label: 'Working hours' },
      { to: '/admin/analytics', label: 'Analytics' },
    ],
  },
];

const EXTRA_TITLES: Array<[string, string]> = [
  ['/profile', 'Profile'],
  ['/instances/', 'Document'],
];

export function titleForPath(pathname: string): string {
  const exact = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => pathname === i.to || pathname.startsWith(i.to + '/'))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (exact) return exact.label;
  return EXTRA_TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Workflow Engine';
}
