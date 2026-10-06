import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function ProfileMenu() {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // DecodedToken carries no display name or email, so use a generic label.
  const label = 'Account';
  const initials = label.slice(0, 2).toUpperCase();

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
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent sm:h-9 sm:w-9"
      >
        {initials}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-52 rounded-panel border border-rule bg-surface py-1">
          <div className="truncate px-4 py-2 text-muted">{label}</div>
          <Link role="menuitem" to="/profile" onClick={() => setOpen(false)} className="flex min-h-11 items-center px-4 hover:bg-canvas sm:min-h-9">
            Profile
          </Link>
          <button role="menuitem" onClick={logout} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-canvas sm:min-h-9">
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
