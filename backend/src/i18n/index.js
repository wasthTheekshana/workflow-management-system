const DICTIONARIES = { en: {}, si: require('./si.json'), ta: require('./ta.json') };

const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(DICTIONARIES, value);

// Returns t('Stage {number}', { number: 2 }) for one language. Texts are
// written in English in the code; one without a translation stays English.
function translator(language) {
  const dictionary = DICTIONARIES[isLanguage(language) ? language : 'en'];
  return (text, values = {}) =>
    (Object.hasOwn(dictionary, text) ? dictionary[text] : text).replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));
}

// The app names its own language in this header with every request.
function languageOf(req) {
  const [language] = String(req.get('accept-language') || '').toLowerCase().split(/[-,;]/);
  return isLanguage(language) ? language : 'en';
}

module.exports = { isLanguage, translator, languageOf };
