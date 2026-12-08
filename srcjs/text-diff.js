// Line diff (Myers' algorithm) with word-level changes inside changed lines,
// grouped into GitHub-style hunks. Pure: unit-tested.

/** Shortest edit script between two arrays: [{ type: 'eq'|'del'|'add', a?, b? }] (indices). */
export function diffSequences(a, b, equal = (x, y) => x === y) {
  const n = a.length, m = b.length, max = n + m;
  const v = new Map([[1, 0]]);
  const trace = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && equal(a[x], b[y])) { x++; y++; }
      v.set(k, x);
      if (x >= n && y >= m) { found = true; break; }
    }
    if (d > 1000) break; // very different inputs: stop searching and fall back below
  }
  if (!found) return [...a.map((_, i) => ({ type: 'del', a: i })), ...b.map((_, j) => ({ type: 'add', b: j }))];
  // Walk back through the trace to recover the edits.
  const ops = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && (vd.get(k - 1) ?? -1) < (vd.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const prevX = vd.get(prevK) ?? 0, prevY = prevX - prevK;
    while (x > prevX && y > prevY) { x--; y--; ops.push({ type: 'eq', a: x, b: y }); }
    if (d > 0) { if (x === prevX) { y--; ops.push({ type: 'add', b: y }); } else { x--; ops.push({ type: 'del', a: x }); } }
  }
  return ops.reverse();
}

const tokens = line => line.match(/\s+|[A-Za-z0-9_.]+|[^\sA-Za-z0-9_.]/g) || [];

/** Word-level parts of a changed line pair: [{ text, changed }] for each side. */
export function wordDiff(oldLine, newLine) {
  const a = tokens(oldLine), b = tokens(newLine);
  if (a.length * b.length > 250000) return { old: [{ text: oldLine, changed: true }], new: [{ text: newLine, changed: true }] };
  const ops = diffSequences(a, b);
  const old = [], neu = [];
  const push = (list, text, changed) => { const last = list.at(-1); if (last && last.changed === changed) last.text += text; else list.push({ text, changed }); };
  for (const op of ops) {
    if (op.type === 'eq') { push(old, a[op.a], false); push(neu, b[op.b], false); }
    else if (op.type === 'del') push(old, a[op.a], true);
    else push(neu, b[op.b], true);
  }
  return { old, new: neu };
}

/**
 * Compares two texts line by line. Returns { lines, added, removed, hunks }:
 * lines are { type, oldNo, newNo, text, parts? } and hunks group changes with
 * `context` unchanged lines around them (the rest folds away).
 */
export function diffText(oldText, newText, { context = 3 } = {}) {
  const a = String(oldText).replace(/\r\n/g, '\n').split('\n');
  const b = String(newText).replace(/\r\n/g, '\n').split('\n');
  if (a.at(-1) === '' && b.at(-1) === '') { a.pop(); b.pop(); }
  const ops = diffSequences(a, b);
  const lines = [];
  let added = 0, removed = 0;
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (op.type === 'eq') { lines.push({ type: 'eq', oldNo: op.a + 1, newNo: op.b + 1, text: a[op.a] }); continue; }
    // A run of removals followed by additions: pair them up for word-level highlighting.
    const dels = [], adds = [];
    while (i < ops.length && ops[i].type === 'del') dels.push(ops[i++]);
    while (i < ops.length && ops[i].type === 'add') adds.push(ops[i++]);
    i--;
    const pairs = Math.min(dels.length, adds.length);
    const delLines = dels.map((d, j) => ({ type: 'del', oldNo: d.a + 1, text: a[d.a], parts: j < pairs ? wordDiff(a[d.a], b[adds[j].b]).old : null }));
    const addLines = adds.map((d, j) => ({ type: 'add', newNo: d.b + 1, text: b[d.b], parts: j < pairs ? wordDiff(a[dels[j].a], b[d.b]).new : null }));
    removed += dels.length; added += adds.length;
    lines.push(...delLines, ...addLines);
  }
  const hunks = [];
  let current = null;
  lines.forEach((line, index) => {
    if (line.type === 'eq') return;
    const start = Math.max(0, index - context), end = Math.min(lines.length - 1, index + context);
    if (current && start <= current.end + 1) current.end = end;
    else { current = { start, end }; hunks.push(current); }
  });
  return { lines, added, removed, hunks };
}

/** Align changed lines for the two-column view, with a blank cell for an unpaired line. */
export function splitLines(lines) {
  const pairs = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (line.type === 'eq') {
      pairs.push([line, line]);
      index++;
      continue;
    }
    const left = [], right = [];
    while (index < lines.length && lines[index].type !== 'eq') {
      const changed = lines[index++];
      (changed.type === 'del' ? left : right).push(changed);
    }
    for (let row = 0; row < Math.max(left.length, right.length); row++) {
      pairs.push([left[row], right[row]]);
    }
  }
  return pairs;
}
