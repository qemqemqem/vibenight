// CPU fighters: a small state-less brain that turns the game state into the same input a
// phone sends. Reaction time and aggression scale with f.skill (0..1).
import { MAIN, inPlay, BODY_H } from './game.js';

const KEYS = ['atk', 'spc', 'jmp', 'shd', 'sht'];
const P = { atk: 'pAtk', spc: 'pSpc', jmp: 'pJmp', shd: 'pShd', sht: 'pSht' };

const offstage = f => f.x < MAIN.x0 - 4 || f.x > MAIN.x1 + 4 || f.y > MAIN.y0 + 30;

export function cpuInput(f, G, rand) {
  const ai = f.ai ??= { cd: 0, hold: { atk: 0, spc: 0, jmp: 0, shd: 0, sht: 0 }, x: 0, y: 0, yHold: 0, jumpCd: 0, recCd: 0 };
  // noTap: CPUs jump with the button, so aiming up never burns their double jump
  const inp = { x: 0, y: 0, atk: false, spc: false, jmp: false, shd: false, sht: false, noTap: true, forceDown: true,
    pAtk: false, pSpc: false, pJmp: false, pShd: false, pSht: false, pUp: false, pDown: false };
  const press = (k, frames) => {
    if (ai.hold[k] <= 0) inp[P[k]] = true;
    ai.hold[k] = Math.max(ai.hold[k], frames);
  };
  const finish = () => {
    inp.x = ai.x; inp.y = ai.yHold > 0 ? ai.y : 0;
    if (ai.yHold > 0) ai.yHold--;
    for (const k of KEYS) { inp[k] = ai.hold[k] > 0; if (ai.hold[k] > 0) ai.hold[k]--; }
    if (ai.jumpCd > 0) ai.jumpCd--;
    if (ai.recCd > 0) ai.recCd--;
    return inp;
  };
  const aim = (x, y, frames = 8) => { ai.x = x; ai.y = y; ai.yHold = frames; };

  if (f.state === 'respawn') {
    if (f.st > 30 + (1 - f.skill) * 60) aim(rand() < 0.5 ? -1 : 1, 0, 4);
    else ai.x = 0;
    return finish();
  }
  if (f.state === 'ko' || f.state === 'out' || f.state === 'hitstun' || f.state === 'stunned') {
    ai.x = 0; ai.cd = 0;
    return finish();
  }

  // ---- recovery: get back to the island before anything else ---------------------------
  if (!f.ground && offstage(f)) {
    const edge = f.x < (MAIN.x0 + MAIN.x1) / 2 ? MAIN.x0 + 40 : MAIN.x1 - 40;
    const toward = Math.sign(edge - f.x) || 1;
    const gap = Math.abs(edge - f.x);
    const falling = f.vy + f.lvy > -150;
    ai.x = toward;
    if (f.state === 'normal' && ai.recCd <= 0) {
      if (f.jumps > 0 && falling && (f.y > MAIN.y0 - 150 || gap > 360)) {
        press('jmp', 3); ai.recCd = 10;
      } else if (f.jumps === 0 && f.sideB && gap > 330 && f.y < MAIN.y0 + 40 && f.y > MAIN.y0 - 260) {
        aim(toward, 0, 4); press('spc', 3); ai.recCd = 20;
      } else if (f.jumps === 0 && f.upB && falling && (f.y > MAIN.y0 - 40 || gap > 260)) {
        aim(toward * 0.6, -1, 6); press('spc', 3); ai.recCd = 20;
      }
    }
    return finish();
  }
  if (f.state === 'helpless') { ai.x = Math.sign(960 - f.x); return finish(); }

  // ---- pick a target ----------------------------------------------------------------------
  let t = null, best = Infinity;
  for (const o of G.fighters) {
    if (o === f || !inPlay(o) || o.state === 'respawn') continue;
    const d = Math.hypot(o.x - f.x, (o.y - f.y) * 1.4);
    if (d < best) { best = d; t = o; }
  }

  // stay on the island
  const guardEdges = () => {
    if (!f.ground || f.ground.plat) return;
    if (f.x < MAIN.x0 + 60 && ai.x < 0) ai.x = 0;
    if (f.x > MAIN.x1 - 60 && ai.x > 0) ai.x = 0;
  };

  if (ai.cd > 0) { ai.cd--; guardEdges(); return finish(); }
  ai.cd = Math.round(5 + (1 - f.skill) * 12 + rand() * 6);

  if (!t) {
    // nobody to fight: wander
    if (rand() < 0.3) ai.x = rand() < 0.5 ? -0.6 : 0.6;
    if (rand() < 0.1) ai.x = 0;
    guardEdges();
    return finish();
  }

  const dx = t.x - f.x, dy = t.y - f.y, adx = Math.abs(dx);
  const face = Math.sign(dx) || f.facing;
  const actionable = f.state === 'normal';

  // shield when someone close is winding up at us
  if (f.ground && actionable && rand() < 0.45 * f.skill) {
    for (const o of G.fighters) {
      if (o === f || o.state !== 'attack' || !o.move.boxes.length) continue;
      const near = Math.abs(o.x - f.x) < 150 && Math.abs(o.y - f.y) < 110;
      const startup = o.mf < (o.move.boxes[0]?.f0 ?? 0);
      if (near && startup && rand() < 0.6) { press('shd', 10 + Math.round(rand() * 14)); ai.x = 0; return finish(); }
    }
  }
  // shield an incoming shot to bounce it back
  if (f.ground && actionable && rand() < 0.4 * f.skill) {
    for (const s of G.shots) {
      if (s.owner === f || Math.sign(f.x - s.x) !== Math.sign(s.vx)) continue;
      if (Math.abs(f.x - s.x) < 170 && Math.abs(f.y - BODY_H / 2 - s.y) < 60) { press('shd', 8); ai.x = 0; return finish(); }
    }
  }
  if (!actionable) { ai.x = f.ground ? 0 : face * 0.5; return finish(); }

  // items: throw a held bomb at whoever is in range; walk over to goodies nobody is guarding
  if (f.held) {
    if (adx < 650 && Math.abs(dy) < 170 && rand() < 0.5 + 0.4 * f.skill) {
      aim(face, 0, 4); press('atk', 3);
      return finish();
    }
  } else if (f.ground && adx > 140) {
    let goal = null, gd = 520;
    for (const it of G.items) {
      if (it.thrown || !it.ground || (it.kind === 'bomb' && f.held)) continue;
      if (it.kind === 'heal' && f.damage < 25) continue;
      const d = Math.abs(it.x - f.x) + Math.abs(it.y - f.y) * 1.5;
      if (d < gd) { gd = d; goal = it; }
    }
    if (goal) {
      const gx = goal.x - f.x, gy = goal.y - f.y;
      ai.x = Math.sign(gx) * (Math.abs(gx) > 60 ? 1 : 0.5);
      if (gy < -100 && Math.abs(gx) < 300 && ai.jumpCd <= 0) { press('jmp', 3); ai.jumpCd = 30; }
      else if (gy > 100 && f.ground.plat && Math.abs(gx) < 200) { aim(0, 1, 6); inp.pDown = true; }
      guardEdges();
      return finish();
    }
  }

  // the target is off the island: guard the edge with shots
  if (offstage(t) && f.ground && !f.ground.plat) {
    const edge = t.x < 960 ? MAIN.x0 + 90 : MAIN.x1 - 90;
    if (Math.abs(edge - f.x) > 40) ai.x = Math.sign(edge - f.x);
    else {
      ai.x = 0;
      if (rand() < 0.35) { aim(face * 0.33, 0, 4); press('sht', 3 + Math.round(rand() * 20)); }
    }
    guardEdges();
    return finish();
  }

  if (f.ground) {
    if (adx < 100 && Math.abs(dy) < 70) {
      const r = rand();
      if (t.damage > 85 && r < 0.5) { aim(face * 0.9, 0, 6); press('atk', 6 + Math.round(rand() * 30)); }
      else if (r < 0.4) { aim(0, 0, 4); press('atk', 3); }
      else if (r < 0.62) { aim(face * 0.2, 0.9, 6); press('atk', 3 + Math.round(rand() * 10)); }
      else if (r < 0.9) { aim(face * 0.9, 0, 4); press('atk', 3); }
      else { aim(face * 0.6, 0, 4); press('spc', 3); }
      ai.x = ai.x || 0;
      return finish();
    }
    if (adx < 110 && dy < -60 && dy > -240 && rand() < 0.5) {
      aim(0, -0.9, 6); press('atk', 3 + Math.round(rand() * 8));
      return finish();
    }
    // approach
    ai.x = face * (adx > 220 ? 1 : 0.75);
    if (dy < -110 && adx < 340 && ai.jumpCd <= 0) { press('jmp', 3); ai.jumpCd = 30; }
    else if (dy > 110 && f.ground.plat && rand() < 0.7) { aim(0, 1, 6); inp.pDown = true; }
    else if (adx > 420 && Math.abs(dy) < 90 && rand() < 0.22 * f.skill) { aim(face * 0.33, 0, 4); press('sht', 3 + Math.round(rand() * 30)); }
    else if (rand() < 0.04) { press('jmp', 3); ai.jumpCd = 30; }
  } else {
    // in the air
    const dist = Math.hypot(dx, dy);
    ai.x = face * (adx > 60 ? 1 : 0.3);
    if (dist < 130) {
      if (dy < -50) aim(0, -1, 5);
      else if (dy > 50) aim(0, 1, 5);
      else if (rand() < 0.5) aim(face, 0, 5);
      else aim(0, 0, 5);
      press('atk', 3);
    } else if (dy < -90 && f.jumps > 0 && f.vy > -100 && ai.jumpCd <= 0) {
      press('jmp', 3); ai.jumpCd = 20;
    } else if (dy > 160 && f.vy > 0 && !f.fastfall && adx < 200 && rand() < 0.5) {
      inp.pDown = true;
    }
  }
  guardEdges();
  return finish();
}

// How a fighter looks at the moment (used by the drawing code to aim eyes).
export function lookTarget(f, G) {
  let t = null, best = Infinity;
  for (const o of G.fighters) {
    if (o === f || !inPlay(o)) continue;
    const d = Math.abs(o.x - f.x) + Math.abs(o.y - f.y);
    if (d < best) { best = d; t = o; }
  }
  return t ? { x: t.x, y: t.y - BODY_H / 2 } : null;
}

