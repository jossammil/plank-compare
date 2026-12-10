import { compareColumns } from './table-diff.js';
import { diffText } from './text-diff.js';
import { shortTextSimilarity } from './similarity.js';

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

const typeCache = new WeakMap();

function columnTypes(table) {
  if (typeCache.has(table)) return typeCache.get(table);
  const types = table.columns.map((_, i) => new Set(
    table.types?.[i] && table.types[i] !== 'Mixed' ? [table.types[i]] : []
  ));
  for (const row of table.rows) row.forEach((cell, i) => {
    if (cell) types[i].add(decode(cell)[0]);
  });
  const columns = Object.fromEntries(table.columns.map((name, i) => [name, [...types[i]].sort().join(' / ') || 'Unspecified']));
  typeCache.set(table, columns);
  return columns;
}

function difference(before, after) {
  const [oldType, oldValue, oldFormula] = decode(before);
  const [newType, newValue, newFormula] = decode(after);
  if (oldFormula !== newFormula) return 'value';
  if (oldValue == null || newValue == null) return oldValue === newValue ? (oldType === newType ? '' : 'type') : 'value';
  if (scalarText(oldValue) === scalarText(newValue)) return oldType === newType ? '' : 'type';
  return 'value';
}

export function availableFields(tables, keys = []) {
  const identifiers = new Set(keys);
  return [...new Set(tables.flatMap(table => table.columns))].filter(name => !identifiers.has(name));
}

function pairedRows(tables, keys) {
  const ids = tables.map(table => keysFor(table, keys));
  const duplicates = ids.map(repeated);
  const issues = [];
  const groups = ids.map((values, side) => {
    const index = new Map();
    values.forEach((id, ordinal) => {
      if (id !== null && !duplicates.some(set => set.has(id))) index.set(id, ordinal);
      else issues.push({
        side, number: tables[side].numbers[ordinal], ordinal,
        key: id === null ? '' : JSON.parse(id).join(' · '),
        reason: id === null ? 'Missing or non-scalar key' :
          duplicates[side].has(id) ? 'Duplicate key' : 'Duplicate key in the other file',
      });
    });
    return index;
  });
  const [left, right] = groups;
  const label = id => keys.length ? JSON.parse(id).join(' · ') : 'Row ' + JSON.parse(id)[0];
  const pairs = Array.from(left, ([id, ordinal]) => {
    const other = right.get(id) ?? null;
    return { indices: [ordinal, other], key: label(id), status: other === null ? 'removed' : 'same' };
  });
  for (const [id, ordinal] of right) {
    if (!left.has(id)) pairs.push({ indices: [null, ordinal], key: label(id), status: 'added' });
  }
  return { pairs, issues };
}

function fieldReader(tables, fields) {
  const indices = tables.map(table => new Map(table.columns.map((field, i) => [field, i])));
  return (row, callback) => {
    const [left, right] = row.indices;
    const a = tables[0].rows[left], b = tables[1].rows[right];
    for (const name of fields) callback(name, a?.[indices[0].get(name)] ?? '', b?.[indices[1].get(name)] ?? '');
  };
}

function rowLocation(tables, row) {
  const [left, right] = row.indices;
  return {
    key: row.key, status: row.status, agreement: row.agreement,
    original: tables[0].numbers[left], output: tables[1].numbers[right],
    ...(row.issue ? { issue: row.issue } : {}),
  };
}

export function allRowEntries(tables, fields, rows, textSimilarity = false) {
  const visit = fieldReader(tables, fields);
  return rows.map(row => {
    const cells = [];
    visit(row, (name, before, after) => {
      const reason = difference(before, after);
      const score = textSimilarity && row.agreement && reason === 'value' ?
        shortTextSimilarity(decode(before), decode(after)) : null;
      cells.push(score === null ? [name, before, after, reason] : [name, before, after, reason, score]);
    });
    return { ...rowLocation(tables, row), fields: cells };
  });
}

const CLOSE_MATCH = 85;

export function compare(tables, keys = [], { fields = null, textSimilarity = false, includeRows = false } = {}) {
  const [original, revised] = tables;
  const columns = compareColumns(original, revised);
  const shared = new Set(columns.common);
  columns.reordered = revised.columns.filter(name => shared.has(name)).some((name, i) => name !== columns.common[i]);
  const types = tables.map(columnTypes);
  columns.types = columns.common.filter(name => types[0][name] !== types[1][name])
    .map(name => ({ name, original: types[0][name], revised: types[1][name] }));

  const available = availableFields(tables, keys);
  if (fields !== null) {
    if (!Array.isArray(fields)) throw new Error('Choose compared fields from the two inputs.');
    const allowed = new Set(available);
    const invalid = fields.filter(field => !allowed.has(field));
    if (invalid.length) throw new Error('Compared fields are missing or used as keys: ' + invalid.join(', '));
  }
  const chosen = fields === null ? available : [...new Set(fields)];
  const { pairs, issues } = pairedRows(tables, keys);
  const visit = fieldReader(tables, chosen);
  const counts = { changed: 0, added: 0, removed: 0, type: 0, same: 0 };
  const agreements = { exact: 0, partial: 0, none: 0, unscored: 0 };
  const entries = [];
  let values = 0, matching = 0, close = 0;
  for (const row of pairs) {
    const paired = row.status === 'same';
    let compared = 0, matches = 0;
    const cells = [];
    visit(row, (name, before, after) => {
      if (!before && !after) return;
      const reason = difference(before, after);
      if (paired) {
        compared++;
        if (reason !== 'value') matches++;
      }
      if (reason) {
        const score = paired && textSimilarity && reason === 'value' ?
          shortTextSimilarity(decode(before), decode(after)) : null;
        cells.push(score === null ? [name, before, after, reason] : [name, before, after, reason, score]);
        // Only near-identical text (typos, small edits) earns partial credit.
        if (score >= CLOSE_MATCH) close += score / 100;
      }
    });
    values += paired ? compared : cells.length;
    if (paired) {
      matching += matches;
      const category = compared === 0 ? 'unscored' : matches === compared ? 'exact' : matches ? 'partial' : 'none';
      row.agreement = { matches, compared, category };
      agreements[category]++;
      row.status = compared !== matches ? 'changed' : cells.length ? 'type' : 'same';
    }
    counts[row.status]++;
    if (row.status !== 'same') entries.push({ ...rowLocation(tables, row), fields: cells });
  }

  const rows = includeRows ? pairs.concat(issues.map(issue => ({
    status: 'issue', key: issue.key || 'Row ' + issue.number, issue: issue.reason,
    indices: issue.side ? [null, issue.ordinal] : [issue.ordinal, null],
  }))) : undefined;
  const percent = share => values ? Math.round(100 * share / values) : null;
  const similarity = { score: percent(matching), values, matching };
  if (textSimilarity) similarity.near = percent(matching + close);
  return {
    keys, fields: chosen, textSimilarity, columns, entries, counts, agreements, similarity,
    paired: counts.same + counts.changed + counts.type,
    different: counts.changed + counts.added + counts.removed,
    issues: issues.map(({ ordinal, ...issue }) => issue),
    rowCounts: tables.map(table => table.rows.length),
    ...(includeRows ? { rows } : {}),
  };
}

export function normalizeDocumentText(text) {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
}

export function compareText(original, revised, { documents = false } = {}) {
  if (documents) {
    original = normalizeDocumentText(original);
    revised = normalizeDocumentText(revised);
  }
  const diff = diffText(original, revised);
  let cursor = 0;
  const groups = diff.hunks.map(({ start, end }) => {
    const skipped = start - cursor;
    cursor = end + 1;
    return { skipped, lines: diff.lines.slice(start, cursor) };
  });
  // Line-match ratio (as in Python's difflib): twice the unchanged lines over all lines in both files.
  const unchanged = diff.lines.length - diff.added - diff.removed;
  const total = 2 * unchanged + diff.added + diff.removed;
  const similarity = total ? Math.round(100 * 2 * unchanged / total) : 100;
  return { added: diff.added, removed: diff.removed, unchanged, similarity, groups, trailing: diff.lines.length - cursor };
}
