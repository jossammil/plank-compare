import { compareColumns, diffTables } from './table-diff.js';
import { diffText } from './text-diff.js';

export function encode(type, value, formula = '') {
  return value == null && !formula ? '' : JSON.stringify([type, value, formula]);
}

export const decode = cell => cell ? JSON.parse(cell) : [null, null, ''];

function scalarText(value) {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function headers(values) {
  const names = Array.from(values, (name, i) => String(name ?? '').trim() || `Column ${i + 1} (no header)`);
  if (new Set(names).size !== names.length) throw new Error('Column names must be distinct.');
  return names;
}

export function fromColumns(columns, data, types) {
  const names = headers(columns);
  const length = data[0]?.length ?? 0;
  if (data.length !== names.length || types.length !== names.length ||
    data.some(values => !Array.isArray(values) || values.length !== length)) {
    throw new Error('The input could not be read as a rectangular table.');
  }
  const rows = Array.from({ length }, (_, row) => data.map((values, col) => {
    const value = values[row];
    return Array.isArray(value) && types[col] === 'Mixed'
      ? encode(value[0], value[1], value[2])
      : encode(types[col], value);
  }));
  return { columns: names, rows, numbers: rows.map((_, i) => i + 1), types };
}

export function parseDelimited(text, delimiter) {
  text = text.replace(/^\uFEFF/, '');
  const records = [];
  let row = [], field = '', quoted = false, closed = false;
  const pushField = () => { row.push(field); field = ''; closed = false; };
  const pushRow = () => { pushField(); records.push(row); row = []; };
  for (let pos = 0; pos < text.length; pos++) {
    const ch = text[pos];
    if (quoted) {
      if (ch === '"' && text[pos + 1] === '"') { field += '"'; pos++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else field += ch;
    } else if (ch === delimiter) pushField();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[pos + 1] === '\n') pos++;
      pushRow();
    } else if (!field && !closed && ch === '"') quoted = true;
    else if (closed) throw new Error('Unexpected character after a quoted field near record ' + (records.length + 1) + '.');
    else field += ch;
  }
  if (quoted) throw new Error('A quoted field is missing its closing quote.');
  if (field || closed || row.length) pushRow();
  const header = records.shift();
  if (!header) throw new Error('The delimited file is empty.');
  const columns = headers(header);
  const rows = [], numbers = [];
  records.forEach((record, index) => {
    if (record.length === 1 && record[0] === '') return;
    if (record.length !== columns.length) throw new Error(`Expected ${columns.length} fields in record ${index + 2}, found ${record.length}.`);
    rows.push(record.map(value => encode('Text', value === '' ? null : value)));
    numbers.push(index + 2);
  });
  return { columns, rows, numbers, types: columns.map(() => 'Text') };
}

function keysFor(table, keys) {
  if (!keys.length) return table.rows.map((_, index) => JSON.stringify([String(index + 1)]));
  const indices = keys.map(key => table.columns.indexOf(key));
  if (indices.includes(-1)) throw new Error('Selected key columns must be present in both tables.');
  return table.rows.map(row => {
    const values = indices.map(index => decode(row[index])[1]);
    if (values.some(value => value === null || typeof value === 'object' || !String(value).trim())) return null;
    return JSON.stringify(values.map(value => String(value).trim()));
  });
}

function repeated(ids) {
  const seen = new Set(), duplicates = new Set();
  for (const id of ids) {
    if (id === null) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

export function suggestKey(tables, common) {
  const idName = /^(?:(?:mdilog|mdi log|mdi) )?case (?:number|no|id|identifier)$|^capture key$|^id$/;
  return common.find(name => idName.test(name.toLowerCase().replace(/[_./#-]+/g, ' ').trim()) &&
    tables.every(table => {
      const ids = keysFor(table, [name]);
      return !ids.includes(null) && !repeated(ids).size;
    }));
}

function columnTypes(table) {
  const types = table.columns.map((_, i) => new Set(
    table.types?.[i] && table.types[i] !== 'Mixed' ? [table.types[i]] : []
  ));
  for (const row of table.rows) row.forEach((cell, i) => {
    if (cell) types[i].add(decode(cell)[0]);
  });
  return Object.fromEntries(table.columns.map((name, i) => [name, [...types[i]].sort().join(' / ') || 'Unspecified']));
}

function difference(before, after) {
  const [oldType, oldValue, oldFormula] = decode(before);
  const [newType, newValue, newFormula] = decode(after);
  if (oldFormula !== newFormula) return 'value';
  if (oldValue == null || newValue == null) return oldValue === newValue ? (oldType === newType ? '' : 'type') : 'value';
  if (scalarText(oldValue) === scalarText(newValue)) return oldType === newType ? '' : 'type';
  return 'value';
}

export function compare(tables, keys = []) {
  const [original, revised] = tables;
  const columns = compareColumns(original, revised);
  const shared = new Set(columns.common);
  columns.reordered = revised.columns.filter(name => shared.has(name)).some((name, i) => name !== columns.common[i]);
  const types = tables.map(columnTypes);
  columns.types = columns.common.filter(name => types[0][name] !== types[1][name])
    .map(name => ({ name, original: types[0][name], revised: types[1][name] }));

  let internal = '__plank_key__';
  while (tables.some(table => table.columns.includes(internal))) internal += '_';
  const ids = tables.map(table => keysFor(table, keys));
  const duplicates = ids.map(repeated);
  const issues = [];
  const inputs = tables.map((table, side) => {
    const rows = [], numbers = new Map();
    table.rows.forEach((row, index) => {
      const id = ids[side][index];
      const number = table.numbers[index];
      if (id === null || duplicates.some(set => set.has(id))) {
        const reason = id === null ? 'Missing or non-scalar key' : (
          duplicates[side].has(id) ? 'Duplicate key' : 'Duplicate key in the other file'
        );
        issues.push({ side, number, key: id === null ? '' : JSON.parse(id).join(' · '), reason });
      } else {
        const entry = [...row, id];
        rows.push(entry);
        numbers.set(entry, number);
      }
    });
    return { columns: [...table.columns, internal], rows, numbers };
  });

  const diff = diffTables(...inputs, { key: internal });
  const counts = { changed: 0, added: 0, removed: 0, type: 0, same: 0 };
  const entries = [];
  for (const row of diff.rows) {
    const before = name => row.a?.[diff.aIndex[name]] ?? '';
    const after = name => row.b?.[diff.bIndex[name]] ?? '';
    const candidates = row.a && row.b ? [
      ...row.changed, ...columns.removed.filter(before), ...columns.added.filter(after),
    ] : row.a ? original.columns.filter(before) : revised.columns.filter(after);
    const fields = candidates.flatMap(name => {
      const old = before(name), next = after(name), reason = difference(old, next);
      return reason ? [[name, old, next, reason]] : [];
    });
    let status = row.status;
    if (row.a && row.b) status = fields.some(field => field[3] === 'value') ? 'changed' : fields.length ? 'type' : 'same';
    counts[status]++;
    if (status === 'same') continue;
    entries.push({
      status,
      key: keys.length ? JSON.parse(row.key).join(' · ') : 'Row ' + JSON.parse(row.key)[0],
      original: inputs[0].numbers.get(row.a),
      output: inputs[1].numbers.get(row.b),
      fields,
    });
  }
  return { keys, columns, entries, counts, issues, rowCounts: tables.map(table => table.rows.length) };
}

export function compareText(original, revised) {
  const diff = diffText(original, revised);
  let cursor = 0;
  const groups = diff.hunks.map(({ start, end }) => {
    const skipped = start - cursor;
    cursor = end + 1;
    return { skipped, lines: diff.lines.slice(start, cursor) };
  });
  return { added: diff.added, removed: diff.removed, groups, trailing: diff.lines.length - cursor };
}
