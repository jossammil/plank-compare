// Compares two tables (rows of strings with a header row): columns added and
// removed, rows added and removed, and changed cells, matching rows by a key
// column or by position. Pure: unit-tested.

/** Columns both tables have, in A's order; plus the ones only in A or only in B. */
export function compareColumns(a, b) {
  const inB = new Set(b.columns), inA = new Set(a.columns);
  return { common: a.columns.filter(c => inB.has(c)), removed: a.columns.filter(c => !inB.has(c)), added: b.columns.filter(c => !inA.has(c)) };
}

/**
 * The comparison. key: a common column name, or null to match rows by position.
 * Returns { columns, rows: [{ status, key, a, b, changed: [column names] }], counts, duplicateKeys }.
 */
export function diffTables(a, b, { key = null } = {}) {
  const columns = compareColumns(a, b);
  const ai = Object.fromEntries(a.columns.map((c, i) => [c, i]));
  const bi = Object.fromEntries(b.columns.map((c, i) => [c, i]));
  const rows = [];
  const counts = { same: 0, changed: 0, added: 0, removed: 0 };
  let duplicateKeys = 0;
  const compare = (ra, rb, label) => {
    const changed = columns.common.filter(c => ra[ai[c]] !== rb[bi[c]]);
    const status = changed.length ? 'changed' : 'same';
    counts[status]++;
    rows.push({ status, key: label, a: ra, b: rb, changed });
  };
  if (key && key in ai && key in bi) {
    const index = new Map();
    for (const r of b.rows) { const k = r[bi[key]]; if (index.has(k)) duplicateKeys++; else index.set(k, r); }
    const matched = new Set();
    for (const ra of a.rows) {
      const k = ra[ai[key]];
      const rb = index.get(k);
      if (rb && !matched.has(k)) { matched.add(k); compare(ra, rb, k); }
      else { counts.removed++; rows.push({ status: 'removed', key: k, a: ra, b: null, changed: [] }); }
    }
    for (const rb of b.rows) {
      const k = rb[bi[key]];
      if (!matched.has(k)) { counts.added++; rows.push({ status: 'added', key: k, a: null, b: rb, changed: [] }); matched.add(k); }
    }
  } else {
    const n = Math.max(a.rows.length, b.rows.length);
    for (let i = 0; i < n; i++) {
      const ra = a.rows[i], rb = b.rows[i];
      if (ra && rb) compare(ra, rb, String(i + 1));
      else if (ra) { counts.removed++; rows.push({ status: 'removed', key: String(i + 1), a: ra, b: null, changed: [] }); }
      else { counts.added++; rows.push({ status: 'added', key: String(i + 1), a: null, b: rb, changed: [] }); }
    }
  }
  return { columns, rows, counts, duplicateKeys, aIndex: ai, bIndex: bi };
}
