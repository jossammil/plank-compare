import { gunzipSync, strFromU8 } from 'fflate';
import { previewTable } from './preview-data.js';
import { STORAGE_PREFIX } from './local-data.js';

function loadViewer() {
  if (window.Plank?.mount) return;
  const compressed = document.getElementById('plank-assets').textContent.trim();
  const bytes = Uint8Array.from(atob(compressed), character => character.charCodeAt(0));
  const { css, js } = JSON.parse(strFromU8(gunzipSync(bytes)));
  const style = document.createElement('style');
  const script = document.createElement('script');
  style.textContent = css;
  script.textContent = js;
  document.head.append(style, script);
  script.remove();
}

const plankTheme = dark => dark ? 'dark' : 'classic';

// Plank's embedding API (apiVersion 1). The viewer always opens in the plain
// light or dark theme that matches this page, showing just the table.
// remember: false keeps Plank's choices in memory, so nothing it does is saved
// in the browser; the prefix keeps any key under this app's own name.
const EMBED = { storagePrefix: STORAGE_PREFIX + 'viewer.', remember: false, allowOpen: false };

export function createPlankPane(mount, status) {
  let request = 0;
  let viewer = null;
  let theme = 'classic';
  function reset() {
    request++;
    viewer?.destroy();
    viewer = null;
    mount.replaceChildren();
    status.hidden = true;
  }
  async function open(table, name, dark) {
    reset();
    if (!table.columns.length) {
      status.textContent = 'There are no columns to display.';
      status.hidden = false;
      return;
    }
    const current = request;
    status.textContent = 'Opening in Plank…';
    status.hidden = false;
    // The viewer measures its pane, so let the browser paint it first.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (request !== current) return;
    try {
      loadViewer();
      theme = plankTheme(dark);
      const opened = window.Plank.mount(mount, { title: name, theme, minimal: true }, EMBED);
      viewer = opened;
      const { columns, rows, types } = previewTable(table);
      await opened.openTable({ columns, rows, types }, { name, closable: false });
      if (request !== current) return;
      if (opened.active < 0) throw new Error('The selected preview could not be opened.');
      status.hidden = true;
    } catch (error) {
      if (request === current) status.textContent = error.message;
    }
  }
  // Match the page theme, and redraw a pane that was hidden while it opened.
  function setTheme(dark) {
    theme = plankTheme(dark);
    viewer?.setTheme(theme);
  }
  return { open, reset, setTheme, refresh: () => viewer?.setTheme(theme) };
}

export function setupPlankPreview() {
  const dialog = document.getElementById('viewer-dialog');
  const pane = createPlankPane(document.getElementById('viewer-mount'), document.getElementById('viewer-status'));
  document.getElementById('viewer-close').onclick = () => dialog.close();
  dialog.addEventListener('close', pane.reset);
  return (table, name, dark) => {
    if (!dialog.open) dialog.showModal();
    return pane.open(table, name, dark);
  };
}
