const { translator } = require('../i18n');

const inEnglish = translator('en');

// An error to tell the user about. Names and numbers in the text are given
// apart, so that it can be translated:
// new AppError(404, 'Version {number} not found', { number })
class AppError extends Error {
  constructor(statusCode, text, values) {
    super(inEnglish(text, values));
    this.statusCode = statusCode;
    this.text = text;
    this.values = values;
    this.isAppError = true;
  }
}

module.exports = AppError;
