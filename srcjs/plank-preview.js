import { gunzipSync, strFromU8 } from 'fflate';
import { previewParquet } from './preview-data.js';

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

// Plank saves its own look and minimal-view choices, and saved ones win over the
// options passed to mount. Clear them so the viewer always opens in the plain
// light or dark theme that matches this page.
const LOOK_KEYS = ['theme', 'accent', 'ink', 'font', 'mono', 'size', 'density', 'controls', 'decor', 'shape', 'uifont', 'contrast', 'minimal'];
function plankStore(action) {
  try { action(localStorage); } catch { /* storage is blocked for some local files */ }
}
const clearSavedLook = () => plankStore(store => LOOK_KEYS.forEach(key => store.removeItem('plank.' + key)));
// Plank's tabbed shell does not pass a minimal option on to the table, but it
// reads the saved choice. Set it only while tables are built (both file panes
// can open at once), then remove it.
let building = 0;
async function buildMinimal(build) {
  if (building++ === 0) clearSavedLook();
  plankStore(store => store.setItem('plank.minimal', '1'));
  try {
    return await build();
  } finally {
    if (--building === 0) clearSavedLook();
  }
}

export function createPlankPane(mount, status) {
  let request = 0;
  function reset() {
    request++;
    mount.pqshell?.destroy();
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
      const file = new File([previewParquet(table)], name, { type: 'application/vnd.apache.parquet' });
      const viewer = await buildMinimal(async () => {
        window.Plank.mount(mount, { title: name, theme: dark ? 'dark' : 'light' });
        await mount.pqshell.openFiles([file]);
        return mount.pqshell;
      });
      if (request !== current) {
        viewer.destroy();
        return;
      }
      if (viewer.active < 0) throw new Error('The selected preview could not be opened.');
      status.hidden = true;
    } catch (error) {
      if (request === current) status.textContent = error.message;
    }
  }
  function refresh() {
    clearSavedLook();
    mount.plank?.refreshLook?.();
  }
  return { open, reset, refresh };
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
