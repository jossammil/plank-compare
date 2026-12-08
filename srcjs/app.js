import { compare, compareText, decode, encode, suggestKey } from './engine.js';
import { compareColumns } from './table-diff.js';
import { openFile } from './import.js';

const $ = id => document.getElementById(id);
const shell = document.documentElement.cloneNode(true);
const sources = [null, null];
const selected = ['', ''];
const pending = [0, 0];
const errors = ['', ''];
const modes = { changed: 'Changed', added: 'Added', removed: 'Removed', type: 'Type only' };
const pageSize = 50;
let themeStorage;
try { themeStorage = localStorage; } catch { /* local file without storage */ }
let embedded = JSON.parse($('embedded').textContent);
let example = !embedded;
let locked = embedded?.scope === 'review';
let keys = embedded?.keys ?? [];
let filter = 'all';
let page = 0;
let kind = embedded?.mode ?? 'table';
let result;
let input;

function h(tag, text, attrs = {}) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

function applyTheme(theme) {
  const selectedTheme = theme === 'terminal' ? 'terminal' : 'light';
  $('theme').value = selectedTheme;
  document.documentElement.dataset.theme = selectedTheme;
}
try { applyTheme(themeStorage?.getItem('plank-compare-theme')); } catch { applyTheme('light'); }
$('theme').addEventListener('change', event => {
  const theme = event.currentTarget.value;
  applyTheme(theme);
  try { themeStorage?.setItem('plank-compare-theme', theme); } catch { /* optional preference */ }
});

function fromPayload(label, data) {
  if (typeof data === 'string') return { name: label.name, text: data };
  return { name: label.name, sheets: [label.sheet], get: () => data };
}

function demo(name, raw) {
  const data = {
    columns: ['Case ID', 'Setting', 'Review status'],
    rows: raw.map(row => row.map(value => encode('Text', value))),
    numbers: raw.map((_, index) => index + 2),
  };
  return fromPayload({ name, sheet: 'Example table' }, data);
}

function putSource(side) {
  const source = sources[side];
  const label = locked ? embedded.labels[side] : null;
  const select = $('sheet-' + side);
  $('name-' + side).textContent = label?.name ?? source?.name ?? 'No file selected';
  const sheets = label?.sheet ? [label.sheet] : source?.sheets ?? [];
  select.replaceChildren(...sheets.map(sheet => h('option', sheet, { value: sheet })));
  select.value = label?.sheet ?? selected[side];
  select.disabled = locked;
  $('sheet-label-' + side).hidden = !sheets.length || !/\.xls[mx]$/i.test(label?.name ?? source?.name ?? '');
  $('file-' + side).closest('label').hidden = locked;
}

function message(text, error = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
}

function empty(text, error = false) {
  result = null;
  $('comparison').hidden = true;
  $('save-review').disabled = $('save-full').disabled = true;
  message(text, error);
}

function run({ auto = false, negotiate = false } = {}) {
  $('key-picker').open = false;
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
    empty(details || 'Choose an original and a revised file.', Boolean(details));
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
      result = compare(input, keys);
    } else if (kind === 'text' && textPair) {
      input = sources.map(source => source.text);
      result = compareText(...input);
    } else {
      throw new Error('Choose two tables or two text files. CSV and TSV can also be compared as text.');
    }
    paint();
  } catch (error) {
    empty(error.message, true);
  }
}

function showMatching() {
  empty('Choose matching columns or use row position.');
  $('comparison').hidden = false;
  $('diff-title').textContent = 'Match rows';
  $('key-picker').hidden = false;
  $('key-picker').open = true;
  $('schema').replaceChildren();
  $('filters').replaceChildren();
  $('table-frame').hidden = $('pager').hidden = $('text-result').hidden = true;
  $('empty-result').hidden = $('issues').hidden = true;
  setKeys(compareColumns(...input).common);
}

function paint() {
  $('diff-title').textContent = 'Differences';
  $('comparison').hidden = false;
  $('save-full').disabled = locked;
  $('save-review').disabled = false;
  const context = example ? 'Fictional example · ' : locked ? 'Saved review · ' : embedded ? 'Saved comparison · ' : '';
  $('key-picker').hidden = kind !== 'table' || locked;
  if (kind === 'table') {
    const [original, revised] = result.rowCounts;
    message(context + `${original.toLocaleString()} original rows · ${revised.toLocaleString()} revised rows`);
    setKeys();
    paintSchema();
    paintIssues();
    paintTable();
    $('text-result').hidden = true;
  } else {
    $('issues').hidden = true;
    $('schema').replaceChildren();
    $('filters').replaceChildren();
    $('table-frame').hidden = $('pager').hidden = true;
    message(context + `${result.added.toLocaleString()} lines added · ${result.removed.toLocaleString()} lines removed`);
    paintText();
  }
}

function setKeys(columns = result.columns.common) {
  $('match-label').textContent = keys ? 'Match rows by ' + (keys.length ? keys.join(' + ') : 'row position') : 'Choose matching columns';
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
    result = compare(input, next);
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

function paintSchema() {
  const { columns } = result;
  const details = [];
  if (locked) details.push(h('p', keys.length ? 'Matched by ' + keys.join(' + ') : 'Matched by row position'));
  if (columns.removed.length) details.push(h('p', 'Columns only in original · ' + columns.removed.join(', ')));
  if (columns.added.length) details.push(h('p', 'Columns only in revised · ' + columns.added.join(', ')));
  if (columns.reordered) details.push(h('p', 'Shared columns are in a different order.'));
  if (columns.types.length) {
    const section = h('details');
    const list = h('dl');
    columns.types.forEach(item => {
      list.append(h('dt', item.name), h('dd', 'Original ' + item.original + ' · Revised ' + item.revised));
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
      h('p', `${issue.side ? 'Revised' : 'Original'} row ${issue.number} · ${issue.reason}${issue.key ? ' · ' + issue.key : ''}`)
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
  const label = value == null ? 'No cached value' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  td.append(document.createTextNode(label));
  td.append(h('span', type, { class: 'kind' }));
  if (formula) td.append(h('div', formula, { class: 'kind' }));
  return td;
}

function group(entry, target) {
  const header = h('tr', null, { class: 'group' });
  const title = h('th', modes[entry.status] + ' · ' + entry.key, { colspan: '3' });
  const positions = [entry.original != null && 'Original row ' + entry.original,
    entry.output != null && 'Revised row ' + entry.output].filter(Boolean);
  title.append(h('span', positions.join(' · '), { class: 'loc' }));
  header.append(title);
  target.append(header);
  for (const [name, before, after, reason] of entry.fields) {
    const row = h('tr', null, { class: entry.status });
    const title = h('th', name, { scope: 'row' });
    if (reason === 'type') title.append(h('span', 'Type differs', { class: 'kind' }));
    row.append(title, valueCell(before, reason === 'type' ? '' : 'before'), valueCell(after, reason === 'type' ? '' : 'after'));
    target.append(row);
  }
}

function paintTable() {
  const focus = $('filters').contains(document.activeElement) && document.activeElement.dataset.filter;
  const buttons = Object.entries({ all: 'All differences', ...modes }).map(([id, label]) => {
    const count = id === 'all' ? result.entries.length : result.counts[id];
    const button = h('button', label + ' ' + count.toLocaleString(),
      { type: 'button', 'data-filter': id, 'aria-pressed': String(id === filter) });
    button.onclick = () => { filter = id; page = 0; paintTable(); };
    return button;
  });
  $('filters').replaceChildren(...buttons, h('span', result.counts.same.toLocaleString() + ' unchanged', { class: 'note' }));
  if (focus) buttons.find(button => button.dataset.filter === focus)?.focus();
  const rows = filter === 'all' ? result.entries : result.entries.filter(entry => entry.status === filter);
  const first = page * pageSize;
  const visible = rows.slice(first, first + pageSize);
  const fragment = document.createDocumentFragment();
  visible.forEach(entry => group(entry, fragment));
  $('diff-rows').replaceChildren(fragment);
  $('table-frame').hidden = !rows.length;
  $('table-frame').scrollTop = 0;
  $('empty-result').hidden = !!rows.length;
  $('empty-result').textContent = filter === 'all' ? 'No differences among matched rows.' : 'No rows in this view.';
  $('pager').hidden = rows.length <= pageSize;
  $('previous').disabled = page === 0;
  $('next').disabled = first + pageSize >= rows.length;
  $('range').textContent = `${first + 1}–${first + visible.length} of ${rows.length.toLocaleString()} rows`;
}

function paintText() {
  const body = document.createDocumentFragment();
  for (const section of result.groups) {
    if (section.skipped) body.append(h('div', `${section.skipped} unchanged lines`, { class: 'context' }));
    for (const line of section.lines) {
      const row = h('div', null, { class: 'text-line ' + line.type });
      const code = h('code');
      if (line.parts) line.parts.forEach(part => code.append(part.changed
        ? h('mark', part.text) : document.createTextNode(part.text)));
      else code.textContent = line.text;
      row.append(h('span', line.oldNo, { class: 'line-no' }), h('span', line.newNo, { class: 'line-no' }),
        h('span', line.type === 'add' ? '+' : line.type === 'del' ? '−' : ''), code);
      body.append(row);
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
  if (example) {
    sources.fill(null);
    selected.fill('');
    putSource(0);
    putSource(1);
    example = false;
  }
  embedded = null;
  const request = ++pending[side];
  sources[side] = null;
  errors[side] = '';
  putSource(side);
  empty(/\.rds$/i.test(file.name) ? 'Reading RDS. The browser R runtime may take a moment to start.' : 'Reading file…');
  try {
    const source = await openFile(file);
    if (request !== pending[side]) return;
    sources[side] = source;
    selected[side] = source.sheets?.find(sheet => sheet === selected[1 - side]) ?? source.sheets?.[0] ?? '';
  } catch (error) {
    if (request !== pending[side]) return;
    errors[side] = file.name + ' · ' + error.message;
  }
  putSource(side);
  run({ auto: true, negotiate: true });
}

function save(scope) {
  if (!result || (locked && scope === 'full')) return;
  const labels = locked ? embedded.labels : sources.map((source, side) =>
    ({ name: source.name, sheet: kind === 'table' ? selected[side] : '' }));
  const payload = {
    version: 1, mode: kind, scope, labels, keys: kind === 'table' ? keys : [],
    ...(scope === 'review' ? { result } : { data: input }),
  };
  const copy = shell.cloneNode(true);
  copy.querySelector('#embedded').textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
  const blob = new Blob(['<!doctype html>\n', copy.outerHTML], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = h('a', null, { href: url, download: 'plank-' + (scope === 'review' ? 'review' : 'comparison') + '.html' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

for (const side of [0, 1]) {
  $('file-' + side).onchange = event => {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = '';
    load(side, file);
  };
  const card = $('file-' + side).closest('.file');
  card.ondragover = event => event.preventDefault();
  card.ondrop = event => { event.preventDefault(); load(side, event.dataTransfer.files[0]); };
  $('sheet-' + side).onchange = event => {
    selected[side] = event.currentTarget.value;
    run({ auto: true });
  };
}
$('mode').onchange = event => { kind = event.currentTarget.value; run(); };
$('save-review').onclick = () => save('review');
$('save-full').onclick = () => save('full');
$('apply-key').onclick = () => {
  const selectedKeys = [...$('keys').querySelectorAll('input:checked')].map(input => input.value);
  if (selectedKeys.length) selectKeys(selectedKeys);
  else $('key-error').textContent = 'Select a column or choose Use row position.';
};
$('clear-key').onclick = () => selectKeys([]);
$('previous').onclick = () => { page--; paintTable(); };
$('next').onclick = () => { page++; paintTable(); };

if (example) {
  sources[0] = demo('original-example.csv', [
    ['DEMO-001', 'County jail', 'Pending'], ['DEMO-002', 'State prison', 'Reviewed'],
    ['DEMO-003', 'County jail', 'Pending'],
  ]);
  sources[1] = demo('revised-example.csv', [
    ['DEMO-002', 'State prison', 'Reviewed'], ['DEMO-001', 'County jail', 'Reviewed'],
    ['DEMO-004', 'State prison', 'Reviewed'],
  ]);
  keys = ['Case ID'];
} else if (!locked) {
  embedded.labels.forEach((label, side) => { sources[side] = fromPayload(label, embedded.data[side]); });
}
[0, 1].forEach(side => {
  selected[side] = sources[side]?.sheets?.[0] ?? '';
  putSource(side);
});
run();
