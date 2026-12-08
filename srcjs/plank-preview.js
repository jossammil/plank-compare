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

export function setupPlankPreview() {
  const dialog = document.getElementById('viewer-dialog');
  const status = document.getElementById('viewer-status');
  const mount = document.getElementById('viewer-mount');
  let request = 0;
  function reset() {
    mount.pqshell?.destroy();
    mount.replaceChildren();
  }
  document.getElementById('viewer-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    request++;
    reset();
  });

  return async function openPreview(table, name, dark) {
    if (!table.columns.length) return;
    const current = ++request;
    status.textContent = 'Opening in Plank…';
    status.hidden = false;
    if (!dialog.open) dialog.showModal();
    // Yield a frame so the dialog can paint before building wide tables.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!dialog.open || request !== current) return;
    try {
      loadViewer();
      reset();
      const file = new File([previewParquet(table)], name, { type: 'application/vnd.apache.parquet' });
      window.Plank.mount(mount, { title: name, theme: dark ? 'dark' : 'light' });
      await mount.pqshell.openFiles([file]);
      if (request !== current) return;
      if (mount.pqshell.active < 0) throw new Error('The selected preview could not be opened.');
      status.hidden = true;
    } catch (error) {
      if (request === current) status.textContent = error.message;
    }
  };
}
