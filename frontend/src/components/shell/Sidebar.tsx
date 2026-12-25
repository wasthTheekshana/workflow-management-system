import { NavLink } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFocusTrap } from '../ui';
import { NAV_GROUPS } from './navConfig';
import { t } from '../../i18n';

const itemClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-control border-l-2 px-3 text-sm focus-visible:ring-offset-ink lg:min-h-9 ${
    isActive
      ? 'border-accent bg-white/10 font-medium text-white'
      : 'border-transparent text-[#C9D2E3] hover:bg-white/5 hover:text-white'
  }`;

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { decoded } = useAuth();
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 py-5 text-base font-semibold text-white">Workflow Engine</div>
      <nav aria-label={t('Main')} className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.filter((g) => !g.adminOnly || decoded?.isAdmin).map((group) => (
          <div key={group.label} className="mb-5">
            <div className="px-3 pb-1 text-xs font-medium text-[#8D9AB5]">{group.label}</div>
            <ul className="space-y-0.5">
              {group.items.filter((item) => !(item.hideForAdmins && decoded?.isAdmin)).map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} className={itemClass} onClick={onNavigate}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

/** Fixed rail on desktop (lg and up). */
export function DesktopSidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-62 bg-ink lg:block">
      <NavContent />
    </aside>
  );
}

/** Slide-in drawer below lg. */
export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(open, ref, onClose);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handle = (e: MediaQueryListEvent) => e.matches && onCloseRef.current();
    if (mq.matches) onCloseRef.current();
    mq.addEventListener('change', handle);
    return () => mq.removeEventListener('change', handle);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t('Navigation')} tabIndex={-1} className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-ink">
        <NavContent onNavigate={onClose} />
      </div>
    </div>
  );
}
