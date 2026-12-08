import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compare, decode } from './engine.js';
import { readParquet } from './parquet.js';

async function read(name) {
  const fixture = await readFile(new URL('./fixtures/' + name + '.parquet', import.meta.url));
  return readParquet(fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength));
}

test('matches equivalent list cells from Arrow and nanoparquet', async () => {
  const [arrow, nano] = await Promise.all([read('arrow-list'), read('nano-list')]);
  assert.deepEqual(compare([arrow, nano], ['case_id']).counts,
    { changed: 0, added: 0, removed: 0, type: 0, same: 3 });
  assert.deepEqual(arrow.rows.map(row => decode(row[1])[1]), [['a', null], [], null]);
});

test('reads Zstandard-compressed Parquet with signed numeric types', async () => {
  const table = await read('revised');
  assert.equal(table.rows.length, 5);
  assert.deepEqual(table.types, ['Text', 'Integer', 'Number', 'Text']);
});
