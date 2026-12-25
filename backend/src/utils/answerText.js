// Amounts look the same in every language, as they do on paper in Sri Lanka.
const NUMBERS = 'en-GB';

// An answer as people read it, in their language.
function formatAnswer(field, value, t, locale) {
  switch (field.type) {
    case 'amount': {
      const amount = value.toLocaleString(NUMBERS, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return field.currency ? `${field.currency} ${amount}` : amount;
    }
    case 'number':
      return value.toLocaleString(NUMBERS, { maximumFractionDigits: 20 });
    case 'date':
      return new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, { dateStyle: 'long', timeZone: 'UTC' });
    case 'yes_no':
      return value ? t('Yes') : t('No');
    default:
      return value;
  }
}

module.exports = { formatAnswer };
