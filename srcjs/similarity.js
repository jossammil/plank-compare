// Jaro–Winkler similarity for short text. Similarity is never used to pair rows.
export function shortTextSimilarity([leftType, left, oldFormula], [rightType, right, newFormula]) {
  const textTypes = ['Text', 'Factor'];
  if (oldFormula || newFormula || !textTypes.includes(leftType) || !textTypes.includes(rightType) ||
    typeof left !== 'string' || typeof right !== 'string' || !left.trim() || !right.trim() ||
    left.length > 256 || right.length > 256) return null;
  const a = Array.from(left.normalize('NFC')), b = Array.from(right.normalize('NFC'));
  if (a.length > 128 || b.length > 128) return null;
  const radius = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const used = new Uint8Array(b.length);
  const matched = [];
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(i - radius, 0), end = Math.min(i + radius + 1, b.length);
    for (let j = start; j < end; j++) {
      if (used[j] || a[i] !== b[j]) continue;
      used[j] = 1;
      matched.push(a[i]);
      break;
    }
  }
  const count = matched.length;
  if (!count) return 0;
  const ordered = b.filter((_, i) => used[i]);
  const transpositions = matched.filter((character, i) => character !== ordered[i]).length / 2;
  const jaro = (count / a.length + count / b.length + (count - transpositions) / count) / 3;
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return Math.round(100 * (jaro >= 0.7 ? jaro + prefix * 0.1 * (1 - jaro) : jaro));
}
