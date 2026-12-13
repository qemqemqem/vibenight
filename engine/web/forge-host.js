// The forge on the projector: a strip on the right showing what's being built,
// and who wished for the piece that is playing. Calm on purpose: no queue, no counts.
// When the forge stops, the strip says so quietly, and an admin projector also
// gets a banner with the reason and a Retry button.
// Hidden unless the server runs with --forge.
import { esc } from './net.js';

export function initForgeStrip({ send = () => {}, isAdmin = () => false } = {}) {
  const el = document.createElement('aside');
  el.id = 'forge-strip';
  el.className = 'hidden';
  el.style.overflowWrap = 'anywhere';   // a long unbroken word in a wish wraps instead of spilling out
  document.body.appendChild(el);
  const alertEl = document.createElement('aside');
  alertEl.id = 'forge-alert';
  alertEl.className = 'hidden';
  document.body.appendChild(alertEl);
  alertEl.addEventListener('click', e => { const a = e.target.closest('[data-forge]')?.dataset.forge; if (a) send({ t: 'forge', a }); });
  let forge = null;
  let play = null;
  let admin = null;

  function update(f) { forge = f ?? null; render(); }
  function updateAdmin(a) { admin = a ?? null; renderAlert(); }
  function onState(s) { play = s?.play ?? null; render(); }

  // the host's banner: only when something stopped the forge, not when the host paused it
  function renderAlert() {
    const p = admin?.paused;
    const show = !!(forge?.on && isAdmin() && p && p.by !== 'host');
    alertEl.classList.toggle('hidden', !show);
    document.body.classList.toggle('forge-alerting', show);   // the strip moves down out of its way
    if (!show) return;
    alertEl.innerHTML = `<b>🔧 The forge stopped</b><small>${esc(clip(p.reason, 200))}</small>
      <button data-forge="resume">Retry forge</button>`;
  }

  function render() {
    if (!forge?.on) { el.classList.add('hidden'); return; }
    const credit = play && forge.credits?.[play.slug];
    const builds = forge.builds ?? (forge.building ? [forge.building] : []);
    const b = builds[0];
    const top = forge.open.slice(0, 3);
    renderAlert();
    // calm by design: a quiet ember in the corner, a soft line while something is being made,
    // and the wisher's name while their piece plays. No queue, no counts, no call to action.
    // A stopped forge says so, so nobody waits on a build that isn't coming.
    const resting = forge.pause || forge.paused ? '🔧 The forge is resting · your wishes are saved' : '';
    if (!credit && !b) {
      el.className = 'quiet';
      el.innerHTML = `<div class="hint">${resting || `🕯 ${top.length ? `${top.length} wish${top.length === 1 ? '' : 'es'} resting by the fire` : 'wishes welcome'}`}</div>`;
      return;
    }
    el.className = '';
    el.innerHTML = [
      credit ? `<div class="debut">${esc(credit.byName)} wished for this${credit.baseTitle ? `, grown from <i>${esc(credit.baseTitle)}</i>` : ''}<small>“${esc(clip(credit.text))}”</small></div>` : '',
      ...builds.slice(0, 3).map(b => `<div class="building"><span class="spark">🕯</span><div><small>being made for ${esc(b.byName)}${b.remix ? `, from ${esc(b.baseTitle)}` : ''}</small><span>${esc(clip(b.text))}</span></div></div>`),
      resting && !b ? `<div class="hint">${resting}</div>` : '',
    ].join('');
  }

  return { update, updateAdmin, onState };
}

// Wishes can be any length; the strip shows the start of a long one.
const clip = (s, n = 140) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
