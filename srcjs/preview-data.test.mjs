import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDelimited, decode, encode } from './engine.js';
import { lineTable, previewTable } from './preview-data.js';
import { diffText, splitLines } from './text-diff.js';

test('Plank handoff keeps IDs, literal NA, and multiline values', () => {
  const input = parseDelimited('id,value\n00001,NA\n9007199254740993,"First\nsecond"', ',');
  assert.deepEqual(previewTable(input), {
    columns: ['id', 'value'],
    rows: [['00001', 'NA'], ['9007199254740993', 'First\nsecond']],
    types: { id: 'text', value: 'text' },
  });
  assert.deepEqual(previewTable({ columns: ['id'], rows: [] }), { columns: ['id'], rows: [], types: { id: 'text' } });
});

test('Plank handoff keeps numbers and true/false typed', () => {
  const input = {
    columns: ['n', 'x', 'ok'],
    rows: [
      [encode('Integer', 1), encode('Number', 1.5), encode('Boolean', true)],
      [encode('Integer', 2), '', encode('Boolean', false)],
    ],
  };
  const table = previewTable(input);
  assert.deepEqual(table.types, { n: 'integer', x: 'number', ok: 'boolean' });
  assert.deepEqual(table.rows, [[1, 1.5, true], [2, null, false]]);
});

test('text preview can stop after five lines and keeps blank lines in place', () => {
  const source = 'one\r\n\nthree\nfour\nfive\nsix\n';
  const table = lineTable(source, 5);
  assert.deepEqual(table.rows.map(row => decode(row[1])[1]), ['one', '', 'three', 'four', 'five']);
  assert.equal(lineTable(source).rows.length, 6);
});

test('split text pairs replacements and leaves insertions blank on the other side', () => {
  const result = diffText('start\nprev\nlast', 'start\nnext\nadded line\nlast');
  const aligned = splitLines(result.lines).map(row => row.map(line => line?.text ?? null));
  assert.deepEqual(aligned, [['start', 'start'], ['prev', 'next'], [null, 'added line'], ['last', 'last']]);
});
