const { sendError } = require('../i18n');

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err.isAppError) {
    return sendError(req, res, err.statusCode, err.text, err.values);
  }

  console.error(err);
  return sendError(req, res, 500, 'Internal server error');
}

module.exports = errorHandler;
