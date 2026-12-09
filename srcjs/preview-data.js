import { parquetWriteBuffer } from 'hyparquet-writer';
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

function previewColumn(values, name) {
  const present = values.filter(value => value !== null);
  const opts = { name, repetition_type: 'OPTIONAL' };
  if (present.length && present.every(value => typeof value === 'boolean')) {
    return { field: { ...opts, type: 'BOOLEAN' }, data: values };
  }
  if (present.length && present.every(Number.isFinite)) {
    const integer = present.every(value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647);
    return { field: { ...opts, type: integer ? 'INT32' : 'DOUBLE' }, data: values };
  }
  // Keep leading zeroes, literal NA values, and 64-bit identifiers intact.
  return {
    field: { ...opts, type: 'BYTE_ARRAY', converted_type: 'UTF8' },
    data: values.map(value => value === null ? null : asText(value)),
  };
}

export function previewParquet(table) {
  const columns = table.columns.map((name, index) =>
    previewColumn(table.rows.map(row => previewValue(row[index])), name)
  );
  return parquetWriteBuffer({
    schema: [{ name: 'root', num_children: columns.length }, ...columns.map(column => column.field)],
    columnData: columns.map(column => ({ name: column.field.name, data: column.data })),
    statistics: false,
  });
}
