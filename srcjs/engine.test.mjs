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

test('counts row agreement separately from availability and type-only changes', () => {
  const left = fromColumns(['id', 'name', 'status', 'omit'], [
    ['exact','partial','none','blank','type','old','duplicate','duplicate'],
    [['Text','Same'],['Text','Martha'],['Text','Old'],null,['Number',42],['Text','Only here'],['Text','A'],['Text','B']],
    ['Open','Open','Old',null,null,null,'A','B'],
    ['Stable','Noisy','Noisy','Noisy','Stable',null,null,null],
  ], ['Text','Mixed','Text','Text']);
  const right = fromColumns(['id', 'name', 'status'], [
    ['type','partial','none','exact','blank','new','duplicate'],
    ['42','Marhta','New','Same',null,'New','A'],
    [null,'Open','New','Open',null,null,'A'],
  ], ['Text','Text','Text']);
  const report = compare([left, right], ['id'], { fields: ['name','status'], textSimilarity: true, includeRows: true });
  assert.deepEqual(report.counts, { changed: 2, added: 1, removed: 1, type: 1, same: 2 });
  assert.deepEqual(report.agreements, { exact: 2, partial: 1, none: 1, unscored: 1 });
  assert.equal(report.paired, 5);
  assert.equal(report.different, 4);
  assert.equal(report.rows.length, 10);
  assert.equal(report.issues.length, 3);
  assert.deepEqual(report.columns.removed, ['omit']);
  assert.equal(report.entries.find(row => row.key === 'partial').fields[0][4], 96);
  assert.deepEqual(report.entries.find(row => row.key === 'partial').agreement, { matches: 1, compared: 2, category: 'partial' });
  assert.equal(report.entries.find(row => row.key === 'type').fields[0][3], 'type');
  assert.equal(compare([left, right], ['id']).rows, undefined);  // 9 compared values: 7 on paired rows (4 agree) plus one on each one-sided row.
  // Close text matches add Martha/Marhta's 96% Jaro–Winkler credit.
  assert.deepEqual(report.similarity, { score: 44, values: 9, matching: 4, near: 55 });
  assert.equal(compare([left, right], ['id'], { fields: ['name','status'] }).similarity.near, undefined);
});

test('scores text similarity as the share of unchanged lines', () => {
  assert.equal(compareText('a\nb\nc\nd', 'a\nB\nc\nd').similarity, 75);
  assert.equal(compareText('a\nb\n', 'a\nb\n').similarity, 100);
  assert.equal(compareText('', '').similarity, 100);
  assert.equal(compareText('a', 'b').similarity, 0);
  assert.equal(compareText('a\nb\nc\nd', 'a\nB\nc\nd').unchanged, 3);
});

test('field selection can compare key coverage with no payload fields', () => {
  const a = parseDelimited('id,status\nA,Before\nB,Removed', ',');
  const b = parseDelimited('id,status\nA,After\nC,Added', ',');
  const report = compare([a,b], ['id'], { fields: [] });
  assert.equal(report.agreements.unscored, 1);
  assert.equal(report.different, 2);
  assert.equal(report.entries.every(entry => entry.fields.length === 0), true);
  assert.throws(() => compare([a,b], ['id'], { fields: ['id'] }), /used as keys/);
});

test('cross-format document diffs use the same surrounding whitespace rules on both sides', () => {
  const result = compareText('Heading\r\n\r\nOld   \r\n', 'Heading\n\nNew', { documents: true });
  assert.deepEqual([result.added, result.removed], [1, 1]);
});
