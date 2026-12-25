const JSZip = require('jszip');

const DAY = 24 * 3600 * 1000;
const FIRST_DAY = Date.UTC(1899, 11, 30);
const NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAX_CELL_TEXT = 32767;

// Positions in cellXfs below.
const STYLES = { header: 1, date: 2, moment: 3, amount: 4, number: 0, text: 5 };

function escapeXml(value) {
  return (
    String(value)
      .slice(0, MAX_CELL_TEXT)
      // Characters XML cannot hold; Excel would call the file damaged.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .toWellFormed()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  );
}

// Text is always written as text, so an answer such as =1+1 never runs.
const textCell = (value, style) => `<c t="inlineStr" s="${style}"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;

function writeCell(cell) {
  if (!cell || cell.value === null || cell.value === undefined || cell.value === '') return '<c/>';
  const { type, value } = cell;
  return type === 'text' ? textCell(value, STYLES.text) : `<c s="${STYLES[type]}"><v>${value}</v></c>`;
}

// 2027-01-31 as Excel counts days.
const dateCell = (value) => ({ type: 'date', value: (Date.parse(`${value}T00:00:00Z`) - FIRST_DAY) / DAY });

// A moment as the clock on the wall shows it in `timeZone`; Excel knows no zones.
function momentCell(value, timeZone) {
  if (!value) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(value)
      .map((part) => [part.type, Number(part.value)]),
  );
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return { type: 'moment', value: (local - FIRST_DAY) / DAY };
}

function columnName(index) {
  return index < 26 ? String.fromCharCode(65 + index) : columnName(Math.floor(index / 26) - 1) + columnName(index % 26);
}

// `columns` are { header, width }, `rows` lists of cells such as
// { type: 'amount', value: 1500.5 }; an empty cell can be null.
function buildXlsx({ sheetName, columns, rows }) {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  );
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="${NAMESPACE}" xmlns:r="${RELATIONS}"><sheets><sheet name="${escapeXml(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
  );
  const formats = [
    [0, 0, ''],
    [0, 1, ''],
    [164, 0, ''],
    [165, 0, ''],
    [4, 0, ''],
    [0, 0, '<alignment vertical="top" wrapText="1"/>'],
  ];
  zip.file(
    'xl/styles.xml',
    `${XML}<styleSheet xmlns="${NAMESPACE}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${formats.length}">${formats
      .map(([format, font, inner]) => `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"${inner ? ' applyAlignment="1"' : ''}>${inner}</xf>`)
      .join('')}</cellXfs></styleSheet>`,
  );
  const lines = [
    columns.map((column) => textCell(column.header, STYLES.header)).join(''),
    ...rows.map((row) => row.map(writeCell).join('')),
  ];
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${XML}<worksheet xmlns="${NAMESPACE}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns
      .map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`)
      .join('')}</cols><sheetData>${lines
      .map((line, index) => `<row r="${index + 1}">${line}</row>`)
      .join('')}</sheetData><autoFilter ref="A1:${columnName(columns.length - 1)}${lines.length}"/></worksheet>`,
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { buildXlsx, dateCell, momentCell };
