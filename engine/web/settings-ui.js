// The live settings form, shared by the admin phone and the projector's ⚙️ panel.
import { esc } from './net.js';

export function settingsFormHtml(schema, settings) {
  const groups = {};
  for (const [k, s] of Object.entries(schema)) (groups[s.group] ??= []).push([k, s]);
  return Object.entries(groups).map(([g, items]) => `
    <div class="panel"><div class="label">${esc(g)}</div>
      ${items.map(([k, s]) => s.type === 'bool'
        ? `<label class="set bool"><input type="checkbox" data-set="${k}" ${settings[k] ? 'checked' : ''}>
             <span><b>${esc(s.label)}</b><small>${esc(s.help)}</small></span></label>`
        : `<label class="set"><span><b>${esc(s.label)}</b> <output>${settings[k]}</output><small>${esc(s.help)}${settings[k] !== s.default ? ` (default ${s.default})` : ''}</small></span>
             <input type="range" data-set="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${settings[k]}"></label>`).join('')}
    </div>`).join('');
}

// Wire a rendered form: changes are batched and sent as one patch.
export function bindSettingsForm(container, send) {
  let timer = null;
  let pending = {};
  container.addEventListener('input', e => {
    const k = e.target.dataset.set;
    if (!k) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    const out = e.target.closest('label').querySelector('output');
    if (out) out.textContent = v;
    pending[k] = v;
    clearTimeout(timer);
    timer = setTimeout(() => { send(pending); pending = {}; }, 250);
  });
}

// The grey line at the top of Settings: the commit the server runs and how old it
// is ("fe29640 · 10m ago"), so the host can see at a glance how fresh the server is.
export function showCommit(el, commit, now = Date.now()) {
  if (!commit) { el.textContent = ''; el.title = ''; return; }
  const s = Math.max(0, Math.round((now - commit.at) / 1000));
  const age = s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
  el.textContent = `${commit.hash} · ${age} ago`;
  el.title = `Running ${commit.hash}: ${commit.subject}`;
}

export function defaultsPatch(schema) {
  return Object.fromEntries(Object.entries(schema).map(([k, s]) => [k, s.default]));
}
