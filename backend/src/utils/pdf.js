const fs = require('fs');
const PDFDocument = require('pdfkit');

const FONT_FILES = [
  // [name, package, subset, characters it is used for]
  ['sinhala', 'noto-sans-sinhala', 'sinhala', /[\u0D80-\u0DFF]/],
  ['tamil', 'noto-sans-tamil', 'tamil', /[\u0B80-\u0BFF]/],
  ['devanagari', 'noto-sans', 'devanagari', /[\u0900-\u097F]/],
  ['cyrillic', 'noto-sans', 'cyrillic', /[\u0400-\u045F\u0490\u0491\u04B0\u04B1]/],
  ['greek', 'noto-sans', 'greek', /[\u0370-\u03FF]/],
  ['latin-ext', 'noto-sans', 'latin-ext', /[\u0100-\u0130\u0132-\u0151\u0154-\u024F\u1E00-\u1E9F]/],
];
const LATIN = ['latin', 'noto-sans', 'latin'];
const WEIGHTS = { regular: 400, bold: 700 };
// Characters that only shape the letters next to them.
const JOINERS = /[\u200C\u200D\uFE00-\uFE0F]/;
// What the latin files hold, besides ordinary ASCII.
const IN_LATIN = /[\u0020-\u007E\u00A0-\u00FF\u0131\u0152\u0153\u02DA\u02DC\u2013\u2014\u2018-\u201A\u201C-\u201E\u2022\u2026\u20AC\u2122]/;

// What people see as one letter, such as a letter with its vowel sign.
const LETTERS = new Intl.Segmenter('en', { granularity: 'grapheme' });

const loaded = new Map();
function loadFont(packageName, subset, weight) {
  const file = `@fontsource/${packageName}/files/${packageName}-${subset}-${WEIGHTS[weight]}-normal.woff`;
  if (!loaded.has(file)) loaded.set(file, fs.readFileSync(require.resolve(file)));
  return loaded.get(file);
}

// Splits text into pieces that one font can show. A character that none of
// them has becomes a question mark instead of disappearing.
function splitByFont(text) {
  const pieces = [];
  for (const raw of text.replace(/\s/g, ' ')) {
    const last = pieces.at(-1);
    if (JOINERS.test(raw)) {
      if (last && last.font !== 'latin') last.text += raw;
      continue;
    }
    const font = FONT_FILES.find(([, , , characters]) => characters.test(raw))?.[0] ?? 'latin';
    const character = font === 'latin' && !IN_LATIN.test(raw) ? '?' : raw;
    if (last?.font === font) last.text += character;
    else pieces.push({ font, text: character });
  }
  return pieces;
}

function createPdf(options) {
  const document = new PDFDocument({ size: 'A4', bufferPages: true, ...options });
  for (const weight of Object.keys(WEIGHTS)) {
    for (const [name, packageName, subset] of [LATIN, ...FONT_FILES]) {
      document.registerFont(`${name}-${weight}`, loadFont(packageName, subset, weight));
    }
  }

  // Draws one line, or only measures it without a position. pdfkit cannot do
  // this: it would put the letters of each font at a different height.
  function setLine(text, { size, weight }, x, baseline) {
    let width = 0;
    document.fontSize(size);
    for (const piece of splitByFont(text)) {
      document.font(`${piece.font}-${weight}`);
      if (x !== undefined) document.text(piece.text, x + width, baseline, { lineBreak: false, baseline: 'alphabetic' });
      width += document.widthOfString(piece.text);
    }
    return width;
  }

  // Splits text into lines that fit.
  function wrap(text, maxWidth, style) {
    const lines = [];
    let line = '';
    let used = 0;
    const endLine = () => {
      lines.push(line.trimEnd());
      line = '';
      used = 0;
    };
    const add = (part) => {
      if (line && used + setLine(part.trimEnd(), style) > maxWidth) endLine();
      line += part;
      used += setLine(part, style);
    };
    for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
      for (const word of paragraph.trimEnd().split(/(?<=\s)(?=\S)/)) {
        if (setLine(word.trimEnd(), style) <= maxWidth) add(word);
        else for (const { segment } of LETTERS.segment(word)) add(segment);
      }
      endLine();
    }
    return lines;
  }

  // Writes text from x and y on, and leaves document.y below it.
  function write(text, x, y, { width, size = 10, weight = 'regular', color = '#3A4658' }) {
    const style = { size, weight };
    const lineHeight = size * 1.5;
    let top = y;
    for (const line of wrap(String(text), width, style)) {
      if (top + lineHeight > document.page.height - document.page.margins.bottom) {
        document.addPage();
        top = document.page.margins.top;
      }
      document.fillColor(color);
      setLine(line, style, x, top + size * 1.1);
      top += lineHeight;
    }
    document.y = top;
  }

  function finish() {
    return new Promise((resolve, reject) => {
      const parts = [];
      document.on('data', (part) => parts.push(part));
      document.on('end', () => resolve(Buffer.concat(parts)));
      document.on('error', reject);
      document.end();
    });
  }

  return { document, wrap, write, finish };
}

module.exports = { createPdf, splitByFont };
