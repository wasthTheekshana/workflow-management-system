const bcrypt = require('bcryptjs');
const AppError = require('./AppError');

// Asks a signed-in person for their password again. The mark on the refusal is
// what passwordLimit counts.
async function assertPassword(password, passwordHash) {
  if (typeof password === 'string' && (await bcrypt.compare(password, passwordHash))) return;
  const refusal = new AppError(400, 'The password is not correct');
  refusal.isWrongPassword = true;
  throw refusal;
}

module.exports = { assertPassword };
