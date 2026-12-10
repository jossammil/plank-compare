import { decode, encode } from './engine.js';

export const asText = value => value == null ? '' :
  typeof value === 'object' ? JSON.stringify(value) : String(value);

export function previewValue(cell) {
  const [, value, formula] = decode(cell);
  return value ?? (formula || null);
}

export function lineTable(text, limit = Infinity) {
  const lines = [];
  for (let start = 0; start < text.length && lines.length < limit;) {
    const end = text.indexOf('\n', start);
    if (end === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, text[end - 1] === '\r' ? end - 1 : end));
    start = end + 1;
  }
  return {
    columns: ['Line', 'Text'],
    rows: lines.map((line, i) => [encode('Integer', i + 1), encode('Text', line)]),
    numbers: lines.map((_, i) => i + 1),
  };
}

export function diffTable(entries) {
  const scores = entries.some(entry => entry.fields.some(field => field[4] != null));
  const rows = entries.flatMap(entry => entry.fields.map(([field, left, right, reason, score]) => [
    encode('Text', entry.status === 'type' ? 'Type only' : entry.status),
    encode('Text', entry.key), encode('Text', field), left, right,
    encode('Integer', entry.original), encode('Integer', entry.output), encode('Text', reason),
    ...(scores ? [encode('Integer', score)] : []),
  ]));
  return {
    columns: ['Status', 'Key', 'Field', 'File 1', 'File 2', 'File 1 row', 'File 2 row', 'Difference',
      ...(scores ? ['Text similarity (%)'] : [])],
    rows,
  };
}

export function textDiffTable(groups) {
  return {
    columns: ['Change', 'File 1 line', 'File 2 line', 'Text'],
    rows: groups.flatMap(group => group.lines.map(line => [
      encode('Text', line.type === 'add' ? 'Added' : line.type === 'del' ? 'Removed' : 'Context'),
      encode('Integer', line.oldNo), encode('Integer', line.newNo), encode('Text', line.text),
    ])),
  };
}

export function issueTable(issues) {
  return {
    columns: ['File', 'Row', 'Key', 'Issue'],
    rows: issues.map(issue => [
      encode('Text', 'File ' + (issue.side + 1)), encode('Integer', issue.number),
      encode('Text', issue.key), encode('Text', issue.reason),
    ]),
  };
}

// The type a column keeps in Plank: true/false and numbers stay typed, and
// anything else is text, so leading zeroes, literal NA values and 64-bit
// identifiers stay as they were written.
function previewType(values) {
  const present = values.filter(value => value !== null);
  if (present.length && present.every(value => typeof value === 'boolean')) return 'boolean';
  if (present.length && present.every(Number.isFinite)) {
    return present.every(Number.isSafeInteger) ? 'integer' : 'number';
  }
  return 'text';
}

// A table for Plank's openTable(): plain values in rows, with a type per column.
export function previewTable(table) {
  const values = table.columns.map((_, index) => table.rows.map(row => previewValue(row[index]) ?? null));
  const types = {};
  const columns = table.columns.map((name, index) => {
    types[name] = previewType(values[index]);
    if (types[name] === 'text') values[index] = values[index].map(value => value === null ? null : asText(value));
    return name;
  });
  return { columns, rows: table.rows.map((_, row) => values.map(column => column[row])), types };
}
