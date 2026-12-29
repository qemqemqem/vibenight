// The live settings form, shared by the admin phone and the projector's ⚙️ panel.
import { esc } from './net.js';

// room: { parties, pieces } from the server, for the party switch.
export function settingsFormHtml(schema, settings, room = {}) {
  const groups = {};
  for (const [k, s] of Object.entries(schema)) (groups[s.group] ??= []).push([k, s]);
  return Object.entries(groups).map(([g, items]) => `
    <div class="panel"><div class="label">${esc(g)}</div>
      ${items.map(([k, s]) => s.type === 'party' ? partyHtml(k, s, settings[k], room) : s.type === 'bool'
        ? `<label class="set bool"><input type="checkbox" data-set="${k}" ${settings[k] ? 'checked' : ''}>
             <span><b>${esc(s.label)}</b><small>${esc(s.help)}</small></span></label>`
        : `<label class="set"><span><b>${esc(s.label)}</b> <output>${settings[k]}</output><small>${esc(s.help)}${settings[k] !== s.default ? ` (default ${s.default})` : ''}</small></span>
             <input type="range" data-set="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${settings[k]}"></label>`).join('')}
    </div>`).join('');
}

// The party switch: Everything, or one of the parties. Left out until there is one.
function partyHtml(k, s, value, { parties = [], pieces = [] }) {
  if (!parties.length) return '';
  const row = (slug, name, errors = []) => {
    const n = pieces.filter(p => p.valid && !p.hidden && p.enabled !== false && (!slug || p.parties.includes(slug))).length;
    return `<label class="set party"><input type="radio" name="${k}" data-set="${k}" value="${esc(slug)}"${value === slug ? ' checked' : ''}>
      <span><b>${esc(name)}</b><small>${n} piece${n === 1 ? '' : 's'}</small>${errors.map(e => `<small class="bad">⚠️ ${esc(e)}</small>`).join('')}</span></label>`;
  };
  return `${row('', 'Everything')}${parties.map(p => row(p.slug, `${p.emoji} ${p.title}`, p.errors)).join('')}
    <small class="set-help">${esc(s.help)}</small>`;
}

// Wire a rendered form: changes are batched and sent as one patch.
export function bindSettingsForm(container, send) {
  let timer = null;
  let pending = {};
  container.addEventListener('input', e => {
    const k = e.target.dataset.set;
    if (!k) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'radio' ? e.target.value : Number(e.target.value);
    const out = e.target.closest('label').querySelector('output');
    if (out) out.textContent = v;
    pending[k] = v;
    clearTimeout(timer);
    timer = setTimeout(() => { send(pending); pending = {}; }, 250);
  });
}

// A button that can't be undone: the first tap asks, a second within 4 s does it.
export function confirmTap(button, fn) {
  const label = button.textContent;
  let timer = 0;
  const back = () => { clearTimeout(timer); timer = 0; button.textContent = label; };
  button.addEventListener('click', () => {
    if (timer) { back(); fn(); return; }
    button.textContent = 'Sure? Tap again';
    timer = setTimeout(back, 4000);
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
