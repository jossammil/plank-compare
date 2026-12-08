import { unzipSync, strFromU8 } from 'fflate';
import { encode } from './engine.js';

// Workbook reader adapted from Plank's Excel import. Keep cell types and original row numbers for comparison.
const children = (node, tag) => [...(node?.children ?? [])].filter(child => child.localName === tag);
const child = (node, tag) => children(node, tag)[0];

function excelColumn(index) {
  let label = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label;
  }
  return label;
}

function columnIndex(reference) {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? '';
  return [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function dateStyles(styles) {
  const formats = new Map(children(child(styles, 'numFmts'), 'numFmt').map(node =>
    [Number(node.getAttribute('numFmtId')), node.getAttribute('formatCode')]));
  return children(child(styles, 'cellXfs'), 'xf').map(node => {
    const id = Number(node.getAttribute('numFmtId'));
    if ((id >= 14 && id <= 17) || id === 30) return 'Date';
    if (id === 22) return 'Date and time';
    if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'Time';
    const bare = (formats.get(id) ?? '').replace(/"[^"]*"|\\.|\[(?![hms]+\])[^\]]*\]/gi, '');
    const hasTime = /[hs]/i.test(bare);
    const hasDate = /[dy]/i.test(bare) || (/m/i.test(bare) && !hasTime);
    return hasDate ? (hasTime ? 'Date and time' : 'Date') : hasTime ? 'Time' : null;
  });
}

function serialDate(serial, kind, date1904) {
  const dayMilliseconds = 86_400_000;
  const offset = date1904 ? 24107 : serial < 60 ? 25568 : 25569;
  const date = new Date(Math.round((serial - offset) * dayMilliseconds));
  if (Number.isNaN(date.valueOf())) return String(serial);
  const [normalDay, time] = date.toISOString().split('T');
  const day = !date1904 && Math.floor(serial) === 60 ? '1900-02-29' : normalDay;
  if (kind === 'Date' && time === '00:00:00.000Z') return day;
  if (kind === 'Time' && serial >= 0 && serial < 1) return time.slice(0, -1).replace(/\.000$/, '');
  if (kind === 'Time') return String(serial) + ' days';
  return day + ' ' + time.slice(0, -1).replace(/\.000$/, '');
}

function richText(node) {
  return [...(node?.children ?? [])].map(item => {
    if (item.localName === 't') return item.textContent;
    return item.localName === 'r' ? (child(item, 't')?.textContent ?? '') : '';
  }).join('');
}

function readCell(cell, shared, styles, date1904) {
  const stored = child(cell, 'v')?.textContent ?? null;
  const formulaNode = child(cell, 'f');
  const formula = formulaNode
    ? (formulaNode.textContent ? '=' + formulaNode.textContent : '[shared or generated formula]')
    : '';
  const type = cell.getAttribute('t') || 'n';
  switch (type) {
    case 's': {
      const value = stored === null ? '' : shared[Number(stored)];
      if (value === undefined) throw new Error('A cell refers to a missing shared value.');
      return encode('Text', value || null, formula);
    }
    case 'inlineStr': return encode('Text', richText(child(cell, 'is')) || null, formula);
    case 'str': return encode('Text', stored || null, formula);
    case 'b': return encode('Boolean', stored === null ? null : stored === '1' || stored === 'true', formula);
    case 'e': return encode('Excel error', stored, formula);
    case 'd': {
      if (!stored) return encode('Date', null, formula);
      const date = new Date(stored);
      if (Number.isNaN(date.valueOf())) return encode('Date', stored, formula);
      const iso = date.toISOString();
      const isDate = !stored.includes('T') || iso.endsWith('T00:00:00.000Z');
      return encode(isDate ? 'Date' : 'Date and time',
        isDate ? iso.slice(0, 10) : iso.replace('T', ' ').slice(0, -1).replace(/\.000$/, ''), formula);
    }
    default: {
      if (stored === null || stored === '') return encode('Number', null, formula);
      const value = Number(stored);
      if (!Number.isFinite(value)) return encode('Number', stored, formula);
      const kind = styles[Number(cell.getAttribute('s'))];
      return kind ? encode(kind, serialDate(value, kind, date1904), formula) : encode('Number', value, formula);
    }
  }
}

function makeTable(sheet, shared, styles, date1904) {
  const content = child(sheet, 'sheetData');
  if (!content) throw new Error('The selected worksheet has no cell data.');
  let header = [];
  const data = [];
  let previousNumber = 0;
  let width = 0;
  for (const row of children(content, 'row')) {
    const number = Number(row.getAttribute('r')) || previousNumber + 1;
    previousNumber = number;
    const cells = [];
    let nextColumn = 0;
    for (const cell of children(row, 'c')) {
      const ref = cell.getAttribute('r');
      const index = ref ? columnIndex(ref) : nextColumn;
      if (index < 0 || index >= 16_384) throw new Error('Invalid Excel cell reference.');
      nextColumn = index + 1;
      const value = readCell(cell, shared, styles, date1904);
      if (value) {
        cells[index] = value;
        width = Math.max(width, index + 1);
      }
    }
    if (number === 1) header = cells;
    else if (cells.length) data.push({ number, cells });
  }
  if (!width) return { columns: [], rows: [], numbers: [] };
  const columns = Array.from({ length: width }, (_, index) => {
    const cell = header[index] ? JSON.parse(header[index]) : null;
    return String(cell?.[1] ?? '').trim() || 'Column ' + excelColumn(index) + ' (no header)';
  });
  if (new Set(columns).size !== columns.length) {
    throw new Error('Column headers in row 1 must be distinct. Rename duplicate headings in a copy of this worksheet.');
  }
  return {
    columns,
    rows: data.map(({ cells }) => columns.map((_, index) => cells[index] ?? '')),
    numbers: data.map(({ number }) => number),
  };
}

export function openWorkbook(name, bytes) {
  let files;
  try {
    files = unzipSync(bytes, { filter: file =>
      /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(file.name) });
  } catch {
    throw new Error('This file could not be opened as an Excel workbook. Choose an unencrypted .xlsx or .xlsm file.');
  }
  function xml(path, required = true) {
    if (!files[path]) {
      if (!required) return null;
      throw new Error('A required Excel workbook part is missing.');
    }
    const doc = new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('A workbook part could not be read.');
    return doc.documentElement;
  }
  const workbook = xml('xl/workbook.xml');
  const relations = new Map(children(xml('xl/_rels/workbook.xml.rels'), 'Relationship')
    .filter(rel => (rel.getAttribute('Type') ?? '').endsWith('/worksheet') && rel.getAttribute('TargetMode') !== 'External')
    .map(rel => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const paths = new Map();
  for (const sheet of children(child(workbook, 'sheets'), 'sheet')) {
    const relation = [...sheet.attributes].find(attr => attr.localName === 'id')?.value;
    const path = relations.get(relation);
    if (path) paths.set(sheet.getAttribute('name'), path.startsWith('/') ? path.slice(1) : 'xl/' + path);
  }
  if (!paths.size) throw new Error('No worksheets were found.');
  const date1904 = ['1', 'true'].includes(child(workbook, 'workbookPr')?.getAttribute('date1904'));
  const shared = children(xml('xl/sharedStrings.xml', false), 'si').map(richText);
  const styles = dateStyles(xml('xl/styles.xml', false));
  const tables = new Map();
  return {
    name,
    sheets: [...paths.keys()],
    get(sheet) {
      if (!tables.has(sheet)) tables.set(sheet, makeTable(xml(paths.get(sheet)), shared, styles, date1904));
      return tables.get(sheet);
    },
  };
}
