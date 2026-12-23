// The player's camera (stage 4.6, step 6, docs/soldiers-plan.md "Камера
// гравця"): as his horse is killed under him, through his throw, killed
// and lying, mounting and dismounting, at any frame rate. Each test builds
// its own stub battle (the game's Agent; Battle.prototype's camera, horses,
// grid and separation, onDeath, toggleMount and cycleSpectate), the frames
// as Battle.frame runs them (at most 0.05 s, two steps over 0.025 s, then
// updateCamera with the frame's time), Math.random seeded (one battle built
// and thrown away first: the three.js objects later ones share each draw a
// number the first time), so it passes alone and in the suite. Asserted
// through updateCamera, camProbe (the point it follows and how far behind)
// and the camera itself: on 0803f70 (before step 6) these fail for what the
// camera does, not for an import (but the one on the velocity the follow
// filter starts from, which reads camera.js's own state and FRAME_SPLIT:
// there it fails for want of them).
//
// The limits, a 60 Hz frame's (at other rates the change a second over 60):
// the pivot's height over the ground under it 5 cm; its velocity 0.5 m/s,
// and so the camera's own (at fixed frame rates: on uneven frames the
// camera's closing in at 25/s is uneven, as it always was); no kink: an
// acceleration changing by more than 8 m/s^2 over 1/60 s (a corner in the
// velocity; the S curve of the 1.2 m drop changes it by 4.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import * as BM from '../src/battle/battle.js';
import { stature } from '../src/battle/stature.js';
import { deadDepth, slideAt, slideTurn } from '../src/battle/falls.js';

const { Battle } = BM;
const LIM = 126;
const SLOPE = Math.tan((13 * Math.PI) / 180);
const YAW = 0.4;
const FX = Math.sin(YAW);
const FZ = Math.cos(YAW);
const RIDER = { weapons: ['sword_fine', 'lance'], shield: 'shield_heater', armor: 'padded', helmet: null, horse: 'courser' };
const FOOT = { weapons: ['sword_fine'], shield: 'shield_heater', armor: 'padded', helmet: null };
const UNEVEN = [0.016, 0.033, 0.007, 0.05, 0.021, 0.012, 0.045, 0.0167, 0.028, 0.009, 0.05, 0.05, 0.004];
const camModule = await import('../src/battle/camera.js').catch(() => null);

function stubBattle(h = () => 0, obstacles = []) {
  const terrain = {
    type: 'plains',
    size: 2 * LIM + 4,
    obstacles,
    heightAt: h,
    walkable(x0, z0, x1, z1) {
      if (Math.abs(x1) > LIM || Math.abs(z1) > LIM) return false;
      return Math.abs(h(x1, z1) - h(x0, z0)) / (Math.hypot(x1 - x0, z1 - z0) || 1e-3) <= 1.25;
    },
  };
  const b = {
    terrain,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 1500),
    gfx: { standard: false },
    settings: {},
    config: { kind: 'field' },
    attackSeq: 1,
    time: 0,
    corpses: [],
    agents: [],
    looseHorses: [],
    deadHorses: [],
    risen: [],
    playerKills: [],
    playerDown: false,
    paused: false,
    camYaw: YAW,
    camPitch: 0.12,
    camTarget: null,
    debugCam: null,
    camProbe: null,
    env: { follow() {} },
    props: {
      add(geo) {
        const o = new THREE.Object3D();
        o.userData.prop = { geo };
        return o;
      },
      remove(o) {
        if (o.parent) o.parent.remove(o);
      },
      toWorld() {},
    },
    hud: { message() {}, centerMsg() {}, showHint() {} },
    fx: { spawn() {} },
    sound() {},
    resolveCouch() {},
    areEnemies: (a, c) => !!a && !!c && a.team !== c.team,
    groupOf: () => ({ order: 'hold' }),
  };
  for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump', 'onDeath', 'toggleMount', 'cycleSpectate', 'updateCamera', 'cameraAimPoint']) b[m] = Battle.prototype[m];
  // (the camera's state, as Battle's constructor makes it)
  if (camModule) b.cam = camModule.camState();
  b.buildObstacleGrid();
  return b;
}
function agent(b, opts) {
  const a = new Agent(b, { stature: opts.isPlayer ? undefined : stature(opts.n || 3), ...opts });
  if (a.horse) a.horse.yaw = a.yaw = opts.yaw || 0;
  a.pos.y = b.terrain.heightAt(a.pos.x, a.pos.z);
  b.agents.push(a);
  return a;
}
function step(b, dt, pre) {
  b.time += dt;
  b.rebuildGrid();
  if (pre) pre(dt);
  for (const a of b.agents) if (a.alive) a.updateAction(dt);
  for (const a of b.agents) a.integrate(dt);
  b.rebuildGrid();
  b.separate();
  b.updateHorses(dt);
}

let warmed = false;
// A scene: the player riding (or standing) from 1 s back towards (0, 0), an
// ally 30 m off, a man of the other side 3 m to his right; `event` at 1 s
// (`each` every step); frames of `frames()` s, or `fine`: the simulation in
// steps of 1/720 s whatever the frames. Each frame: what camProbe got, the
// camera, whom it follows, his drawn pelvis on the screen (and what
// `look(b, p)` returns).
function scene({ v = 12, ground = 'flat', mounted = true, event, each = null, frames = () => 1 / 60, fine = false, trees = [], seconds = 3.2, rein = 0, nudge = 0, pitch = 0.12, look = null }) {
  if (!warmed) {
    warmed = true;
    scene({ v: 12, event: (b, p, foe) => p.killHorse(foe), seconds: 1.5 });
  }
  const way = ground === 'down' ? YAW + Math.PI : ground === 'up' ? YAW : YAW + Math.PI / 2;
  const h = ground === 'flat' ? () => 0 : (x, z) => SLOPE * (x * Math.sin(way) + z * Math.cos(way));
  const b = stubBattle(h, trees.map(([al, lat, r]) => ({ x: FX * al - FZ * lat, z: FZ * al + FX * lat, r })));
  b.camPitch = pitch;
  const keep = Math.random;
  Math.random = mulberry32(46611);
  try {
    const p = agent(b, { team: 0, x: -FX * v, z: -FZ * v, yaw: YAW, isPlayer: true, loadout: mounted ? RIDER : FOOT });
    p.id = 7;
    p.hp = p.maxHp = 1e6;
    if (p.horse) p.horse.hp = p.horse.maxHp = 1e6;
    b.player = p;
    const ally = agent(b, { team: 0, x: 30, z: 0, loadout: FOOT, n: 5 });
    ally.hp = 1e6;
    const foe = agent(b, { team: 1, x: FZ * 3, z: -FX * 3, loadout: FOOT, n: 9 });
    foe.hp = 1e6;
    b.rebuildGrid();
    // (the simulation's numbers from here, whatever building them drew)
    Math.random = mulberry32(46612);
    const rows = [];
    let done = false;
    let nudged = false;
    const pre = () => {
      if (p.alive && p.horse && !done) {
        p.horse.speed = v;
        if (rein) p.ride.turn = rein;
        else p.horse.yaw = YAW;
      }
      if (nudge && !nudged && b.time >= 0.98 - 1e-9) {
        nudged = true;
        p.pos.x += FZ * nudge;
        p.pos.z -= FX * nudge;
      }
      if (!done && b.time >= 1 - 1e-9) {
        done = true;
        event(b, p, foe);
      }
      if (each) each(b, p, foe);
    };
    const pel = new THREE.Vector3();
    // (separation pushing him, Battle.separate: on his pos, the camera on
    // it, the push shows as it always did)
    let pushed = 0;
    const sep = b.separate;
    b.separate = function () {
      const x = p.pos.x;
      const z = p.pos.z;
      sep.call(this);
      pushed += Math.hypot(p.pos.x - x, p.pos.z - z);
    };
    while (b.time < seconds - 1e-9) {
      const dt = Math.min(frames(), 0.05);
      const steps = fine ? Math.round(dt * 720) : dt > 0.025 ? 2 : 1;
      pushed = 0;
      for (let i = 0; i < steps; i++) step(b, dt / steps, pre);
      let seen = null;
      b.camProbe = (pivot, dist) => (seen = { x: pivot.x, y: pivot.y, z: pivot.z, dist });
      b.updateCamera(dt);
      b.camera.updateMatrixWorld();
      p.animate(dt);
      p.rig.root.updateMatrixWorld(true);
      pel.setFromMatrixPosition(p.rig.hips.matrixWorld).project(b.camera);
      const onHim = b.camFocus !== undefined ? b.camFocus === p : p.alive;
      rows.push({ t: b.time, dt, ...seen, ground: h(seen.x, seen.z), cam: b.camera.position.clone(), onHim, fallT: p.fallT, fallS: p.fallS, alive: p.alive, inView: Math.abs(pel.x) <= 1 && Math.abs(pel.y) <= 1 && pel.z < 1, thrown: p.action.s === 'thrown', pushed: pushed > 1e-4 && (!b.cam || b.cam.mode === 0), ...(look ? look(b, p) : null) });
    }
    return { b, p, rows };
  } finally {
    Math.random = keep;
  }
}

// From t0 on while the camera is on him (and `t1` at most): the pivot's
// height over the ground under it (m a 60 Hz frame), the most velocity
// change in a 60 Hz frame of the pivot and of the camera (m/s: the
// acceleration between the frames' middles over 60) and their kinks (an
// acceleration's change over at least 1/60 s past 8 m/s^2 a 1/60 s); his
// pelvis out of the picture (frames). (Frames where separation pushed his
// pos and the camera was on it left out, and those either side.)
function gauge(rows, t0 = 1, t1 = Infinity) {
  const out = { h: 0, dv: 0, camDv: 0, kinks: 0, camKinks: 0, out: 0 };
  const motion = (key, pick) => {
    const v = [];
    const a = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const q = rows[i - 1];
      if (!r.onHim || !q.onHim || r.t > t1 + 1e-9) continue;
      const p1 = pick(r);
      const p0 = pick(q);
      v[i] = { t: r.t - r.dt / 2, x: (p1.x - p0.x) / r.dt, y: (p1.y - p0.y) / r.dt, z: (p1.z - p0.z) / r.dt };
      if (v[i - 1]) {
        const d = v[i].t - v[i - 1].t;
        a[i] = { t: (v[i].t + v[i - 1].t) / 2, x: (v[i].x - v[i - 1].x) / d, y: (v[i].y - v[i - 1].y) / d, z: (v[i].z - v[i - 1].z) / d };
      }
    }
    let most = 0;
    let kinks = 0;
    let jerk = 0;
    const skip = (i) => rows[i].pushed || (rows[i - 1] && rows[i - 1].pushed) || (rows[i + 1] && rows[i + 1].pushed);
    for (let i = 0; i < a.length; i++) {
      if (!a[i] || rows[i].t < t0 || skip(i)) continue;
      most = Math.max(most, Math.hypot(a[i].x, a[i].y, a[i].z) / 60);
      let j = i - 1;
      while (j >= 0 && a[j] && a[i].t - a[j].t < 1 / 60 - 1e-9) j--;
      if (j < 0 || !a[j] || rows[j].t < t0 || skip(j)) continue;
      const k = (Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y, a[i].z - a[j].z) / (a[i].t - a[j].t)) * (1 / 60);
      jerk = Math.max(jerk, k);
      if (k > 8) kinks++;
    }
    return { most, kinks, jerk };
  };
  const piv = motion('pivot', (r) => r);
  const cam = motion('cam', (r) => r.cam);
  out.dv = piv.most;
  out.kinks = piv.kinks;
  out.jerk = piv.jerk;
  out.camDv = cam.most;
  out.camKinks = cam.kinks;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const q = rows[i - 1];
    if (!r.onHim || !q.onHim || r.t < t0 || r.t > t1 + 1e-9) continue;
    out.h = Math.max(out.h, (Math.abs(r.y - r.ground - (q.y - q.ground)) / r.dt) * (1 / 60));
    if (!r.inView) out.out++;
  }
  return out;
}
// the distance camProbe gets (the filtered one the camera stands at, not
// the target it goes for): 10 to 90 % of its way from `from` to `to` (s)
function span(rows, from, to) {
  const at = (f) => rows.find((r) => (to - from) * (r.dist - (from + (to - from) * f)) >= 0);
  const a = at(0.1);
  const c = at(0.9);
  return a && c ? c.t - a.t : 0;
}
const rateOf = (rate) => {
  if (rate === 'uneven') {
    let i = 0;
    return () => UNEVEN[i++ % UNEVEN.length];
  }
  return () => 1 / rate;
};
// (on uneven frames: the height and velocity; the change of acceleration
// from frames 0.004 s long next to 0.05 s ones is the differences' own, and
// the camera's closing in at 25/s is uneven, as it always was)
const limits = (name, g, even = true) => {
  assert.ok(g.h <= 0.05, `${name}: the pivot's height ${(g.h * 100).toFixed(2)} cm a frame`);
  assert.ok(g.dv <= 0.5, `${name}: its velocity ${g.dv.toFixed(3)} m/s a frame`);
  if (even) assert.equal(g.kinks, 0, `${name}: its kinks (${g.jerk.toFixed(2)} m/s^2 a 1/60 s)`);
  if (even) {
    assert.ok(g.camDv <= 0.5, `${name}: the camera's velocity ${g.camDv.toFixed(3)} m/s a frame`);
    assert.equal(g.camKinks, 0, `${name}: the camera's kinks`);
  }
  assert.equal(g.out, 0, `${name}: his pelvis out of the picture in ${g.out} frames`);
};

test('his horse killed under him at 0 to 14 m/s, flat, across, up and down a 13° slope, by a tree, turning on the rein, pushed aside 5 cm just before: the point the camera follows changes its height over the ground no more than 5 cm a 60 Hz frame, its velocity and the camera\'s no more than 0.5 m/s a frame, no kink, his body in the picture, through his throw until he is on foot (60 and 144 frames a second, uneven frames); the distance 5.4 -> 3.1 m over 0.6 s and more (10 to 90 %); on foot again, the on-foot camera with no jump (the pivot on his pos, 1.65 m over it, 3.1 m behind)', () => {
  const cases = [
    ['0 m/s', { v: 0 }],
    ['3 m/s', { v: 3 }],
    ['6 m/s', { v: 6 }],
    ['12 m/s', { v: 12 }],
    ['14 m/s', { v: 14 }],
    ['12 m/s across', { v: 12, ground: 'across' }],
    ['12 m/s up', { v: 12, ground: 'up' }],
    ['12 m/s down', { v: 12, ground: 'down' }],
    ['6 m/s down', { v: 6, ground: 'down' }],
    ['12 m/s, a tree 2.5 m ahead', { v: 12, trees: [[2.5, 0, 0.4]] }],
    ['12 m/s, trees beside', { v: 12, trees: [[0, -1.4, 0.35], [0, 1.4, 0.35]] }],
    ['12 m/s on the rein', { v: 12, rein: 1 }],
    ['12 m/s pushed', { v: 12, nudge: 0.05 }],
  ];
  for (const [name, c] of cases) {
    for (const rate of name === '12 m/s' || name === '12 m/s on the rein' || name === '12 m/s pushed' ? [60, 144, 'uneven'] : [60]) {
      const { rows, p } = scene({ ...c, frames: rateOf(rate), event: (b, pl, foe) => pl.killHorse(foe), seconds: 4.8 });
      // (pushed: from two frames after the event, the push his pos's own as
      // it always was)
      const g = gauge(rows, c.nudge ? 1 + 2 / 60 : 0.999);
      limits(`${name} at ${rate}`, g, rate !== 'uneven');
      const s = span(rows.filter((r) => r.t >= 1 - 1e-9), 5.4, 3.1);
      assert.ok(s >= 0.6, `${name} at ${rate}: the distance in ${s.toFixed(3)} s`);
      const last = rows[rows.length - 1];
      assert.ok(p.alive && !last.thrown, `${name}: up again`);
      assert.ok(Math.hypot(last.x - p.pos.x, last.z - p.pos.z) < 1e-3 && Math.abs(last.y - p.pos.y - p.bodyY(1.65)) < 1e-3 && Math.abs(last.dist - 3.1) < 1e-3, `${name} at ${rate}: settled (${(last.y - p.pos.y).toFixed(4)} m over him, ${last.dist.toFixed(4)} m behind)`);
    }
  }
});

test('killed in the saddle at 0, 6, 12 and 14 m/s, thrown 0.3 and 0.6 s into his throw and from te on (1.0, 1.2 s; 0.6 and 1.0 s down the 13° slope), by the 5 hit points of his fall, on foot and by an arrow: the camera stays on his body until it lies (Agent.fallT 1, the simulation\'s: it leaves him in the frame his fall ends) and never after 1.5 s, within the same limits, his body in the picture; then it goes to an ally (camTarget, his side) as before; at 60 and 144 frames a second. The spectate key on his body: to an ally at once', () => {
  const cases = [
    ['saddle 0', { v: 0, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['saddle 6', { v: 6, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['saddle 12', { v: 12, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['saddle 14', { v: 14, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['on foot', { v: 0, mounted: false, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['arrow', { v: 0, mounted: false, event: (b, p) => p.die(null, 'pierce') }],
    ['5 hit points', { v: 12, event: (b, p, foe) => {
      p.hp = 5;
      p.killHorse(foe);
    } }],
  ];
  // (and down the slope, the camera behind him low over the ground: killed
  // as it lies on the ground's edge)
  for (const [tt, ground] of [[0.3], [0.6], [1.0], [1.2], [0.6, 'down'], [1.0, 'down']]) {
    cases.push([`thrown, ${tt} s${ground ? `, ${ground} the slope` : ''}`, { v: 12, ground, event: (b, p, foe) => p.killHorse(foe), each: (b, p, foe) => {
      if (p.alive && p.action.s === 'thrown' && p.throwPlan.now >= tt - 1e-9) p.die(foe, 'cut');
    } }]);
  }
  for (const [name, c] of cases) {
    for (const rate of [60, 144]) {
      const { rows, b } = scene({ ...c, frames: rateOf(rate), seconds: 4 });
      const n = `${name} at ${rate}`;
      const died = rows.findIndex((r) => !r.alive);
      assert.ok(died >= 0, `${n}: he died`);
      const lies = rows.findIndex((r) => !r.alive && r.fallT >= 1);
      const off = rows.findIndex((r, i) => i >= died && !r.onHim);
      assert.ok(off > 0, `${n}: the camera left him`);
      const held = rows[off].t - rows[died].t;
      assert.ok(held > 0.3 && held <= 1.5 + 1 / rate + 1e-9, `${n}: held ${held.toFixed(3)} s`);
      assert.equal(off, lies, `${n}: left in the frame he came to lie (${rows[lies] && rows[lies].t.toFixed(3)} / ${rows[off].t.toFixed(3)})`);
      assert.ok(b.camTarget && b.camTarget.alive && b.camTarget.team === 0 && b.camFocus === b.camTarget, `${n}: on an ally then`);
      limits(n, gauge(rows, 0.999, rows[off - 1].t));
    }
  }
  // the spectate key while on his body: to an ally the next frame
  let pressed = null;
  const { rows } = scene({ v: 12, event: (b, p, foe) => p.die(foe, 'cut'), seconds: 1.5, each: (b, p) => {
    if (!p.alive && b.time >= 1.2 && pressed == null) {
      pressed = b.time;
      b.cycleSpectate();
    }
  } });
  const after = rows.find((r) => r.t >= pressed - 1e-9);
  assert.ok(after && !after.onHim, 'the spectate key: on the ally');
});

test('never after 1.5 s: killed on foot, his fall made to last 3 s (Agent.fallTime; no fall of the game lasts past 1.5 s), the camera stays on his body while his fall is under 1.5 s (Agent.fallS, the simulation\'s) and leaves it in the frame that reaches 1.5 s, his body not yet lying, within the limits; then on an ally (camTarget, his side); at 30, 60 and 144 frames a second', () => {
  for (const rate of [30, 60, 144]) {
    const { rows, b } = scene({ v: 0, mounted: false, frames: rateOf(rate), seconds: 3.5, event: (bb, p, foe) => {
      p.die(foe, 'cut');
      p.fallTime = 3;
    } });
    const n = `at ${rate}`;
    const died = rows.findIndex((r) => !r.alive);
    assert.ok(died >= 0, `${n}: he died`);
    const off = rows.findIndex((r, i) => i >= died && !r.onHim);
    assert.ok(off > died, `${n}: the camera stayed on him, then left`);
    for (let i = died; i < off; i++) assert.ok(rows[i].fallS < 1.5 && rows[i].fallT < 1, `${n}: on him at fallS ${rows[i].fallS.toFixed(3)}`);
    assert.ok(rows[off].fallS >= 1.5 && rows[off].fallT < 1, `${n}: left at fallS ${rows[off].fallS.toFixed(3)}, fallT ${rows[off].fallT.toFixed(3)}`);
    assert.ok(rows[off].fallS < 1.5 + 1 / rate + 1e-9, `${n}: within a frame of 1.5 s`);
    assert.ok(b.camTarget && b.camTarget.alive && b.camTarget.team === 0 && b.camFocus === b.camTarget, `${n}: on an ally then`);
    limits(n, gauge(rows, 0.999, rows[off - 1].t));
  }
});

// (the dead horses' boxes as they are drawn: Battle.updateHorses; the
// deepest (x, z) is in any of them, m, <= 0 not)
const DEAD_BOX = { pos: { x: 0, z: 0 }, yaw: 0, fallDir: 1 };
function inDead(b, x, z) {
  let d = -Infinity;
  for (const h of b.deadHorses) {
    const w = slideAt(h.slideD, h.slideT, h.deadT);
    DEAD_BOX.pos.x = h.x0 + Math.sin(h.slideYaw) * w;
    DEAD_BOX.pos.z = h.z0 + Math.cos(h.slideYaw) * w;
    DEAD_BOX.yaw = h.slideYaw + slideTurn(h.slideTurn, h.deadT);
    DEAD_BOX.fallDir = h.fallDir;
    d = Math.max(d, deadDepth(DEAD_BOX, x, z, 0));
  }
  return d;
}

test('his dead horse where the camera goes: his horse killed under him at 12 and 14 m/s down the 13° slope, a tree 2.5 m ahead stopping it, the camera low on the ground\'s edge behind him passing over it as he is thrown on: there it keeps at least 0.95 m over the ground (the horse lies about 0.7 m high), rising to it and down again with no kink, within the limits, his body in the picture (60, 144 and 30 frames a second; uneven frames: the pivot\'s limits, his body out of the picture 6 frames at most)', () => {
  for (const v of [12, 14]) {
    for (const rate of [60, 144, 30, 'uneven']) {
      const { rows } = scene({ v, ground: 'down', trees: [[2.5, 0, 0.4]], frames: rateOf(rate), event: (b, p, foe) => p.killHorse(foe), seconds: 4, look: (b) => {
        const c = b.camera.position;
        return { inDead: inDead(b, c.x, c.z), over: c.y - b.terrain.heightAt(c.x, c.z) };
      } });
      const n = `${v} m/s at ${rate}`;
      const over = rows.filter((r) => r.onHim && r.thrown && r.inDead > 0);
      assert.ok(over.length >= 5, `${n}: the camera passed over the dead horse (${over.length} frames)`);
      const low = Math.min(...over.map((r) => r.over));
      assert.ok(low >= 0.95, `${n}: ${low.toFixed(3)} m over the ground there`);
      const g = gauge(rows, 0.999);
      if (rate !== 'uneven') limits(n, g);
      else {
        // (his body: at 14 m/s near the picture's bottom edge here, the
        // camera's closing in at 25/s on uneven frames takes it out for a
        // few of them)
        assert.ok(g.h <= 0.05 && g.dv <= 0.5 && g.out <= 6, `${n}: ${(g.h * 100).toFixed(2)} cm, ${g.dv.toFixed(3)} m/s, out ${g.out}`);
      }
    }
  }
});

test('the same camera at 30, 60 and 144 frames a second and on uneven frames (up to 0.05 s, two steps a frame over 0.025 s; the simulation itself the same, in steps of 1/720 s): the point it follows and its distance within 5 cm of the 60 Hz ones at the same time, his horse killed under him at 12 and 3 m/s, killed in the saddle at 12 m/s and on foot; the limits at each rate', () => {
  const FINE = [12, 24, 5, 36, 15, 9, 32, 12, 20, 6, 36, 36, 3];
  for (const [name, c] of [
    ['horse 12', { v: 12, event: (b, p, foe) => p.killHorse(foe) }],
    ['horse 3', { v: 3, event: (b, p, foe) => p.killHorse(foe) }],
    ['saddle 12', { v: 12, event: (b, p, foe) => p.die(foe, 'cut') }],
    ['on foot', { v: 0, mounted: false, event: (b, p, foe) => p.die(foe, 'cut') }],
  ]) {
    const runs = {};
    for (const rate of [30, 60, 144, 'uneven']) {
      let i = 0;
      const frames = rate === 'uneven' ? () => FINE[i++ % FINE.length] / 720 : () => Math.round(720 / rate) / 720;
      runs[rate] = scene({ ...c, frames, fine: true, seconds: 3.2 }).rows;
    }
    const ref = runs[60];
    for (const rate of [30, 144, 'uneven']) {
      const g = gauge(runs[rate], 0.999);
      assert.ok(g.h <= 0.05 && g.dv <= 0.5 && g.kinks === 0 && g.out === 0, `${name} ${rate}: ${(g.h * 100).toFixed(2)} cm, ${g.dv.toFixed(3)} m/s, ${g.kinks} kinks, ${g.out} out`);
      let most = 0;
      for (const r of runs[rate]) {
        if (r.t < 0.9 || !r.onHim) continue;
        const k = ref.findIndex((x) => x.t >= r.t - 1e-9);
        if (k < 1 || !ref[k].onHim || !ref[k - 1].onHim) continue;
        const f = (r.t - ref[k - 1].t) / (ref[k].t - ref[k - 1].t);
        const lerp = (key) => ref[k - 1][key] + (ref[k][key] - ref[k - 1][key]) * f;
        most = Math.max(most, Math.hypot(r.x - lerp('x'), r.y - lerp('y'), r.z - lerp('z')), Math.abs(r.dist - lerp('dist')));
      }
      assert.ok(most <= 0.05, `${name} ${rate}: ${most.toFixed(4)} m off the 60 Hz path`);
    }
  }
});

test('the velocity the follow filter starts from, at 30 frames a second (two steps of the simulation a frame: camera.js FRAME_SPLIT, Battle.frame\'s own): riding on the rein at 12 and 6 m/s, his velocity turning within each frame, nothing pushing him, what moved his pos that is not in his velocity (as the camera keeps it: cam.ux, cam.uz) stays under 0.02 m/s; and Battle.frame takes two steps in a frame longer than FRAME_SPLIT, one in a shorter', () => {
  assert.ok(camModule && camModule.FRAME_SPLIT > 0, 'camera.js FRAME_SPLIT');
  for (const v of [12, 6]) {
    let most = 0;
    scene({ v, rein: 1, frames: rateOf(30), seconds: 2.5, event: () => {}, look: (b) => {
      if (b.time > 0.3) most = Math.max(most, Math.hypot(b.cam.ux, b.cam.uz));
      return null;
    } });
    assert.ok(most < 0.02, `${v} m/s: ${most.toFixed(4)} m/s not in his velocity`);
  }
  // (Battle.frame's steps, counted, up to the camera: then out)
  const STOP = {};
  for (const [dt, want] of [[camModule.FRAME_SPLIT - 1e-6, 1], [camModule.FRAME_SPLIT + 1e-6, 2]]) {
    let steps = 0;
    const b = {
      paused: false,
      ended: false,
      step() {
        steps++;
      },
      updateCamera() {
        throw STOP;
      },
    };
    assert.throws(() => Battle.prototype.frame.call(b, dt), (e) => e === STOP);
    assert.equal(steps, want, `a frame of ${dt} s: ${steps} steps`);
  }
});

test('mounting and dismounting (Battle.toggleMount): the height and the distance change over 0.6 s and more (10 to 90 %), within the limits, the pivot taking in his pos\'s step aside without a jump; riding, turning the mouse and walking steady, before and after, the camera and the aim point (cameraAimPoint: the player\'s arrows) exactly as before step 6', () => {
  const b = stubBattle();
  const keep = Math.random;
  Math.random = mulberry32(46613);
  try {
    const p = agent(b, { team: 0, x: 0, z: 0, yaw: YAW, isPlayer: true, loadout: RIDER });
    p.hp = 1e6;
    b.player = p;
    b.rebuildGrid();
    const rows = [];
    // the camera as it was before step 6 (0803f70's updateCamera), from
    // the same start, alongside
    const old = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 1500);
    let oldInit = false;
    const oldCamera = (dt) => {
      const m = !!p.horse;
      const pivot = new THREE.Vector3(p.pos.x, p.pos.y + p.bodyY(m ? 2.85 : 1.65), p.pos.z);
      const y = b.camYaw;
      const pch = b.camPitch;
      const dist = m ? 5.4 : 3.1;
      const fx = Math.sin(y) * Math.cos(pch);
      const fy = Math.sin(pch);
      const fz = Math.cos(y) * Math.cos(pch);
      const rx = -Math.cos(y) * 0.45;
      const rz = Math.sin(y) * 0.45;
      const target = new THREE.Vector3(pivot.x - fx * dist + rx, pivot.y - fy * dist + 0.35, pivot.z - fz * dist + rz);
      const gh = b.terrain.heightAt(target.x, target.z) + 0.4;
      if (target.y < gh) target.y = gh;
      if (!oldInit) {
        old.position.copy(target);
        oldInit = true;
      } else old.position.lerp(target, 1 - Math.exp(-dt * 25));
      old.lookAt(pivot.x + fx * 30 + rx, pivot.y + fy * 30 + 0.35, pivot.z + fz * 30 + rz);
      return { pivot, dist };
    };
    const aimOf = (cam) => {
      const keepCam = b.camera;
      b.camera = cam;
      const a = b.cameraAimPoint();
      b.camera = keepCam;
      return a;
    };
    for (let i = 0; i < 480; i++) {
      // (riding on at 2 m/s, the mouse turning, until 1 s; dismount at 1 s,
      // mount again at 2.6 s, between frames; walking from 3 s)
      if (i < 60 && p.horse) p.horse.speed = 2;
      if (i < 40) b.camYaw = YAW + 0.4 * Math.sin(i / 20);
      if (i === 60 || i === 156) b.toggleMount();
      if (i === 240) b.toggleMount();
      if (i >= 300 && !p.horse) {
        p.move.x = FX;
        p.move.z = FZ;
        p.faceYaw = YAW;
      }
      step(b, 1 / 60);
      let seen = null;
      b.camProbe = (pivot, dist) => (seen = { x: pivot.x, y: pivot.y, z: pivot.z, dist });
      b.updateCamera(1 / 60);
      b.camera.updateMatrixWorld();
      const o = oldCamera(1 / 60);
      old.updateMatrixWorld();
      rows.push({ t: b.time, dt: 1 / 60, ...seen, ground: 0, onHim: true, inView: true, cam: b.camera.position.clone(), old: old.position.clone(), oldPivot: o.pivot, oldDist: o.dist, aim: aimOf(b.camera), oldAim: aimOf(old), q: b.camera.quaternion.clone(), oq: old.quaternion.clone() });
    }
    const g = gauge(rows, 0.9, 4);
    limits('mounting and dismounting', g);
    assert.ok(span(rows.slice(55, 150), 5.4, 3.1) >= 0.6, `dismounting in ${span(rows.slice(55, 150), 5.4, 3.1).toFixed(3)} s`);
    assert.ok(span(rows.slice(150, 235), 3.1, 5.4) >= 0.6, `mounting in ${span(rows.slice(150, 235), 3.1, 5.4).toFixed(3)} s`);
    // steady before the dismount (riding, the mouse turning) and long after
    // the last dismount (walking): the camera, its pivot and distance and
    // the aim point, bit for bit
    for (const i of [5, 30, 45, 59, 470, 479]) {
      const r = rows[i];
      assert.ok(r.x === r.oldPivot.x && r.y === r.oldPivot.y && r.z === r.oldPivot.z && r.dist === r.oldDist, `frame ${i}: the pivot ${JSON.stringify([r.x, r.y, r.z, r.dist])} ${JSON.stringify([r.oldPivot.toArray(), r.oldDist])}`);
      // (after mounting and dismounting the camera closing in at 25/s
      // keeps them in its last bit or so: within 1e-12 m, 1e-9 m on the
      // ground 30 m and more off)
      const eps = i < 60 ? 0 : 1e-12;
      assert.ok(eps ? r.cam.distanceTo(r.old) <= eps && Math.abs(r.q.dot(r.oq)) >= 1 - eps : r.cam.equals(r.old) && r.q.equals(r.oq), `frame ${i}: the camera ${r.cam.toArray()} ${r.old.toArray()}`);
      assert.ok(r.aim.distanceTo(r.oldAim) <= (i < 60 ? 0 : 1e-9), `frame ${i}: the aim point ${r.aim.toArray()} ${r.oldAim.toArray()}`);
    }
  } finally {
    Math.random = keep;
  }
});

// (three.js vectors, matrices and quaternions made while `on` is true:
// each one's constructor sets its first own property (x, elements, _x) as
// it is made, taken here by a setter on the class's prototype, which then
// gives it the property as its own, as it would have had it)
function countMade(on) {
  const made = { n: 0 };
  const undo = [];
  for (const [C, key] of [[THREE.Vector3, 'x'], [THREE.Matrix4, 'elements'], [THREE.Quaternion, '_x']]) {
    assert.ok(!Object.getOwnPropertyDescriptor(C.prototype, key), `${key} is each one's own`);
    Object.defineProperty(C.prototype, key, {
      configurable: true,
      set(value) {
        if (on()) made.n++;
        Object.defineProperty(this, key, { value, writable: true, enumerable: true, configurable: true });
      },
    });
    undo.push(() => delete C.prototype[key]);
  }
  made.undo = () => undo.forEach((f) => f());
  return made;
}

test('the camera draws no random numbers, makes no three.js vector, matrix or quaternion in a frame (riding, his throw, his body, the ally; the pivot handed to camProbe the same every frame) and stands still while the game is paused (the simulation\'s clock): his horse killed under him and he killed', () => {
  const draws = { n: 0 };
  const pivots = new Set();
  let inCamera = false;
  const made = countMade(() => inCamera);
  const b = stubBattle();
  const keep = Math.random;
  const rnd = mulberry32(46614);
  try {
    Math.random = rnd;
    const p = agent(b, { team: 0, x: 0, z: 0, yaw: YAW, isPlayer: true, loadout: RIDER });
    p.hp = 1e6;
    b.player = p;
    const ally = agent(b, { team: 0, x: 30, z: 0, loadout: FOOT, n: 5 });
    ally.hp = 1e6;
    b.rebuildGrid();
    let seen = null;
    b.camProbe = (pivot, dist) => {
      pivots.add(pivot);
      seen = { x: pivot.x, y: pivot.y, z: pivot.z, dist, cam: b.camera.position.toArray(), q: b.camera.quaternion.toArray() };
    };
    for (let i = 0; i < 200; i++) {
      Math.random = rnd;
      if (i === 30) p.killHorse(null);
      if (i === 120) p.die(null, 'cut');
      step(b, 1 / 60);
      Math.random = () => {
        draws.n++;
        return 0.5;
      };
      inCamera = true;
      b.updateCamera(1 / 60);
      inCamera = false;
      if (i === 40 || i === 125) {
        // paused: the frames go on, the simulation does not (no time: the
        // camera's place and what it looks at are where they settle, the
        // pivot and its distance still)
        const was = { ...seen };
        for (let k = 0; k < 10; k++) b.updateCamera(0);
        assert.deepEqual([seen.x, seen.y, seen.z, seen.dist], [was.x, was.y, was.z, was.dist], `paused at frame ${i}`);
      }
    }
  } finally {
    Math.random = keep;
    made.undo();
  }
  assert.equal(draws.n, 0, 'no random numbers');
  assert.equal(made.n, 0, `${made.n} three.js objects made in its frames`);
  assert.equal(pivots.size, 1, `${pivots.size} pivots`);
});
