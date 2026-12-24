const path = require('path');
const mammoth = require('mammoth');
const AppError = require('../utils/AppError');
const { readStoredFile } = require('./fileStorageService');

const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const ZIP_CENTRAL_ENTRY = Buffer.from([0x50, 0x4b, 0x01, 0x02]);

// Sums the declared uncompressed size of every zip entry, so a small upload
// that expands to gigabytes is refused before anything is inflated.
function declaredUncompressedSize(buffer) {
  let total = 0;
  let offset = buffer.indexOf(ZIP_CENTRAL_ENTRY);
  while (offset !== -1 && offset + 28 <= buffer.length) {
    total += buffer.readUInt32LE(offset + 24);
    offset = buffer.indexOf(ZIP_CENTRAL_ENTRY, offset + 4);
  }
  return total;
}

async function extractDocxText(buffer) {
  if (declaredUncompressedSize(buffer) > MAX_UNCOMPRESSED_BYTES) {
    throw new Error('Document is too large to compare');
  }
  const { value } = await mammoth.extractRawText({ buffer });
  // mammoth separates paragraphs with a blank line; one line each reads better.
  return value.replace(/\n{2,}/g, '\n').trim();
}

// Never returns empty text for a file it could not read: the caller would
// then report "no differences" to an approver who is relying on it.
async function readStoredDocumentText(storageKey, label) {
  if (path.extname(storageKey).toLowerCase() !== '.docx') {
    throw new AppError(422, `${label} is not a Word (.docx) file, so its text cannot be compared`);
  }
  try {
    return await extractDocxText(await readStoredFile(storageKey));
  } catch (err) {
    throw new AppError(422, `${label} could not be read, so it cannot be compared`);
  }
}

module.exports = { extractDocxText, readStoredDocumentText };
