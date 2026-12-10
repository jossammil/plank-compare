import assert from 'node:assert/strict';
import test from 'node:test';
import { ROW_LAYOUT_KEY, SIMILARITY_KEY, THEME_KEY, clearStoredData, storedItems } from './local-data.js';

function fakeStore(entries) {
  const data = new Map(Object.entries(entries));
  return {
    get length() { return data.size; },
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => data.delete(key),
    has: key => data.has(key),
  };
}

test('reset clears only this app\'s stored data', () => {
  const local = fakeStore({ [THEME_KEY]: 'terminal', 'plank-compare-draft': '{}', 'other-app': 'keep' });
  const session = fakeStore({ 'plank-compare-view': 'all' });
  assert.deepEqual(storedItems([local, session]), ['draft', 'Theme choice', 'view']);
  clearStoredData([local, session]);
  assert.deepEqual(storedItems([local, session]), []);
  assert.ok(local.has('other-app'));
});

test('blocked storage does not stop a reset', () => {
  const blocked = { get length() { throw new Error('blocked'); } };
  assert.deepEqual(storedItems([blocked]), []);
  assert.doesNotThrow(() => clearStoredData([blocked]));
});

test('display preferences are listed by name and cleared with the rest', () => {
  const local = fakeStore({ [ROW_LAYOUT_KEY]: 'headers', [SIMILARITY_KEY]: 'off' });
  assert.deepEqual(storedItems([local]), ['Row details layout', 'Similarity display']);
  clearStoredData([local]);
  assert.deepEqual(storedItems([local]), []);
});
