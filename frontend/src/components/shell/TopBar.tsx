import { useLocation } from 'react-router-dom';
import { NotificationCenter } from '../NotificationCenter';
import { ProfileMenu } from './ProfileMenu';
import { titleForPath } from './navConfig';
import { t } from '../../i18n';

export function TopBar({ onMenu }: { onMenu: () => void }) {
  const { pathname } = useLocation();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-rule bg-surface px-4 lg:px-8">
      <button
        type="button"
        onClick={onMenu}
        aria-label={t('Open navigation')}
        className="-ml-2 flex h-11 w-11 items-center justify-center rounded-control hover:bg-canvas lg:hidden"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
        </svg>
      </button>
      <div className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{titleForPath(pathname)}</div>
      <NotificationCenter />
      <ProfileMenu />
    </header>
  );
}
