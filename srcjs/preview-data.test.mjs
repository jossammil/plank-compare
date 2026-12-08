import assert from 'node:assert/strict';
import test from 'node:test';
import { parquetReadObjects } from 'hyparquet';
import { parseDelimited, decode } from './engine.js';
import { lineTable, previewParquet } from './preview-data.js';
import { diffText, splitLines } from './text-diff.js';

test('Plank handoff keeps IDs, literal NA, and multiline values', async () => {
  const input = parseDelimited('id,value\n00001,NA\n9007199254740993,"First\nsecond"', ',');
  const rows = await parquetReadObjects({ file: previewParquet(input) });
  assert.deepEqual(rows, [
    { id: '00001', value: 'NA' },
    { id: '9007199254740993', value: 'First\nsecond' },
  ]);
  assert.deepEqual(await parquetReadObjects({ file: previewParquet({ columns: ['id'], rows: [] }) }), []);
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
