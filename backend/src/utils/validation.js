const AppError = require('./AppError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function assertUuid(value, fieldName) {
  if (!isUuid(value)) {
    throw new AppError(400, `${fieldName} must be a valid UUID`);
  }
}

function assertRequiredString(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError(400, `${fieldName} is required`);
  }
}

// Returns the zone under its usual name, such as Asia/Colombo.
function parseTimeZone(value) {
  try {
    if (typeof value !== 'string') throw new RangeError();
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new AppError(400, 'Unknown time zone');
  }
}

// Such as 2027-01-31, and a day that exists.
function isRealDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// The database refuses NUL characters and halves of an emoji inside JSON.
function isStorableText(value) {
  return !value.includes('\u0000') && value.isWellFormed();
}

module.exports = { isUuid, assertUuid, assertRequiredString, parseTimeZone, isRealDate, isStorableText };
