import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { gzipSync, strToU8 } from 'fflate';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const write = (path, data) => writeFile(new URL(path, root), data);
// License notices for the dependencies bundled into the browser Word reader.
const wordNotices = [
  '@xmldom/xmldom/LICENSE', 'base64-js/LICENSE', 'dingbat-to-unicode/LICENSE',
  'jszip/LICENSE.markdown', 'lop/LICENSE', 'underscore/LICENSE', 'xmlbuilder/LICENSE',
  'lie/license.md', 'immediate/LICENSE.txt', 'pako/LICENSE', 'readable-stream/LICENSE',
  'core-util-is/LICENSE', 'inherits/LICENSE', 'isarray/README.md', 'process-nextick-args/license.md',
  'safe-buffer/LICENSE', 'string_decoder/LICENSE', 'util-deprecate/LICENSE', 'setimmediate/LICENSE.txt',
  'duck/LICENSE', 'option/LICENSE',
];
const [app, engine, html, license, css, js] = await Promise.all([
  build({ entryPoints: [new URL('./app.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', minify: true, loader: { '.R': 'text' }, legalComments: 'eof' }),
  build({ entryPoints: [new URL('./r-engine.js', import.meta.url).pathname], bundle: true, write: false,
    format: 'iife', globalName: 'PlankCompare', minify: true, platform: 'neutral' }),
  read('srcjs/index.html'),
  Promise.all(['LICENSE.md', 'node_modules/fflate/LICENSE', 'node_modules/hyparquet/LICENSE', 'node_modules/fzstd/LICENSE',
    'srcjs/vendor/plank/COPYRIGHTS',
    'node_modules/mammoth/LICENSE', 'node_modules/pdfjs-dist/LICENSE',
    ...wordNotices.map(notice => 'node_modules/' + notice)]
    .map(async path => {
      const license = await read(path);
      return path.endsWith('isarray/README.md') ? license.slice(license.lastIndexOf('Copyright')) : license;
    })).then(licenses => licenses.map(license => license.replace(/[ \t]+$/gm, '').trim()).join('\n\n') + '\n'),
  read('srcjs/vendor/plank/plank.css'),
  read('srcjs/vendor/plank/plank-core.js'),
]);
const compress = source => Buffer.from(gzipSync(strToU8(source), { level: 9, mtime: 0 })).toString('base64');
const documentReaders = await Promise.all([
  read('node_modules/mammoth/mammoth.browser.min.js'),
  read('node_modules/pdfjs-dist/legacy/build/pdf.min.mjs'),
  read('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
]);
const page = html.replace('/* PLANK ASSETS */', () => compress(JSON.stringify({ css, js })))
  .replace('/* WORD READER */', () => compress(documentReaders[0]))
  .replace('/* PDF READER */', () => compress(documentReaders[1]))
  .replace('/* PDF WORKER */', () => compress(documentReaders[2]))
  .replace('<!-- LICENSE -->', () => '<!--\n' + license + '\n-->')
  .replace('/* APPLICATION */', () => app.outputFiles[0].text);
// The GitHub Pages demo offers two example files; the R package's copy does not.
const demoNames = ['classic_horror_catalog_v1.csv', 'classic_horror_catalog_v2.csv'];
const demoFiles = await Promise.all(demoNames.map(async name => ({ name, text: await read('docs/examples/' + name) })));
const demoPage = page.replace('/* DEMO FILES */', () => JSON.stringify(demoFiles).replaceAll('<', '\\u003c'));
const packagePage = page.replace('/* DEMO FILES */', '');
await mkdir(new URL('dist/', root), { recursive: true });
await Promise.all([
  write('dist/index.html', demoPage),
  write('dist/plank-compare.plank.html', demoPage),
  write('dist/.nojekyll', ''),
  write('inst/app/index.html', packagePage),
  write('inst/app/engine.js', engine.outputFiles[0].text),
  write('inst/app/THIRD-PARTY.txt', license),
]);
