// The 2D layer over the liquid: the share bar and team sizes along the top,
// cursors with names, a short event log and the arena banner.
import { W, H } from './sim.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export class Hud {
  constructor(vn) {
    this.vn = vn;
    this.c = vn.canvas({ background: 'transparent' });
    this.c.canvas.style.pointerEvents = 'none';
  }

  /** Where the arena goes (CSS px): a strip at the top for the scores, the grid fitted below. */
  layout() {
    const { width: w, height: h } = this.c;
    const strip = Math.round(Math.max(46, Math.min(96, h * 0.07)));
    const s = Math.min(w / W, (h - strip) / H);
    const aw = W * s, ah = H * s;
    return { strip, scale: s, x: (w - aw) / 2, y: strip + (h - strip - ah) / 2, w: aw, h: ah };
  }

  draw({ rect, teams, total, clock, events, banner, hint, time }) {
    const { ctx, width: w, height: h } = this.c;
    ctx.setTransform(this.c.dpr, 0, 0, this.c.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    this.drawStrip(ctx, rect, teams, total, clock, w);
    for (const t of teams) if (t.count > 0) this.drawCursor(ctx, rect, t, time);
    this.drawEvents(ctx, rect, events, time);
    if (hint) this.drawHint(ctx, rect, hint, time);
    if (banner) this.drawBanner(ctx, rect, banner, time);
  }

  drawStrip(ctx, rect, teams, total, clock, w) {
    const S = rect.strip;
    const x0 = Math.max(14, rect.x);
    // clock pill
    ctx.font = `800 ${Math.round(S * 0.36)}px ${FONT}`;
    ctx.textBaseline = 'middle';
    const cw = ctx.measureText('0:00').width + S * 0.4;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, x0, S * 0.12, cw, S * 0.62, S * 0.2);
    ctx.fill();
    ctx.fillStyle = clock.warn ? '#ffd23f' : '#e8f4ff';
    ctx.textAlign = 'center';
    ctx.fillText(clock.text, x0 + cw / 2, S * 0.44);

    // share bar: one segment per tide, biggest first
    const bx = x0 + cw + S * 0.25;
    const bEnd = Math.min(w * 0.7, rect.x + rect.w * 0.72);
    const bw = Math.max(40, bEnd - bx);
    const by = S * 0.14, bh = S * 0.26;
    const alive = teams.filter(t => t.count > 0).sort((a, b) => b.count - a.count);
    ctx.save();
    roundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(bx, by, bw, bh);
    let x = bx;
    for (const t of alive) {
      const sw = (t.count / Math.max(1, total)) * bw;
      ctx.fillStyle = t.color;
      ctx.fillRect(x, by, sw + 0.5, bh);
      x += sw;
    }
    const sheen = ctx.createLinearGradient(0, by, 0, by + bh);
    sheen.addColorStop(0, 'rgba(255,255,255,0.35)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = sheen;
    ctx.fillRect(bx, by, bw, bh);
    ctx.restore();

    // chips: name and drop count per tide
    const fs = Math.round(S * 0.25);
    ctx.font = `700 ${fs}px ${FONT}`;
    ctx.textAlign = 'left';
    let cx = bx;
    const cy = S * 0.66;
    const list = [...alive, ...teams.filter(t => t.count <= 0 && t.human)];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      const name = shorten(t.label, 12);
      const num = t.count > 0 ? t.count.toLocaleString('en-US') : 'out';
      ctx.font = `700 ${fs}px ${FONT}`;
      const nw = ctx.measureText(name).width;
      ctx.font = `600 ${fs}px ${FONT}`;
      const cw2 = ctx.measureText(num).width;
      const chip = fs * 0.9 + nw + fs * 0.35 + cw2 + fs * 0.9;
      if (cx + chip > bEnd + S && i < list.length) {
        ctx.fillStyle = 'rgba(232,244,255,0.6)';
        ctx.font = `600 ${fs}px ${FONT}`;
        ctx.fillText(`+${list.length - i}`, cx, cy);
        break;
      }
      ctx.globalAlpha = t.count > 0 ? 1 : 0.45;
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(cx + fs * 0.35, cy, fs * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${fs}px ${FONT}`;
      ctx.fillStyle = '#f4f8ff';
      ctx.fillText(name, cx + fs * 0.9, cy);
      ctx.font = `600 ${fs}px ${FONT}`;
      ctx.fillStyle = 'rgba(232,244,255,0.7)';
      ctx.fillText(num, cx + fs * 0.9 + nw + fs * 0.35, cy);
      ctx.globalAlpha = 1;
      cx += chip;
    }
  }

  drawCursor(ctx, rect, t, time) {
    const sx = rect.w / W, sy = rect.h / H;
    const x = rect.x + t.cx * sx, y = rect.y + t.cy * sy;
    const r0 = Math.max(9, rect.w * 0.011);
    const surging = t.glow > 0;
    const r = r0 * (surging ? 1.15 + 0.15 * Math.sin(time * 16) : 1);
    ctx.lineWidth = Math.max(4, r0 * 0.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = Math.max(2, r0 * 0.22);
    ctx.strokeStyle = t.color;
    if (!t.human) ctx.setLineDash([r * 0.5, r * 0.35]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // ticks
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(1.5, r0 * 0.14);
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + time * (surging ? 4 : 0.6);
      ctx.moveTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55);
      ctx.lineTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85);
    }
    ctx.stroke();
    // name
    const fs = Math.round(Math.max(12, rect.w * (t.human ? 0.0105 : 0.0085)));
    ctx.font = `${t.human ? 800 : 600} ${fs}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const label = t.human ? shorten(t.label, 14) : 'AI';
    let ly = y - r - fs * 0.35;
    if (ly - fs < rect.y) { ly = y + r + fs * 1.25; }   // at the top edge: name below the ring
    const half = ctx.measureText(label).width / 2 + 4;
    const lx = Math.max(rect.x + half, Math.min(rect.x + rect.w - half, x));
    ctx.lineWidth = Math.max(3, fs * 0.28);
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(label, lx, ly);
    ctx.fillStyle = t.human ? '#fff' : t.color;
    ctx.fillText(label, lx, ly);
    ctx.textBaseline = 'middle';
  }

  drawEvents(ctx, rect, events, time) {
    const fs = Math.round(Math.max(12, rect.w * 0.0085));
    ctx.font = `700 ${fs}px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let y = rect.y + fs * 1.3;
    for (const e of events.slice(0, 3)) {
      const age = time - e.t;
      const a = 0.85 * Math.max(0, Math.min(1, (4.5 - age) / 1.2)) * Math.min(1, age * 4);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      const tw = ctx.measureText(e.text).width;
      ctx.fillStyle = 'rgba(4,10,20,0.62)';
      roundRect(ctx, rect.x + fs * 0.6, y - fs * 0.75, tw + fs * 1.8, fs * 1.5, fs * 0.5);
      ctx.fill();
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.arc(rect.x + fs * 1.2, y, fs * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eef6ff';
      ctx.fillText(e.text, rect.x + fs * 1.75, y);
      y += fs * 1.75;
    }
    ctx.globalAlpha = 1;
  }

  drawHint(ctx, rect, hint, time) {
    const fs = Math.round(Math.max(14, rect.w * 0.012));
    ctx.font = `700 ${fs}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(hint).width;
    const x = rect.x + rect.w / 2, y = rect.y + fs * 1.4;
    ctx.globalAlpha = 0.75 + 0.2 * Math.sin(time * 2.2);
    ctx.fillStyle = 'rgba(4,10,20,0.6)';
    roundRect(ctx, x - tw / 2 - fs, y - fs * 0.85, tw + fs * 2, fs * 1.7, fs * 0.85);
    ctx.fill();
    ctx.fillStyle = '#eef6ff';
    ctx.fillText(hint, x, y);
    ctx.globalAlpha = 1;
  }

  drawBanner(ctx, rect, banner, time) {
    const age = time - banner.t;
    const a = Math.max(0, Math.min(1, age * 3, (banner.hold + 1 - age)));
    if (a <= 0) return;
    const fs = Math.round(rect.w * 0.05);
    const x = rect.x + rect.w / 2, y = rect.y + rect.h * 0.42;
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${fs}px ${FONT}`;
    ctx.lineWidth = fs * 0.12;
    ctx.strokeStyle = 'rgba(2,8,18,0.75)';
    ctx.strokeText(banner.title, x, y);
    ctx.fillStyle = '#eaf6ff';
    ctx.fillText(banner.title, x, y);
    if (banner.sub) {
      const fs2 = Math.round(fs * 0.36);
      ctx.font = `700 ${fs2}px ${FONT}`;
      ctx.lineWidth = fs2 * 0.25;
      ctx.strokeText(banner.sub, x, y + fs * 0.75);
      ctx.fillStyle = 'rgba(234,246,255,0.85)';
      ctx.fillText(banner.sub, x, y + fs * 0.75);
    }
    ctx.globalAlpha = 1;
  }
}

function shorten(s, n) { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
