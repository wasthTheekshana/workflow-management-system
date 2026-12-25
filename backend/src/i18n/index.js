const LOCALES = { en: 'en-GB', si: 'si-LK', ta: 'ta-LK' };
const DICTIONARIES = { en: {}, si: require('./si.json'), ta: require('./ta.json') };

const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(DICTIONARIES, value);
const known = (language) => (isLanguage(language) ? language : 'en');

// Returns t('Stage {number}', { number: 2 }) for one language. Texts are
// written in English in the code; one without a translation stays English.
// A value can itself be a text to translate: { text, values }.
function translator(language) {
  const dictionary = DICTIONARIES[known(language)];
  return function t(text, values = {}) {
    const show = (value) => (typeof value?.text === 'string' ? t(value.text, value.values) : String(value));
    return (Object.hasOwn(dictionary, text) ? dictionary[text] : text).replace(/\{(\w+)\}/g, (whole, name) =>
      values[name] === undefined ? whole : show(values[name]),
    );
  };
}

// For dates.
const localeOf = (language) => LOCALES[known(language)];

// The app names its own language in this header with every request.
function languageOf(req) {
  const [language] = String(req.get('accept-language') || '').toLowerCase().split(/[-,;]/);
  return known(language);
}

// Answers with an error in the language of the request.
function sendError(req, res, status, text, values) {
  res.status(status).json({ error: translator(languageOf(req))(text, values) });
}

module.exports = { isLanguage, translator, localeOf, languageOf, sendError };
