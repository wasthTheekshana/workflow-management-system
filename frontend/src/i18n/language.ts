import { getProfile, updateProfile } from '../api/auth';
import { activate, Language, LANGUAGES } from '.';

const LANGUAGE_KEY = 'workflow_engine_language';
// Set while a choice made in this browser still has to reach the server.
const UNSAVED_KEY = 'workflow_engine_language_unsaved';

const known = (value: string | null | undefined) => LANGUAGES.find(([language]) => language === value)?.[0];

// The language chosen in this browser, otherwise the first of the browser's
// own languages that the app has.
function readLanguage(): Language {
  const chosen = known(localStorage.getItem(LANGUAGE_KEY));
  const fromBrowser = navigator.languages.map((tag) => known(tag.toLowerCase().split('-')[0])).find(Boolean);
  return chosen ?? fromBrowser ?? 'en';
}

const DICTIONARIES = {
  en: async () => ({}),
  si: async () => (await import('./si.json')).default,
  ta: async () => (await import('./ta.json')).default,
};

// Runs before the app itself is loaded, because texts are looked up while its
// modules load. That is also why another language needs a page reload.
export async function startLanguage() {
  const language = readLanguage();
  try {
    activate(language, await DICTIONARIES[language]());
    document.documentElement.lang = language;
  } catch {
    // The translations could not be loaded, so the app stays in English.
  }
}

export function chooseLanguage(language: Language) {
  localStorage.setItem(LANGUAGE_KEY, language);
  localStorage.setItem(UNSAVED_KEY, 'yes');
  window.location.reload();
}

// The server keeps each person's language for their emails and for their other
// devices. A choice just made here goes there; otherwise theirs is used here.
export async function syncLanguage() {
  const here = readLanguage();
  const { language: saved } = await getProfile();
  if (localStorage.getItem(UNSAVED_KEY) || (!saved && here !== 'en')) {
    await updateProfile({ language: here });
    localStorage.removeItem(UNSAVED_KEY);
  } else if (saved && saved !== here) {
    localStorage.setItem(LANGUAGE_KEY, saved);
    window.location.reload();
  }
}
