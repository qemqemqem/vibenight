// The forge on the projector: a strip on the right showing what's being built,
// and who wished for the piece that is playing. Calm on purpose: no queue, no counts.
// Hidden unless the server runs with --forge.
import { esc } from './net.js';

export function initForgeStrip() {
  const el = document.createElement('aside');
  el.id = 'forge-strip';
  el.className = 'hidden';
  document.body.appendChild(el);
  let forge = null;
  let play = null;

  function update(f) { forge = f ?? null; render(); }
  function onState(s) { play = s?.play ?? null; render(); }

  function render() {
    if (!forge?.on) { el.classList.add('hidden'); return; }
    const credit = play && forge.credits?.[play.slug];
    const b = forge.building;
    const top = forge.open.slice(0, 3);
    // calm by design: a quiet ember in the corner, a soft line while something is being made,
    // and the wisher's name while their piece plays. No queue, no counts, no call to action.
    if (!credit && !b) {
      el.className = 'quiet';
      el.innerHTML = `<div class="hint">🕯 ${top.length ? `${top.length} wish${top.length === 1 ? '' : 'es'} resting by the fire` : 'wishes welcome'}</div>`;
      return;
    }
    el.className = '';
    el.innerHTML = [
      credit ? `<div class="debut">${esc(credit.byName)} wished for this${credit.baseTitle ? `, grown from <i>${esc(credit.baseTitle)}</i>` : ''}<small>“${esc(credit.text)}”</small></div>` : '',
      b ? `<div class="building"><span class="spark">🕯</span><div><small>being made for ${esc(b.byName)}</small><span>${esc(b.text)}</span></div></div>` : '',
    ].join('');
  }

  return { update, onState };
}
