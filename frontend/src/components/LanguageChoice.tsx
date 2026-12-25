import { currentLanguage, LANGUAGES, t } from '../i18n';
import { chooseLanguage } from '../i18n/language';

export function LanguageChoice() {
  return (
    <div role="group" aria-label={t('Language')} className="flex flex-wrap justify-center gap-1">
      {LANGUAGES.map(([language, name]) => {
        const isCurrent = language === currentLanguage();
        return (
          <button
            key={language}
            type="button"
            lang={language}
            aria-pressed={isCurrent}
            onClick={() => !isCurrent && chooseLanguage(language)}
            className={`min-h-11 rounded-control px-3 sm:min-h-9 ${
              isCurrent ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-canvas hover:text-ink'
            }`}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
