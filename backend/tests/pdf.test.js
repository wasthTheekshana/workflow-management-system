const { createPdf, splitByFont } = require('../src/utils/pdf');

describe('writing PDFs in several languages', () => {
  const lines = (text, width = 200) => createPdf().wrap(text, width, { size: 10, weight: 'regular' });

  it('gives every script its own font and keeps joined letters together', () => {
    expect(splitByFont('Sri ශ්‍රී தமிழ்!')).toEqual([
      { font: 'latin', text: 'Sri ' },
      { font: 'sinhala', text: 'ශ්‍රී' },
      { font: 'latin', text: ' ' },
      { font: 'tamil', text: 'தமிழ்' },
      { font: 'latin', text: '!' },
    ]);
  });

  it('shows a question mark for a character it has no font for', () => {
    expect(splitByFont('ok 漢😀').map((piece) => piece.text).join('')).toBe('ok ??');
  });

  it('keeps line breaks, also between languages', () => {
    expect(lines('Hello\nශ්‍රී ලංකා\r\n\nதமிழ்')).toEqual(['Hello', 'ශ්‍රී ලංකා', '', 'தமிழ்']);
  });

  it('starts a new line between words, and inside a word only when it is too long', () => {
    const wrapped = lines('one two three four five six seven eight nine ten eleven twelve');
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.join(' ')).toBe('one two three four five six seven eight nine ten eleven twelve');
    const long = lines('ශ්‍රී'.repeat(60));
    expect(long.length).toBeGreaterThan(1);
    expect(long.every((line) => /^(ශ්‍රී)+$/.test(line))).toBe(true);
  });

  it('continues on a new page', () => {
    const { document, write } = createPdf({ margin: 50 });
    write(Array(100).fill('line').join('\n'), 50, 50, { width: 200 });
    expect(document.bufferedPageRange().count).toBe(3);
  });
});
