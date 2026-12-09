// Column comparison adapted from DENR.

/** Columns both tables have, in A's order; plus the ones only in A or only in B. */
export function compareColumns(a, b) {
  const inB = new Set(b.columns), inA = new Set(a.columns);
  return { common: a.columns.filter(c => inB.has(c)), removed: a.columns.filter(c => !inB.has(c)), added: b.columns.filter(c => !inA.has(c)) };
}
