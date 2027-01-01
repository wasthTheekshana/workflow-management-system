const bcrypt = require('bcryptjs');
const AppError = require('./AppError');

const PASSWORD_COST = 10;

// A well-formed hash that no password matches. Comparing with it takes as long
// as with a real one.
const HASH_OF_NOBODY = bcrypt.genSaltSync(PASSWORD_COST) + '.'.repeat(31);

const hashPassword = (password) => bcrypt.hash(password, PASSWORD_COST);

// For the login. An unknown person has no hash, but must cost the same time,
// or the answer would tell which emails have an account.
async function passwordMatches(password, passwordHash) {
  const isMatch = await bcrypt.compare(password, passwordHash || HASH_OF_NOBODY);
  return Boolean(passwordHash) && isMatch;
}

// Asks a signed-in person for their password again. The mark on the refusal is
// what passwordLimit counts.
async function assertPassword(password, passwordHash) {
  if (typeof password === 'string' && (await bcrypt.compare(password, passwordHash))) return;
  const refusal = new AppError(400, 'The password is not correct');
  refusal.isWrongPassword = true;
  throw refusal;
}

module.exports = { assertPassword, hashPassword, passwordMatches };
