import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { gzipSync, strToU8 } from 'fflate';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const write = (path, data) => writeFile(new URL(path, root), data);
const [app, engine, html, license, css, js] = await Promise.all([
  build({ entryPoints: [new URL('./app.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', minify: true, loader: { '.R': 'text' }, legalComments: 'eof' }),
  build({ entryPoints: [new URL('./engine.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', globalName: 'PlankCompare', minify: true, platform: 'neutral' }),
  read('srcjs/index.html'),
  Promise.all(['LICENSE.md', 'node_modules/fflate/LICENSE', 'node_modules/hyparquet/LICENSE', 'node_modules/fzstd/LICENSE',
    'node_modules/hyparquet-writer/LICENSE', 'srcjs/vendor/plank/COPYRIGHTS']
    .map(read)).then(licenses => licenses.join('\n\n')),
  read('srcjs/vendor/plank/plank.css'),
  read('srcjs/vendor/plank/plank-core.js'),
]);
const assets = Buffer.from(gzipSync(strToU8(JSON.stringify({ css, js })), { level: 9, mtime: 0 })).toString('base64');
const page = html.replace('/* PLANK ASSETS */', () => assets)
  .replace('<!-- LICENSE -->', () => '<!--\n' + license + '\n-->')
  .replace('/* APPLICATION */', () => app.outputFiles[0].text);
await mkdir(new URL('dist/', root), { recursive: true });
await Promise.all([
  write('dist/index.html', page),
  write('dist/plank-compare.plank.html', page),
  write('dist/.nojekyll', ''),
  write('inst/app/index.html', page),
  write('inst/app/engine.js', engine.outputFiles[0].text),
  write('inst/app/THIRD-PARTY.txt', license),
]);
