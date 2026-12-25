import { ReactNode } from 'react';
import { t } from '../i18n';
import { LanguageChoice } from './LanguageChoice';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <div className="text-base font-semibold">Workflow Engine</div>
        <div>
          <p className="max-w-sm text-3xl font-semibold leading-tight text-white">
            {t('Documents reviewed, approved and tracked in one place.')}
          </p>
          <p className="mt-4 max-w-sm text-[#C9D2E3]">{t('Every stage has an owner and a deadline, so nothing waits unnoticed.')}</p>
        </div>
        <div className="text-sm text-[#8D9AB5]">DOK Solutions Lanka</div>
      </aside>
      <main className="flex items-center justify-center bg-surface px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-base font-semibold text-ink lg:hidden">Workflow Engine</div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          {subtitle && <p className="mb-6 mt-1 text-muted">{subtitle}</p>}
          {!subtitle && <div className="mb-6" />}
          {children}
          {footer && <div className="mt-6 text-center">{footer}</div>}
          <div className="mt-8 border-t border-rule pt-4">
            <LanguageChoice />
          </div>
        </div>
      </main>
    </div>
  );
}
