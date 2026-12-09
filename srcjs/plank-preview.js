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
      window.Plank.mount(mount, { title: name, theme: dark ? 'dark' : 'light' });
      const viewer = mount.pqshell;
      await viewer.openFiles([file]);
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
  return { open, reset, refresh: () => mount.plank?.refreshLook?.() };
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
