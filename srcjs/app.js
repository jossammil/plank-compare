import { allRowEntries, availableFields, compare, compareText, decode, suggestKey } from './engine.js';
import { compareColumns } from './table-diff.js';
import { openFile } from './import.js';
import { createPlankPane, setupPlankPreview } from './plank-preview.js';
import { asText, diffTable, issueTable, lineTable, previewValue, textDiffTable } from './preview-data.js';
import { splitLines } from './text-diff.js';
import { ROW_LAYOUT_KEY, SIMILARITY_KEY, THEME_KEY, clearStoredData, storedItems } from './local-data.js';
import { buildReport, toCsv, toDocx, toHtml, toMarkdown, toText } from './report.js';
import { mountLocalBadge } from './local-badge.js';

const $ = id => document.getElementById(id);
const shell = document.documentElement.cloneNode(true);
const openPlank = setupPlankPreview();
const sources = [null, null];
const selected = ['', ''];
const pending = [0, 0];
const reading = [false, false];
const errors = ['', ''];
const modes = { changed: 'Changed', added: 'Added', removed: 'Removed', type: 'Type only' };
const narrow = matchMedia('(max-width: 840px)');
const phone = matchMedia('(max-width: 640px)');
const filePanes = [0, 1].map(side => createPlankPane($('pane-mount-' + side), $('pane-status-' + side)));
let fileViewInput;
let filePaneLoaded = [false, false];
let fileSide = 0;
let themeStorage;
try { themeStorage = localStorage; } catch { /* local file without storage */ }
let embedded = JSON.parse($('embedded').textContent);
let locked = embedded?.scope === 'review';
let keys = embedded?.keys ?? [];
let selectedFields = embedded?.fields ?? embedded?.result?.fields ?? null;
let textSimilarity = embedded?.textSimilarity ?? embedded?.result?.textSimilarity ?? false;
let view = !locked && ['all', 'files'].includes(embedded?.view) ? embedded.view : 'differences';
let filter = 'all';
let page = 0;
let kind = embedded?.mode ?? 'table';
let textLayout = embedded?.layout === 'unified' ? 'unified' : 'split';
// Display preferences belong to the viewer, so they are remembered in this browser, not saved in reviews.
let rowLayout = readPreference(ROW_LAYOUT_KEY) === 'headers' ? 'headers' : 'column';
let showSimilarity = readPreference(SIMILARITY_KEY) !== 'off';
let rowColumn = false;
let result;
let input;
// The GitHub Pages build carries two example files (build.mjs); other builds don't.
const demoFiles = (() => {
  try { return JSON.parse($('demo-files').textContent || 'null'); } catch { return null; }
})();
shell.querySelector('#demo-files')?.replaceChildren();

function readPreference(key) {
  try { return themeStorage?.getItem(key) ?? null; } catch { return null; }
}

function savePreference(key, value) {
  try { themeStorage?.setItem(key, value); } catch { /* optional preference */ }
}

function h(tag, text, attrs = {}) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

function darkTheme() {
  return document.documentElement.dataset.theme === 'terminal';
}

function applyTheme(theme) {
  const dark = theme === 'terminal';
  const description = dark ? 'Switch to light theme' : 'Switch to dark theme';
  document.documentElement.dataset.theme = dark ? 'terminal' : 'light';
  $('theme-moon').hidden = dark;
  $('theme-sun').hidden = !dark;
  $('theme').setAttribute('aria-label', description);
  $('theme').title = description;
}
try { applyTheme(themeStorage?.getItem(THEME_KEY)); } catch { applyTheme('light'); }
$('theme').onclick = () => {
  const theme = darkTheme() ? 'light' : 'terminal';
  applyTheme(theme);
  try { themeStorage?.setItem(THEME_KEY, theme); } catch { /* optional preference */ }
  filePanes.forEach(pane => pane.setTheme(theme === 'terminal'));
};

function fromPayload(label, data) {
  if (typeof data === 'string') return { name: label.name, text: data, document: label.document };
  return { name: label.name, sheets: [label.sheet], get: () => data };
}

function putSource(side, keepPreviewOpen = false) {
  const source = sources[side];
  const label = locked ? embedded.labels[side] : null;
  const select = $('sheet-' + side);
  $('name-' + side).textContent = label?.name ?? source?.name ?? 'Drop a file here';
  $('file-' + side).closest('.file').classList.toggle('has-file', Boolean(label ?? source));
  const extraction = label?.document ?? source?.document;
  const note = $('extracted-' + side);
  note.hidden = !extraction;
  note.textContent = extraction ? extractionNote(extraction) : '';
  const sheets = label?.sheet ? [label.sheet] : source?.sheets ?? [];
  select.replaceChildren(...sheets.map(sheet => h('option', sheet, { value: sheet })));
  select.value = label?.sheet ?? selected[side];
  select.disabled = locked;
  $('sheet-label-' + side).hidden = !sheets.length || !/\.xls[mx]$/i.test(label?.name ?? source?.name ?? '');
  $('file-' + side).closest('label').hidden = locked;
  $('swap').hidden = locked;
  paintPreview(side, keepPreviewOpen);
  paintDemo();
}

function paintDemo() {
  $('demo').hidden = !demoFiles?.length || Boolean(embedded) ||
    sources.some(Boolean) || reading.some(Boolean) || errors.some(Boolean);
}

function extractionNote(document) {
  const pages = document.missingPages ?? [];
  return 'Extracted ' + document.format + ' text' +
    (pages.length ? ' · pages without extractable text: ' + pages.join(', ') : '');
}

function sourceTitle(side) {
  const source = sources[side];
  return `File ${side + 1} · ${source.name}` +
    (/\.xls[mx]$/i.test(source.name) && selected[side] ? ' · ' + selected[side] : '');
}

function paintPreview(side, expand) {
  const source = sources[side];
  const panel = $('preview-' + side);
  const isText = !source?.sheets;
  panel.replaceChildren();
  panel.hidden = locked || !source;
  panel.open = expand && !panel.hidden;
  if (!locked) $('meta-' + side).textContent = '';
  if (panel.hidden) return;

  let table;
  try {
    table = isText ? lineTable(source.text, 5) : source.get(selected[side]);
  } catch (error) {
    panel.append(h('summary', 'Preview'), h('p', error.message, { class: 'note' }));
    return;
  }
  const visibleRows = table.rows.slice(0, 5);
  const visibleColumns = table.columns.slice(0, 12);
  const lines = isText ? (source.text.match(/\n/g)?.length ?? 0) + (source.text && !source.text.endsWith('\n') ? 1 : 0) : 0;
  $('meta-' + side).textContent = isText ? `${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}` :
    `${table.rows.length.toLocaleString()} rows × ${table.columns.length.toLocaleString()} columns`;
  const open = h('button', 'Open in Plank', { type: 'button', class: 'plank-button', 'aria-label': `Open File ${side + 1} in Plank` });
  const title = sourceTitle(side);
  open.disabled = !table.columns.length;
  open.onclick = () => { openPlank(isText ? lineTable(source.text) : table, title, darkTheme()); };
  const tools = h('div', null, { class: 'preview-actions' });
  const cut = [
    table.rows.length > visibleRows.length ? `First ${visibleRows.length} ${isText ? 'lines' : 'rows'}` : '',
    visibleColumns.length < table.columns.length ? `First ${visibleColumns.length} columns` : '',
  ].filter(Boolean);
  if (cut.length) tools.append(h('span', cut.join(' · '), { class: 'note' }));
  tools.append(open);
  panel.append(h('summary', 'Preview'), tools);
  if (!visibleColumns.length) return;

  const grid = h('div', null, { class: 'preview-grid', role: 'region', 'aria-label': `File ${side + 1} preview`, tabindex: '0' });
  const node = h('table');
  const head = h('thead');
  const headings = h('tr');
  if (!isText) headings.append(h('th', 'Row', { scope: 'col' }));
  headings.append(...visibleColumns.map(name => h('th', name, { scope: 'col' })));
  head.append(headings);
  const body = h('tbody');
  visibleRows.forEach((row, index) => {
    const position = h('tr');
    if (!isText) position.append(h('th', table.numbers[index], { scope: 'row', class: 'preview-row' }));
    row.slice(0, visibleColumns.length).forEach((cell, col) => {
      const value = previewValue(cell);
      const text = value == null ? '—' : asText(value);
      position.append(h('td', text, { title: text, ...(isText && col === 1 ? { class: 'preview-text' } : {}) }));
    });
    body.append(position);
  });
  node.append(head, body);
  grid.append(node);
  panel.append(grid);
}

function message(text, error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
}

function empty(text, error = false) {
  result = null;
  $('comparison').hidden = true;
  setExportable(false);
  message(text, error);
}

function run({ auto = false, negotiate = false } = {}) {
  $('key-picker').open = $('field-picker').open = false;
  filter = 'all';
  page = 0;
  const details = errors.filter(Boolean).join('\n');
  if (locked) {
    result = embedded.result;
    paint();
    return;
  }
  if (!sources.every(Boolean)) {
    $('mode-label').hidden = true;
    input = undefined;
    filePanes.forEach(pane => pane.reset());
    fileViewInput = undefined;
    empty(details || 'Choose File 1 and File 2.', Boolean(details));
    return;
  }

  const tablePair = sources.every(source => source.sheets);
  const textPair = sources.every(source => typeof source.text === 'string');
  if (negotiate) kind = tablePair ? 'table' : 'text';
  const modeControl = $('mode');
  modeControl.options[0].disabled = !tablePair;
  modeControl.options[1].disabled = !textPair;
  modeControl.value = kind;
  $('mode-label').hidden = !(tablePair && textPair);

  try {
    if (kind === 'table' && tablePair) {
      input = sources.map((source, side) => source.get(selected[side]));
      if (auto) {
        const suggested = suggestKey(input, compareColumns(...input).common);
        keys = suggested ? [suggested] : null;
      }
      if (!keys) { showMatching(); return; }
      result = computeTable(keys);
    } else if (kind === 'text' && textPair) {
      if (view === 'all') view = 'differences';
      input = sources.map(source => source.text);
      result = compareText(...input, { documents: sources.some(source => source.document) });
    } else {
      throw new Error('Choose two tables or two text files. CSV and TSV can also be compared as text.');
    }
    paint();
  } catch (error) {
    empty(error.message, true);
  }
}

function computeTable(matchKeys) {
  const available = new Set(availableFields(input, matchKeys));
  if (selectedFields !== null) selectedFields = selectedFields.filter(field => available.has(field));
  return compare(input, matchKeys, { fields: selectedFields, textSimilarity, includeRows: true });
}

function showMatching() {
  empty('Choose matching columns or use row position.');
  $('comparison').hidden = false;
  $('diff-title').textContent = 'Match rows';
  $('row-summary').textContent = '';
  $('diff-count').textContent = '';
  paintSimilarity(null, '', []);
  $('key-picker').hidden = false;
  $('key-picker').open = true;
  $('field-picker').hidden = true;
  for (const id of ['schema', 'filters']) $(id).replaceChildren();
  $('table-frame').hidden = $('pager').hidden = $('text-result').hidden = $('result-tools').hidden = true;
  $('empty-result').hidden = $('issues').hidden = true;
  if (view === 'all') view = 'differences';
  setKeys(compareColumns(...input).common);
  paintView();
}

function paint() {
  $('diff-title').textContent = kind === 'table' ? 'Comparison' : 'Text comparison';
  $('comparison').hidden = false;
  setExportable(true);
  const context = locked ? 'Saved review · ' : embedded ? 'Saved comparison · ' : '';
  $('key-picker').hidden = $('field-picker').hidden = kind !== 'table' || locked;
  if (kind === 'table') {
    if (locked) result.rowCounts.forEach((count, side) => { $('meta-' + side).textContent = `${count.toLocaleString()} rows`; });
    message(context.replace(/ · $/, ''));
    const near = result.similarity?.near;
    $('row-summary').textContent = [
      showSimilarity && near != null && near !== result.similarity.score ? `${near}% counting close text matches` : '',
      result.paired == null ? '' : `${result.paired.toLocaleString()} paired rows · ${result.fields.length.toLocaleString()} compared fields`,
    ].filter(Boolean).join(' · ');
    setKeys();
    if (!locked) paintFields();
    paintSchema();
    paintIssues();
    paintSummary();
  } else {
    $('row-summary').textContent = '';
    $('diff-count').textContent = '';
    $('issues').hidden = true;
    $('schema').replaceChildren();
    const lines = count => count === 1 ? 'line' : 'lines';
    const parts = [
      ...(result.unchanged == null ? [] : [{ tone: 'same', count: result.unchanged, label: 'unchanged ' + lines(result.unchanged) }]),
      { tone: 'removed', count: result.removed, label: lines(result.removed) + ' removed' },
      { tone: 'added', count: result.added, label: lines(result.added) + ' added' },
    ];
    paintSimilarity(result.similarity, 'Lines unchanged: twice the unchanged lines divided by all lines in both files.',
      result.unchanged == null ? [] : parts);
    $('filters').replaceChildren(...parts.map(part => legendItem(part)));
    message(context.replace(/ · $/, ''));
  }
  paintView();
}

function setView(next, selection = 'all') {
  view = next;
  if (next === 'files' || next === 'all') {
    for (const side of [0, 1]) $('preview-' + side).open = false;
  }
  filter = selection;
  page = 0;
  if (kind === 'table' && result) paintSummary();
  paintView();
}

function paintView() {
  $('view-switch').hidden = false;
  $('view-all').hidden = kind !== 'table' || locked;
  $('view-files').hidden = locked;
  $('view-all').disabled = !result;
  ['differences', 'all', 'files'].forEach(name =>
    $('view-' + name).setAttribute('aria-pressed', String(view === name))
  );
  $('file-view').hidden = view !== 'files';
  for (const id of ['text-result', 'table-frame', 'pager', 'result-tools', 'empty-result']) $(id).hidden = true;
  if (view === 'files') paintFileView();
  else if (result && kind === 'table') paintTable();
  else if (result) paintText();
}

function paintFileView() {
  if (input !== fileViewInput) {
    filePanes.forEach(pane => pane.reset());
    fileViewInput = input;
    filePaneLoaded = [false, false];
  }
  for (const side of [0, 1]) {
    const visible = !narrow.matches || fileSide === side;
    $('file-pane-' + side).hidden = !visible;
    $('view-file-' + side).setAttribute('aria-pressed', String(fileSide === side));
    if (!visible) continue;
    if (filePaneLoaded[side]) {
      requestAnimationFrame(filePanes[side].refresh);
      continue;
    }
    filePaneLoaded[side] = true;
    const title = sourceTitle(side);
    $('pane-label-' + side).textContent = title;
    filePanes[side].open(kind === 'table' ? input[side] : lineTable(input[side]), title, darkTheme());
  }
}

function setKeys(columns = result.columns.common) {
  $('match-label').textContent = keys ? 'Match: ' + (keys.length ? keys.join(' + ') : 'row position') : 'Choose matching columns';
  const items = columns.map(name => {
    const label = h('label');
    const check = h('input', null, { value: name, type: 'checkbox' });
    check.checked = keys?.includes(name) ?? false;
    label.append(check, document.createTextNode(name));
    return label;
  });
  $('keys').replaceChildren(...items);
  $('apply-key').disabled = !items.length;
  $('key-error').textContent = '';
}

function selectKeys(next) {
  try {
    result = computeTable(next);
    keys = next;
    filter = 'all';
    page = 0;
    $('key-picker').open = false;
    $('key-error').textContent = '';
    paint();
  } catch (error) {
    $('key-error').textContent = error.message;
  }
}

function paintFields() {
  const available = availableFields(input, keys);
  const picked = new Set(result.fields);
  $('field-label').textContent = 'Fields: ' + picked.size + ' of ' + available.length;
  const items = available.map(name => {
    const label = h('label');
    const check = h('input', null, { value: name, type: 'checkbox' });
    check.checked = picked.has(name);
    label.append(check, document.createTextNode(name));
    return label;
  });
  $('fields').replaceChildren(...items);
  $('field-search').value = '';
  $('similarity').checked = textSimilarity;
  $('field-error').textContent = '';
}

function applyFields() {
  const matching = [...$('fields').querySelectorAll('input')];
  const picked = matching.filter(field => field.checked).map(field => field.value);
  selectedFields = picked.length === matching.length ? null : picked;
  textSimilarity = $('similarity').checked;
  try {
    result = computeTable(keys);
    filter = 'all';
    page = 0;
    $('field-picker').open = false;
    paint();
  } catch (error) {
    $('field-error').textContent = error.message;
  }
}

function paintSchema() {
  const { columns } = result;
  const details = [];
  if (locked) {
    details.push(h('p', keys.length ? 'Matched by ' + keys.join(' + ') : 'Matched by row position'));
    if (result.fields) details.push(h('p', result.fields.length ? 'Compared fields · ' + result.fields.join(', ') : 'No fields selected'));
    if (result.textSimilarity) details.push(h('p', 'Jaro–Winkler similarity shown for short text changes.'));
  }
  if (columns.removed.length) details.push(h('p', 'Columns only in File 1 · ' + columns.removed.join(', ')));
  if (columns.added.length) details.push(h('p', 'Columns only in File 2 · ' + columns.added.join(', ')));
  if (columns.reordered) details.push(h('p', 'Shared columns are in a different order.'));
  if (columns.types.length) {
    const section = h('details');
    const list = h('dl');
    columns.types.forEach(item => {
      list.append(h('dt', item.name), h('dd', 'File 1 ' + item.original + ' · File 2 ' + item.revised));
    });
    section.append(h('summary', `${columns.types.length} columns with different types`), list);
    details.push(section);
  }
  $('schema').replaceChildren(...details);
}

function paintIssues() {
  $('issues').hidden = !result.issues.length;
  $('issue-summary').textContent = `${result.issues.length.toLocaleString()} rows with missing or ambiguous keys`;
  const issues = result.issues;
  const target = $('issue-rows');
  target.replaceChildren();
  function appendRows(first) {
    const rows = issues.slice(first, first + 100).map(issue =>
      h('p', `File ${issue.side + 1} row ${issue.number} · ${issue.reason}${issue.key ? ' · ' + issue.key : ''}`)
    );
    target.append(...rows);
    if (issues.length > first + rows.length) {
      const button = h('button', 'Show more affected rows', { type: 'button' });
      button.onclick = () => { button.remove(); appendRows(first + rows.length); };
      target.append(button);
    }
  }
  appendRows(0);
}

function valueCell(raw, style) {
  const td = h('td');
  if (!raw) {
    td.append(h('span', '—', { class: 'empty', 'aria-label': 'No value' }));
    return td;
  }
  const [type, value, formula] = decode(raw);
  td.className = style;
  const label = value == null ? 'No cached value' : asText(value);
  td.append(document.createTextNode(label));
  td.append(h('span', type, { class: 'kind' }));
  if (formula) td.append(h('div', formula, { class: 'kind' }));
  return td;
}

const rowStatus = {
  added: ['added', 'Only in File 2'], removed: ['removed', 'Only in File 1'], type: ['type', 'Type only'], same: ['same', 'Matching'],
};

function group(entry, target) {
  const positions = [entry.original != null && 'File 1 row ' + entry.original,
    entry.output != null && 'File 2 row ' + entry.output].filter(Boolean);
  const agreement = entry.agreement && showSimilarity ? entry.agreement : null;
  const fieldRows = entry.fields.map(([name, before, after, reason, score]) => {
    const row = h('tr', null, { class: entry.status });
    const title = h('th', name, { scope: 'row' });
    if (reason === 'type') title.append(h('span', 'Type differs', { class: 'kind' }));
    if (score != null) title.append(h('span', score + '% text similarity', { class: 'kind', title: 'Jaro–Winkler similarity' }));
    row.append(title, valueCell(before, reason === 'value' ? 'before' : ''), valueCell(after, reason === 'value' ? 'after' : ''));
    return row;
  });
  if (rowColumn) {
    // One cell beside the record's fields: key, status, position, and agreement.
    const [tone, label] = entry.status === 'changed'
      ? (entry.agreement?.category === 'none' ? ['none', 'Completely different'] : ['partial', 'Partly changed'])
      : rowStatus[entry.status] ?? ['empty', 'Key issue'];
    const cell = h('th', null, { class: 'row-cell', rowspan: String(Math.max(fieldRows.length, 1)), title: positions.join(' · ') });
    const status = h('span', null, { class: 'row-status' });
    status.append(h('span', null, { class: 'swatch tone-' + tone, 'aria-hidden': 'true' }), label);
    const [first, second] = [entry.original, entry.output];
    const place = first != null && second != null ? (first === second ? 'row ' + first : `row ${first} → ${second}`) : positions[0] ?? '';
    cell.append(h('span', entry.key, { class: 'row-key' }), status);
    if (place) cell.append(h('span', place, { class: 'row-meta' }));
    if (agreement?.compared) cell.append(h('span', `${agreement.matches}/${agreement.compared} fields match`, { class: 'row-meta' }));
    if (entry.issue) cell.append(h('span', entry.issue, { class: 'row-meta' }));
    if (!fieldRows.length) fieldRows.push(h('tr', null, { class: entry.status }));
    if (fieldRows[0].children.length === 0) fieldRows[0].append(h('td', 'No compared fields', { class: 'no-fields', colspan: '3' }));
    fieldRows[0].prepend(cell);
    fieldRows[0].classList.add('record-start');
    target.append(...fieldRows);
    return;
  }
  const header = h('tr', null, { class: 'group' });
  const name = modes[entry.status] ?? (entry.status === 'same' ? 'Unchanged' : 'Key issue');
  const title = h('th', name + ' · ' + entry.key, { colspan: '3' });
  title.append(h('span', positions.join(' · '), { class: 'loc' }));
  if (agreement) {
    const { matches, compared } = agreement;
    const score = compared ? `${matches} of ${compared} fields · ${Math.round(100 * matches / compared)}%` : 'No values to compare';
    title.append(h('span', score, { class: 'score' }));
  }
  if (entry.issue) title.append(h('span', entry.issue, { class: 'score' }));
  header.append(title);
  target.append(header, ...fieldRows);
}

function paintSummary() {
  const active = document.activeElement?.dataset.filter;
  const different = result.different ?? result.counts.changed + result.counts.added + result.counts.removed;
  $('diff-count').textContent = different.toLocaleString();
  $('view-differences').title = 'Rows different: changed values plus rows present on only one side.' +
    (result.counts.type ? ' Type-only differences have their own count.' : '');
  const agreements = result.agreements ?? {};
  const fullOnly = locked ? { view: 'differences', disabled: true, title: 'Open a full comparison to see all paired rows.' } : { view: 'all' };
  // One legend: the bar's segments, which double as filters. Empty categories are left out.
  const parts = [
    { tone: 'same', count: agreements.exact, label: 'matching', filter: 'agreement:exact', ...fullOnly,
      title: fullOnly.title ?? 'Paired rows where every compared value matches.' },
    { tone: 'partial', count: agreements.partial, label: 'partly changed', filter: 'agreement:partial', view: 'differences',
      title: 'Paired rows where some compared values differ.' },
    { tone: 'none', count: agreements.none, label: 'completely different', filter: 'agreement:none', view: 'differences',
      title: 'Paired rows where no compared value matches.' },
    { tone: 'removed', count: result.counts.removed, label: 'only in File 1', filter: 'removed', view: 'differences' },
    { tone: 'added', count: result.counts.added, label: 'only in File 2', filter: 'added', view: 'differences' },
    { tone: 'empty', count: agreements.unscored, label: 'nothing to compare', filter: 'agreement:unscored', ...fullOnly,
      title: fullOnly.title ?? 'Paired rows with no values in the compared fields.' },
  ].filter(part => part.count);
  const { score, near } = result.similarity ?? {};
  paintSimilarity(score, 'Share of compared values that match. Rows in only one file count as fully different.' +
    (near != null ? ` Counting text values at least 85% alike (Jaro–Winkler) as partly matching: ${near}%.` : ''), parts);
  const type = result.counts.type ? [{ tone: 'type', count: result.counts.type, label: 'type only', filter: 'type', view: 'differences',
    title: 'Values match but the data type differs. These rows are also counted as matching.' }] : [];
  const buttons = [...parts, ...type].map(part => legendItem(part));
  $('filters').replaceChildren(...buttons);
  buttons.find(button => button.dataset.filter === active)?.focus();
}

function paintSimilarity(score, title, parts) {
  $('show-similarity').setAttribute('aria-pressed', String(showSimilarity));
  $('score').hidden = score == null || !showSimilarity;
  $('score').textContent = score == null ? '' : `${score}% similar`;
  $('score').title = title;
  const shown = parts.filter(part => part.count);
  $('sim-bar').hidden = !shown.length || !showSimilarity;
  $('sim-bar').replaceChildren(...shown.map(part => {
    const segment = h('span', null, { class: 'tone-' + part.tone });
    segment.style.flexGrow = part.count;
    return segment;
  }));
  $('sim-bar').setAttribute('aria-label', shown.map(part => `${part.count.toLocaleString()} ${part.label}`).join(', '));
}

// A legend entry; with a filter it is a toggle button for that filter.
function legendItem({ tone, count, label, filter: target, view: targetView, disabled = false, title = '' }) {
  const item = h(target ? 'button' : 'span', null, target ? { type: 'button', 'data-filter': target, title } : { class: 'legend-item' });
  item.append(h('span', null, { class: 'swatch tone-' + tone, 'aria-hidden': 'true' }), `${count.toLocaleString()} ${label}`);
  if (!target) return item;
  const pressed = view === targetView && filter === target;
  item.setAttribute('aria-pressed', String(pressed));
  item.disabled = disabled;
  item.onclick = () => pressed ? setView('differences', 'all') : setView(targetView, target);
  return item;
}

function filteredRows() {
  if (view === 'all') {
    const category = filter.split(':')[1];
    return category ? result.rows.filter(row => row.agreement?.category === category) : result.rows;
  }
  if (filter === 'all') return result.entries;
  if (filter.startsWith('agreement:')) return result.entries.filter(entry => entry.agreement?.category === filter.split(':')[1]);
  if (filter === 'different') return result.entries.filter(entry => entry.status !== 'type');
  return result.entries.filter(entry => entry.status === filter);
}

function paintTable() {
  const rows = filteredRows();
  const all = view === 'all';
  const pageSize = all ? 15 : 50;
  rowColumn = rowLayout === 'column' && !phone.matches;
  $('diff-cols').replaceChildren(...(rowColumn ? [h('col', null, { class: 'row-col' })] : []),
    h('col', null, { class: 'field-col' }), h('col'), h('col'));
  $('diff-head').replaceChildren(...[...(rowColumn ? ['Row'] : []), 'Field', 'File 1', 'File 2'].map(text => h('th', text, { scope: 'col' })));
  $('result-tools').hidden = false;
  $('text-layout').hidden = true;
  $('row-layout').hidden = phone.matches;
  $('rows-column').setAttribute('aria-pressed', String(rowLayout === 'column'));
  $('rows-headers').setAttribute('aria-pressed', String(rowLayout === 'headers'));
  $('open-differences').hidden = all || !rows.length;
  const first = page * pageSize;
  const slice = rows.slice(first, first + pageSize);
  const visible = all ? allRowEntries(input, result.fields, slice, textSimilarity) : slice;
  const fragment = document.createDocumentFragment();
  visible.forEach(entry => group(entry, fragment));
  $('diff-rows').replaceChildren(fragment);
  $('table-frame').hidden = !rows.length;
  $('table-frame').setAttribute('aria-label', all ? 'All compared rows' : 'Workbook differences');
  $('empty-result').hidden = !!rows.length;
  $('empty-result').textContent = !all && filter === 'all' ? 'No differences in the selected fields.' : 'No rows in this view.';
  $('pager').hidden = rows.length <= pageSize;
  $('previous').disabled = page === 0;
  $('next').disabled = first + pageSize >= rows.length;
  $('range').textContent = `${first + 1}–${first + visible.length} of ${rows.length.toLocaleString()} rows`;
}

function renderLine(line, side) {
  if (!line) return h('div', null, { class: 'absent', 'aria-hidden': 'true' });
  const row = h('div', null, { class: 'text-line ' + line.type });
  const code = h('code');
  if (line.parts) line.parts.forEach(part => code.append(part.changed
    ? h('mark', part.text) : document.createTextNode(part.text)));
  else code.textContent = line.text;
  const numbers = side === undefined ? [line.oldNo, line.newNo] : [side ? line.newNo : line.oldNo];
  row.append(...numbers.map(number => h('span', number, { class: 'line-no' })),
    h('span', line.type === 'add' ? '+' : line.type === 'del' ? '−' : ''), code);
  return row;
}

function paintText() {
  const split = textLayout === 'split';
  const body = document.createDocumentFragment();
  $('result-tools').hidden = false;
  $('text-layout').hidden = !result.groups.length;
  $('row-layout').hidden = true;
  $('open-differences').hidden = !result.groups.length;
  $('text-split').setAttribute('aria-pressed', String(split));
  $('text-unified').setAttribute('aria-pressed', String(!split));
  if (split) {
    const header = h('div', null, { class: 'text-split-header' });
    header.append(h('span', 'File 1'), h('span', 'File 2'));
    body.append(header);
  }
  for (const section of result.groups) {
    if (section.skipped) body.append(h('div', `${section.skipped} unchanged lines`, { class: 'context' }));
    if (split) {
      for (const [left, right] of splitLines(section.lines)) {
        const row = h('div', null, { class: 'text-split-row' });
        row.append(renderLine(left, 0), renderLine(right, 1));
        body.append(row);
      }
    } else {
      section.lines.forEach(line => body.append(renderLine(line)));
    }
  }
  if (result.trailing && result.groups.length) body.append(h('div', `${result.trailing} unchanged lines`, { class: 'context' }));
  $('text-result').replaceChildren(body);
  $('text-result').hidden = !result.groups.length;
  $('empty-result').hidden = !!result.groups.length;
  $('empty-result').textContent = 'No text differences.';
}

async function load(side, file) {
  if (!file || locked) return;
  embedded = null;
  const request = ++pending[side];
  sources[side] = null;
  errors[side] = '';
  putSource(side);
  const loading = /\.rds$/i.test(file.name) ? 'Reading RDS. The browser R runtime may take a moment to start.' :
    /\.(pdf|docx)$/i.test(file.name) ? 'Extracting document text…' : 'Reading file…';
  empty(loading);
  reading[side] = true;
  paintDemo();
  try {
    if (badge.locked() && /\.rds$/i.test(file.name)) {
      throw new Error('Network is blocked for this tab, so the browser R runtime can\'t load. Reload the page to read RDS files.');
    }
    const source = await openFile(file);
    if (request !== pending[side]) return;
    sources[side] = source;
    selected[side] = source.sheets?.find(sheet => sheet === selected[1 - side]) ?? source.sheets?.[0] ?? '';
  } catch (error) {
    if (request !== pending[side]) return;
    errors[side] = file.name + ' · ' + error.message;
  } finally {
    if (request === pending[side]) reading[side] = false;
  }
  putSource(side);
  run({ auto: true, negotiate: true });
}

function currentLabels() {
  return locked ? embedded.labels : sources.map((source, side) =>
    ({ name: source.name, sheet: kind === 'table' ? selected[side] : '', ...(source.document ? { document: source.document } : {}) }));
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob(Array.isArray(data) ? data : [data], { type }));
  const link = h('a', null, { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function save(scope) {
  if (!result || (locked && scope === 'full')) return;
  const labels = currentLabels();
  const { rows: allRows, ...review } = result;
  const payload = {
    version: 1, mode: kind, scope, labels, keys: kind === 'table' ? keys : [],
    ...(kind === 'text' ? { layout: textLayout } : { fields: result.fields, textSimilarity }),
    ...(scope === 'review' ? { result: review } : { data: input, view }),
  };
  const copy = shell.cloneNode(true);
  copy.querySelector('#embedded').textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
  download('plank-' + (scope === 'review' ? 'review' : 'comparison') + '.html',
    ['<!doctype html>\n', copy.outerHTML], 'text/html;charset=utf-8');
}

function saveApp() {
  const copy = shell.cloneNode(true);
  copy.querySelector('#embedded').textContent = 'null';
  const parts = ['<!doctype html>\n', copy.outerHTML];
  download('plank-compare.html', parts, 'text/html;charset=utf-8');
  return new Blob(parts).size;
}

const badge = mountLocalBadge(document.querySelector('.app-tools'), {
  sourceUrl: 'https://github.com/jossammil/plank-compare',
  uses: { 'webr.r-wasm.org': 'used only when you open an .rds file' },
  offlineNote: 'Reading .rds files still needs an internet connection.',
  storedItems,
  clearData: () => $('reset').click(),
  saveApp,
});

function setExportable(ready) {
  for (const button of document.querySelectorAll('.export')) button.disabled = !ready;
  $('save-full').hidden = locked;
  $('export-unchanged-row').hidden = ready && kind === 'text';
  $('export-hint').hidden = ready;
}

function timestamp(date = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function printReport(report) {
  $('print-report').innerHTML = toHtml(report);
  const done = () => {
    document.documentElement.classList.remove('printing-report');
    $('print-report').replaceChildren();
  };
  document.documentElement.classList.add('printing-report');
  addEventListener('afterprint', done, { once: true });
  print();
}

function exportAs(format) {
  if (!result) return;
  if (format === 'review' || format === 'full') return save(format);
  const created = timestamp();
  const report = buildReport({ kind, labels: currentLabels(), keys: kind === 'table' ? keys : [], result, created,
    unchanged: $('export-unchanged').checked });
  const name = 'plank-report-' + created.slice(0, 10);
  if (format === 'print') printReport(report);
  else if (format === 'docx') {
    download(name + '.docx', toDocx(report), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  } else if (format === 'md') download(name + '.md', toMarkdown(report), 'text/markdown;charset=utf-8');
  else if (format === 'txt') download(name + '.txt', toText(report), 'text/plain;charset=utf-8');
  else if (format === 'csv') download('plank-differences-' + created.slice(0, 10) + '.csv', toCsv({ kind, result }), 'text/csv;charset=utf-8');
}

$('demo-load').onclick = () => {
  demoFiles.forEach((file, side) => load(side, new File([file.text], file.name, { type: 'text/csv' })));
};

for (const side of [0, 1]) {
  $('file-' + side).onchange = event => {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = '';
    load(side, file);
  };
  const card = $('file-' + side).closest('.file');
  card.ondragover = event => {
    event.preventDefault();
    if (!locked) card.classList.add('dragging');
  };
  card.ondragleave = event => {
    if (!card.contains(event.relatedTarget)) card.classList.remove('dragging');
  };
  card.ondrop = event => {
    event.preventDefault();
    card.classList.remove('dragging');
    load(side, event.dataTransfer.files[0]);
  };
  $('sheet-' + side).onchange = event => {
    selected[side] = event.currentTarget.value;
    paintPreview(side, $('preview-' + side).open);
    run({ auto: true });
  };
}
$('swap').onclick = () => {
  if (locked || reading.some(Boolean)) return;
  for (const list of [sources, selected, errors]) list.reverse();
  filePanes.forEach(pane => pane.reset());
  fileViewInput = undefined;
  putSource(0);
  putSource(1);
  run();
};

function resetApp() {
  clearStoredData();
  // Ignore files that are still being read.
  pending[0]++;
  pending[1]++;
  reading.fill(false);
  sources.fill(null);
  selected.fill('');
  errors.fill('');
  embedded = null;
  locked = false;
  keys = [];
  selectedFields = null;
  textSimilarity = false;
  view = 'differences';
  kind = 'table';
  textLayout = 'split';
  rowLayout = 'column';
  showSimilarity = true;
  fileSide = 0;
  result = input = undefined;
  if ($('viewer-dialog').open) $('viewer-dialog').close();
  filePanes.forEach(pane => pane.reset());
  fileViewInput = undefined;
  applyTheme('light');
  putSource(0);
  putSource(1);
  run();
  message('Reset. Choose File 1 and File 2.');
  $('file-0').focus();
}

$('reset').onclick = () => {
  const stored = storedItems();
  const items = [
    'The files open in this tab and their comparison',
    'Match keys, compared fields, filters, and views',
    stored.length ? 'Data this app stored in your browser: ' + stored.join(', ') : 'Data this app stored in your browser (none right now)',
  ];
  if (embedded) items.push('This saved file closes in this tab. The file itself isn\'t changed.');
  $('reset-list').replaceChildren(...items.map(text => h('li', text)));
  $('reset-dialog').returnValue = '';
  $('reset-dialog').showModal();
};
$('reset-dialog').addEventListener('close', () => {
  if ($('reset-dialog').returnValue === 'reset') resetApp();
});
$('mode').onchange = event => { kind = event.currentTarget.value; run(); };
for (const button of document.querySelectorAll('.export')) {
  button.onclick = () => {
    $('export-menu').open = false;
    exportAs(button.dataset.export);
  };
}
document.addEventListener('click', event => {
  for (const picker of document.querySelectorAll('.picker[open]')) if (!picker.contains(event.target)) picker.open = false;
  if (!$('export-menu').contains(event.target)) $('export-menu').open = false;
});
for (const picker of document.querySelectorAll('.picker')) picker.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !picker.open) return;
  picker.open = false;
  picker.querySelector('summary').focus();
});
// Safari does not focus a checkbox on click, and Escape closes the menu only from inside it.
$('export-unchanged').onchange = event => event.currentTarget.focus();
$('export-menu').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !$('export-menu').open) return;
  $('export-menu').open = false;
  $('export-menu').querySelector('summary').focus();
});
$('view-differences').onclick = () => setView('differences', kind === 'table' && result?.counts?.type ? 'different' : 'all');
$('view-all').onclick = () => setView('all');
$('view-files').onclick = () => setView('files');
for (const side of [0, 1]) $('view-file-' + side).onclick = () => { fileSide = side; paintFileView(); };
narrow.addEventListener('change', () => {
  if (view === 'files' && input && !$('comparison').hidden) paintFileView();
});
$('field-search').oninput = event => {
  const query = event.currentTarget.value.trim().toLowerCase();
  for (const label of $('fields').children) label.hidden = !label.textContent.toLowerCase().includes(query);
};
$('select-fields').onclick = () => $('fields').querySelectorAll('input').forEach(field => { field.checked = true; });
$('clear-fields').onclick = () => $('fields').querySelectorAll('input').forEach(field => { field.checked = false; });
$('apply-fields').onclick = applyFields;
$('text-split').onclick = () => { textLayout = 'split'; paintText(); };
for (const layout of ['column', 'headers']) {
  $('rows-' + layout).onclick = () => { rowLayout = layout; savePreference(ROW_LAYOUT_KEY, layout); paintTable(); };
}
$('show-similarity').onclick = () => {
  showSimilarity = !showSimilarity;
  savePreference(SIMILARITY_KEY, showSimilarity ? 'on' : 'off');
  paint();
};
phone.addEventListener('change', () => {
  if (result && kind === 'table' && view !== 'files' && !$('comparison').hidden) paintTable();
});
$('text-unified').onclick = () => { textLayout = 'unified'; paintText(); };
$('open-differences').onclick = () => {
  const table = kind === 'text' ? textDiffTable(result.groups) : diffTable(filteredRows());
  openPlank(table, 'Differences', darkTheme());
};
$('open-issues').onclick = () => openPlank(issueTable(result.issues), 'Key issues', darkTheme());
$('apply-key').onclick = () => {
  const selectedKeys = [...$('keys').querySelectorAll('input:checked')].map(input => input.value);
  if (selectedKeys.length) selectKeys(selectedKeys);
  else $('key-error').textContent = 'Select a column or choose Use row position.';
};
$('clear-key').onclick = () => selectKeys([]);
function changePage(offset) {
  page += offset;
  paintTable();
  $('controls').scrollIntoView({ block: 'start' });
}
$('previous').onclick = () => changePage(-1);
$('next').onclick = () => changePage(1);

if (embedded && !locked) {
  embedded.labels.forEach((label, side) => { sources[side] = fromPayload(label, embedded.data[side]); });
}
[0, 1].forEach(side => {
  selected[side] = sources[side]?.sheets?.[0] ?? '';
  putSource(side);
});
run();
