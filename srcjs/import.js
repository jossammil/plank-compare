import { readParquet } from './parquet.js';
import { fromColumns, parseDelimited } from './engine.js';
import { openWorkbook } from './workbook.js';
import { readDocument } from './documents.js';
import frameCode from '../inst/app/frame.R';

const webRBase = 'https://webr.r-wasm.org/v0.6.1/';
const decoder = new TextDecoder('utf-8', { fatal: true });
let rReady;
let rFile = 0;

const asFile = (name, sheet, table) => ({
  name, sheets: [sheet], get: () => table,
});

async function startR() {
  const { WebR, ChannelType } = await import(webRBase + 'webr.mjs');
  const runtime = new WebR({ baseUrl: webRBase, channelType: ChannelType.PostMessage, interactive: false });
  let timer;
  try {
    await Promise.race([
      runtime.init(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('R startup timed out.')), 40000); }),
    ]);
    await runtime.evalRVoid(frameCode);
    return runtime;
  } catch (error) {
    runtime.close();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parseR(node) {
  if (node.type === 'null') return null;
  if (node.type === 'list') return node.values.map(parseR);
  return node.values;
}

async function readRds(bytes) {
  if (!rReady) rReady = startR().catch(error => {
    rReady = null;
    throw new Error('The browser R reader could not start. Check your connection or open this RDS with the R package.', { cause: error });
  });
  const runtime = await rReady;
  const path = '/tmp/plank-compare-' + ++rFile + '.rds';
  await runtime.FS.writeFile(path, new Uint8Array(bytes));
  try {
    const shelter = await new runtime.Shelter();
    try {
      const object = await shelter.evalR(`plank_frame(readRDS("${path}"))`);
      const [names, types, data] = parseR(await object.toJs({ depth: 50 }));
      return fromColumns(names.flat(), data, types.flat());
    } finally {
      await shelter.purge();
    }
  } finally {
    await runtime.FS.unlink(path);
  }
}

export async function openFile(file) {
  const name = file.name;
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  if (extension === 'parquet') {
    const fileBuffer = { byteLength: file.size, slice: (start, end) => file.slice(start, end).arrayBuffer() };
    return asFile(name, 'Parquet table', await readParquet(fileBuffer));
  }
  const bytes = await file.arrayBuffer();
  if (extension === 'xlsx' || extension === 'xlsm') return openWorkbook(name, new Uint8Array(bytes));
  if (extension === 'rds') return asFile(name, 'R data frame', await readRds(bytes));
  if (extension === 'pdf' || extension === 'docx') return readDocument(name, bytes, extension);
  if (extension === 'doc') throw new Error('Save this Word file as .docx before comparing it.');
  if (['xls', 'xlsb', 'zip', 'rdata', 'rda'].includes(extension)) {
    throw new Error('Choose Excel (.xlsx), CSV, TSV, Parquet, RDS, Word (.docx), PDF, or a UTF-8 text file.');
  }
  const text = decoder.decode(bytes);
  if (text.includes('\u0000')) throw new Error('This file is binary or uses an unsupported text encoding.');
  if (extension === 'csv' || extension === 'tsv' || extension === 'tab') {
    return { ...asFile(name, 'Delimited table', parseDelimited(text, extension === 'csv' ? ',' : '\t')), text };
  }
  return { name, text };
}
