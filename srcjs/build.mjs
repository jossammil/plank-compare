import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const write = (path, data) => writeFile(new URL(path, root), data);
const [app, engine, html, license] = await Promise.all([
  build({ entryPoints: [new URL('./app.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', minify: true, loader: { '.R': 'text' }, legalComments: 'eof' }),
  build({ entryPoints: [new URL('./engine.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', globalName: 'PlankCompare', minify: true, platform: 'neutral' }),
  read('srcjs/index.html'),
  Promise.all(['LICENSE.md', 'node_modules/fflate/LICENSE', 'node_modules/hyparquet/LICENSE', 'node_modules/fzstd/LICENSE']
    .map(read)).then(licenses => licenses.join('\n\n')),
]);
const page = html.replace('<!-- LICENSE -->', () => '<!--\n' + license + '\n-->')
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
