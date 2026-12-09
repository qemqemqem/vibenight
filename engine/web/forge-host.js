// The forge on the projector: a strip on the right showing what's being built,
// the room's top wishes, and a debut banner while a forged piece plays.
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
    if (!credit && !b && !top.length) {
      el.className = 'quiet';
      el.innerHTML = '<div class="head">✨ The forge</div><div class="hint">Make a wish on your phone</div>';
      return;
    }
    el.className = '';
    el.innerHTML = [
      credit ? `<div class="debut">🎉 <b>${esc(credit.byName)}</b> wished for this${credit.baseTitle ? `, a remix of <i>${esc(credit.baseTitle)}</i>` : ''}<small>“${esc(credit.text)}”</small></div>` : '',
      '<div class="head">✨ The forge</div>',
      b ? `<div class="building"><span class="spark">⚒️</span><div><b>${esc(b.byName)}'s ${b.remix ? 'remix' : 'wish'}</b><small>${esc(b.text)}</small><small class="stage">${esc(b.stage ?? 'Starting')}…</small></div></div>` : '',
      top.length ? `<div class="sub">Up for building · 🔥 on your phone</div><ol>${top.map(w => `<li><span class="n">🔥 ${w.votes}</span><span>${w.remix ? '🎛 ' : ''}${esc(w.text)}${w.ands?.length ? ` <i>+${w.ands.length} idea${w.ands.length === 1 ? '' : 's'}</i>` : ''}<small>${esc(w.byName)}${w.firstTimer ? ' · ✨ first wish' : ''}</small></span></li>`).join('')}</ol>` : '',
    ].join('');
  }

  return { update, onState };
}
