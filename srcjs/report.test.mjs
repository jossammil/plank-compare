import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { compare, compareText, parseDelimited } from './engine.js';
import { buildReport, toCsv, toDocx, toHtml, toMarkdown, toText } from './report.js';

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
