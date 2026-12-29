import { zipSync, strToU8 } from 'fflate';
import { decode } from './engine.js';
import { asText, diffTable, textDiffTable } from './preview-data.js';

const statusLabels = { changed: 'Changed', added: 'Added', removed: 'Removed', type: 'Type only' };

export function describeCell(raw) {
  if (!raw) return '—';
  const [type, value, formula] = decode(raw);
  const text = value == null ? 'No cached value' : asText(value);
  return text + (type ? ` (${type})` : '') + (formula ? ` ${formula}` : '');
}

function plural(count, word) {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

// A report names at most this many unchanged rows; the rest are counted.
export const UNCHANGED_LIMIT = 1000;

// How many paired rows match, and which. A saved review has the count but not the rows.
function unchangedRows(result) {
  const { same } = result.counts;
  const share = result.paired ? ` (${Math.round(100 * same / result.paired)}%)` : '';
  const lines = [`${same.toLocaleString('en-US')} of ${plural(result.paired, 'paired row')}${share} ` +
    `${same === 1 ? 'has' : 'have'} no differences in the compared fields.`];
  if (same && result.rows) {
    const names = result.rows.filter(row => row.status === 'same').map(row => row.key);
    lines.push(names.slice(0, UNCHANGED_LIMIT).join(', ') +
      (names.length > UNCHANGED_LIMIT ? `, and ${(names.length - UNCHANGED_LIMIT).toLocaleString('en-US')} more` : ''));
  }
  return lines;
}

/**
 * One neutral description of a comparison; every export format is written from it.
 * `source` says where it was made. `unchanged` adds a section on the rows that
 * match, for tables only: a text report already counts its unchanged lines.
 */
export function buildReport({ kind, labels, keys = [], result, created, source = 'in your browser', unchanged = false }) {
  const files = labels.map((label, side) => ({
    title: `File ${side + 1} (${side ? 'revised' : 'original'})`,
    name: label.name,
    detail: [label.sheet && kind === 'table' && /\.xls[mx]$/i.test(label.name) ? 'Worksheet ' + label.sheet : '',
      label.document ? 'Extracted ' + label.document.format + ' text' : ''].filter(Boolean).join(' · '),
  }));
  const report = { title: 'Plank Compare report', made: `Created ${created} ${source}.`, kind, files, settings: [], summary: [], notes: [] };
  if (kind === 'text') {
    report.settings.push(['Compared as', 'Text']);
    report.summary.push(
      ...(result.similarity != null ? [['Similarity (%)', result.similarity], ['Lines unchanged', result.unchanged]] : []),
      ['Lines added', result.added], ['Lines removed', result.removed]);
    report.lines = [];
    for (const group of result.groups) {
      if (group.skipped) report.lines.push({ type: 'skip', text: plural(group.skipped, 'unchanged line') });
      for (const line of group.lines) report.lines.push({ type: line.type, oldNo: line.oldNo, newNo: line.newNo, text: line.text });
    }
    if (result.trailing && result.groups.length) report.lines.push({ type: 'skip', text: plural(result.trailing, 'unchanged line') });
    return report;
  }

  const { columns, counts } = result;
  report.settings.push(
    ['Compared as', 'Table'],
    ['Match rows by', keys.length ? keys.join(' + ') : 'Row position'],
    ['Compared fields', result.fields.length ? result.fields.join(', ') : 'None selected'],
  );
  if (result.textSimilarity) report.settings.push(['Text similarity', 'Jaro–Winkler shown for short text changes']);
  report.summary.push(
    ...(result.similarity?.score != null ? [['Similarity (%)', result.similarity.score]] : []),
    ...(result.similarity?.near != null ? [['Similarity counting close text matches (%)', result.similarity.near]] : []),
    ['Rows in File 1', result.rowCounts[0]], ['Rows in File 2', result.rowCounts[1]],
    ...(result.paired != null ? [['Paired rows', result.paired]] : []),
    ['Total rows different', result.different ?? counts.changed + counts.added + counts.removed],
    ['Changed', counts.changed], ['Added', counts.added], ['Removed', counts.removed], ['Type only', counts.type],
    ['Rows with key issues', result.issues.length],
  );
  if (columns.removed.length) report.notes.push('Columns only in File 1: ' + columns.removed.join(', '));
  if (columns.added.length) report.notes.push('Columns only in File 2: ' + columns.added.join(', '));
  if (columns.reordered) report.notes.push('Shared columns are in a different order.');
  for (const item of columns.types) report.notes.push(`Type of ${item.name}: File 1 ${item.original}, File 2 ${item.revised}`);
  report.changes = result.entries.map(entry => ({
    heading: `${statusLabels[entry.status] ?? entry.status} · ${entry.key}`,
    detail: [
      entry.original != null ? 'File 1 row ' + entry.original : '',
      entry.output != null ? 'File 2 row ' + entry.output : '',
      entry.agreement?.compared ? `${entry.agreement.matches} of ${entry.agreement.compared} fields agree` : '',
    ].filter(Boolean).join(' · '),
    fields: entry.fields.map(([name, before, after, reason, score]) => ({
      name, before: describeCell(before), after: describeCell(after),
      note: [reason === 'type' ? 'Type differs' : '', score != null ? score + '% text similarity' : ''].filter(Boolean).join(' · '),
    })),
  }));
  if (unchanged) report.unchanged = unchangedRows(result);
  report.issues = result.issues.map(issue =>
    `File ${issue.side + 1} row ${issue.number} · ${issue.reason}${issue.key ? ' · ' + issue.key : ''}`);
  return report;
}

const linePrefix = { add: '+', del: '-', eq: ' ' };

function textLine(line) {
  if (line.type === 'skip') return `@@ ${line.text} @@`;
  return (linePrefix[line.type] ?? ' ') + ' ' + line.text;
}

// Escape Markdown syntax in file data so names and values show as written.
function mdCell(text) {
  return String(text).replace(/[\\`*_[\]<>|#]/g, '\\$&').replace(/\r?\n/g, '<br>');
}

function mdTable(head, rows, align = []) {
  const line = cells => '| ' + cells.map(mdCell).join(' | ') + ' |';
  return [line(head), '| ' + head.map((_, i) => align[i] === 'right' ? '--:' : '---').join(' | ') + ' |', ...rows.map(line)].join('\n');
}

function fence(text) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map(run => run.length));
  return '`'.repeat(longest + 1);
}

export function toMarkdown(report) {
  const out = [`# ${report.title}`, '', report.made, '', '## Files', ''];
  for (const file of report.files) out.push(`- **${file.title}:** ${mdCell(file.name)}${file.detail ? ' · ' + mdCell(file.detail) : ''}`);
  out.push('', '## Settings', '');
  for (const [label, value] of report.settings) out.push(`- **${label}:** ${mdCell(value)}`);
  out.push('', '## Summary', '', mdTable(['Measure', 'Count'], report.summary.map(([l, n]) => [l, n.toLocaleString('en-US')]), ['', 'right']));
  if (report.notes.length) out.push('', '## Notes', '', ...report.notes.map(note => '- ' + mdCell(note)));
  out.push('', '## Differences', '');
  if (report.kind === 'text') {
    const body = report.lines.map(textLine).join('\n');
    if (!report.lines.length) out.push('No text differences.');
    else out.push(fence(body) + 'diff', body, fence(body));
  } else if (!report.changes.length) {
    out.push('No differences in the selected fields.');
  } else {
    for (const change of report.changes) {
      out.push(`### ${mdCell(change.heading)}`, '');
      if (change.detail) out.push(mdCell(change.detail), '');
      if (change.fields.length) {
        const notes = change.fields.some(field => field.note);
        out.push(mdTable(['Field', 'File 1', 'File 2', ...(notes ? ['Note'] : [])],
          change.fields.map(f => [f.name, f.before, f.after, ...(notes ? [f.note] : [])])), '');
      }
    }
  }
  if (report.unchanged) out.push('', '## Unchanged rows', '', ...report.unchanged.flatMap(line => [mdCell(line), '']));
  if (report.issues?.length) out.push('', '## Key issues', '', ...report.issues.map(issue => '- ' + mdCell(issue)));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function underline(text, character) {
  return [text, character.repeat(text.length)];
}

export function toText(report) {
  const out = [...underline(report.title, '='), '', report.made, '', ...underline('Files', '-')];
  for (const file of report.files) out.push(`${file.title}: ${file.name}${file.detail ? ' · ' + file.detail : ''}`);
  out.push('', ...underline('Settings', '-'));
  for (const [label, value] of report.settings) out.push(`${label}: ${value}`);
  out.push('', ...underline('Summary', '-'));
  const width = Math.max(...report.summary.map(([label]) => label.length));
  for (const [label, count] of report.summary) out.push(`${label.padEnd(width)}  ${count.toLocaleString('en-US')}`);
  if (report.notes.length) out.push('', ...underline('Notes', '-'), ...report.notes.map(note => '- ' + note));
  out.push('', ...underline('Differences', '-'));
  if (report.kind === 'text') {
    out.push(...(report.lines.length ? report.lines.map(textLine) : ['No text differences.']));
  } else if (!report.changes.length) {
    out.push('No differences in the selected fields.');
  } else {
    for (const change of report.changes) {
      out.push('', change.heading + (change.detail ? ` (${change.detail})` : ''));
      for (const field of change.fields) {
        out.push(`  ${field.name}: ${field.before} -> ${field.after}${field.note ? ` [${field.note}]` : ''}`);
      }
    }
  }
  if (report.unchanged) out.push('', ...underline('Unchanged rows', '-'), ...report.unchanged);
  if (report.issues?.length) out.push('', ...underline('Key issues', '-'), ...report.issues.map(issue => '- ' + issue));
  return out.join('\n') + '\n';
}

function csvField(text) {
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

// The differences table, one row per changed field or text line.
export function toCsv({ kind, result }) {
  const table = kind === 'text' ? textDiffTable(result.groups) : diffTable(result.entries);
  const rows = table.rows.map(row => row.map(cell => {
    const [, value, formula] = decode(cell);
    return value == null ? (formula || '') : asText(value);
  }));
  // The byte order mark lets Excel read the file as UTF-8.
  return '﻿' + [table.columns, ...rows].map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

// Markup for the printable report. Every value is escaped.
export function toHtml(report) {
  const e = escapeHtml;
  const out = [`<h1>${e(report.title)}</h1>`, `<p class="report-meta">${e(report.made)}</p>`,
    '<h2>Files</h2><ul>', ...report.files.map(f => `<li><b>${e(f.title)}:</b> ${e(f.name)}${f.detail ? ' · ' + e(f.detail) : ''}</li>`), '</ul>',
    '<h2>Settings</h2><ul>', ...report.settings.map(([l, v]) => `<li><b>${e(l)}:</b> ${e(v)}</li>`), '</ul>',
    '<h2>Summary</h2><table class="report-summary"><tbody>',
    ...report.summary.map(([l, n]) => `<tr><th scope="row">${e(l)}</th><td>${n.toLocaleString('en-US')}</td></tr>`), '</tbody></table>'];
  if (report.notes.length) out.push('<h2>Notes</h2><ul>', ...report.notes.map(n => `<li>${e(n)}</li>`), '</ul>');
  out.push('<h2>Differences</h2>');
  if (report.kind === 'text') {
    if (!report.lines.length) out.push('<p>No text differences.</p>');
    else {
      out.push('<pre class="report-lines">', ...report.lines.map(line =>
        `<span class="report-${line.type}">${e(textLine(line))}</span>`).join('\n'), '</pre>');
    }
  } else if (!report.changes.length) {
    out.push('<p>No differences in the selected fields.</p>');
  } else {
    for (const change of report.changes) {
      out.push(`<section class="report-change"><h3>${e(change.heading)}</h3>`);
      if (change.detail) out.push(`<p class="report-meta">${e(change.detail)}</p>`);
      if (change.fields.length) {
        out.push('<table><thead><tr><th>Field</th><th>File 1</th><th>File 2</th></tr></thead><tbody>',
          ...change.fields.map(f => `<tr><th scope="row">${e(f.name)}${f.note ? `<div class="report-meta">${e(f.note)}</div>` : ''}</th>` +
            `<td>${e(f.before)}</td><td>${e(f.after)}</td></tr>`), '</tbody></table>');
      }
      out.push('</section>');
    }
  }
  if (report.unchanged) out.push('<h2>Unchanged rows</h2>', ...report.unchanged.map(line => `<p>${e(line)}</p>`));
  if (report.issues?.length) out.push('<h2>Key issues</h2><ul>', ...report.issues.map(i => `<li>${e(i)}</li>`), '</ul>');
  return out.join('');
}

function xml(text) {
  // Word rejects control characters other than tab and line breaks.
  return String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

function run(text, props = '') {
  const parts = String(text).split(/\r?\n/);
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}` +
    parts.map((part, i) => (i ? '<w:br/>' : '') + `<w:t xml:space="preserve">${xml(part)}</w:t>`).join('') + '</w:r>';
}

function para(content, style = '', props = '') {
  return `<w:p>${style || props ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${props}</w:pPr>` : ''}${content}</w:p>`;
}

function docxTable(head, rows) {
  const cell = (text, bold) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(run(text, bold ? '<w:b/>' : ''))}</w:tc>`;
  const border = side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A6B4C3"/>`;
  return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    '</w:tblBorders></w:tblPr>' +
    `<w:tr>${head.map(text => cell(text, true)).join('')}</w:tr>` +
    rows.map(row => `<w:tr>${row.map(text => cell(text)).join('')}</w:tr>`).join('') + '</w:tbl>' + para('');
}

const docxStyles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="40"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
</w:styles>`;

export function toDocx(report) {
  const body = [para(run(report.title), 'Title'), para(run(report.made, '<w:color w:val="526273"/>')),
    para(run('Files'), 'Heading1'),
    ...report.files.map(f => para(run(f.title + ': ', '<w:b/>') + run(f.name + (f.detail ? ' · ' + f.detail : '')))),
    para(run('Settings'), 'Heading1'),
    ...report.settings.map(([l, v]) => para(run(l + ': ', '<w:b/>') + run(v))),
    para(run('Summary'), 'Heading1'),
    docxTable(['Measure', 'Count'], report.summary.map(([l, n]) => [l, n.toLocaleString('en-US')]))];
  if (report.notes.length) body.push(para(run('Notes'), 'Heading1'), ...report.notes.map(n => para(run('• ' + n))));
  body.push(para(run('Differences'), 'Heading1'));
  if (report.kind === 'text') {
    if (!report.lines.length) body.push(para(run('No text differences.')));
    const colors = { add: '2E6B34', del: 'A32D2D', skip: '526273' };
    for (const line of report.lines) {
      const color = colors[line.type] ? `<w:color w:val="${colors[line.type]}"/>` : '';
      body.push(para(run(textLine(line), `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/>${color}`), '', '<w:spacing w:after="0"/>'));
    }
  } else if (!report.changes.length) {
    body.push(para(run('No differences in the selected fields.')));
  } else {
    for (const change of report.changes) {
      body.push(para(run(change.heading), 'Heading2'));
      if (change.detail) body.push(para(run(change.detail, '<w:color w:val="526273"/>')));
      if (change.fields.length) {
        const notes = change.fields.some(field => field.note);
        body.push(docxTable(['Field', 'File 1', 'File 2', ...(notes ? ['Note'] : [])],
          change.fields.map(f => [f.name, f.before, f.after, ...(notes ? [f.note] : [])])));
      }
    }
  }
  if (report.unchanged) body.push(para(run('Unchanged rows'), 'Heading1'), ...report.unchanged.map(line => para(run(line))));
  if (report.issues?.length) body.push(para(run('Key issues'), 'Heading1'), ...report.issues.map(i => para(run('• ' + i))));

  const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body.join('') +
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/document.xml': document,
    'word/styles.xml': docxStyles,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])), { level: 6, mtime: new Date(1980, 0, 1) });
}
