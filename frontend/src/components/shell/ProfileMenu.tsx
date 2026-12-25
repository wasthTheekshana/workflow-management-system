import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { currentLanguage, LANGUAGES, t } from '../../i18n';
import { chooseLanguage } from '../../i18n/language';

export function ProfileMenu() {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('Account menu')}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent sm:h-9 sm:w-9"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-52 rounded-panel border border-rule bg-surface py-1">
          <Link role="menuitem" to="/profile" onClick={() => setOpen(false)} className="flex min-h-11 items-center px-4 hover:bg-canvas sm:min-h-9">
            {t('Profile')}
          </Link>
          <div role="group" aria-label={t('Language')} className="my-1 border-y border-rule py-1">
            {LANGUAGES.map(([language, name]) => {
              const isCurrent = language === currentLanguage();
              return (
                <button
                  key={language}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isCurrent}
                  lang={language}
                  onClick={() => (isCurrent ? setOpen(false) : chooseLanguage(language))}
                  className={`flex min-h-11 w-full items-center justify-between px-4 text-left hover:bg-canvas sm:min-h-9 ${isCurrent ? 'font-medium text-accent' : ''}`}
                >
                  {name}
                  {isCurrent && <span aria-hidden="true">✓</span>}
                </button>
              );
            })}
          </div>
          <button type="button" role="menuitem" onClick={logout} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-canvas sm:min-h-9">
            {t('Sign out')}
          </button>
        </div>
      )}
    </div>
  );
}
