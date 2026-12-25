export type Language = 'en' | 'si' | 'ta';

// Every text in the app is written in English at the place it is used, and
// that text is the key here. Whatever has no translation is shown in English.
type Dictionary = Record<string, string>;

const LOCALES: Record<Language, string | undefined> = { en: undefined, si: 'si-LK', ta: 'ta-LK' };

const active: { language: Language; dictionary: Dictionary } = { language: 'en', dictionary: {} };

export function activate(language: Language, dictionary: Dictionary) {
  active.language = language;
  active.dictionary = dictionary;
}

// t('Stage {number}', { number: 2 })
export function t(text: string, values?: Record<string, string | number>): string {
  const translated = active.dictionary[text] || text;
  return values ? translated.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole)) : translated;
}

// For dates and numbers. In English the browser's own region decides.
export const locale = () => LOCALES[active.language];
