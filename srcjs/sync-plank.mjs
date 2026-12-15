// Copies Plank's built viewer into srcjs/vendor/plank/ and records its version
// and commit in VERSION.json. Plank is only read, never changed. When the
// copy already matches Plank's build, nothing is written (VERSION.json
// included), so repeating a sync makes no change.
//   npm run sync-plank                 (Plank checked out beside this repo, at ../plank)
//   PLANK_DIR=/path/to/plank npm run sync-plank
// Then run npm test and npm run build, and commit srcjs/vendor/plank/ and inst/app/.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Files copied into srcjs/vendor/plank/, and where each comes from in Plank. */
const FILES = {
  'plank-core.js': 'inst/htmlwidgets/lib/plank/plank-core.js',
  'plank.css': 'inst/htmlwidgets/lib/plank/plank.css',
  COPYRIGHTS: 'inst/COPYRIGHTS',
  LICENSE: 'LICENSE',
};
/** The embedding API srcjs/plank-preview.js is written for (Plank.apiVersion). */
const API_VERSION = 1;

const vendor = new URL('vendor/plank/', import.meta.url).pathname;
const dir = path.resolve(process.env.PLANK_DIR || '../plank');
const git = (...args) => {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
};

let description;
try { description = await readFile(path.join(dir, 'DESCRIPTION'), 'utf8'); }
catch { console.error(`Plank not found at ${dir}. Set PLANK_DIR to its folder.`); process.exit(1); }
const version = /^Version:\s*(.+)$/m.exec(description)?.[1]?.trim() || 'unknown';

const incoming = {};
const current = {};
for (const [target, source] of Object.entries(FILES)) {
  incoming[target] = await readFile(path.join(dir, source));
  current[target] = await readFile(path.join(vendor, target)).catch(() => null);
}
if (Object.keys(FILES).every(name => current[name]?.equals(incoming[name]))) {
  console.log(`Already using Plank's current build (${version}); nothing copied.`);
  process.exit(0);
}

// A new embedding API version means plank-preview.js needs changing by hand.
const index = await readFile(path.join(dir, 'srcjs/src/index.js'), 'utf8').catch(() => '');
const api = Number(/export const API_VERSION\s*=\s*(\d+)/.exec(index)?.[1]);
if (api !== API_VERSION) {
  console.error(`Plank ${version} has embedding API version ${api || 'unknown'}; plank-compare is written for ${API_VERSION}. Read Plank's NEWS.md, update srcjs/plank-preview.js, then raise API_VERSION in srcjs/sync-plank.mjs.`);
  process.exit(1);
}

for (const name of Object.keys(FILES)) await writeFile(path.join(vendor, name), incoming[name]);
const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain', '--', ...Object.values(FILES)) !== '';
const info = { package: 'plank', version, commit, dirty, files: Object.keys(FILES), syncedAt: new Date().toISOString() };
await writeFile(path.join(vendor, 'VERSION.json'), `${JSON.stringify(info, null, 2)}\n`);
console.log(`Copied Plank ${version} (${commit.slice(0, 7) || 'no git'}${dirty ? ', uncommitted changes' : ''}) into srcjs/vendor/plank/.`);
