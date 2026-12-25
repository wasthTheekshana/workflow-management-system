const path = require('path');
const JSZip = require('jszip');
const mammoth = require('mammoth');
const AppError = require('../utils/AppError');
const { readStoredFile } = require('./fileStorageService');

const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

function countUnpackedBytes(entry, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const stream = entry.internalStream('uint8array');
    stream
      .on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          stream.pause();
          reject(new Error('Document is too large to compare'));
        }
      })
      .on('error', reject)
      .on('end', () => resolve(size))
      .resume();
  });
}

// A small upload can unpack to gigabytes and can lie about it in its headers,
// so the real size is counted, piece by piece, before anything is kept.
async function assertReasonableSize(buffer, maxUnpackedBytes) {
  const zip = await JSZip.loadAsync(buffer);
  let remaining = maxUnpackedBytes;
  for (const entry of Object.values(zip.files)) {
    remaining -= await countUnpackedBytes(entry, remaining);
  }
}

async function extractDocxText(buffer, maxUnpackedBytes = MAX_UNCOMPRESSED_BYTES) {
  await assertReasonableSize(buffer, maxUnpackedBytes);
  const { value } = await mammoth.extractRawText({ buffer });
  // mammoth separates paragraphs with a blank line; one line each reads better.
  return value.replace(/\n{2,}/g, '\n').trim();
}

// Never returns empty text for a file it could not read: the caller would
// then report "no differences" to an approver who is relying on it.
async function readStoredDocumentText(storageKey, label) {
  if (path.extname(storageKey).toLowerCase() !== '.docx') {
    throw new AppError(422, '{version} is not a Word (.docx) file, so its text cannot be compared', { version: label });
  }
  try {
    return await extractDocxText(await readStoredFile(storageKey));
  } catch (err) {
    throw new AppError(422, '{version} could not be read, so it cannot be compared', { version: label });
  }
}

module.exports = { extractDocxText, readStoredDocumentText };
