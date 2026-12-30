import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { compare, compareText, parseDelimited } from './engine.js';
import { buildReport, toCsv, toDocx, toHtml, toMarkdown, toText, UNCHANGED_LIMIT } from './report.js';
import { writeReport } from './r-engine.js';

const original = parseDelimited('id,status,note\n001,Pending,a|b\n002,Open,same\n003,Closed,gone', ',');
const revised = parseDelimited('id,status,note\n001,Reviewed,"<x> & *y*"\n002,Open,same\n004,New,added', ',');
const labels = [{ name: 'before_*v1*.csv', sheet: '' }, { name: 'after.csv', sheet: '' }];
const result = compare([original, revised], ['id']);
const report = buildReport({ kind: 'table', labels, keys: ['id'], result, created: '2026-12-09 14:30' });

test('table report summarizes counts, settings, and every change', () => {
  assert.deepEqual(report.settings[1], ['Match rows by', 'id']);
  assert.deepEqual(report.summary.find(([label]) => label === 'Total rows different'), ['Total rows different', 3]);
  // Paired rows give 4 values (2 match); each one-sided row adds 2 non-matching values.
  assert.deepEqual(report.summary[0], ['Similarity (%)', 25]);
  assert.deepEqual(report.changes.map(change => change.heading), ['Changed · 001', 'Removed · 003', 'Added · 004']);
  assert.deepEqual(report.changes[0].fields[0], { name: 'status', before: 'Pending (Text)', after: 'Reviewed (Text)', note: '' });
});

test('Markdown escapes table pipes and file names', () => {
  const markdown = toMarkdown(report);
  assert.match(markdown, /^# Plank Compare report\n/);
  assert.match(markdown, /before\\_\\\*v1\\\*\.csv/);
  assert.match(markdown, /\| note \| a\\\|b \(Text\) \| \\<x\\> & \\\*y\\\* \(Text\) \|/);
  assert.match(markdown, /\| Total rows different \| 3 \|/);
});

test('plain text and HTML reports carry the same changes', () => {
  const text = toText(report);
  assert.match(text, /  status: Pending \(Text\) -> Reviewed \(Text\)/);
  assert.match(text, /Total rows different {2}3/);
  const html = toHtml(report);
  assert.match(html, /&lt;x&gt; &amp; \*y\* \(Text\)/);
  assert.doesNotMatch(html, /<x>/);
});

test('unchanged rows are listed only when asked for, in every report format', () => {
  assert.equal(report.unchanged, undefined);
  assert.doesNotMatch(toMarkdown(report), /Unchanged rows/);
  const withRows = compare([original, revised], ['id'], { includeRows: true });
  const listed = buildReport({ kind: 'table', labels, keys: ['id'], result: withRows, created: 'today', unchanged: true });
  assert.deepEqual(listed.unchanged, ['1 of 2 paired rows (50%) has no differences in the compared fields.', '002']);
  assert.match(toMarkdown(listed), /## Unchanged rows\n\n1 of 2 paired rows \(50%\) has no differences in the compared fields\.\n\n002\n/);
  assert.match(toText(listed), /Unchanged rows\n-+\n1 of 2 .*\n002\n/);
  assert.match(toHtml(listed), /<h2>Unchanged rows<\/h2><p>1 of 2 .*<\/p><p>002<\/p>/);
  assert.match(strFromU8(unzipSync(toDocx(listed))['word/document.xml']), /Unchanged rows/);
  // A saved review keeps the counts but not the rows, and a text report has none.
  assert.equal(buildReport({ kind: 'table', labels, keys: ['id'], result, created: 'today', unchanged: true }).unchanged.length, 1);
  const lines = buildReport({ kind: 'text', labels, result: compareText('a', 'b'), created: 'today', unchanged: true });
  assert.equal(lines.unchanged, undefined);
});

test('a long list of unchanged rows is cut and counted', () => {
  const many = parseDelimited('id,v\n' + Array.from({ length: UNCHANGED_LIMIT + 5 }, (_, i) => `r${i},1`).join('\n'), ',');
  const same = compare([many, many], ['id'], { includeRows: true });
  const [sentence, rows] = buildReport({ kind: 'table', labels, keys: ['id'], result: same, created: 'today', unchanged: true }).unchanged;
  assert.match(sentence, /^1,005 of 1,005 paired rows \(100%\) have no differences/);
  assert.match(rows, /^r0, r1, .*, r999, and 5 more$/);
});

test('the R package writes the same reports, and says where they were made', () => {
  const details = { kind: 'table', labels, keys: ['id'], result, created: 'today', source: 'with the plankcompare R package' };
  assert.equal(writeReport('md', details), toMarkdown(buildReport(details)));
  assert.match(writeReport('txt', details), /Created today with the plankcompare R package\./);
  assert.equal(writeReport('csv', details), toCsv(details));
});

test('CSV lists one row per changed field and quotes where needed', () => {
  const csv = toCsv({ kind: 'table', result });
  assert.ok(csv.startsWith('﻿Status,Key,Field,File 1,File 2'));
  assert.match(csv, /changed,001,note,a\|b,<x> & \*y\*,2,2,value\r\n/);
});

test('Word export is a zip with an escaped document', () => {
  const files = unzipSync(toDocx(report));
  assert.deepEqual(Object.keys(files).sort(),
    ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /&lt;x&gt; &amp; \*y\* \(Text\)/);
  assert.doesNotMatch(xml, /<x>/);
});

test('text report keeps line order and skipped context', () => {
  const textResult = compareText('a\nb\nc\nd\ne\nf\ng\nh\ni', 'a\nb\nc\nd\ne\nf\ng\nh\nI');
  const textReport = buildReport({ kind: 'text', labels: [{ name: 'a.txt' }, { name: 'b.txt' }], result: textResult, created: 'today' });
  assert.deepEqual(textReport.summary.slice(0, 2), [['Similarity (%)', 89], ['Lines unchanged', 8]]);
  const markdown = toMarkdown(textReport);
  assert.match(markdown, /```diff\n@@ 5 unchanged lines @@\n {2}f\n {2}g\n {2}h\n- i\n\+ I\n```/);
  assert.match(toCsv({ kind: 'text', result: textResult }), /Removed,9,,i\r\nAdded,,9,I\r\n/);
});
