// "Local only" badge: a header control that reports, in good faith, what this
// page has contacted and stored. Self-contained so other local apps can reuse it.
const style = `
.local-menu{position:relative}
.local-menu>summary{list-style:none;height:var(--tool-h,28px);display:flex;align-items:center;gap:5px;padding:0 7px;border-radius:6px;cursor:pointer;
  border:1px solid transparent;color:var(--local-ok-ink);font-size:13px;white-space:nowrap}
.local-menu>summary:hover,.local-menu[open]>summary{border-color:var(--local-ok-line)}
.local-menu>summary::-webkit-details-marker{display:none}
.local-menu .local-icon{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.local-menu[data-state="online"]>summary{border-color:var(--local-warn-line);background:var(--local-warn-bg);color:var(--local-warn-ink)}
.local-panel h2 .local-beta{font-size:11px;font-weight:400;color:var(--muted,#555);margin-left:6px}
.local-panel{position:absolute;right:0;top:calc(100% + 6px);z-index:6;width:min(380px,calc(100vw - 24px));padding:12px 14px;display:grid;gap:9px;
  background:var(--panel,#fff);color:var(--ink,#111);border:1px solid var(--border,#999);border-radius:9px;box-shadow:0 8px 24px #0000001f;font-size:14px;line-height:1.45}
.local-panel h2{font-size:15px;margin:0}
.local-note{margin:0;padding:7px 9px;border-left:3px solid var(--local-warn-ink);background:var(--local-warn-bg);font-size:13px}
.local-note a{color:inherit}
.local-checks{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.local-checks li{display:grid;grid-template-columns:18px minmax(0,1fr);gap:4px;overflow-wrap:anywhere}
.local-checks li::before{content:"✓";color:var(--local-ok-ink);font-weight:700}
.local-checks li.warn::before{content:"!";color:var(--local-warn-ink)}
.local-actions{display:flex;flex-wrap:wrap;gap:8px}
.local-actions button{font-size:13px}
.local-small{margin:0;font-size:12px;color:var(--muted,#555)}
.local-link{border:0;background:none;padding:0;color:inherit;text-decoration:underline;font:inherit;cursor:pointer}
:root{--local-ok-bg:#e8f4ea;--local-ok-ink:#1f5f2c;--local-ok-line:#9cc9a5;--local-warn-bg:#fbf1dc;--local-warn-ink:#7a4b06;--local-warn-line:#e0b866}
[data-theme="terminal"]{--local-ok-bg:#142a18;--local-ok-ink:#9ee0a9;--local-ok-line:#3f7a4a;--local-warn-bg:#2e2410;--local-warn-ink:#ffc960;--local-warn-line:#8a6a26}
@media print{.local-menu{display:none!important}}
`;

const LOCK_POLICY = "connect-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:";

function element(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

// Hosts the page's own security policy lets it connect to.
export function allowedHosts(policies) {
  let hosts = null;
  for (const policy of policies) {
    const directives = Object.fromEntries(policy.split(';').map(part => part.trim().split(/\s+/))
      .filter(([name]) => name).map(([name, ...sources]) => [name.toLowerCase(), sources]));
    const sources = directives['connect-src'] ?? directives['default-src'];
    if (!sources) continue;
    const listed = sources.filter(source => source !== "'none'")
      .map(source => source === "'self'" ? 'this site' : source.replace(/^https?:\/\//, '').replace(/\/.*$/, ''));
    // Every policy applies, so a host must be allowed by all of them.
    hosts = hosts === null ? listed : hosts.filter(host => listed.includes(host));
  }
  return hosts ?? ['any host'];
}

export function formatSize(bytes) {
  return bytes >= 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB';
}

function shieldIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'local-icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9.5 11.5h5v4h-5z', 'M10.5 11.5V10a1.5 1.5 0 0 1 3 0v1.5']) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/**
 * options.uses: { host: 'when it is used' }, options.sourceUrl, options.storedItems(),
 * options.clearData(), options.saveApp() -> size in bytes, options.onLock().
 */
export function mountLocalBadge(container, options) {
  if (!document.getElementById('local-badge-style')) {
    document.head.append(element('style', style, { id: 'local-badge-style' }));
  }
  const requests = new Map();
  let blocked = 0;
  let locked = false;
  const menu = element('details', null, { class: 'local-menu', 'data-state': 'local' });
  const summary = element('summary');
  const label = element('span', 'local');
  summary.append(shieldIcon(), label);
  const panel = element('div', null, { class: 'local-panel', role: 'group', 'aria-label': 'What this page contacts and stores' });
  menu.append(summary, panel);
  container.prepend(menu);

  const note = element('p', null, { class: 'local-note' });
  note.append(
    "Experimental. This panel is offered in good faith, but it may not catch everything this page does. For the full record, open your browser's developer tools and check the Network tab. The ",
    element('a', 'source code is on GitHub', { href: options.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }), '.',
  );

  function check(text, warn = false) {
    const item = element('li', null, warn ? { class: 'warn' } : {});
    const body = element('span');
    body.append(...[].concat(text));
    item.append(body);
    return item;
  }

  function policies() {
    return [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]')].map(meta => meta.content);
  }

  function paint() {
    const total = [...requests.values()].reduce((sum, count) => sum + count, 0);
    const online = total > 0;
    menu.dataset.state = online ? 'online' : 'local';
    const status = locked ? 'Network blocked' : online ? 'Used network' : 'Local only';
    label.textContent = locked ? 'blocked' : online ? 'network' : 'local';
    summary.setAttribute('aria-label', `${status}, beta. Show what this page contacts and stores.`);
    summary.title = `${status} (beta)`;

    const checks = element('ul', null, { class: 'local-checks' });
    checks.append(check('Files you open are read inside this browser tab. This page has no upload feature.'));
    checks.append(online
      ? check(`${total.toLocaleString()} network ${total === 1 ? 'request' : 'requests'} since this page loaded: ` +
        [...requests].map(([host, count]) => `${host} (${count})`).join(', ') + '.', true)
      : check('No network requests since this page loaded.'));
    const hosts = allowedHosts(policies());
    checks.append(check(locked
      ? 'Network is blocked for this tab until you reload the page.'
      : hosts.length
        ? "The page's security policy allows connections only to " +
          hosts.map(host => host + (options.uses?.[host] ? ', ' + options.uses[host] : '')).join('; ') + '.'
        : "The page's security policy blocks all network connections."));
    if (blocked) checks.append(check(`${blocked.toLocaleString()} blocked connection ${blocked === 1 ? 'attempt' : 'attempts'}.`, true));
    const stored = options.storedItems();
    const clear = element('button', 'Clear', { type: 'button', class: 'local-link' });
    clear.onclick = () => { menu.open = false; options.clearData(); };
    checks.append(check(stored.length
      ? ['Stored in this browser: ' + stored.join(', ') + '. ', clear]
      : 'Nothing is stored in this browser.'));

    const actions = element('div', null, { class: 'local-actions' });
    const save = element('button', 'Save app for offline use', { type: 'button' });
    const saveNote = element('p', 'Saves this app as one HTML file. Open it any time, even with Wi-Fi off.', { class: 'local-small' });
    save.onclick = () => {
      const size = options.saveApp();
      saveNote.textContent = `Saved as one ${formatSize(size)} HTML file. Open it any time, even with Wi-Fi off.` +
        (options.offlineNote ? ' ' + options.offlineNote : '');
    };
    actions.append(save);
    if (!locked && hosts.length) {
      const lock = element('button', 'Block network', { type: 'button', title: 'Block every connection from this tab until it reloads' });
      lock.onclick = () => lockNetwork();
      actions.append(lock);
    }
    const heading = element('h2', status);
    heading.append(element('span', 'beta', { class: 'local-beta' }));
    panel.replaceChildren(heading, note, checks, actions, saveNote);
  }

  function lockNetwork() {
    if (locked) return;
    // A second policy can only narrow the first, and it lasts until the page reloads.
    document.head.append(element('meta', null, { 'http-equiv': 'Content-Security-Policy', content: LOCK_POLICY }));
    locked = true;
    options.onLock?.();
    paint();
    panel.querySelector('button')?.focus();
  }

  function record(entry) {
    if (!/^https?:/.test(entry.name)) return;
    const host = new URL(entry.name).host;
    requests.set(host, (requests.get(host) ?? 0) + 1);
    paint();
  }
  try {
    new PerformanceObserver(list => list.getEntries().forEach(record)).observe({ type: 'resource', buffered: true });
  } catch { /* resource timing is unavailable */ }
  document.addEventListener('securitypolicyviolation', event => {
    // Count blocked network addresses, not blocked inline styles or images.
    if (!/^(https?|wss?):/.test(event.blockedURI)) return;
    blocked++;
    paint();
  });

  menu.addEventListener('toggle', () => { if (menu.open) paint(); });
  document.addEventListener('click', event => { if (!menu.contains(event.target)) menu.open = false; });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); }
  });
  paint();
  return { locked: () => locked, refresh: paint };
}
