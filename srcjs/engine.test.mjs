import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, compareText, encode, fromColumns, parseDelimited } from './engine.js';

test('matches composite keys independently of sort order', () => {
  const first = parseDelimited('id,year,status\n01,2025,old\n01,2026,same\n02,2026,removed', ',');
  const second = parseDelimited('year,id,status\n2026,01,same\n2025,01,new\n2026,03,added', ',');
  const report = compare([first, second], ['id', 'year']);
  assert.deepEqual(report.counts, { changed: 1, added: 1, removed: 1, type: 0, same: 1 });
  assert.equal(report.columns.reordered, true);
  assert.deepEqual(report.entries[0].fields[0], ['status', encode('Text', 'old'), encode('Text', 'new'), 'value']);
});

test('reports ambiguous keys on both sides without counting them as changes', () => {
  const first = parseDelimited('id,value\n1,a\n1,b\n,c\n2,d', ',');
  const second = parseDelimited('id,value\n1,a\n2,e\n3,f', ',');
  const report = compare([first, second], ['id']);
  assert.deepEqual(report.issues.map(issue => issue.reason), [
    'Duplicate key', 'Duplicate key', 'Missing or non-scalar key', 'Duplicate key in the other file',
  ]);
  assert.equal(report.counts.changed, 1);
  assert.equal(report.counts.added, 1);
  assert.equal(report.counts.removed, 0);
});

test('handles CSV quoting and counts type differences separately', () => {
  const original = parseDelimited('\ufeffid,n,note\r\n001,42,"a ""quote""\r\nnext line"\r\n002,0042,', ',');
  const revised = fromColumns(['id', 'n', 'note'], [
    ['001', '002'], [42, 42], ['a "quote"\r\nnext line', null],
  ], ['Text', 'Number', 'Text']);
  const report = compare([original, revised], ['id']);
  assert.equal(report.counts.type, 1);
  assert.equal(report.counts.changed, 1);
  assert.equal(report.columns.types[0].name, 'n');
  assert.throws(() => parseDelimited('a,b\nx', ','), /Expected 2 fields/);
  assert.throws(() => parseDelimited('a,a\nx,y', ','), /distinct/);
});

test('keeps only changed text and nearby context in a review', () => {
  const lines = Array.from({ length: 30 }, (_, i) => 'line ' + i);
  const next = lines.slice();
  next[20] = 'line updated';
  const report = compareText(lines.join('\n'), next.join('\n'));
  assert.equal(report.added, 1);
  assert.equal(report.removed, 1);
  assert.equal(report.groups[0].skipped, 17);
  assert.equal(report.groups[0].lines.some(line => line.text === lines[0]), false);
  assert.ok(report.groups[0].lines.some(line => line.parts?.some(part => part.changed)));
});

test('row position is relative to data and preserves source row labels', () => {
  const left = parseDelimited('id,label\n01,Original', ',');
  const right = fromColumns(['id', 'label'], [['01'], ['Revised']], ['Text', 'Text']);
  const report = compare([left, right]);
  assert.equal(report.counts.changed, 1);
  assert.equal(report.entries[0].original, 2);
  assert.equal(report.entries[0].output, 1);
});

test('rejects scalar columns and keeps a single record', () => {
  assert.throws(() => fromColumns(['case_id'], ['001'], ['Text']), /rectangular table/);
  const one = fromColumns(['case_id'], [['001']], ['Text']);
  assert.deepEqual(one.rows, [[encode('Text', '001')]]);
});
