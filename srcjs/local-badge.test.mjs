import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedHosts, formatSize } from './local-badge.js';

const page = "default-src 'none'; script-src 'unsafe-inline' blob: https://webr.r-wasm.org; connect-src https://webr.r-wasm.org; base-uri 'none'";

test('the badge reads allowed hosts from the security policy', () => {
  assert.deepEqual(allowedHosts([page]), ['webr.r-wasm.org']);
  assert.deepEqual(allowedHosts(["default-src 'none'"]), []);
  assert.deepEqual(allowedHosts(["default-src 'self'"]), ['this site']);
  assert.deepEqual(allowedHosts([]), ['any host']);
});

test('blocking the network narrows every policy to no hosts', () => {
  assert.deepEqual(allowedHosts([page, "connect-src 'none'; script-src 'unsafe-inline' blob:"]), []);
});

test('sizes read as KB or MB', () => {
  assert.equal(formatSize(1387875), '1.4 MB');
  assert.equal(formatSize(2560), '3 KB');
});
