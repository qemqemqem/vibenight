// The forge on the phone: make a wish, remix what's playing, 🔥 the wishes you
// want built next, and watch your own wishes: where they are in line, how the
// build is going, and, if it failed, whose fault it was. Admin phones also get
// the forge's health: why it stopped, what it cost, Retry. Hidden unless the
// server runs with --forge.
import { esc } from './net.js';

export function initForge({ net, me, getState, isAdmin, toast }) {
  const $ = sel => document.querySelector(sel);
  let forge = null;
  let admin = null;       // adminView(), admin phones only
  let mode = 'wish';      // 'wish' | 'remix' | 'and'
  let andFor = null;      // the wish a "yes, and" adds to
  let base = null;        // { slug, title } a library remix grows from

  function update(f) {
    forge = f ?? null;
    $('#forge').classList.toggle('hidden', !forge?.on);
    render();
  }
  function updateAdmin(a) { admin = a ?? null; renderAdmin(); }

  // a build of mine is running: keep its "12 min in" fresh
  setInterval(() => { if (forge && mine().some(w => w.status === 'building')) renderMine(); }, 30_000);

  function render() {
    if (!forge) return;
    const play = getState()?.play;
    const remixBtn = $('#forge-remix');
    remixBtn.disabled = !play;
    remixBtn.textContent = play ? `🎛 Remix "${play.title}"` : '🎛 Remix what\'s on';

    const builds = forge.builds ?? (forge.building ? [forge.building] : []);
    const b = builds[0];
    // your own builds are under "Your wishes" already
    $('#forge-now').innerHTML = builds.filter(b => !isMine(b)).map(b => `<div class="forge-building"><span class="spark">🕯</span><div><b>${esc(b.byName)}'s ${b.remix ? `remix of ${esc(b.baseTitle)}` : 'wish'}</b><small>${esc(b.text)}</small><small class="stage">${esc(b.stage ?? 'Starting')}…</small></div></div>`).join('');
    const top = forge.open.slice(0, 3);
    $('#forge-top').innerHTML = top.map(wishRow).join('')
      || (b ? '' : '<li class="none">No wishes yet. Be the first!</li>');
    $('#forge-all').classList.toggle('hidden', forge.open.length <= 3 && !forge.done.length);
    renderHealth();
    renderMine();
    renderAdmin();
    if (!$('#wishes').classList.contains('hidden')) renderSheet();
  }

  // For everyone: one calm line while the forge isn't building, so a wish never vanishes into silence.
  function renderHealth() {
    const el = $('#forge-health');
    const text = forge.pause ? `🔧 ${forge.pause.reason}. Wishes are saved, and get built when it's back.`
      : forge.paused ? "🔧 The forge isn't building right now. Wishes are saved for later."
        : forge.checking ? '🔧 Testing the forge after an update. Wishes wait a few minutes.'
          : '';
    el.textContent = text;
    el.classList.toggle('hidden', !text);
  }

  // ---- your wishes ----------------------------------------------------------------------
  const isMine = w => w.by === me.id || (w.ands ?? []).some(a => a.by === me.id);
  const all = () => [...(forge.builds ?? []), ...forge.open, ...forge.done];
  const mine = () => (forge ? all().filter(isMine) : []);

  function renderMine() {
    const list = mine();
    $('#forge-mine').classList.toggle('hidden', !list.length);
    $('#forge-mine-list').innerHTML = list.map(myRow).join('');
  }

  function myRow(w) {
    const [icon, line] = myStatus(w);
    const and = w.by !== me.id ? '<small>your "yes, and"</small>' : '';
    const play = w.status === 'ready' && w.slug ? `<button class="mini" data-wishq="${esc(w.slug)}" title="Play it next">▶</button>` : '';
    return `<li class="wish done mine-${esc(w.status)}"><span class="st">${icon}</span>
      <div><span>${esc(w.status === 'ready' && w.title ? w.title : w.text)}</span>${and}<small class="how">${line}</small></div>${play}</li>`;
  }

  // [icon, html]: what's happening to this wish, in plain words
  function myStatus(w) {
    const mins = t => Math.max(0, Math.round((Date.now() - t) / 60_000));
    const typical = forge.typicalMinutes ? ` · usually ~${forge.typicalMinutes} min` : '';
    if (w.status === 'open') {
      const place = forge.open.findIndex(x => x.id === w.id) + 1;
      const retry = w.attempts ? ` · try ${w.attempts + 1} of 3: the forge stumbled last time, not your wish` : '';
      if (forge.paused || forge.pause) return ['⏸', `saved · waiting for the forge to come back${retry}`];
      const next = place === 1 ? 'next up' : `#${place} in line`;
      return ['🕯', `${next} · 🔥 ${w.votes}${forge.checking ? ' · after a quick test build' : ''}${retry}`];
    }
    if (w.status === 'building') {
      const m = w.startedAt ? mins(w.startedAt) : 0;
      const slow = forge.typicalMinutes && m > forge.typicalMinutes * 2 ? ' · taking longer than usual' : '';
      return ['⚒', `<b class="stage">${esc(w.stage ?? 'Starting')}…</b> · ${m} min in${typical}${slow}`];
    }
    if (w.status === 'ready') {
      const saved = !w.pr ? '' : w.pr.state === 'merged' ? ' · saved for good' : w.pr.state === 'open' ? ' · being saved…' : '';
      return ['✅', `ready · in the library${saved}`];
    }
    if (w.status === 'vetoed') return ['🚫', 'the host passed on this one'];
    if (w.errorKind === 'forge') return ['🔧', "the forge broke, not your wish. It goes back in line when the host fixes it."];
    return ['😿', `didn't work out${w.error ? `: ${esc(clip(w.error, 120))}` : ''}`];
  }

  // ---- the host's view: health, cost, GitHub, Retry -------------------------------------
  function renderAdmin() {
    const el = $('#forge-admin');
    const show = !!(admin && forge?.on && isAdmin());
    el.classList.toggle('hidden', !show);
    if (!show) return;
    const a = admin;
    const ago = t => (t ? `${Math.max(0, Math.round((Date.now() - t) / 60_000))} min ago` : 'never');
    const head = a.paused
      ? `<b class="bad">⛔ Stopped (${esc(PAUSED_BY[a.paused.by] ?? a.paused.by)})</b><small>${esc(a.paused.reason)}</small>`
      : a.builder.startsWith('off') ? `<b>⏸ Builder off</b><small>wishes collect; nothing is built (${esc(a.builder)})</small>`
        : `<b class="ok">✅ Building</b><small>last good build ${ago(a.lastSuccessAt)}${a.consecutive ? ` · ${a.consecutive} failure${a.consecutive === 1 ? '' : 's'} in a row` : ''}</small>`;
    const fail = a.lastFailure && !a.paused ? `<small>last failure ${ago(a.lastFailure.at)}: ${esc(clip(a.lastFailure.error, 160))}</small>` : '';
    const cost = `${a.spentGuessed ? '~' : ''}$${a.spent24h.toFixed(2)} in 24 h${a.budgetUsd ? ` of $${a.budgetUsd}` : ''} · effort ${esc(a.effort)} · ${a.parallel} at a time`;
    const canary = a.canary.pending ? 'test build due' : a.canary.last ? `test build passed ${ago(a.canary.last.passedAt)}` : '';
    const k = a.keeper;
    const keeper = !k ? 'not saving to GitHub (no token)'
      : k.issue ? `⚠ GitHub: ${esc(clip(k.issue, 120))}`
        : `saving to GitHub as ${esc(k.login ?? '…')}${Object.keys(k.counts).length ? ` · ${Object.entries(k.counts).map(([s, n]) => `${n} ${esc(s)}`).join(', ')}` : ''}`;
    const builds = a.builds.map(b => `<li>${b.ok ? '✅' : b.kind === 'wish' ? '😿' : '🔧'} ${esc(b.canary ? 'test build' : b.title ?? b.slug ?? '?')}
      <small>${Math.round(b.seconds / 60)} min · ${b.usd == null ? 'cost unknown' : `$${b.usd.toFixed(2)}`}${b.ok ? '' : ` · ${esc(b.kind)}`}</small></li>`).join('');
    el.innerHTML = `<div class="label">🔑 Forge health</div>${head}${fail}
      <small>${cost}${canary ? ` · ${canary}` : ''}</small><small>${keeper}</small>
      ${builds ? `<ul class="builds">${builds}</ul>` : ''}
      <div class="row">${a.paused || a.consecutive ? '<button data-forge-admin="resume">▶ Retry now</button>' : ''}
        ${a.paused ? '' : '<button data-forge-admin="pause">⏸ Pause building</button>'}</div>`;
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
    const done = forge.done.slice(0, 8).map(w => `<li class="wish done"><span class="st">${w.status === 'failed' && w.errorKind === 'forge' ? '🔧' : { ready: '✅', failed: '😿', vetoed: '🚫' }[w.status]}</span>
      <div><span>${esc(w.title ?? w.text)}</span><small>${esc(w.byName)}${w.status === 'ready' ? ' · in the library' : w.status === 'failed' ? (w.errorKind === 'forge' ? ' · the forge broke' : ' · didn\'t work out') : ' · vetoed'}</small></div></li>`).join('');
    $('#wishes-list').innerHTML = (forge.open.map(wishRow).join('') || '<li class="none">No wishes waiting.</li>')
      + (done ? `<li class="label">Recently</li>${done}` : '');
  }

  function openCompose(m, w = null, from = null) {
    mode = m;
    andFor = w;
    base = from;
    const play = getState()?.play;
    $('#wish-head').textContent = base ? `Remix "${base.title}"` : mode === 'and' ? `Yes, and… "${w.text.slice(0, 40)}"` : mode === 'remix' && play ? `Remix "${play.title}"` : 'Make a wish';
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
    const b = e.target.closest('[data-vote],[data-veto],[data-build],[data-and],[data-wishq],[data-forge-admin]');
    if (!b) return;
    if (b.dataset.wishq) { net.send({ t: 'queue', slug: b.dataset.wishq }); toast?.('Queued!'); return; }
    if (b.dataset.forgeAdmin) { net.send({ t: 'forge', a: b.dataset.forgeAdmin }); return; }
    if (b.dataset.and) { const w = forge?.open.find(x => x.id === b.dataset.and); if (w) openCompose('and', w); return; }
    if (b.dataset.vote) net.send({ t: 'wishVote', id: b.dataset.vote });
    if (b.dataset.veto) net.send({ t: 'forge', a: 'veto', id: b.dataset.veto });
    if (b.dataset.build) net.send({ t: 'forge', a: 'build', id: b.dataset.build });
  });

  return {
    update, updateAdmin, onState: render,
    on: () => !!forge?.on,
    remixPiece: (slug, title) => openCompose('remix', null, { slug, title }),
  };
}

const PAUSED_BY = { breaker: 'two failures in a row', host: 'by the host', budget: 'over budget', setup: "can't start", canary: 'test build failed' };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
