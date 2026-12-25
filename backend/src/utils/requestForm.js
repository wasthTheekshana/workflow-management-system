const crypto = require('crypto');
const AppError = require('./AppError');
const { isRealDate, isStorableText } = require('./validation');

const MAX_FIELDS = 50;
const MAX_OPTIONS = 50;
const MAX_LABEL_LENGTH = 100;
const MAX_HINT_LENGTH = 200;
const MAX_CURRENCY_LENGTH = 10;
// Larger numbers can no longer hold every cent exactly.
const MAX_NUMBER = 999999999999.99;

const text = (maxLength) => (value) => {
  if (typeof value !== 'string' || !isStorableText(value)) return '"{question}" must be plain text';
  return value.trim().length > maxLength ? '"{question}" can have at most {limit} characters' : null;
};

const number = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '"{question}" must be a number';
  return Math.abs(value) > MAX_NUMBER ? '"{question}" is too large' : null;
};

const amount = (value) => {
  const problem = number(value);
  if (problem) return problem;
  if (value < 0) return '"{question}" cannot be below zero';
  return Math.round(value * 100) / 100 === value ? null : '"{question}" can have at most two decimals';
};

const LIMITS = { text: 500, long_text: 5000 };

// What is wrong with an answer, or null.
const CHECKS = {
  text: text(LIMITS.text),
  long_text: text(LIMITS.long_text),
  number,
  amount,
  date: (value) => (isRealDate(value) ? null : '"{question}" must be a date such as 2027-01-31'),
  choice: (value, { options }) => (options.includes(value) ? null : '"{question}" must be one of the options'),
  yes_no: (value) => (typeof value === 'boolean' ? null : '"{question}" must be yes or no'),
};

// `tooLong` says what is wrong, with {limit} in it.
function parseShortText(value, maxLength, tooLong, values) {
  if (typeof value !== 'string' || !isStorableText(value) || value.trim().length > maxLength) {
    throw new AppError(400, tooLong, { ...values, limit: maxLength });
  }
  return value.trim();
}

function parseOptions(options, label) {
  if (!Array.isArray(options) || options.length === 0 || options.length > MAX_OPTIONS) {
    throw new AppError(400, '"{question}" needs between 1 and {limit} options', { question: label, limit: MAX_OPTIONS });
  }
  const parsed = options.map((option) =>
    parseShortText(option, MAX_LABEL_LENGTH, 'Each option of "{question}" must be text of at most {limit} characters', { question: label }),
  );
  if (parsed.includes('')) throw new AppError(400, 'An option of "{question}" is empty', { question: label });
  if (new Set(parsed).size !== parsed.length) throw new AppError(400, '"{question}" has the same option twice', { question: label });
  return parsed;
}

// `current` are the questions the form has now. A question that keeps its id
// stays the same question after it is renamed or moved.
function parseFormFields(input, current = []) {
  if (!Array.isArray(input) || input.length > MAX_FIELDS) {
    throw new AppError(400, 'A form is a list of at most {limit} questions', { limit: MAX_FIELDS });
  }
  const knownIds = new Set(current.map((field) => field.id));
  const labels = new Set();

  return input.map((raw) => {
    const { id, label: rawLabel, type, required, hint = '', currency = '', options } = raw || {};
    const label = parseShortText(rawLabel, MAX_LABEL_LENGTH, 'The name of a question must be text of at most {limit} characters');
    if (!label) throw new AppError(400, 'Every question needs a name');
    if (labels.has(label.toLowerCase())) throw new AppError(400, 'There are two questions named "{question}"', { question: label });
    labels.add(label.toLowerCase());
    if (!Object.hasOwn(CHECKS, type)) {
      throw new AppError(400, `The type of "${label}" must be one of: ${Object.keys(CHECKS).join(', ')}`);
    }

    const field = { id: knownIds.delete(id) ? id : crypto.randomUUID(), label, type, required: required === true };
    const parsedHint = parseShortText(hint, MAX_HINT_LENGTH, 'The hint of "{question}" must be text of at most {limit} characters', { question: label });
    if (parsedHint) field.hint = parsedHint;
    if (type === 'choice') field.options = parseOptions(options, label);
    if (type === 'amount') {
      const parsedCurrency = parseShortText(currency, MAX_CURRENCY_LENGTH, 'The currency of "{question}" must be text of at most {limit} characters', {
        question: label,
      });
      if (parsedCurrency) field.currency = parsedCurrency;
    }
    return field;
  });
}

const isEmpty = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

// Returns the answers by question id, without the empty ones.
function parseFormValues(fields, input) {
  if (fields.length === 0 && input === undefined) return {};
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new AppError(400, 'This request needs its form filled in');
  }
  const asked = new Set(fields.map((field) => field.id));
  if (Object.keys(input).some((id) => !asked.has(id))) {
    throw new AppError(409, 'The form has changed since you opened it. Check your answers and send it again.');
  }

  const answers = new Map(Object.entries(input));
  const values = {};
  for (const field of fields) {
    const value = answers.get(field.id);
    if (isEmpty(value)) {
      if (field.required) throw new AppError(400, '"{question}" needs an answer', { question: field.label });
    } else {
      const problem = CHECKS[field.type](value, field);
      if (problem) throw new AppError(400, problem, { question: field.label, limit: LIMITS[field.type] });
      values[field.id] = typeof value === 'string' ? value.trim() : value;
    }
  }
  return values;
}

// The old answers to questions the form still asks.
function answersStillAsked(fields, values) {
  return Object.fromEntries(fields.filter((field) => Object.hasOwn(values, field.id)).map((field) => [field.id, values[field.id]]));
}

// A request can be only a form, with nothing to open, save or compare.
function assertHasDocument(instance) {
  if (!instance.template_file_version_id) {
    throw new AppError(400, 'This request has no document');
  }
}

module.exports = { parseFormFields, parseFormValues, answersStillAsked, assertHasDocument };
