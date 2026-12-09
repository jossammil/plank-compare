import { gunzipSync, strFromU8 } from 'fflate';
import { normalizeDocumentText } from './engine.js';

function embeddedCode(id) {
  const base64 = document.getElementById(id).textContent.trim();
  return gunzipSync(Uint8Array.from(atob(base64), character => character.charCodeAt(0)));
}

function codeUrl(id) {
  return URL.createObjectURL(new Blob([embeddedCode(id)], { type: 'text/javascript' }));
}

let pdfReader;
function loadPDF() {
  if (!pdfReader) {
    const url = codeUrl('pdf-reader');
    pdfReader = import(url).catch(error => { pdfReader = undefined; throw error; })
      .finally(() => URL.revokeObjectURL(url));
  }
  return pdfReader;
}

let inlineWorker;
function loadInlineWorker() {
  if (!inlineWorker) {
    const url = codeUrl('pdf-worker');
    inlineWorker = import(url).then(module => { globalThis.pdfjsWorker = module; })
      .catch(error => { inlineWorker = undefined; throw error; })
      .finally(() => URL.revokeObjectURL(url));
  }
  return inlineWorker;
}

async function readPDF(bytes) {
  const { getDocument, PDFWorker } = await loadPDF();
  let url, port, worker, task, failed;
  try {
    if (location.protocol === 'file:') {
      // File URLs have an opaque origin in some browsers. Use PDF.js's
      // local message loop with the same bundled worker code.
      await loadInlineWorker();
      worker = PDFWorker.create({});
    } else {
      url = codeUrl('pdf-worker');
      port = new Worker(url, { type: 'module' });
      failed = new Promise((_, reject) => port.addEventListener('error',
        () => reject(new Error('Could not start the PDF reader.')), { once: true }));
      worker = PDFWorker.create({ port });
    }
    task = getDocument({
      data: new Uint8Array(bytes), worker, useWorkerFetch: false,
      useWasm: false, isEvalSupported: false,
    });
    const pdf = await (failed ? Promise.race([task.promise, failed]) : task.promise);
    const pages = [], missingPages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      }
      text = normalizeDocumentText(text);
      if (text) pages.push(text);
      else missingPages.push(number);
      page.cleanup();
    }
    if (!pages.length) throw new Error('This PDF has no extractable text. Use a searchable PDF or an OCR copy.');
    return { text: pages.join('\n\n'), document: { format: 'PDF', missingPages, pageCount: pdf.numPages } };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('This PDF is password protected. Open an unlocked copy to compare it.');
    throw error;
  } finally {
    try { await task?.destroy(); } finally {
      worker?.destroy();
      port?.terminate();
      if (url) URL.revokeObjectURL(url);
    }
  }
}

async function readWord(bytes) {
  if (!globalThis.mammoth) {
    const script = document.createElement('script');
    script.textContent = strFromU8(embeddedCode('word-reader'));
    document.head.append(script);
    script.remove();
  }
  const { value } = await globalThis.mammoth.extractRawText({ arrayBuffer: bytes }, { externalFileAccess: false });
  const text = normalizeDocumentText(value);
  if (!text) throw new Error('This Word document has no extractable body text.');
  return { text, document: { format: 'Word' } };
}

export async function readDocument(name, bytes, extension) {
  try {
    const extracted = await (extension === 'pdf' ? readPDF(bytes) : readWord(bytes));
    return { name, ...extracted };
  } catch (error) {
    if (/^This (PDF|Word document) (is password protected|has no extractable)/.test(error.message)) throw error;
    const format = extension === 'pdf' ? 'PDF' : 'Word document';
    throw new Error('Could not extract text from this ' + format + '. Try a readable, unlocked copy.', { cause: error });
  }
}
