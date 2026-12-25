const zlib = require('zlib');
const AppError = require('./AppError');

const PREFIX = 'data:image/png;base64,';
const MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 300 * 1024;
const MAX_WIDTH = 1200;
const MAX_HEIGHT = 600;
const CHANNELS = { 2: 3, 6: 4 };

function* readChunks(file) {
  for (let position = MAGIC.length; position + 12 <= file.length; ) {
    const length = file.readUInt32BE(position);
    const end = position + 12 + length;
    if (end > file.length) return;
    yield { type: file.toString('latin1', position + 4, position + 8), data: file.subarray(position + 8, position + 8 + length) };
    position = end;
  }
}

// The app always sends the kind of PNG a canvas makes. Anything else is
// refused, and so is a picture that unpacks to more than its size says: these
// pictures are opened again whenever a certificate is made.
function isCanvasPng(file) {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) return false;
  const chunks = [...readChunks(file)];
  const [header] = chunks;
  if (header?.type !== 'IHDR' || header.data.length !== 13 || chunks.at(-1).type !== 'IEND') return false;
  const width = header.data.readUInt32BE(0);
  const height = header.data.readUInt32BE(4);
  const [bitDepth, colourType, compression, filter, interlace] = header.data.subarray(8);
  const channels = CHANNELS[colourType];
  if (!width || !height || width > MAX_WIDTH || height > MAX_HEIGHT) return false;
  if (bitDepth !== 8 || !channels || compression || filter || interlace) return false;

  const expected = height * (1 + width * channels);
  try {
    const pixels = Buffer.concat(chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data));
    return zlib.inflateSync(pixels, { maxOutputLength: expected }).length === expected;
  } catch {
    return false;
  }
}

// Reads the picture of a signature from a data URL.
function parseSignatureImage(value) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX) || value.length > MAX_BYTES * 1.4) {
    throw new AppError(400, 'Draw your signature, or choose a picture of it');
  }
  const file = Buffer.from(value.slice(PREFIX.length), 'base64');
  if (file.length > MAX_BYTES || !isCanvasPng(file)) {
    throw new AppError(400, 'This picture cannot be used as a signature');
  }
  return file;
}

const toDataUrl = (image) => PREFIX + image.toString('base64');

module.exports = { parseSignatureImage, toDataUrl };
