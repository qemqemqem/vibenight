// The forge on the phone: make a wish, remix what's playing, 🔥 the wishes you
// want built next. Hidden unless the server runs with --forge.
import { esc } from './net.js';

export function initForge({ net, me, getState, isAdmin }) {
  const $ = sel => document.querySelector(sel);
  let forge = null;
  let mode = 'wish';      // 'wish' | 'remix' | 'and'
  let andFor = null;      // the wish a "yes, and" adds to
  let base = null;        // { slug, title } a library remix grows from

  function update(f) {
    forge = f ?? null;
    $('#forge').classList.toggle('hidden', !forge?.on);
    render();
  }

  function render() {
    if (!forge) return;
    const play = getState()?.play;
    const remixBtn = $('#forge-remix');
    remixBtn.disabled = !play;
    remixBtn.textContent = play ? `🎛 Remix "${play.title}"` : '🎛 Remix what\'s on';

    const builds = forge.builds ?? (forge.building ? [forge.building] : []);
    const b = builds[0];
    $('#forge-now').innerHTML = builds.map(b => `<div class="forge-building"><span class="spark">🕯</span><div><b>${esc(b.byName)}'s ${b.remix ? `remix of ${esc(b.baseTitle)}` : 'wish'}</b><small>${esc(b.text)}</small><small class="stage">${esc(b.stage ?? 'Starting')}…</small></div></div>`).join('');
    const top = forge.open.slice(0, 3);
    $('#forge-top').innerHTML = top.map(wishRow).join('')
      || (b ? '' : '<li class="none">No wishes yet. Be the first!</li>');
    $('#forge-all').classList.toggle('hidden', forge.open.length <= 3 && !forge.done.length);
    if (!$('#wishes').classList.contains('hidden')) renderSheet();
  }

  function wishRow(w) {
    const mine = w.voters.includes(me.id);
    const admin = isAdmin() ? `<button class="mini" data-veto="${esc(w.id)}" title="Veto">🚫</button><button class="mini" data-build="${esc(w.id)}" title="Build this next">⚡</button>` : '';
    const ands = (w.ands ?? []).map(a => `<span class="and">…${esc(a.text)} <small>${esc(a.byName)}</small></span>`).join('');
    const canAnd = w.byName !== me.name && !(w.ands ?? []).some(a => a.byName === me.name);
    return `<li class="wish">
      <button class="vote ${mine ? 'on' : ''}" data-vote="${esc(w.id)}">🔥 <b>${w.votes}</b></button>
      <div><span>${w.remix ? `🎛 <i>${esc(w.baseTitle)}</i>: ` : ''}${esc(w.text)}</span>${ands}<small>${esc(w.byName)}${w.firstTimer ? ' · ✨ first wish' : ''}</small></div>
      ${canAnd ? `<button class="mini" data-and="${esc(w.id)}" title="Yes, and…">➕</button>` : ''}${admin}</li>`;
  }

  function renderSheet() {
    const done = forge.done.map(w => `<li class="wish done"><span class="st">${{ ready: '✅', failed: '😿', vetoed: '🚫' }[w.status]}</span>
      <div><span>${esc(w.title ?? w.text)}</span><small>${esc(w.byName)}${w.status === 'ready' ? ' · in the library' : w.status === 'failed' ? ' · didn\'t work out' : ' · vetoed'}</small></div></li>`).join('');
    $('#wishes-list').innerHTML = (forge.open.map(wishRow).join('') || '<li class="none">No wishes waiting.</li>')
      + (done ? `<li class="label">Recently</li>${done}` : '');
  }

  function openCompose(m, w = null, from = null) {
    mode = m;
    andFor = w;
    base = from;
    const play = getState()?.play;
    $('#wish-head').textContent = base ? `Remix "${base.title}"` : mode === 'and' ? `Yes, and… "${w.text.slice(0, 40)}"` : mode === 'remix' && play ? `Remix "${play.title}"` : 'Make a wish';
    $('#wish-text').maxLength = mode === 'and' ? 80 : 200;
    $('#wish-text').placeholder = mode === 'and'
      ? 'e.g. …and they sing when someone laughs'
      : mode === 'remix'
        ? 'e.g. make it rainbow, add gravity, everyone is a duck'
        : 'e.g. jellyfish that dance when we send emoji';
    $('#wishes').classList.add('hidden');
    $('#wish-compose').classList.remove('hidden');
    $('#wish-text').focus();
  }

  $('#forge-wish').addEventListener('click', () => openCompose('wish'));
  $('#forge-remix').addEventListener('click', () => openCompose('remix'));
  $('#wish-cancel').addEventListener('click', () => $('#wish-compose').classList.add('hidden'));
  $('#wish-send').addEventListener('click', () => {
    const text = $('#wish-text').value.trim();
    if (text.length < 3) return $('#wish-text').focus();
    if (mode === 'and') net.send({ t: 'wishAdd', id: andFor.id, text });
    else if (base) net.send({ t: 'wish', text, base: base.slug });
    else net.send({ t: 'wish', text, remix: mode === 'remix' });
    $('#wish-text').value = '';
    $('#wish-compose').classList.add('hidden');
  });
  $('#forge-all').addEventListener('click', () => { renderSheet(); $('#wishes').classList.remove('hidden'); });
  $('#wishes-close').addEventListener('click', () => $('#wishes').classList.add('hidden'));
  $('#wishes-new').addEventListener('click', () => openCompose('wish'));

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-vote],[data-veto],[data-build],[data-and]');
    if (!b) return;
    if (b.dataset.and) { const w = forge?.open.find(x => x.id === b.dataset.and); if (w) openCompose('and', w); return; }
    if (b.dataset.vote) net.send({ t: 'wishVote', id: b.dataset.vote });
    if (b.dataset.veto) net.send({ t: 'forge', a: 'veto', id: b.dataset.veto });
    if (b.dataset.build) net.send({ t: 'forge', a: 'build', id: b.dataset.build });
  });

  return {
    update, onState: render,
    on: () => !!forge?.on,
    remixPiece: (slug, title) => openCompose('remix', null, { slug, title }),
  };
}
