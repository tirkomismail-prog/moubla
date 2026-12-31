// A rider whose horse is killed under him (stage 4.6, step 5,
// docs/soldiers-plan.md "Скинутий вершник"): thrown off it (falls.js
// planThrow), helpless exactly THROW.time s whatever hits him, the horse
// sliding on and falling to the other side, the 5 hit points of his fall as
// he lands, separation off while he is thrown and back slowly once he is up,
// and all of it the same whatever is posed. Each test seeds Math.random and
// builds its own stub battle (the game's Agent, and Battle.prototype's
// horses, grid and separation), so it passes alone and in the suite. The
// new behaviour is asserted through Agent.killHorse and the battle's steps:
// on 0d6f1e2 (before step 5) these fail for what happens, not for an import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import { Battle } from '../src/battle/battle.js';
import { BattleTerrain } from '../src/battle/terrain.js';
import { aiControl } from '../src/battle/ai.js';
import { stature } from '../src/battle/stature.js';
import * as falls from '../src/battle/falls.js';
import { drawnHead, horsePartsPosed, horseRule, limbsOf, pairGaps } from '../src/battle/gauge.js';
import { lowest } from '../src/battle/grips.js';
import { LEG_ANKLE, LEG_KNEE } from '../src/battle/models.js';

const LIM = 126;
const DT = 1 / 60;
// (a terrain: heightAt (x, z), size 2 LIM + 4, walkable terrain.js's own,
// its limit size / 2 - 2: no fort here)
function ground(h) {
  return { heightAt: h, size: 2 * LIM + 4, walkable: BattleTerrain.prototype.walkable };
}
// (the first battle a process builds on a preset makes the three.js objects
// its later ones share, each drawing a number for its UUID: one built and
// thrown before any seeded draw, so that a test draws the same numbers alone
// as in the suite)
const warm = { low: false, medium: false };
function warmUp(standard) {
  const keep = Math.random;
  Math.random = mulberry32(46520);
  try {
    const w = thrown(9, { standard });
    for (let n = 0; n < 100; n++) {
      step(w.battle, DT);
      w.a.animate(DT);
    }
  } finally {
    Math.random = keep;
  }
}
function seeded(seed, fn) {
  if (!warm.low) {
    warm.low = true;
    warmUp(false);
  }
  if (realistic && !warm.medium) {
    warm.medium = true;
    warmUp(true);
  }
  const keep = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = keep;
  }
}

const CHARACTERS = new URL('../dist/characters.js', import.meta.url);
const built = existsSync(CHARACTERS);
let realistic = null;
async function loadRealistic() {
  if (realistic) return realistic;
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(CHARACTERS, 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
  const ch = await import('../src/battle/character.js');
  await ch.loadCharacters();
  realistic = ch;
  return ch;
}

// A battle as tools/measure/thrown.mjs stubs it: the ground `h`, trees
// `obstacles`; the game's horses, grid and separation (Battle.prototype)
function stubBattle(standard = false, h = () => 0, obstacles = []) {
  const terrain = { ...ground(h), type: 'plains', obstacles };
  const battle = {
    terrain,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    gfx: { standard },
    settings: {},
    attackSeq: 1,
    time: 0,
    corpses: [],
    agents: [],
    looseHorses: [],
    deadHorses: [],
    risen: [],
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
    hud: { message() {} },
    fx: { spawn() {} },
    sound() {},
    onDeath(a) {
      this.corpses.push(a);
    },
    areEnemies: (a, b) => !!a && !!b && a.team !== b.team,
    groupOf: () => ({ order: 'hold' }),
  };
  for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump']) battle[m] = Battle.prototype[m];
  battle.buildObstacleGrid();
  battle.camera.position.set(0, 50, 0);
  battle.camera.updateMatrixWorld();
  return battle;
}
const LOADOUT = { weapons: ['sword_fine', 'lance'], shield: 'shield_heater', armor: 'padded', helmet: null, horse: 'courser' };
function mount(battle, x, z, yaw, team = 0, n = 1) {
  const a = new Agent(battle, { team, x, z, yaw, loadout: LOADOUT, stature: stature(n) });
  a.horse.yaw = a.yaw = yaw;
  a.pos.y = battle.terrain.heightAt(x, z);
  battle.agents.push(a);
  return a;
}
function footman(battle, x, z, team = 0) {
  const m = new Agent(battle, { team, x, z, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
  m.pos.y = battle.terrain.heightAt(x, z);
  battle.agents.push(m);
  return m;
}
// ride `frames` 60 Hz frames at `speed`, posed
function ride(battle, a, speed, frames = 12) {
  for (let i = 0; i < frames; i++) {
    a.horse.speed = speed;
    battle.time += DT;
    a.integrate(DT);
    a.horse.speed = speed;
    a.animate(DT);
  }
}
// one step of the battle as Battle.step has it (no AI unless asked)
function step(battle, dt, each = null) {
  battle.time += dt;
  battle.rebuildGrid();
  for (const a of battle.agents) if (a.alive) a.updateAction(dt);
  if (each) each();
  for (const a of battle.agents) a.integrate(dt);
  battle.rebuildGrid();
  battle.separate();
  battle.updateHorses(dt);
}
// his horse killed under him at `speed` on the ground `h`, by `killer`
// (`seed`: Math.random seeded so just before it, whatever building the
// battle and the bodies drew)
function thrown(speed, { h = () => 0, obstacles = [], yaw = 0.4, standard = false, x = 0, z = 0, id = 7, seed = null } = {}) {
  const battle = stubBattle(standard, h, obstacles);
  const a = mount(battle, x, z, yaw);
  a.id = id;
  ride(battle, a, speed);
  const k = footman(battle, x + 3 * Math.cos(yaw), z - 3 * Math.sin(yaw), 1);
  battle.rebuildGrid();
  const place = a.pos.clone();
  const h0 = a.horse;
  if (seed != null) Math.random = mulberry32(seed);
  a.killHorse(k);
  return { battle, a, k, h: h0, place };
}

test('thrown off his dying horse he is helpless exactly 1.3 s at any speed (78 steps of 1/60 s, 52 of 1/40), blows, arrows and a horse riding at him do not shorten it; he neither attacks, blocks, changes weapons nor mounts; the AI does nothing with him and the player turns only the camera', () => {
  seeded(46521, () => {
    for (const speed of [0, 2, 3.9, 4, 8, 12, 14, 17]) {
      for (const [dt, steps] of [[1 / 60, 78], [1 / 40, 52]]) {
        const { battle, a, k } = thrown(speed);
        assert.equal(a.action.s, 'thrown', `${speed} m/s: thrown`);
        let n = 0;
        while (a.busy() && n < 400) {
          step(battle, dt);
          n++;
        }
        assert.equal(n, steps, `${speed} m/s, ${dt}: helpless ${n} steps`);
        assert.ok(a.alive && a.action.s === 'idle');
        void k;
      }
    }
    // blows (heavy and light), an arrow, a horse at a gallop
    for (const kind of ['heavy', 'light', 'arrow', 'trample']) {
      const { battle, a, k } = thrown(12);
      a.hp = 1000;
      const enemy = kind === 'trample' ? mount(battle, a.pos.x - 6, a.pos.z, Math.PI / 2, 1) : null;
      let n = 0;
      const at = [0.05, 0.3, 0.6, 1.0].map((s) => Math.round(s / DT));
      while (a.busy() && n < 400) {
        step(battle, DT, () => {
          if (kind !== 'trample' && at.includes(n)) a.takeDamage(kind === 'light' ? 6 : 25, k, kind === 'arrow' ? 'pierce' : 'cut', kind === 'arrow' ? {} : { push: [2, 0] });
          if (enemy) {
            // (riding straight through him at 12 m/s)
            enemy.horse.speed = 12;
            enemy.horse.yaw = Math.atan2(a.pos.x - enemy.pos.x, a.pos.z - enemy.pos.z);
            enemy.ride.throttle = 1;
          }
        });
        if (n < 77) assert.equal(a.action.s, 'thrown', `${kind}: at step ${n}`);
        n++;
      }
      assert.equal(n, 78, `${kind}: helpless ${n} steps`);
      assert.ok(a.hp >= 1000 - 4 * 25 - 5 - 1e-9 || kind === 'trample');
      if (kind === 'trample') assert.equal(a.hp, 1000 - 5, 'not trampled while thrown');
    }
    // nothing he would do takes, and the AI leaves him be
    {
      const { battle, a } = thrown(10);
      step(battle, DT);
      assert.equal(a.beginAttack('right'), false);
      assert.equal(a.beginBlock('up'), false);
      assert.equal(a.switchWeapon(1), false);
      a.nextWeapon(1);
      assert.equal(a.action.s, 'thrown');
      // (the player's key: no word of a weapon while thrown; stunned, as
      // before step 5, the word all the same)
      const said = [];
      battle.player = a;
      battle.hud = { message: (m) => said.push(m) };
      Battle.prototype.playerNextWeapon.call(battle, 1);
      assert.equal(said.length, 0);
      const s = footman(battle, 40, 40);
      s.weapons.push('sword_fine');
      s.stun(1);
      battle.player = s;
      Battle.prototype.playerNextWeapon.call(battle, 1);
      assert.equal(said.length, 1);
      battle.agents.splice(battle.agents.indexOf(s), 1);
      battle.player = null;
      const was = { x: a.pos.x, z: a.pos.z, yaw: a.yaw, face: a.faceYaw, draws: 0 };
      a.ai.target = battle.agents.find((x) => x.team === 1);
      const keep = Math.random;
      let draws = 0;
      Math.random = () => {
        draws++;
        return 0.5;
      };
      try {
        for (let i = 0; i < 10; i++) aiControl(battle, a, DT);
      } finally {
        Math.random = keep;
      }
      assert.equal(draws, 0, 'no thought, no random number');
      assert.ok(a.move.x === 0 && a.move.z === 0 && a.faceYaw === was.face);
      // the player: his mouse turns the camera, not him or his shield; no
      // mounting
      battle.player = a;
      a.isPlayer = true;
      battle.camYaw = a.aimYaw + 2;
      battle.camPitch = 0.4;
      battle.input = { down: (c) => c === 'KeyW' || c === 'KeyD', rmb: true, decay() {} };
      battle.paused = false;
      const aim = [a.aimYaw, a.aimPitch];
      Battle.prototype.controlPlayer.call(battle, DT);
      assert.deepEqual([a.aimYaw, a.aimPitch], aim, 'his aim (and shield) as it was');
      battle.looseHorses.push({ pos: a.pos.clone(), speed: 0, yaw: 0, item: { name: 'x' } });
      Battle.prototype.toggleMount.call(battle);
      assert.ok(!a.horse && a.action.s === 'thrown' && battle.looseHorses.length === 1, 'no mounting while thrown');
      battle.looseHorses.length = 0;
      const before = { x: a.pos.x, z: a.pos.z, yaw: a.yaw };
      step(battle, DT);
      const p = a.throwPlan;
      const want = falls.throwAt(p, p.now, { x: 0, z: 0 });
      assert.ok(a.pos.x === want.x && a.pos.z === want.z && a.yaw === before.yaw, 'he goes where his throw has him, facing as he did');
      assert.ok(a.vel.x === 0 && a.vel.z === 0, 'his vel 0 (blows on him as on a man standing)');
    }
  });
});

test('the throw\'s phases: from 4 m/s 0.1 s in the saddle, 0.4 s in the air, 0.4 s rolling and sliding (at most 2.5 m), 0.4 s getting up; slower, 0.15 s in the saddle, 0.45 s sliding off onto a knee, 0.3 s on it, 0.4 s up; exactly 1.3 s in all, on flat ground and a 13° slope every way', () => {
  const g = Math.tan((13 * Math.PI) / 180);
  seeded(46522, () => {
    for (const [name, h] of [['flat', () => 0], ['up', (x, z) => g * (Math.sin(0.4) * x + Math.cos(0.4) * z)], ['down', (x, z) => -g * (Math.sin(0.4) * x + Math.cos(0.4) * z)], ['across', (x, z) => g * (Math.cos(0.4) * x - Math.sin(0.4) * z)]]) {
      for (const speed of [0, 3, 3.9, 4, 7, 11, 14]) {
        const { a } = thrown(speed, { h });
        const p = a.throwPlan;
        const fast = speed >= 4;
        assert.equal(!!p.slow, !fast, `${name} ${speed}: slow ${p.slow}`);
        const want = fast ? [0.1, 0.5, 0.9] : [0.15, 0.6, 0.9];
        assert.ok(Math.abs(p.ts - want[0]) < 1e-12 && Math.abs(p.tl - want[1]) < 1e-12 && Math.abs(p.te - want[2]) < 1e-12, `${name} ${speed}: ${p.ts} ${p.tl} ${p.te}`);
        assert.ok(Math.abs(p.ts + (p.tl - p.ts) + (p.te - p.tl) + (1.3 - p.te) - 1.3) < 1e-12);
        if (fast) {
          const slide = Math.hypot(p.ex - p.lx, p.ez - p.lz);
          assert.ok(slide <= 2.5 + 1e-9, `${name} ${speed}: slide ${slide}`);
          // (he comes down to the ground at the landing: the air's height
          // touches it then)
          const y = falls.throwY(p, p.tl, a.battle.terrain, p.lx, p.lz);
          assert.ok(Math.abs(y - a.battle.terrain.heightAt(p.lx, p.lz) - falls.FALL.touch) < 1e-9);
        }
      }
    }
  });
});

test('his path: no longer than 9 m (above 14 m/s his forward speed capped), at least 1 m to the side of the horse\'s way from his landing on, to the side away from the one the horse falls to; the horse slides 0.4 m a m/s (6 m at most) and lies where its slide ends from its death on', () => {
  seeded(46523, () => {
    for (const speed of [4, 8, 11, 12, 13, 14, 15, 17]) {
      for (const id of [3, 8, 21]) {
        const { battle, a, h, place } = thrown(speed, { id });
        const p = a.throwPlan;
        const fx = Math.sin(h.yaw);
        const fz = Math.cos(h.yaw);
        // the horse
        const slide = (h.pos.x - place.x) * fx + (h.pos.z - place.z) * fz;
        assert.ok(Math.abs(slide - Math.min(0.4 * speed, 6)) < 1e-9, `${speed}: horse slid ${slide}`);
        assert.ok(battle.deadHorses[0] === h && h.speed === 0);
        // his path, step by step
        let len = 0;
        let prev = a.pos.clone();
        let minAside = Infinity;
        let side = 0;
        for (let n = 0; n < 78; n++) {
          step(battle, DT);
          len += Math.hypot(a.pos.x - prev.x, a.pos.z - prev.z);
          prev = a.pos.clone();
          const across = (a.pos.x - place.x) * fz - (a.pos.z - place.z) * fx;
          if ((n + 1) * DT >= p.tl - 1e-9) {
            minAside = Math.min(minAside, Math.abs(across));
            side = Math.sign(across);
          }
        }
        assert.ok(len <= 9 + 1e-6, `${speed}: path ${len}`);
        assert.ok(minAside >= 1 - 1e-9, `${speed}: ${minAside} m aside`);
        // the horse's body lies to the other side (falls.js DEAD_ACROSS: its
        // middle 0.65 m to -fallDir), he to fallDir
        assert.equal(side, h.fallDir, `${speed}: on the side the horse falls away from`);
        assert.equal(p.n, h.fallDir);
      }
    }
  });
});

test('where he lands: 0.3 m and more off his dead horse as it slides and lies (his pelvis 0.55 m); off a man standing where a full throw would land (0.5 m past his radius) while a way is; with the living all round, a landing all the same; off trees, rocks, the map\'s edge and other dead horses; up 0.41 m past a trunk\'s radius', () => {
  seeded(46524, () => {
    // his pelvis off the horse's body, sliding and lying, from his landing
    for (const speed of [0, 4, 9, 14]) {
      const { battle, a, h } = thrown(speed);
      const p = a.throwPlan;
      for (let t = p.tl; t <= 1.3 + 1e-9; t += 0.025) {
        const at = falls.throwAt(p, t, { x: 0, z: 0 });
        const w = falls.slideAt(h.slideD, h.slideT, t);
        const ghost = { pos: { x: h.x0 + Math.sin(h.yaw) * w, z: h.z0 + Math.cos(h.yaw) * w }, yaw: h.yaw, fallDir: h.fallDir };
        assert.ok(!falls.inDeadHorse(ghost, at.x, at.z, 0.55), `${speed} m/s at ${t}: within 0.55 m of his horse`);
      }
      void battle;
    }
    // a man where the full throw would land
    {
      const free = thrown(12, { id: 5 });
      const p0 = free.a.throwPlan;
      const battle = stubBattle();
      const a = mount(battle, 0, 0, 0.4);
      a.id = 5;
      ride(battle, a, 12);
      const m = footman(battle, p0.lx - (free.place.x - a.pos.x), p0.lz - (free.place.z - a.pos.z));
      battle.rebuildGrid();
      a.killHorse(null);
      const p = a.throwPlan;
      assert.equal(p.living, 1);
      for (const [x, z] of [[p.lx, p.lz], [p.ex, p.ez], [p.ex + p.gx * p.rise, p.ez + p.gz * p.rise]]) assert.ok(Math.hypot(x - m.pos.x, z - m.pos.z) >= m.radius + 0.5 - 1e-9, 'off the man');
    }
    // the living all round: a landing all the same (living 0)
    {
      const battle = stubBattle();
      const a = mount(battle, 0, 0, 0.4);
      ride(battle, a, 9);
      for (let i = 0; i < 40; i++) footman(battle, a.pos.x + (i % 8) * 1.1 - 3.8, a.pos.z + Math.floor(i / 8) * 1.1 - 1);
      battle.rebuildGrid();
      a.killHorse(null);
      assert.equal(a.throwPlan.living, 0);
      assert.ok(a.throwPlan.kind > 0);
    }
    // trees, a rock, the map's edge, another dead horse
    const trees = [];
    for (let i = 0; i < 9; i++) trees.push({ x: Math.sin(i * 0.7) * (2 + (i % 3)), z: 4 + Math.cos(i * 0.7) * (2 + (i % 3)), r: 0.35 });
    trees.push({ x: -2.5, z: 7, r: 1.1 });
    for (const [name, opts] of [['trees', { obstacles: trees }], ['edge', { x: LIM - 1.5, yaw: Math.PI / 2 - 0.3 }], ['edge2', { x: LIM - 1, yaw: 0 }]]) {
      for (const speed of [3, 8, 13]) {
        const { a } = thrown(speed, opts);
        const p = a.throwPlan;
        for (let t = p.ts; t <= 1.3 + 1e-9; t += 0.02) {
          const at = falls.throwAt(p, t, { x: 0, z: 0 });
          assert.ok(Math.abs(at.x) <= LIM && Math.abs(at.z) <= LIM, `${name} ${speed}: over the edge`);
          for (const o of opts.obstacles || []) assert.ok(Math.hypot(at.x - o.x, at.z - o.z) > o.r + 0.3 - 1e-9 || p.kind === falls.KIND.thrownLast, `${name} ${speed}: in a tree at ${t}`);
        }
        for (const o of opts.obstacles || []) if (p.kind !== falls.KIND.thrownLast) assert.ok(Math.hypot(p.ex + p.gx * p.rise - o.x, p.ez + p.gz * p.rise - o.z) >= o.r + 0.41 - 1e-9, `${name} ${speed}: up by a trunk`);
      }
    }
    // another dead horse where he would land: off it
    {
      const free = thrown(10, { id: 9 });
      const p0 = free.a.throwPlan;
      const battle = stubBattle();
      const o = mount(battle, p0.ex, p0.ez, 2);
      o.hp = 1e6;
      o.killHorse(null);
      o.throwPlan.on = false;
      battle.agents.splice(battle.agents.indexOf(o), 1);
      const a = mount(battle, 0, 0, 0.4);
      a.id = 9;
      ride(battle, a, 10);
      battle.rebuildGrid();
      a.killHorse(null);
      const p = a.throwPlan;
      const other = battle.deadHorses[0];
      for (let t = p.tl; t <= 1.3 + 1e-9; t += 0.02) {
        const at = falls.throwAt(p, t, { x: 0, z: 0 });
        assert.ok(!falls.inDeadHorse(other, at.x, at.z, 0.3), `on the other dead horse at ${t}`);
      }
    }
  });
});

test('the horse killed under him: its slide shortened by a tree ahead, the map\'s edge and a bank, lying off them on ground he could walk on; the side it falls to the one drawn, flipped only when his side has no room, always away from him; the procedural horse slides as planned, no root jump as it dies, its barrel never sinking into the ground', () => {
  seeded(46525, () => {
    // a tree 4 m ahead of where it dies (its body lies short of it)
    {
      const d = 12 * 12 * DT + 4;
      const tree = { x: d * Math.sin(0.4), z: d * Math.cos(0.4), r: 0.4 };
      const { h, place } = thrown(12, { obstacles: [tree] });
      const slid = Math.hypot(h.pos.x - place.x, h.pos.z - place.z);
      assert.ok(slid < 4.8 - 0.5 && slid > 1, `slid ${slid}`);
      const box = { pos: h.pos, yaw: h.yaw, fallDir: h.fallDir };
      assert.ok(!falls.inDeadHorse(box, tree.x, tree.z, tree.r + 0.1 - 1e-6), 'its body off the tree');
    }
    // the map's edge 2 m ahead; a bank (a step up of a metre) 3 m ahead
    {
      const { h, place } = thrown(12, { x: LIM - 3.5 - 12 * 12 * DT, yaw: Math.PI / 2 });
      assert.ok(h.pos.x - place.x > 1 && h.pos.x <= LIM - DEAD_ALONG_FRONT + 1e-9, `over the edge: ${h.pos.x}`);
      const bank = (x, z) => (z > 3 + 12 * 12 * DT ? 1 : 0);
      const b = thrown(12, { h: bank, yaw: 0 });
      assert.ok(b.h.pos.z > b.place.z + 1 && b.h.pos.z < 3 + 12 * 12 * DT, `on the bank: ${b.h.pos.z}`);
    }
    // the side: drawn, away from him; flipped when only the other has room
    for (const id of [1, 2, 3, 4, 5, 6]) {
      const { a, h, place } = thrown(10, { id });
      const p = a.throwPlan;
      const lx = Math.cos(h.yaw);
      const lz = -Math.sin(h.yaw);
      assert.ok(Math.sign((p.ex - place.x) * lx + (p.ez - place.z) * lz) === h.fallDir);
    }
    {
      // a wall of trees along his left: thrown to his right, the horse on
      // its left side
      const trees = [];
      for (let z = -2; z < 12; z += 0.8) trees.push({ x: 1.6, z, r: 0.3 });
      let flipped = 0;
      for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const { a, h, place } = thrown(9, { id, yaw: 0, obstacles: trees });
        const p = a.throwPlan;
        assert.equal(h.fallDir, -1, `${id}: horse to his left side... rider right`);
        assert.ok(p.ex - place.x < 0, `${id}: he goes right`);
        flipped += p.flip;
      }
      assert.ok(flipped > 0 && flipped < 8, `${flipped} flipped`);
    }
    // the procedural horse: on its slide every step, no jump, not sunk
    {
      const { battle, h, place } = thrown(12);
      const r = h.rig.root;
      const ys = [];
      let prev = place.clone();
      for (let n = 0; n < 90; n++) {
        step(battle, DT);
        const w = falls.slideAt(h.slideD, h.slideT, h.deadT);
        const want = { x: h.x0 + Math.sin(h.yaw) * w, z: h.z0 + Math.cos(h.yaw) * w };
        assert.ok(Math.abs(r.position.x - want.x) < 1e-9 && Math.abs(r.position.z - want.z) < 1e-9, `on its slide at step ${n}`);
        if (n === 0) assert.ok(Math.hypot(r.position.x - prev.x, r.position.z - prev.z) <= 12 * DT + 0.03, 'root jumped as it died');
        prev = r.position.clone();
        h.rig.root.updateMatrixWorld(true);
        ys.push(new THREE.Vector3().setFromMatrixPosition(h.rig.body.matrixWorld).y);
      }
      assert.ok(Math.min(...ys.slice(-10)) >= 0.27, `barrel at ${Math.min(...ys)}`);
      assert.ok(h.pos.distanceTo(new THREE.Vector3(h.x0 + Math.sin(h.yaw) * h.slideD, 0, h.z0 + Math.cos(h.yaw) * h.slideD)) < 1e-9);
    }
  });
});
// (the front of a dead horse's body as it lies: falls.js DEAD_ALONG, 1.3 m
// ahead of its place)
const DEAD_ALONG_FRONT = 1.3;

test('his pos goes along his throw (the plan\'s path, falls.js throwAt) and, from his leaving the saddle, within 5 cm of his pelvis over the ground; his root no jump as he is thrown (against the saddle\'s last frames: <= 3 cm, <= 3°); on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const standard of [false, true]) {
    seeded(46526, () => {
      for (const speed of [0, 5, 12, 14]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, 0, 0.4);
        a.id = 7;
        const roots = [];
        for (let i = 0; i < 12; i++) {
          a.horse.speed = speed;
          battle.time += DT;
          a.integrate(DT);
          a.horse.speed = speed;
          if (a.body) a.body.frameNo = 0;
          a.animate(DT);
          roots.push([a.rig.root.position.clone(), a.rig.root.quaternion.clone()]);
        }
        battle.rebuildGrid();
        a.killHorse(null);
        const p = a.throwPlan;
        const name = `${standard ? 'medium' : 'lowest'} ${speed} m/s`;
        const pelvisOf = () => (a.body ? new THREE.Vector3().setFromMatrixPosition(a.body.bones.pelvis.matrixWorld).applyMatrix4(a.body.object.matrixWorld) : new THREE.Vector3().setFromMatrixPosition(a.rig.hips.matrixWorld));
        let rise = 0;
        for (let n = 0; n < 78; n++) {
          step(battle, DT);
          if (a.body) a.body.frameNo = 0;
          a.animate(DT);
          a.rig.root.updateMatrixWorld(true);
          const want = falls.throwAt(p, p.now, { x: 0, z: 0 });
          assert.ok(a.pos.x === want.x && a.pos.z === want.z, `${name}: pos on the path`);
          if (n === 0) {
            const [r2, r1] = roots.slice(-2);
            const guess = r1[0].clone().multiplyScalar(2).sub(r2[0]);
            const jump = a.rig.root.position.distanceTo(guess);
            const turn = Math.abs(a.rig.root.quaternion.angleTo(r1[1]) - r1[1].angleTo(r2[1]));
            assert.ok(jump <= 0.03, `${name}: root jumped ${jump}`);
            assert.ok((turn * 180) / Math.PI <= 3, `${name}: root turned ${(turn * 180) / Math.PI}°`);
          }
          const pelvis = pelvisOf();
          const off = Math.hypot(pelvis.x - a.pos.x, pelvis.z - a.pos.z);
          if (p.now >= p.ts - 1e-9 && p.now < p.te - 1e-9) assert.ok(off <= 0.05, `${name}: pos ${off} m off his pelvis at ${p.now}`);
          else if (p.now >= p.te - 1e-9) rise = Math.max(rise, off);
        }
        // (getting up: no farther than 5 cm more than the body's own when
        // standing, its pelvis off his feet as the clips have it: the most
        // over the next 0.67 s, the clip swaying)
        let stand = 0;
        for (let n = 0; n < 40; n++) {
          step(battle, DT);
          if (a.body) a.body.frameNo = 0;
          a.animate(DT);
          a.rig.root.updateMatrixWorld(true);
          const up = pelvisOf();
          stand = Math.max(stand, Math.hypot(up.x - a.pos.x, up.z - a.pos.z));
        }
        assert.ok(rise <= stand + 0.05, `${name}: getting up, pos ${rise} m off his pelvis (standing ${stand})`);
      }
    });
  }
});

test('separation: a man on his path neither pushes him nor is pushed while he is thrown; once he is up it moves him no more than 3 cm a step for at least 0.3 s and while he overlaps anyone, a man standing on the very place he gets up or walking onto it (60 Hz and 40 Hz steps); then as for anyone', () => {
  seeded(46527, () => {
    for (const dt of [1 / 60, 1 / 40]) {
      for (const how of ['on', 'onto', 'path']) {
        const { battle, a } = thrown(10);
        const p = a.throwPlan;
        const rx = p.ex + p.gx * p.rise;
        const rz = p.ez + p.gz * p.rise;
        const at = how === 'path' ? falls.throwAt(p, 0.7, { x: 0, z: 0 }) : { x: rx + 0.05, z: rz };
        const m = footman(battle, at.x + (how === 'onto' ? 3 : 0), at.z);
        let moved = 0;
        let up = -1;
        for (let n = 0; n < Math.ceil(2.5 / dt); n++) {
          const was = { ax: a.pos.x, az: a.pos.z, mx: m.pos.x, mz: m.pos.z };
          if (how === 'onto' && m.pos.x > rx) m.pos.x -= 1.5 * dt;
          const sep = battle.separate;
          let before = null;
          battle.separate = function () {
            before = { ax: a.pos.x, az: a.pos.z, mx: m.pos.x, mz: m.pos.z };
            sep.call(this);
          };
          step(battle, dt);
          battle.separate = sep;
          const da = Math.hypot(a.pos.x - before.ax, a.pos.z - before.az);
          const dm = Math.hypot(m.pos.x - before.mx, m.pos.z - before.mz);
          if (a.action.s === 'thrown') assert.ok(da === 0 && dm === 0, `${how}: pushed while thrown`);
          else {
            if (up < 0) up = n;
            moved = Math.max(moved, da);
            assert.ok(da <= 0.03 + 1e-9 && dm <= 0.03 + 1e-9, `${how} ${dt}: moved ${da}, ${dm} in a step`);
          }
          void was;
        }
        assert.ok(up > 0);
        assert.ok(!a.sepOn, `${how}: separation back by the end`);
        assert.ok(Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z) >= a.radius + m.radius - 1e-6, `${how}: apart`);
        if (how !== 'path') assert.ok(moved > 0.01, `${how}: moved apart slowly`);
      }
    }
  });
});

test('the 5 hit points of his fall as he lands, not before; with 3 left he dies then, his pos on along his throw without a jump and lying where its slide ends, off his horse and the trees; a blow killing him at any phase: his pos and root without a jump (a step no longer than those about it by 3 cm), lying off his horse, his things within 1 m of him', () => {
  seeded(46528, () => {
    for (const speed of [3, 12]) {
      const { battle, a } = thrown(speed);
      const hp = a.hp;
      const p = a.throwPlan;
      while (a.action.s === 'thrown') {
        step(battle, DT);
        if (p.now < p.tl - 1e-9) assert.equal(a.hp, hp, 'no hit points taken before the landing');
      }
      assert.equal(a.hp, hp - 5);
    }
    for (const [speed, at] of [[12, null], [3, null], [12, 0.05], [12, 0.3], [12, 0.6], [12, 1.0], [12, 1.25], [7, 0.45]]) {
      const { battle, a, k, h } = thrown(speed, { obstacles: [{ x: 4, z: 9, r: 0.4 }] });
      if (at == null) a.hp = 3;
      const name = `${speed} m/s ${at == null ? 'the 5 hit points' : `a blow at ${at}`}`;
      const p = a.throwPlan;
      const tl = p.tl;
      const roots = [];
      let died = -1;
      for (let n = 0; n < 150; n++) {
        step(battle, DT, () => {
          if (at != null && a.alive && Math.abs(p.now + DT - at) < DT / 2) a.takeDamage(1000, k, 'cut', { push: [1, 0] });
        });
        a.animate(DT);
        a.rig.root.updateMatrixWorld(true);
        roots.push([a.rig.root.position.clone(), a.pos.clone()]);
        if (!a.alive && died < 0) died = n;
      }
      assert.ok(died > 0, `${name}: dead`);
      if (at == null) assert.ok(Math.abs((died + 1) * DT - tl) <= DT + 1e-9, `${name}: dead at ${(died + 1) * DT}`);
      // no jump: the step as he dies no longer than those about it, by 3 cm
      for (const j of [0, 1]) {
        const d = (i) => roots[i][j].distanceTo(roots[i - 1][j]);
        const near = Math.max(d(died - 1), d(died + 1));
        assert.ok(d(died) <= near + 0.03, `${name}: ${j ? 'pos' : 'root'} jumped ${d(died)} against ${near}`);
      }
      // lying off his horse and the tree, his things by him
      const lie = a.lieAt;
      for (let i = 0; i < lie.length; i += 2) {
        assert.ok(!falls.inDeadHorse(h, lie[i], lie[i + 1], 0), `${name}: lies on his horse`);
        assert.ok(Math.hypot(lie[i] - 4, lie[i + 1] - 9) > 0.4, `${name}: in the tree`);
      }
      assert.ok(a.settled && a.drops);
      for (const d of a.drops.list) {
        const c = d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position);
        const near = Math.min(...limbsOf(a).map((l) => Math.min(l.a.clone().setY(0).distanceTo(c.clone().setY(0)), l.b.clone().setY(0).distanceTo(c.clone().setY(0)))));
        assert.ok(near <= 1.2, `${name}: a thing ${near} m off him`);
      }
    }
  });
});

test('he keeps his weapons: up again, the same weapons and the one in his hand, and a lance on foot can be used', () => {
  seeded(46529, () => {
    const { battle, a } = thrown(12);
    const weapons = [...a.weapons];
    const wi = a.wi;
    while (a.action.s === 'thrown') step(battle, DT);
    assert.deepEqual(a.weapons, weapons);
    assert.equal(a.wi, wi);
    assert.ok(a.switchWeapon(a.weapons.indexOf('lance')));
    while (a.action.s === 'switch') step(battle, DT);
    assert.ok(a.canUseWeapon() && a.beginAttack('thrust'), 'a lance on foot');
    assert.equal(a.radius, 0.36);
  });
});

// A seeded mounted battle (8 riders and 5 men on foot on a stub battle with
// the game's separation, horses killed under riders at fixed steps, a blow
// on each thrown one): every simulated field set by hand once the soldiers
// are made (they are made differently on each preset), then the battle's
// own stream; posed every `pace` steps (0: never), `perFrame` steps a frame.
// Returns each step's hash of the living, the throws, the dead horses and
// the corpses, and how many numbers each killHorse drew.
function mounted(standard, pace, perFrame = 1) {
  return seeded(46530, () => {
    const battle = stubBattle(standard, (x, z) => 0.06 * x + 0.03 * Math.sin(z), [{ x: 9, z: 12, r: 0.4 }]);
    const riders = [];
    for (let i = 0; i < 8; i++) {
      const a = mount(battle, (i % 4) * 2.5, Math.floor(i / 4) * 3.5, 0.15 * i, i % 2, i + 1);
      riders.push(a);
    }
    const foot = [];
    for (let i = 0; i < 5; i++) foot.push(footman(battle, 2 + i * 1.3, 7 + (i % 2), i % 2));
    const all = [...riders, ...foot];
    // (every simulated field by hand: the same on either preset)
    all.forEach((a, i) => {
      a.id = 700 + i;
      a.hp = a.maxHp = 80;
      a.blockSkill = 0.5;
      a.ai = { nextThink: 0, attackCd: 0, strafe: 1, strafeT: 0 };
      a.faceYaw = a.yaw;
      a.aimYaw = a.yaw;
      if (a.horse) a.horse.hp = 100;
    });
    // (posed once in every run: what a first pose makes made before the
    // battle's stream)
    for (const x of all) {
      if (x.body) x.body.frameNo = 0;
      x.animate(DT);
    }
    Math.random = mulberry32(46531);
    const hashes = [];
    const draws = [];
    let since = 0;
    const dt = DT;
    for (let s = 0; s < 240; s++) {
      for (const a of riders) {
        if (!a.alive || !a.horse) continue;
        a.horse.speed = 3 + ((a.id * 3) % 12);
        a.ride.throttle = 1;
      }
      battle.time += dt;
      battle.rebuildGrid();
      for (const a of battle.agents) if (a.alive) a.updateAction(dt);
      if (s % 20 === 7 && s < 160) {
        const a = riders[(s - 7) / 20];
        if (a.alive && a.horse) {
          const keep = Math.random;
          let n = 0;
          Math.random = () => {
            n++;
            return keep();
          };
          try {
            a.killHorse(foot[0]);
          } finally {
            Math.random = keep;
          }
          draws.push(n);
        }
      }
      // (a blow on each thrown one, 0.3 s in)
      for (const a of riders) if (a.alive && a.action.s === 'thrown' && Math.abs(a.throwPlan.now - 0.3) < dt / 2) a.takeDamage(30, foot[1], 'cut', { push: [1, 0] });
      for (const a of battle.agents) a.integrate(dt);
      battle.rebuildGrid();
      battle.separate();
      battle.updateHorses(dt);
      since++;
      if (pace && since >= pace * perFrame) {
        for (const x of battle.agents) {
          if (x.body) x.body.frameNo = 0;
          if (x.alive || !x.settled) x.animate(since * dt);
        }
        since = 0;
      }
      const parts = [];
      for (const x of battle.agents) {
        if (!x.alive) {
          parts.push(`d${x.id}:${x.pos.x}:${x.pos.z}`);
          continue;
        }
        const h = x.horse;
        parts.push([x.id, x.pos.x, x.pos.y, x.pos.z, x.vel.x, x.vel.z, x.yaw, x.faceYaw, x.aimYaw, x.action.s, x.action.t, x.hp, x.radius, x.sepOn, h ? [h.speed, h.yaw, h.pos.x, h.pos.z].join(':') : 0].join(','));
        if (x.action.s === 'thrown') parts.push(Object.values(x.throwPlan).join(','));
      }
      for (const h of battle.deadHorses) parts.push(['D', h.pos.x, h.pos.z, h.yaw, h.fallDir, h.slideD, h.slideT, h.deadT].join(','));
      hashes.push(parts.join(';'));
    }
    const corpses = battle.corpses.map((c) => [c.id, c.pos.x, c.pos.z, c.fallTime, Array.from(c.lieAt).join(',')].join(';'));
    return { hashes, draws, corpses, thrown: draws.length };
  });
}

test('the same seeded mounted battle, its horses killed under riders, whatever is posed (every step, every 4th, never), on the medium and the lowest presets and at two steps a frame: every step\'s living, every throw\'s plan, the dead horses\' places and slides and the corpses to the bit; killHorse draws exactly one number (the side the horse falls to)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const ref = mounted(true, 1);
  assert.ok(ref.thrown >= 6, `${ref.thrown} thrown`);
  assert.ok(ref.draws.every((n) => n === 1), `draws ${ref.draws}`);
  for (const [standard, pace, perFrame] of [[true, 4, 1], [true, 0, 1], [true, 1, 2], [false, 1, 1], [false, 4, 1], [false, 0, 1]]) {
    const run = mounted(standard, pace, perFrame);
    const name = `${standard ? 'medium' : 'lowest'}, posed every ${pace} x ${perFrame}`;
    assert.equal(run.hashes.length, ref.hashes.length);
    for (let s = 0; s < ref.hashes.length; s++) assert.equal(run.hashes[s], ref.hashes[s], `${name}: step ${s}`);
    assert.deepEqual(run.corpses, ref.corpses, `${name}: the dead`);
    assert.deepEqual(run.draws, ref.draws);
  }
});

test('the drawn horse and body as they are thrown: his body out of the sliding horse from his leaving the saddle (gauge.js limbsOf against horsePartsPosed: apart then never closer than -1 cm, the procedural ones), the dead horse on the side away from him as drawn', () => {
  seeded(46532, () => {
    for (const speed of [5, 9, 13]) {
      for (const id of [2, 3]) {
        const { battle, a, h, place } = thrown(speed, { id });
        const p = a.throwPlan;
        let launch = null;
        for (let n = 0; n < 60; n++) {
          step(battle, DT);
          a.animate(DT);
          a.rig.root.updateMatrixWorld(true);
          const gaps = pairGaps(limbsOf(a), horsePartsPosed(h));
          if (!launch && p.now >= p.ts - 1e-9) launch = gaps;
          else if (launch) for (let i = 0; i < gaps.length; i++) for (let j = 0; j < gaps[i].length; j++) if (launch[i][j] >= 0) assert.ok(gaps[i][j] >= -0.01, `${speed}: into the horse at ${p.now}`);
        }
        const parts = horsePartsPosed(h);
        const barrel = parts[0].a.clone().add(parts[0].b).multiplyScalar(0.5);
        const lx = Math.cos(h.yaw);
        const lz = -Math.sin(h.yaw);
        assert.ok(Math.sign((barrel.x - place.x) * lx + (barrel.z - place.z) * lz) === -Math.sign((a.pos.x - place.x) * lx + (a.pos.z - place.z) * lz), `${speed}: the horse on his side`);
      }
    }
  });
});

// The realistic body thrown (the medium preset's pose: character.js
// SkinnedHuman.thrownRoot, thrown), followed frame by frame (60 Hz, a step
// and a pose each; the dying horse posed every frame) from his horse's
// death: his bones, the drawn horse's parts, and how high each is over the
// ground (gauge.js; foot_l .. ankles, calf_l .. knees, ball_l .. toes).
// (`seed`: thrown's; `pace`: his body posed (and looked at) every `pace`th
// step only, on by the time since, as a frame of that many steps poses him:
// Battle.frame, at 30 fps two; `gaps`: after each of these steps in turn, as
// uneven frames pose him; `gap0`: posed every `gap0` s while he lives and in
// the step he dies in (his poses that far apart before his throw too), and
// so as asked only from that pose on, `gaps` from the first: posed every
// frame near the camera as he dies, and farther apart since; `dt`: the step,
// s, for 1.6 s)
function poseThrow(speed, { h = () => 0, id = 7, yaw = 0.4, hp = null, blowAt = null, seed = null, pace = 1, gaps = null, gap0 = null, dt = DT } = {}) {
  const { battle, a, k, h: horse, place } = thrown(speed, { h, standard: true, id, yaw, seed });
  if (hp != null) a.hp = hp;
  const p = a.throwPlan;
  // (the horse's bones as last shown alive)
  const hq0 = horse.rig.skinned ? Object.values(horse.rig.bones).map((o) => o.quaternion.clone()) : null;
  const at = (name) => new THREE.Vector3().setFromMatrixPosition(a.body.bones[name].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
  // (posed every `pace` steps, or after each of `gaps` in turn (uneven
  // frames); his poses as far apart before his throw as in it, as a battle
  // posing him so all along has them (SkinnedHuman.poseGap, DEAD_NEAR), and
  // so after the first, posed on from the last of those ridden (ride: posed
  // every fourth frame, no camera near, SkinnedHuman.due), or `gap0` apart)
  const steps = gaps || [pace];
  const first = gap0 ?? (dt * steps.reduce((s, x) => s + x, 0)) / steps.length;
  a.body.poseGap = first;
  const frames = [];
  let since = 0;
  let g = 0;
  let early = gap0 != null ? Math.max(1, Math.round(gap0 / dt)) : 0;
  for (let n = 0; n < Math.round(1.6 / dt); n++) {
    if (horse.rig.skinned) horse.rig.frameNo = 0;
    step(battle, dt, () => {
      if (blowAt != null && a.alive && Math.abs(p.now + dt - blowAt) < dt / 2) a.takeDamage(1000, k, 'cut', {});
    });
    since++;
    if (early) {
      if (a.alive && since < early) continue;
      if (!a.alive) {
        early = 0;
        g = -1;
      }
    } else if (since < steps[g % steps.length]) continue;
    a.body.frameNo = 0;
    a.animate(since * dt);
    since = 0;
    if (++g === 1) a.body.poseGap = first;
    a.rig.root.updateMatrixWorld(true);
    // (`n`: its step)
    const fr = { n, t: p.now, alive: a.alive, root: a.rig.root.position.clone(), rq: a.rig.root.quaternion.clone(), limbs: limbsOf(a), parts: horsePartsPosed(horse) };
    // (whether this is the last pose the game makes of him (Agent.settled:
    // Battle.animateAgents), his trunk's turn up then (trunkUp), his legs'
    // turns)
    fr.settled = a.settled;
    fr.up = a.body.fallen ? a.body.fallen.up : undefined;
    fr.legQ = LEG_TURNERS.map((n) => a.body.bones[n].quaternion.clone());
    for (const name of ['pelvis', 'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'calf_l', 'calf_r', 'ball_l', 'ball_r', 'lowerarm_l', 'lowerarm_r', 'neck_01', 'upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r', 'middle_01_l', 'middle_01_r']) fr[name] = at(name);
    // (the way his face looks: his head's rest forward turned as it is)
    const hq = new THREE.Quaternion();
    new THREE.Matrix4().multiplyMatrices(a.body.object.matrixWorld, a.body.bones.head.matrixWorld).decompose(new THREE.Vector3(), hq, new THREE.Vector3());
    fr.face = new THREE.Vector3(0, 0, 1).applyQuaternion(a.body.t.headRestQ.clone().invert()).applyQuaternion(hq);
    // (his bones' turns, what he holds (its turn in the world, its box's
    // lowest corner over the ground), the dead horse's root, head and bones)
    fr.q = TURNERS.map((n) => a.body.bones[n].quaternion.clone());
    fr.items = heldItems(a, h);
    fr.hroot = horse.rig.root.position.clone();
    if (horse.rig.skinned) {
      fr.hhead = new THREE.Vector3().setFromMatrixPosition(horse.rig.bones.head.matrixWorld).y;
      fr.hq = Object.values(horse.rig.bones).map((o) => o.quaternion.clone());
    }
    frames.push(fr);
  }
  return { battle, a, p, frames, h, place, horse, hq0 };
}
// (the realistic body's bones looked at turning, and the realistic horse's)
const TURNERS = ['pelvis', 'spine_02', 'head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r'];
const LEG_TURNERS = ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const ARMS = [3, 4, 5, 6, 7, 8];
// (what he holds: its turn in the world and its box's lowest corner over
// the ground `h`, m, each: his weapon, his shield)
function heldItems(a, h) {
  const out = [];
  for (const m of [a.weaponMesh, a.activeShield && a.activeShield() ? a.shieldMesh : null]) {
    if (!m || !m.parent) {
      out.push(null);
      continue;
    }
    const geo = m.userData.prop.geo;
    if (!geo.boundingBox) geo.computeBoundingBox();
    m.updateWorldMatrix(true, false);
    const M = m.matrixWorld.clone();
    if (m.userData.space) {
      m.userData.space.updateWorldMatrix(true, false);
      M.premultiply(m.userData.space.matrixWorld);
    }
    out.push({ q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M)), low: lowest(h, geo.boundingBox, M) });
  }
  return out;
}

test('the realistic body thrown off its dying horse: out of the sliding horse as drawn from his leaving the saddle (apart then, never closer than -1 cm; in it then, no deeper and out 0.15 s after); getting up from his hands and knees (or his knee), his planted knees and feet sliding no more than 2 cm a frame, his pelvis never under the ground, the soles he stands on -5..+10 cm over a 13° slope; his head, hands and ankles never deeper than 3 cm', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  seeded(46536, () => {
    for (const [speed, ground] of [[12, 'flat'], [6, 'flat'], [3, 'flat'], [12, 'up'], [12, 'across'], [3, 'down']]) {
      for (const id of [2, 3]) {
        const h = ground === 'flat' ? () => 0 : ground === 'up' ? (x, z) => g * (x * Math.sin(0.4) + z * Math.cos(0.4)) : ground === 'down' ? (x, z) => -g * (x * Math.sin(0.4) + z * Math.cos(0.4)) : (x, z) => g * (x * Math.cos(0.4) - z * Math.sin(0.4));
        const { p, frames } = poseThrow(speed, { h, id });
        const name = `${speed} m/s ${ground} ${id}`;
        assert.ok(p.on === false && frames[frames.length - 1].alive, `${name}: up`);
        let launch = null;
        const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
        for (let j = 0; j < frames.length; j++) {
          const fr = frames[j];
          const pf = frames[j - 1];
          const gaps = pairGaps(fr.limbs, fr.parts);
          if (!launch && fr.t >= p.ts - 1e-9) launch = gaps;
          else if (launch && fr.t <= falls.THROW.time + 1e-9) horseRule(launch, gaps, fr.t - p.ts, rule);
          const over = (v) => v.y - h(v.x, v.z);
          for (const n of ['head', 'hand_l', 'hand_r', 'foot_l', 'foot_r']) assert.ok(over(fr[n]) >= -0.03, `${name}: ${n} ${over(fr[n])} m under the ground at ${fr.t}`);
          assert.ok(over(fr.pelvis) >= 0.1, `${name}: pelvis ${over(fr.pelvis)} m over the ground at ${fr.t}`);
          if (!pf || fr.t < p.te - 1e-9 || fr.t > falls.THROW.time + 1e-9) continue;
          // getting up: planted knees and feet still, the soles he stands on on the ground
          for (const n of ['calf_l', 'calf_r', 'foot_l', 'foot_r']) {
            const v = fr[n].distanceTo(pf[n]) / DT;
            if (over(fr[n]) < 0.13 && v < 0.3) assert.ok(Math.hypot(fr[n].x - pf[n].x, fr[n].z - pf[n].z) <= 0.02, `${name}: ${n} slid at ${fr.t}`);
          }
          for (const [n, ball] of [['foot_l', 'ball_l'], ['foot_r', 'ball_r']]) {
            if (fr[n].y - fr[ball].y < 0.04 || fr[n].distanceTo(pf[n]) / DT >= 0.3) continue;
            const sole = over(fr[n]) - 0.07;
            if (sole < 0.1) assert.ok(sole >= -0.05 && sole <= 0.1, `${name}: sole ${sole} m over the ground at ${fr.t}`);
          }
        }
        assert.ok(rule.into <= 0 && rule.deeper <= 0 && rule.late <= 0, `${name}: into the horse ${JSON.stringify(rule)}`);
      }
    }
  });
});

test('the realistic body dead in its throw (a blow at 0.05, 0.3, 0.6 or 1.0 s, the 5 hit points as he lands): his root on from the throw without a jump (no farther than 3 cm from the fall\'s first frames carried back), his head, hands and ankles out of the ground', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46537, () => {
    for (const [blowAt, hp] of [[0.05, null], [0.3, null], [0.6, null], [1.0, null], [null, 3]]) {
      const { a, frames, h } = poseThrow(12, { blowAt, hp, id: 4 });
      const name = blowAt != null ? `blow at ${blowAt}` : '5 hit points';
      assert.ok(!a.alive, `${name}: dead`);
      const d = frames.findIndex((fr) => !fr.alive);
      const [f1, f2, f3] = [frames[d - 1], frames[d], frames[d + 1]];
      const start = f2.root.clone().sub(f3.root).add(f2.root);
      assert.ok(start.distanceTo(f1.root) <= 0.03, `${name}: root jumped ${start.distanceTo(f1.root)}`);
      for (const fr of frames) for (const n of ['head', 'hand_l', 'hand_r', 'foot_l', 'foot_r']) assert.ok(fr[n].y - h(fr[n].x, fr[n].z) >= -0.05, `${name}: ${n} under the ground at ${fr.t}`);
    }
  });
});

test('the throw\'s search looks only at the trees, rocks and bodies near each way tried (a matter of speed): the same plans with all of them looked at, among trees, rocks, dead horses, bodies lying and the living', () => {
  seeded(46533, () => {
    const rnd = mulberry32(46534);
    for (let k = 0; k < 24; k++) {
      const obstacles = [];
      for (let i = 0; i < 30; i++) obstacles.push({ x: (rnd() - 0.5) * 30, z: (rnd() - 0.2) * 30, r: rnd() < 0.2 ? 1 : 0.35 });
      const plans = [];
      for (const pre of [true, false]) {
        falls.SEARCH.prefilter = pre;
        try {
          const battle = stubBattle(false, (x, z) => 0.05 * x + 0.04 * Math.sin(z), obstacles);
          const a = mount(battle, 0, 0, k * 0.7);
          a.id = 40 + k;
          ride(battle, a, (k * 3.7) % 15);
          for (let i = 0; i < 12; i++) {
            const pts = new Float64Array(20);
            const x = ((i * 5.3 + k) % 16) - 8;
            const z = ((i * 2.9) % 14) + 1;
            for (let j = 0; j < 10; j++) {
              pts[2 * j] = x + (j % 3) * 0.3;
              pts[2 * j + 1] = z + j * 0.18;
            }
            battle.corpses.push({ lieAt: pts, disposed: false });
          }
          for (let i = 0; i < 6; i++) footman(battle, ((i * 3.1 + k) % 10) - 5, ((i * 4.7) % 12) + 2);
          battle.rebuildGrid();
          // (each run its own stream, the same: the side the horse falls to)
          Math.random = mulberry32(46535 + k);
          a.killHorse(null);
          assert.equal(a.action.s, 'thrown', `case ${k}`);
          plans.push(JSON.stringify(a.throwPlan));
        } finally {
          falls.SEARCH.prefilter = true;
        }
      }
      assert.equal(plans[0], plans[1], `case ${k}`);
    }
  });
});

// The procedural body thrown (the lowest preset's pose: Agent.lowThrownRoot,
// lowThrownLimbs; dead in it, lieRig), followed frame by frame (60 Hz, a step
// and a pose each) from his horse's death: his legs' turns, his capsules
// (gauge.js limbsOf), his root and pelvis, the procedural dead horse's
// barrel and head.
function lowThrow(speed, { h = () => 0, id = 7, yaw = 0.4, hp = null, blowAt = null, n = 100 } = {}) {
  const { battle, a, k, h: horse, place } = thrown(speed, { h, id, yaw });
  if (hp != null) a.hp = hp;
  const p = a.throwPlan;
  const r = a.rig;
  const frames = [];
  const pt = (o, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(o.matrixWorld);
  // (the time by the steps since the horse died: the same on a tree before
  // step 5, which has no throw's plan)
  for (let j = 0; j < n; j++) {
    step(battle, DT, () => {
      if (blowAt != null && a.alive && Math.abs((j + 1) * DT - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
    });
    a.animate(DT);
    r.root.updateMatrixWorld(true);
    horse.rig.root.updateMatrixWorld(true);
    frames.push({
      t: (j + 1) * DT,
      alive: a.alive,
      pos: a.pos.clone(),
      root: r.root.position.clone(),
      q: r.root.quaternion.clone(),
      rq: r.root.quaternion.clone(),
      pelvis: pt(r.hips, 0, 0, 0),
      neck: pt(r.neck, 0, 0, 0),
      skull: pt(r.neck, 0, 0.185, 0),
      legs: [r.legL.quaternion.clone(), r.legR.quaternion.clone()],
      limbs: limbsOf(a),
      barrel: pt(horse.rig.body, 0, 1.3, 0),
      head: horse.rig.root.worldToLocal(pt(horse.rig.body, 0, 2.07, 1.16)).y,
      items: heldItems(a, h),
    });
  }
  return { battle, a, p, frames, horse, place };
}
const g13 = Math.tan((13 * Math.PI) / 180);
const GROUNDS = {
  flat: () => 0,
  up: (x, z) => g13 * (x * Math.sin(0.4) + z * Math.cos(0.4)),
  down: (x, z) => -g13 * (x * Math.sin(0.4) + z * Math.cos(0.4)),
  across: (x, z) => g13 * (x * Math.cos(0.4) - z * Math.sin(0.4)),
};
// (the lowest of his capsules over the ground under each end, m)
function lowestOf(limbs, h) {
  let low = Infinity;
  for (const l of limbs) low = Math.min(low, l.a.y - h(l.a.x, l.a.z) - l.r, l.b.y - h(l.b.x, l.b.z) - l.r);
  return low;
}

test('the procedural body thrown off its dying horse (the lowest preset: the flight, onto his side, up by turning all of him, no knees): no leg turning more than 0.3 rad in a 30 Hz frame, no part of him deeper than 5 cm under the ground, what he holds turning no more than 1 rad a frame and no deeper than 10 cm, his root no jump as he is thrown (<= 3 cm), his pos within 5 cm of his pelvis from his leaving the saddle, up by the end; the procedural dead horse drops its head at speed, slides as planned and its barrel never goes under the ground, on flat ground and 13° slopes', () => {
  seeded(46538, () => {
    for (const [speed, ground] of [[12, 'flat'], [6, 'flat'], [3, 'flat'], [12, 'up'], [12, 'across'], [9, 'down'], [3, 'across']]) {
      for (const id of [2, 3]) {
        const h = GROUNDS[ground];
        const { a, frames, horse } = lowThrow(speed, { h, id });
        const p = a.throwPlan || { ts: 0.1 };
        const name = `${speed} m/s ${ground} ${id}`;
        assert.ok(!p.on && a.alive && !a.busy(), `${name}: up`);
        for (let j = 1; j < frames.length; j++) {
          const fr = frames[j];
          if (j % 2 === 1 && j >= 2) for (let i = 0; i < 2; i++) assert.ok(fr.legs[i].angleTo(frames[j - 2].legs[i]) <= 0.3, `${name}: leg ${i} turned ${fr.legs[i].angleTo(frames[j - 2].legs[i])} rad in a 30 Hz frame at ${fr.t}`);
          assert.ok(lowestOf(fr.limbs, h) >= -0.05, `${name}: ${lowestOf(fr.limbs, h)} m under the ground at ${fr.t}`);
          // (what he holds: no flip over in a frame, its box out of the ground)
          for (let i = 0; i < 2; i++) {
            if (!fr.items[i] || !frames[j - 1].items[i] || !fr.alive) continue;
            assert.ok(fr.items[i].q.angleTo(frames[j - 1].items[i].q) <= 1, `${name}: ${i ? 'shield' : 'weapon'} turned ${fr.items[i].q.angleTo(frames[j - 1].items[i].q)} rad at ${fr.t}`);
            assert.ok(fr.items[i].low >= -0.1, `${name}: ${i ? 'shield' : 'weapon'} ${fr.items[i].low} m under the ground at ${fr.t}`);
          }
          if (fr.t >= p.ts - 1e-9 && fr.t < 1.3 - 1e-9) assert.ok(Math.hypot(fr.pelvis.x - fr.pos.x, fr.pelvis.z - fr.pos.z) <= 0.05, `${name}: pos off his pelvis at ${fr.t}`);
          // (its barrel's middle, 0.29 m thick, over the ground under it)
          assert.ok(fr.barrel.y - h(fr.barrel.x, fr.barrel.z) >= 0.27, `${name}: barrel ${fr.barrel.y - h(fr.barrel.x, fr.barrel.z)} at ${fr.t}`);
        }
        // the root as he is thrown: against the saddle's frames carried on
        const f0 = frames[0];
        assert.ok(f0.root.distanceTo(a.throwStart.r) <= 12 * DT + 0.03 + 1e-9, `${name}: root jumped ${f0.root.distanceTo(a.throwStart.r)}`);
        if (speed >= 11) {
          const drop = frames[0].head - Math.min(...frames.filter((fr) => fr.t <= 0.6).map((fr) => fr.head));
          assert.ok(drop >= 0.3, `${name}: its head dropped ${drop} m`);
        }
        const w = falls.slideAt ? falls.slideAt(horse.slideD, horse.slideT, horse.deadT) : NaN;
        assert.ok(Math.abs(horse.rig.root.position.x - (horse.x0 + Math.sin(horse.yaw) * w)) < 1e-9, `${name}: the horse off its slide`);
      }
    }
  });
});

test('the procedural body dead in its throw (a blow at 0.05, 0.3, 0.6, 1.0 or 1.25 s, the 5 hit points as he lands): his root on from the throw without a jump (no farther than 3 cm from the fall\'s first frames carried back), no leg turning more than 0.3 rad in a 30 Hz frame, his head, pelvis, hands and feet never deeper than 5 cm, lying off the ground no higher than 30 cm', () => {
  seeded(46539, () => {
    for (const ground of ['flat', 'up']) {
      for (const [blowAt, hp] of [[0.05, null], [0.3, null], [0.6, null], [1.0, null], [1.25, null], [null, 3]]) {
        const h = GROUNDS[ground];
        const { a, frames } = lowThrow(12, { h, blowAt, hp, id: 4, n: 150 });
        const name = `${ground} ${blowAt != null ? `blow at ${blowAt}` : '5 hit points'}`;
        assert.ok(!a.alive, `${name}: dead`);
        const d = frames.findIndex((fr) => !fr.alive);
        const [f1, f2, f3] = [frames[d - 1], frames[d], frames[d + 1]];
        const start = f2.root.clone().sub(f3.root).add(f2.root);
        assert.ok(start.distanceTo(f1.root) <= 0.03, `${name}: root jumped ${start.distanceTo(f1.root)}`);
        for (let j = 2; j < frames.length; j += 2) for (let i = 0; i < 2; i++) assert.ok(frames[j].legs[i].angleTo(frames[j - 2].legs[i]) <= 0.3, `${name}: leg ${i} turned ${frames[j].legs[i].angleTo(frames[j - 2].legs[i])} at ${frames[j].t}`);
        const r = a.rig;
        const over = (o, y) => {
          const v = new THREE.Vector3(0, y, 0).applyMatrix4(o.matrixWorld);
          return v.y - h(v.x, v.z);
        };
        r.root.updateMatrixWorld(true);
        for (const [o, y] of [[r.neck, 0], [r.hips, 0], [r.handL, 0], [r.handR, 0], [r.legL, -0.9], [r.legR, -0.9]]) {
          const lie = over(o, y);
          assert.ok(lie >= -0.05 && lie <= 0.3, `${name}: lies ${lie} m over the ground`);
        }
      }
    }
  });
});

test('a horse killed at 12 m/s with a tree just ahead (its clear slide none) brakes over 0.25 s at the least, no faster than about 5 g (its root\'s step no more than 3 cm shorter than the frame before\'s, from its own speed on), and he is thrown on at its speed then, not sat on a halted horse', () => {
  seeded(46540, () => {
    for (const ahead of [1.6, 2, 3]) {
      const yaw = 0.4;
      const battle = stubBattle();
      const a = mount(battle, 0, 0, yaw);
      a.id = 7;
      ride(battle, a, 12);
      const place = a.pos.clone();
      const tree = { x: place.x + Math.sin(yaw) * ahead, z: place.z + Math.cos(yaw) * ahead, r: 0.3 };
      battle.terrain.obstacles.push(tree);
      battle.buildObstacleGrid();
      battle.rebuildGrid();
      const h = a.horse;
      const r = h.rig.root;
      const steps = [12 * DT];
      let prev = r.position.clone();
      a.killHorse(null);
      const p = a.throwPlan;
      assert.ok(h.slideT >= 0.25 - 1e-9, `${ahead} m: braked in ${h.slideT} s`);
      for (let n = 0; n < 40; n++) {
        step(battle, DT);
        steps.push(Math.hypot(r.position.x - prev.x, r.position.z - prev.z));
        prev = r.position.clone();
      }
      for (let n = 1; n < steps.length; n++) assert.ok(steps[n - 1] - steps[n] <= 0.03 + 1e-9, `${ahead} m: its step ${steps[n]} after ${steps[n - 1]} (frame ${n})`);
      // (in the saddle as it brakes, then on at its speed: no slower)
      const vh = h.speed0 * (1 - p.ts / h.slideT);
      assert.ok(p.slow === 0 ? p.vf >= Math.min(vh, 3.5) - 1e-9 : p.vo >= vh - 1e-9, `${ahead} m: thrown on at ${p.slow ? p.vo : p.vf} m/s, the horse at ${vh}`);
      assert.ok(vh > 3.5, `${ahead} m: the horse at ${vh} m/s as he leaves it`);
    }
  });
});

test('his rise from the slide\'s end walkable too: a short wall (ground he could not walk over) just past where a throw would end makes a way that does not cross it, on flat ground and at the map\'s edge', () => {
  const crosses = (ax, az, bx, bz, w) => {
    const d = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
    const d1 = d(w[0], w[1], w[2], w[3], ax, az);
    const d2 = d(w[0], w[1], w[2], w[3], bx, bz);
    const d3 = d(ax, az, bx, bz, w[0], w[1]);
    const d4 = d(ax, az, bx, bz, w[2], w[3]);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  const plan = (speed, id, wall, x, yaw) =>
    seeded(46541 + id, () => {
      const battle = stubBattle();
      const a = mount(battle, x, 0, yaw);
      a.id = id;
      ride(battle, a, speed);
      if (wall) {
        const t = battle.terrain;
        const open = t.walkable;
        t.walkable = (x0, z0, x1, z1, back) => open.call(t, x0, z0, x1, z1, back) && !crosses(x0, z0, x1, z1, wall);
      }
      battle.rebuildGrid();
      a.killHorse(null);
      return { p: { ...a.throwPlan }, walkable: battle.terrain.walkable };
    });
  let changed = 0;
  for (const [x, yaw] of [[0, 0.4], [LIM - 4, Math.PI / 2 - 0.3]]) {
    for (const speed of [3, 8, 13]) {
      for (const id of [1, 2, 3]) {
        const free = plan(speed, id, null, x, yaw).p;
        // (the wall across the rise's way, 7 cm past where the slide ends, 0.6 m long)
        const cx = free.ex + free.gx * 0.07;
        const cz = free.ez + free.gz * 0.07;
        const wall = [cx - free.gz * 0.3, cz + free.gx * 0.3, cx + free.gz * 0.3, cz - free.gx * 0.3];
        assert.ok(crosses(free.ex, free.ez, free.ex + free.gx * free.rise, free.ez + free.gz * free.rise, wall), 'the wall is on the free rise');
        const { p, walkable } = plan(speed, id, wall, x, yaw);
        const at = { x: 0, z: 0 };
        let px = p.px;
        let pz = p.pz;
        for (let t = p.ts; t <= 1.3 + 1e-9; t += 0.01) {
          falls.throwAt(p, t, at);
          assert.ok(walkable(px, pz, at.x, at.z), `${speed} m/s id ${id}: over the wall at ${t.toFixed(2)} (kind ${p.kind})`);
          px = at.x;
          pz = at.z;
        }
        changed += p.ex !== free.ex || p.ez !== free.ez || p.rise !== free.rise ? 1 : 0;
      }
    }
  }
  assert.ok(changed > 0);
});

test('at a map\'s corner and riding straight at its edge, where no way of the throw is on ground he could walk on all the way (the last way left), the way slid off is cut where he can walk to, its forward slide first (riding straight at the edge, the sideways one kept whole: he lands at least 1 m aside of the horse\'s way and off his dead horse; cut with it, 0.63 m aside): never over the edge, getting up within it (and lying within it, dead in his throw), clear of a rock by the corner (pushed out of it, Battle.collideObstacles, he would be over the edge), and walking away after (4121648: up to 1.5 m past it, held there for good); 6 and 12 m/s', () => {
  // (the place he rides to in 12 frames at `speed`, the way he rides; the
  // trees and rocks there)
  const rock = [{ x: LIM - 1, z: LIM - 3.5, r: 1.2 }];
  const cases = [
    ['corner', LIM - 0.3, LIM - 0.3, Math.PI / 4, [6, 12], [], false],
    ['edge 0.8 m', LIM - 0.8, 0, Math.PI / 2, [6], [], true],
    ['edge 1.6 m', LIM - 1.6, 0, Math.PI / 2, [12], [], true],
    ['edge 2 m', LIM - 2, 0, Math.PI / 2, [12], [], true],
    ['corner by a rock', LIM - 1.2, LIM - 1.2, Math.PI / 2, [6, 12], rock, false],
  ];
  for (const [name, ex, ez, yaw, speeds, obstacles, aside] of cases) {
    for (const speed of speeds) {
      seeded(46551, () => {
        const s = (speed * 12) / 60;
        const { battle, a, k } = thrown(speed, { x: ex - Math.sin(yaw) * s, z: ez - Math.cos(yaw) * s, yaw, obstacles });
        const p = a.throwPlan;
        assert.equal(p.kind, falls.KIND.thrownLast, `${name} ${speed}: the last way`);
        const at = { x: 0, z: 0 };
        let px = p.px;
        let pz = p.pz;
        for (let t = p.ts; t <= falls.THROW.time + 1e-9; t += 0.01) {
          falls.throwAt(p, t, at);
          assert.ok(battle.terrain.walkable(px, pz, at.x, at.z), `${name} ${speed}: over the edge at ${t.toFixed(2)}`);
          px = at.x;
          pz = at.z;
        }
        // (dead in his throw he lies where its slide ends: falls.js planThrownFall)
        assert.ok(Math.abs(p.ex) <= LIM && Math.abs(p.ez) <= LIM, `${name} ${speed}: lies past the edge`);
        let n = 0;
        while (a.action.s === 'thrown' && n++ < 100) step(battle, DT);
        // (riding at the edge, its forward slide cut, the sideways one kept
        // whole: he lands off the horse's way and off his dead horse lying
        // on ahead, by THROW.aside and THROW.deadClear)
        if (aside) {
          assert.ok(p.aside >= falls.THROW.aside, `${name} ${speed}: ${p.aside.toFixed(2)} m aside`);
          for (const dh of battle.deadHorses) assert.ok(!falls.inDeadHorse(dh, p.lx, p.lz, falls.THROW.deadClear), `${name} ${speed}: lands by his dead horse`);
        }
        const end = a.pos.clone();
        assert.ok(Math.abs(end.x) <= LIM && Math.abs(end.z) <= LIM, `${name} ${speed}: up past the edge`);
        for (const o of obstacles) assert.ok(Math.hypot(end.x - o.x, end.z - o.z) > o.r + a.radius, `${name} ${speed}: up in the rock`);
        // (the one who killed his horse out of his way)
        k.pos.set(0, 0, 0);
        for (let i = 0; i < 60; i++) {
          a.move.x = -Math.sin(yaw);
          a.move.z = -Math.cos(yaw);
          a.faceYaw = yaw + Math.PI;
          step(battle, DT);
        }
        assert.ok(Math.abs(a.pos.x) <= LIM && Math.abs(a.pos.z) <= LIM, `${name} ${speed}: pushed past the edge`);
        assert.ok(Math.hypot(a.pos.x - end.x, a.pos.z - end.z) > 3, `${name} ${speed}: held at the edge`);
      });
    }
  }
});

test('a rider thrown off his dying horse riding into the map\'s corner by a rock (r 0.8, 1 m within one limit and 3 m within the other: step 8b\'s layout 1_3_0p8) who gets up in its push is pushed past the walkable limit as ever (Battle.collideObstacles: 2-16 cm); walking to the middle he is back within it in 0.8 s, on neither axis farther past on the way but pushed out of the rock, and more than 4 m in after 2 s (terrain.js walkable\'s `back`; 120096a: held there for good, docs/soldiers-plan.md, step 8.2, "Камінь біля краю")', () => {
  const rock = { x: LIM - 1, z: LIM - 3, r: 0.8 };
  const out = (p) => Math.max(Math.abs(p.x), Math.abs(p.z)) - LIM;
  let pushed = 0;
  let n = 0;
  for (const d of [0.5, 0.8, 1.2]) {
    for (let k = 4; k <= 12; k++) {
      for (const speed of [6, 12]) {
        seeded(46570 + n++, () => {
          const battle = stubBattle(false, () => 0, [rock]);
          const yaw = (k / 32) * 2 * Math.PI;
          const a = mount(battle, LIM - d, LIM - d, yaw);
          a.id = 7;
          a.horse.speed = speed;
          const killer = footman(battle, LIM - d - Math.sin(yaw) * 3, LIM - d - Math.cos(yaw) * 3, 1);
          battle.rebuildGrid();
          a.killHorse(killer);
          let i = 0;
          while (a.alive && a.action.s === 'thrown' && i++ < 200) step(battle, DT);
          if (!a.alive) return;
          killer.pos.set(-100, 0, -100);
          for (let j = 0; j < 6; j++) step(battle, DT);
          if (out(a.pos) <= 0) return;
          pushed++;
          const name = `${d} m, ${k}/32 of a turn, ${speed} m/s`;
          let back = -1;
          for (let j = 0; j < 120; j++) {
            const was = { x: a.pos.x, z: a.pos.z };
            step(battle, DT, () => {
              const l = Math.hypot(a.pos.x, a.pos.z);
              a.move.x = -a.pos.x / l;
              a.move.z = -a.pos.z / l;
              a.faceYaw = Math.atan2(a.move.x, a.move.z);
            });
            // (farther past on an axis: only pushed out of the rock)
            const ax = (p) => Math.max(0, Math.abs(p.x) - LIM);
            const az = (p) => Math.max(0, Math.abs(p.z) - LIM);
            if (out(was) > 0 && (ax(a.pos) > ax(was) || az(a.pos) > az(was))) assert.ok(Math.abs(Math.hypot(a.pos.x - rock.x, a.pos.z - rock.z) - rock.r - a.radius) < 1e-9, `${name}: farther past the limit at ${((j + 1) * DT).toFixed(2)} s, not by the rock`);
            if (back < 0 && out(a.pos) <= 0) back = (j + 1) * DT;
          }
          assert.ok(back > 0 && back <= 0.8, `${name}: back within the limit at ${back.toFixed(2)} s`);
          assert.ok(-out(a.pos) > 4, `${name}: ${(-out(a.pos)).toFixed(2)} m in after 2 s`);
        });
      }
    }
  }
  assert.ok(pushed >= 8, `pushed past the limit getting up: ${pushed}`);
});

test('the realistic body thrown, as drawn frame by frame: his arms and hands turning no more than 0.6 rad a frame (no snap as a hand comes to lie on the ground or leaves it), what he holds no more than 1 rad (no flip over as it comes to lie on the ground) and its box no deeper than 35 cm; his elbows and knees (their joints\' middles) no deeper than 5 cm; dead in his throw, his bones no more than 0.5 rad a frame, and dead as he gets up his pelvis as drawn on without a kink (its step no more than 3 cm off the one before)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  seeded(46542, () => {
    for (const [speed, ground] of [[12, 'flat'], [8, 'flat'], [3, 'flat'], [12, 'up'], [12, 'across'], [6, 'down']]) {
      for (const id of [2, 3, 5]) {
        const h = ground === 'flat' ? () => 0 : ground === 'up' ? (x, z) => g * (x * Math.sin(0.4) + z * Math.cos(0.4)) : ground === 'down' ? (x, z) => -g * (x * Math.sin(0.4) + z * Math.cos(0.4)) : (x, z) => g * (x * Math.cos(0.4) - z * Math.sin(0.4));
        const { p, frames } = poseThrow(speed, { h, id });
        const name = `${speed} m/s ${ground} ${id}`;
        for (let j = 1; j < frames.length; j++) {
          const fr = frames[j];
          const pf = frames[j - 1];
          if (fr.t < p.ts - 1e-9 || fr.t > falls.THROW.time + 1e-9) continue;
          // (the landing frame apart: the plan's own break)
          if (Math.abs(fr.t - p.tl) > DT + 1e-9) for (const i of ARMS) assert.ok(fr.q[i].angleTo(pf.q[i]) <= 0.6, `${name}: ${TURNERS[i]} turned ${fr.q[i].angleTo(pf.q[i])} rad at ${fr.t}`);
          for (let i = 0; i < 2; i++) {
            if (!fr.items[i] || !pf.items[i]) continue;
            // (and none of its turn to the ground left as he is up: no snap)
            const most = Math.abs(fr.t - falls.THROW.time) <= DT / 2 ? 0.5 : 1;
            assert.ok(fr.items[i].q.angleTo(pf.items[i].q) <= most, `${name}: ${i ? 'shield' : 'weapon'} turned ${fr.items[i].q.angleTo(pf.items[i].q)} rad at ${fr.t}`);
            assert.ok(fr.items[i].low >= -0.35, `${name}: ${i ? 'shield' : 'weapon'} ${fr.items[i].low} m under the ground at ${fr.t}`);
          }
          for (const n of ['lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r']) assert.ok(fr[n].y - h(fr[n].x, fr[n].z) >= -0.05, `${name}: ${n} ${fr[n].y - h(fr[n].x, fr[n].z)} m under the ground at ${fr.t}`);
        }
      }
    }
    for (const [blowAt, hp] of [[0.3, null], [0.6, null], [0.95, null], [1.0, null], [1.05, null], [1.1, null], [1.2, null], [null, 3]]) {
      const { a, frames } = poseThrow(12, { blowAt, hp, id: 4 });
      const name = blowAt != null ? `blow at ${blowAt}` : '5 hit points';
      assert.ok(!a.alive, `${name}: dead`);
      const d = frames.findIndex((fr) => !fr.alive);
      for (let j = d + 1; j < frames.length; j++) for (let i = 0; i < TURNERS.length; i++) assert.ok(frames[j].q[i].angleTo(frames[j - 1].q[i]) <= 0.5, `${name}: dead, ${TURNERS[i]} turned ${frames[j].q[i].angleTo(frames[j - 1].q[i])} rad at ${frames[j].t}`);
      if (blowAt != null && blowAt > 0.9) {
        // (the step against the one before, about the last frame alive and
        // the first dead)
        for (const c of [d - 1, d]) {
          const [f0, f1, f2] = [frames[c - 1], frames[c], frames[c + 1]];
          const kink = f2.pelvis.clone().sub(f1.pelvis).sub(f1.pelvis.clone().sub(f0.pelvis)).length();
          assert.ok(kink <= 0.03, `${name}: his pelvis kinked ${kink} m as he died getting up`);
        }
      }
    }
  });
});

test('the realistic dead horse as drawn: its root on its slide every frame (falls.js slideAt: no jump to where it will lie), its bones eased from its last living pose (none turning more than 0.5 rad a frame as it dies), its head dropped at speed (0.15 m and more down its root\'s frame by 0.6 s at 12 m/s)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46543, () => {
    for (const [speed, id] of [[12, 2], [12, 3], [6, 2]]) {
      const { frames, horse, place, hq0 } = poseThrow(speed, { id });
      assert.ok(horse.rig.skinned, 'the realistic horse');
      const name = `${speed} m/s ${id}`;
      let prev = place;
      for (let j = 0; j < frames.length; j++) {
        const fr = frames[j];
        const w = falls.slideAt(horse.slideD, horse.slideT, fr.t);
        assert.ok(Math.hypot(fr.hroot.x - (horse.x0 + Math.sin(horse.yaw) * w), fr.hroot.z - (horse.z0 + Math.cos(horse.yaw) * w)) < 1e-6, `${name}: off its slide at ${fr.t}`);
        assert.ok(Math.hypot(fr.hroot.x - prev.x, fr.hroot.z - prev.z) <= speed * DT + 0.03, `${name}: its root jumped at ${fr.t}`);
        prev = fr.hroot;
        const was = j ? frames[j - 1].hq : hq0;
        if (fr.t <= 0.3 + 1e-9) for (let i = 0; i < fr.hq.length; i++) assert.ok(fr.hq[i].angleTo(was[i]) <= 0.5, `${name}: its bone ${i} turned ${fr.hq[i].angleTo(was[i])} rad at ${fr.t}`);
      }
      if (speed >= 11) {
        const drop = frames[0].hhead - Math.min(...frames.filter((fr) => fr.t <= 0.6).map((fr) => fr.hhead));
        assert.ok(drop >= 0.15, `${name}: its head dropped ${drop} m`);
      }
    }
  });
});

test('what a thrown rider holds kept out of the ground (character.js liftItem): turned no faster than its rate, of its two faces the one nearer the turn it has (no flip over as its thinnest side passes level), none of its turn left by the end of the throw', async () => {
  // (looked for, not imported by name: the other tests run on a tree
  // without it)
  const { liftItem, liftKeep } = await import('../src/battle/character.js');
  assert.ok(liftItem && liftKeep, 'no liftItem');
  const terrain = { heightAt: () => 0 };
  const box = new THREE.Box3(new THREE.Vector3(-0.03, -0.45, -0.01), new THREE.Vector3(0.03, 0.45, 0.01));
  const qi = new THREE.Quaternion();
  const zero = new THREE.Vector3();
  const out = new THREE.Quaternion();
  // (a blade upright, its grip 0.3 m up: half of it in the ground; its
  // thinnest side swung through level)
  const keep = liftKeep();
  let last = null;
  for (let f = 0; f < 60; f++) {
    const roll = -0.4 + (0.8 * f) / 59;
    const M = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.3, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, roll, 0)), new THREE.Vector3(1, 1, 1));
    const was = keep.q.clone();
    liftItem(M, box, new THREE.Vector3(0, 0.3, 0), terrain, 0.01, qi, zero, null, keep, DT, out);
    const turn = keep.q.angleTo(was);
    assert.ok(turn <= 2 * 18 * DT + 1e-6, `turned ${turn} rad in a frame at ${f}`);
    if (last) assert.ok(keep.q.angleTo(last) <= 2 * 18 * DT + 1e-6, `flipped at ${f}`);
    last = keep.q.clone();
  }
  assert.ok(keep.q.angleTo(qi) > 0.3, 'turned towards the ground');
  // (by the end of the throw, left 0.1 s and less: none of it left)
  for (let left = 0.1; left > -1e-9; left -= DT) {
    const M = new THREE.Matrix4().makeTranslation(0, 0.3, 0);
    liftItem(M, box, new THREE.Vector3(0, 0.3, 0), terrain, 0.01, qi, zero, null, keep, DT, out, 0, left);
  }
  assert.ok(keep.q.angleTo(qi) < 1e-6, `${keep.q.angleTo(qi)} rad of its turn left at the end`);
});

// (part 2 of step 5: the thrown body's pose. A joint's bend, rad, 0
// straight; the trunk's up from the hips' middle to the neck, its front and
// its roll about its length, deg: 0 his front down, 90 a side)
const bend = (p, q, r) => Math.acos(Math.max(-1, Math.min(1, q.clone().sub(p).normalize().dot(r.clone().sub(q).normalize()))));
function trunkRoll(fr) {
  const up = fr.neck_01.clone().sub(fr.thigh_l.clone().add(fr.thigh_r).multiplyScalar(0.5)).normalize();
  if (Math.abs(up.y) > 0.85) return null;
  const s = fr.upperarm_r.clone().sub(fr.upperarm_l);
  s.addScaledVector(up, -s.dot(up)).normalize();
  const front = new THREE.Vector3().crossVectors(up, s).normalize();
  const down = new THREE.Vector3(0, -1, 0).addScaledVector(up, up.y).normalize();
  return (Math.atan2(new THREE.Vector3().crossVectors(front, down).dot(up), front.dot(down)) * 180) / Math.PI;
}

test('the realistic body dead in its throw goes limp and lies: a blow killing him in the air, as he lands, in the slide, on his hands and knees or getting up, or the 5 hit points of his fall: his feet never more than 5 cm higher over the ground than as he died and not rising again (1 cm, but out of the ground) once he is down, his knees bent no more than as he died or as he lies (0.3 rad), his legs turning no more than 0.3 rad a frame; flat ground and a 13° slope', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46543, () => {
    for (const ground of ['flat', 'across']) {
      for (const [blowAt, hp] of [[0.3, null], [0.45, null], [0.6, null], [0.65, null], [0.75, null], [0.95, null], [1.2, null], [null, 3]]) {
        const h = GROUNDS[ground];
        const { a, frames } = poseThrow(12, { h, blowAt, hp, id: 4 });
        const name = `${ground} ${blowAt != null ? `blow at ${blowAt}` : '5 hit points'}`;
        assert.ok(!a.alive, `${name}: dead`);
        const d = frames.findIndex((fr) => !fr.alive);
        const over = (v) => v.y - h(v.x, v.z);
        const ref = frames[d - 1];
        const last = frames[frames.length - 1];
        const h0 = [over(ref.foot_l), over(ref.foot_r)];
        const lie = over(last.pelvis);
        const low = [Infinity, Infinity];
        let down = false;
        for (let j = d; j < frames.length; j++) {
          const fr = frames[j];
          down = down || over(fr.pelvis) <= lie + 0.03;
          ['foot_l', 'foot_r'].forEach((n, i) => {
            const y = over(fr[n]);
            assert.ok(y <= h0[i] + 0.05, `${name}: ${n} ${y} m over the ground at ${fr.t} (${h0[i]} as he died)`);
            // (but out of the ground: an ankle under RIDE_FALL.foot)
            if (down) {
              low[i] = Math.min(low[i], y);
              assert.ok(y <= Math.max(low[i], 0.06) + 0.01, `${name}: ${n} rose again to ${y} m (from ${low[i]}) at ${fr.t}`);
            }
            const k = n === 'foot_l' ? ['thigh_l', 'calf_l'] : ['thigh_r', 'calf_r'];
            const b = bend(fr[k[0]], fr[k[1]], fr[n]);
            const most = Math.max(bend(ref[k[0]], ref[k[1]], ref[n]), bend(last[k[0]], last[k[1]], last[n]));
            assert.ok(b <= most + 0.3, `${name}: ${k[1]} bent ${b} rad at ${fr.t} (as he died or lies ${most})`);
          });
          if (j > d) for (const i of [9, 10, 11, 12]) assert.ok(fr.q[i].angleTo(frames[j - 1].q[i]) <= 0.3, `${name}: dead, ${TURNERS[i]} turned ${fr.q[i].angleTo(frames[j - 1].q[i])} rad at ${fr.t}`);
        }
      }
    }
  });
});

test('the procedural body dead in its throw: his feet never more than 5 cm higher over the ground than as he died (but from standing as he gets up, where lying they are LOW_CLEAR over it) and not rising again (1 cm) once he is down; no leg turning more than 0.3 rad in a 30 Hz frame', () => {
  seeded(46544, () => {
    for (const ground of ['flat', 'across']) {
      for (const [blowAt, hp] of [[0.3, null], [0.45, null], [0.6, null], [0.75, null], [0.95, null], [null, 3]]) {
        const h = GROUNDS[ground];
        const { a, frames } = lowThrow(12, { h, blowAt, hp, id: 4, n: 150 });
        const name = `${ground} ${blowAt != null ? `blow at ${blowAt}` : '5 hit points'}`;
        assert.ok(!a.alive, `${name}: dead`);
        const d = frames.findIndex((fr) => !fr.alive);
        for (let j = 2; j < frames.length; j += 2) for (let i = 0; i < 2; i++) assert.ok(frames[j].legs[i].angleTo(frames[j - 2].legs[i]) <= 0.3, `${name}: leg ${i} turned ${frames[j].legs[i].angleTo(frames[j - 2].legs[i])} at ${frames[j].t}`);
        // (his soles: the shin capsules' far ends)
        const soles = (fr) => fr.limbs.filter((l) => l.name === 'shin').map((l) => l.b.y - h(l.b.x, l.b.z));
        const h0 = soles(frames[d - 1]);
        const lie = frames[frames.length - 1].pelvis.y - h(frames[frames.length - 1].pelvis.x, frames[frames.length - 1].pelvis.z);
        const low = [Infinity, Infinity];
        let down = false;
        for (let j = d; j < frames.length; j++) {
          const fr = frames[j];
          down = down || fr.pelvis.y - h(fr.pelvis.x, fr.pelvis.z) <= lie + 0.03;
          soles(fr).forEach((y, i) => {
            assert.ok(y <= h0[i] + 0.05, `${name}: foot ${i} ${y} m over the ground at ${fr.t} (${h0[i]} as he died)`);
            if (down) {
              low[i] = Math.min(low[i], y);
              assert.ok(y <= low[i] + 0.01, `${name}: foot ${i} rose again to ${y} m at ${fr.t}`);
            }
          });
        }
      }
    }
  });
});

test('the realistic body thrown at speed, in the air: over the horse\'s shoulder, his legs trailing (his feet no more than 20 cm over his pelvis in the last 0.15 s before he lands, his head to his feet never more than 40° feet up, a foot more than 0.3 m higher over the ground than his head no longer than 0.1 s), landing on his near shoulder and side (the shoulder the first of his head, shoulders and chest to touch the ground, within 0.05 s of the landing, his head 5 cm higher then)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46545, () => {
    for (const speed of [12, 8]) {
      for (const id of [2, 3, 5]) {
        const { p, frames, h } = poseThrow(speed, { id });
        const name = `${speed} m/s ${id}`;
        assert.ok(!p.slow, `${name}: thrown fast`);
        let over = 0;
        let touched = null;
        for (const fr of frames) {
          if (fr.t < p.ts - 1e-9 || fr.t > p.tl + 0.2) continue;
          const g = (v) => v.y - h(v.x, v.z);
          for (const n of ['foot_l', 'foot_r']) {
            const e = (Math.asin(Math.max(-1, Math.min(1, (fr[n].y - fr.head.y) / fr[n].distanceTo(fr.head)))) * 180) / Math.PI;
            assert.ok(e <= 40, `${name}: head to ${n} ${e}° feet up at ${fr.t}`);
          }
          if (fr.t <= p.tl + 0.1 && Math.max(g(fr.foot_l), g(fr.foot_r)) - g(fr.head) > 0.3) over += DT;
          if (fr.t >= p.tl - 0.15 - 1e-9 && fr.t <= p.tl + 1e-9) assert.ok(Math.max(fr.foot_l.y, fr.foot_r.y) - fr.pelvis.y <= 0.2, `${name}: feet ${Math.max(fr.foot_l.y, fr.foot_r.y) - fr.pelvis.y} m over his pelvis at ${fr.t}`);
          // (the capsules: the head's, the upper arms' shoulder ends, the chest's)
          const cap = (n) => fr.limbs.find((l) => l.name === n);
          const head = Math.min(g(cap('head').a), g(cap('head').b)) - cap('head').r;
          const shoulder = Math.min(...['upperarm_l', 'upperarm_r'].map((n) => g(cap(n).a) - cap(n).r));
          const chest = Math.min(g(cap('spine_03').a), g(cap('spine_03').b)) - cap('spine_03').r;
          if (touched == null && Math.min(head, shoulder, chest) <= 0.02) {
            touched = fr.t;
            assert.ok(shoulder <= 0.02 && head >= shoulder + 0.05, `${name}: first to the ground at ${fr.t}: head ${head}, shoulder ${shoulder}, chest ${chest}`);
            assert.ok(Math.abs(fr.t - p.tl) <= 0.05 + 1e-9, `${name}: the shoulder down at ${fr.t}, the landing ${p.tl}`);
          }
        }
        assert.ok(touched != null, `${name}: down`);
        assert.ok(over <= 0.1 + 1e-9, `${name}: a foot over his head ${over} s`);
      }
    }
  });
});

// (a hip's flexion: its thigh, hip to knee, forward of the line down his
// trunk, in the plane of the trunk's up and front, degrees)
function hipFlexOf(fr, i) {
  const hip = i ? fr.thigh_r : fr.thigh_l;
  const up = fr.neck_01.clone().sub(fr.thigh_l.clone().add(fr.thigh_r).multiplyScalar(0.5)).normalize();
  const s = fr.upperarm_r.clone().sub(fr.upperarm_l);
  s.addScaledVector(up, -s.dot(up)).normalize();
  const front = new THREE.Vector3().crossVectors(up, s).normalize();
  const th = (i ? fr.calf_r : fr.calf_l).clone().sub(hip);
  return (Math.atan2(th.dot(front), -th.dot(up)) * 180) / Math.PI;
}

test('the realistic body thrown at speed, sliding: rolled from his side (60° and more) onto his front (20° or less 0.05 s before he is on his hands and knees), by 70° at least, never back the other way (3°), smoothly (0.2 rad a frame at most), his knees bent (20° and more) most of the way and moving (30° at least) as he goes, a leg drawn up under him by then (its hip bent 45° and more 0.1 s before he is on his hands and knees: THROWN_POSE.crawl)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46546, () => {
    for (const speed of [12, 8]) {
      for (const id of [2, 3, 5]) {
        const { p, frames } = poseThrow(speed, { id });
        const name = `${speed} m/s ${id}`;
        const rolls = [];
        const knees = [[], []];
        for (const fr of frames) {
          if (fr.t < p.tl - 1e-9 || fr.t > p.te + 1e-9) continue;
          rolls.push({ t: fr.t, r: Math.abs(trunkRoll(fr)) });
          knees[0].push(bend(fr.thigh_l, fr.calf_l, fr.foot_l));
          knees[1].push(bend(fr.thigh_r, fr.calf_r, fr.foot_r));
        }
        assert.ok(rolls[0].r >= 60, `${name}: rolled ${rolls[0].r}° as he lands`);
        const end = rolls.find((x) => x.t >= p.te - 0.05 - 1e-9);
        assert.ok(end.r <= 20, `${name}: rolled ${end.r}° at ${end.t}`);
        assert.ok(rolls[0].r - rolls[rolls.length - 1].r >= 70, `${name}: rolled by ${rolls[0].r - rolls[rolls.length - 1].r}°`);
        let least = Infinity;
        for (let j = 1; j < rolls.length; j++) {
          assert.ok(Math.abs(rolls[j].r - rolls[j - 1].r) <= (0.2 * 180) / Math.PI, `${name}: rolled ${rolls[j].r - rolls[j - 1].r}° in a frame at ${rolls[j].t}`);
          if (rolls[j].t < p.tl + 0.03) continue;
          least = Math.min(least, rolls[j].r);
          assert.ok(rolls[j].r <= least + 3, `${name}: rolled back to ${rolls[j].r}° at ${rolls[j].t}`);
        }
        const bent = knees[0].filter((b, j) => Math.min(b, knees[1][j]) >= (20 * Math.PI) / 180).length;
        assert.ok(bent >= 0.6 * knees[0].length, `${name}: knees bent in ${bent} of ${knees[0].length} frames`);
        const moved = Math.max(...knees.map((k) => Math.max(...k) - Math.min(...k)));
        assert.ok(moved >= (30 * Math.PI) / 180, `${name}: knees moved ${moved} rad`);
        const drawn = frames.reduce((x, y) => (Math.abs(y.t - (p.te - 0.1)) < Math.abs(x.t - (p.te - 0.1)) ? y : x));
        const flex = Math.max(hipFlexOf(drawn, 0), hipFlexOf(drawn, 1));
        assert.ok(flex >= 45, `${name}: his hips bent ${flex}° at ${drawn.t}`);
      }
    }
  });
});

test('the realistic body thrown at speed, on his hands and knees: there THROWN_HOLD s at least, his head up (its bone 0.45 m and more over the ground times his height until he is up, his face no more than 30° under the level), his hands under his shoulders with his arms near straight (the elbows open 140° and more) and his knees on the ground (0 to 4 cm over it, sliding no more than 2 cm), his back near level (±30°)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46547, () => {
    for (const speed of [12, 8]) {
      for (const id of [2, 3, 5]) {
        const { a, p, frames, h } = poseThrow(speed, { id });
        const name = `${speed} m/s ${id}`;
        const k = a.stature.height;
        const g = (v) => v.y - h(v.x, v.z);
        const j0 = frames.findIndex((fr) => fr.t >= p.te - 1e-9);
        const f0 = frames[j0];
        const w0 = [g(f0.hand_l), g(f0.hand_r)];
        let j1 = j0;
        while (frames[j1 + 1].t <= p.te + 0.25 && [frames[j1 + 1].hand_l, frames[j1 + 1].hand_r].every((w, i) => g(w) < w0[i] + 0.03)) j1++;
        assert.ok(frames[j1].t - p.te >= 0.06 - 1e-9, `${name}: on his hands ${frames[j1].t - p.te} s`);
        const rise = (Math.asin((f0.neck_01.y - f0.pelvis.y) / f0.neck_01.distanceTo(f0.pelvis)) * 180) / Math.PI;
        assert.ok(Math.abs(rise) <= 30, `${name}: his back ${rise}° at te`);
        for (let j = j0; j < frames.length && frames[j].t <= falls.THROW.time + 1e-9; j++) assert.ok(g(frames[j].head) / k >= 0.45, `${name}: head ${g(frames[j].head)} m up at ${frames[j].t}`);
        for (let j = j0; j <= j1; j++) {
          const fr = frames[j];
          const face = (Math.asin(Math.max(-1, Math.min(1, fr.face.y))) * 180) / Math.PI;
          assert.ok(face >= -30, `${name}: looking ${face}° down at ${fr.t}`);
          for (const s of ['l', 'r']) {
            const e = 180 - (bend(fr[`upperarm_${s}`], fr[`lowerarm_${s}`], fr[`hand_${s}`]) * 180) / Math.PI;
            assert.ok(e >= 140, `${name}: elbow ${s} open ${e}° at ${fr.t}`);
            const kn = g(fr[`calf_${s}`]) - 0.065 * k;
            assert.ok(kn >= -0.005 && kn <= 0.04, `${name}: knee ${s} ${kn} m over the ground at ${fr.t}`);
            const hand = g(fr[`middle_01_${s}`]) - 0.015;
            assert.ok(hand >= -0.005 && hand <= 0.04, `${name}: hand ${s} ${hand} m over the ground at ${fr.t}`);
            for (const n of [`calf_${s}`, `hand_${s}`]) assert.ok(Math.hypot(fr[n].x - f0[n].x, fr[n].z - f0[n].z) <= 0.02, `${name}: ${n} slid ${Math.hypot(fr[n].x - f0[n].x, fr[n].z - f0[n].z)} m at ${fr.t}`);
          }
        }
      }
    }
  });
});

// (the room the dead horse's body as it lies at (x, z), its way `yaw`, on
// its side fd, has from the trunks: the box's gap less their radius and
// 0.1 m, falls.js deadRoom's)
function deadBoxRoom(x, z, yaw, fd, trunks) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  let room = Infinity;
  for (const o of trunks) {
    const rx = o.x - x;
    const rz = o.z - z;
    const lat = Math.abs(rx * c - rz * s + fd * 0.65) - 0.95;
    const alg = Math.abs(rx * s + rz * c + 0.1) - 1.4;
    const d = lat > 0 || alg > 0 ? Math.hypot(Math.max(0, lat), Math.max(0, alg)) : Math.max(lat, alg);
    room = Math.min(room, d - o.r - 0.1);
  }
  return room;
}

test('a horse killed at 12 m/s by a tree ahead, driven on past where it would stop clear of it: it swings round as it falls onto its side (from 0.15 s, once he has left its saddle, to 0.55 s, eased, no more than 0.1 rad a frame) and lies in as much room as where it died, its root on its slide along the way it died without a jump; on open ground no swing; its slide planned again the same (falls.js planHorseSlide reads nothing it writes)', () => {
  seeded(46548, () => {
    for (const [ahead, yaw, aside] of [[2.5, 0.4, 0], [2.5, -1.1, 0.3], [2.2, 2.2, -0.3]]) {
      const battle = stubBattle();
      const a = mount(battle, 0, 0, yaw);
      a.id = 7;
      ride(battle, a, 12);
      const place = a.pos.clone();
      const tree = { x: place.x + Math.sin(yaw) * ahead + Math.cos(yaw) * aside, z: place.z + Math.cos(yaw) * ahead - Math.sin(yaw) * aside, r: 0.3 };
      battle.terrain.obstacles.push(tree);
      battle.buildObstacleGrid();
      battle.rebuildGrid();
      const h = a.horse;
      a.killHorse(null);
      const name = `tree ${ahead} m ahead, ${aside} aside, way ${yaw}`;
      const way = h.slideYaw ?? yaw;
      const fd = h.fallDir || 1;
      const r0 = deadBoxRoom(place.x, place.z, way, fd, [tree]);
      const r1 = deadBoxRoom(h.pos.x, h.pos.z, h.yaw, fd, [tree]);
      assert.ok(r1 >= Math.min(0, r0) - 1e-9, `${name}: lies in ${r1} m of room, ${r0} where it died`);
      // (planned again: the same)
      const was = [h.slideD, h.slideT, h.slideCrush, h.slideTurn, h.yaw, h.pos.x, h.pos.z].join(',');
      falls.planHorseSlide(h, battle.terrain, battle);
      assert.equal([h.slideD, h.slideT, h.slideCrush, h.slideTurn, h.yaw, h.pos.x, h.pos.z].join(','), was, `${name}: planned again otherwise`);
      // (drawn: the procedural horse's root on its slide, turning no more
      // than 0.1 rad a frame, its way until he has left the saddle, lying
      // turned as planned by 0.55 s)
      const r = h.rig.root;
      let yawPrev = yaw;
      let prev = place.clone();
      let stepPrev = 12 * DT;
      for (let n = 0; n < 45; n++) {
        step(battle, DT);
        const t = h.deadT;
        const w = falls.slideAt(h.slideD, h.slideT, t);
        assert.ok(Math.abs(r.position.x - (h.x0 + Math.sin(way) * w)) < 1e-9 && Math.abs(r.position.z - (h.z0 + Math.cos(way) * w)) < 1e-9, `${name}: off its slide at ${t}`);
        const turn = Math.abs(Math.atan2(Math.sin(r.rotation.y - yawPrev), Math.cos(r.rotation.y - yawPrev)));
        assert.ok(turn <= 0.1 + 1e-9, `${name}: turned ${turn} rad at ${t}`);
        if (t <= 0.15 + 1e-9) assert.ok(Math.abs(Math.atan2(Math.sin(r.rotation.y - way), Math.cos(r.rotation.y - way))) < 1e-9, `${name}: swung round at ${t}, before he left it`);
        if (t >= 0.55 - 1e-9) assert.ok(Math.abs(Math.atan2(Math.sin(r.rotation.y - h.yaw), Math.cos(r.rotation.y - h.yaw))) < 1e-9, `${name}: not yet as it lies at ${t}`);
        const stepLen = Math.hypot(r.position.x - prev.x, r.position.z - prev.z);
        assert.ok(stepPrev - stepLen <= 0.03 + 1e-9, `${name}: its step ${stepLen} after ${stepPrev} at ${t}`);
        stepPrev = stepLen;
        prev = r.position.clone();
        yawPrev = r.rotation.y;
      }
    }
    // (on open ground: no swing, it lies the way it went)
    const { h } = thrown(12);
    assert.ok(!h.slideTurn, 'swung round on open ground');
    assert.equal(h.yaw, h.slideYaw ?? h.yaw);
  });
});

test('his root as he is thrown, against his last frames in the saddle carried on: on 13° slopes up and down and on flat ground at 8 to 14 m/s, whatever the horse\'s stride, no break of more than 3 cm (his root\'s own bob and the horse\'s pitch kept on as they ease out), on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46549, () => {
    for (const standard of [true, false]) {
      let most = 0;
      let at = '';
      for (const ground of ['down', 'up', 'flat']) {
        for (const speed of [8, 10, 12, 14]) {
          for (const frames of [12, 15, 18, 21]) {
            const h = GROUNDS[ground];
            const battle = stubBattle(standard, h);
            const a = mount(battle, 0, 0, 0.4);
            a.id = 7;
            const roots = [];
            for (let i = 0; i < frames; i++) {
              a.horse.speed = speed;
              battle.time += DT;
              a.integrate(DT);
              a.horse.speed = speed;
              if (a.body) a.body.frameNo = 0;
              if (a.horse.rig.skinned) a.horse.rig.frameNo = 0;
              a.animate(DT);
              roots.push(a.rig.root.position.clone());
            }
            const k = footman(battle, 3 * Math.cos(0.4), -3 * Math.sin(0.4), 1);
            battle.rebuildGrid();
            a.killHorse(k);
            step(battle, DT);
            if (a.body) a.body.frameNo = 0;
            a.animate(DT);
            const [p2, p1] = roots.slice(-2);
            const jump = a.rig.root.position.distanceTo(p1.clone().multiplyScalar(2).sub(p2));
            if (jump > most) {
              most = jump;
              at = `${ground} ${speed} m/s ${frames}`;
            }
          }
        }
      }
      assert.ok(most <= 0.03, `${standard ? 'medium' : 'lowest'}: his root broke ${most} m (${at})`);
    }
  });
});

test('the procedural body dead in its throw as he slides (a blow at 0.6 s, 12 m/s, flat and across a 13° slope): his root on from the throw without a kink (its step no more than 3 cm off the one before as he dies)', () => {
  seeded(46550, () => {
    for (const ground of ['flat', 'across', 'up']) {
      for (const id of [4, 5, 6]) {
        const { a, frames } = lowThrow(12, { h: GROUNDS[ground], blowAt: 0.6, id, n: 60 });
        assert.ok(!a.alive, `${ground} ${id}: dead`);
        const d = frames.findIndex((fr) => !fr.alive);
        const [f0, f1, f2] = [frames[d - 2], frames[d - 1], frames[d]];
        const kink = f2.root.distanceTo(f1.root.clone().multiplyScalar(2).sub(f0.root));
        assert.ok(kink <= 0.03, `${ground} ${id}: his root kinked ${kink} m as he died`);
      }
    }
  });
});

test('dead in his throw before te (slid off at 3 m/s, killed a step before he leaves the saddle, three steps and a step before he lands on his knee; thrown at 12 and 6 m/s, killed three steps and a step before he leaves the saddle): his root and pelvis go on from as last shown and into his fall without a break (each 60 Hz frame from his last alive until he lies: their second difference no more than 3 cm, the root\'s turn no more than 3 degrees more than the frame before\'s), on both presets (4121648: 5-10 cm as he leaves the saddle and as he lands)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const CASES = [[3, 0.15], [3, 0.55], [3, 0.6], [12, 0.05], [12, 0.1], [6, 0.1]];
  // (the root's turn in the frame f2 over the one before's, degrees; the
  // second difference of a point, m)
  const turn2 = (f0, f1, f2) => (f2.angleTo(f1.clone().multiply(f0.clone().invert()).multiply(f1)) * 180) / Math.PI;
  const k2 = (a, b, c) => c.distanceTo(b.clone().multiplyScalar(2).sub(a));
  for (const low of [false, true]) {
    seeded(46541, () => {
      for (const [v, blowAt] of CASES) {
        const name = `${low ? 'lowest' : 'medium'} ${v} m/s, blow at ${blowAt}`;
        const { a, frames } = low ? lowThrow(v, { blowAt, id: 4, n: 96 }) : poseThrow(v, { blowAt, id: 4 });
        assert.ok(!a.alive, `${name}: dead`);
        const d = frames.findIndex((fr) => !fr.alive);
        assert.ok(d >= 2 && a.fallPlan.thrown, `${name}: dead before te`);
        for (let j = d; j < frames.length; j++) {
          const [f0, f1, f2] = [frames[j - 2], frames[j - 1], frames[j]];
          assert.ok(k2(f0.root, f1.root, f2.root) <= 0.03, `${name}: root broke ${k2(f0.root, f1.root, f2.root)} m at ${f2.t}`);
          assert.ok(k2(f0.pelvis, f1.pelvis, f2.pelvis) <= 0.03, `${name}: pelvis broke ${k2(f0.pelvis, f1.pelvis, f2.pelvis)} m at ${f2.t}`);
          assert.ok(turn2(f0.rq, f1.rq, f2.rq) <= 3, `${name}: root turned ${turn2(f0.rq, f1.rq, f2.rq)} degrees more at ${f2.t}`);
        }
      }
    });
  }
});

test('dead in his throw before te as he comes down onto his knee (slid off at 3 m/s, killed in the step he lands in and the one before, on flat ground and up and down a 13° slope): his knees (their joints\' middles) no deeper than 3 cm under the ground, 10 cm going down the slope (his legs giving way, out straight behind him, no faster than THROWN_DEAD_RATE: SkinnedHuman.deadKnee), his dead body going on down over them, and his root and pelvis still without a break (their second difference no more than 3 cm a 60 Hz frame) (4121648: a break of 9.5 cm as he lands; carried on down without it but his legs as they were, his knees 8 cm deep, 15 cm going down the slope)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  const k2 = (a, b, c) => c.distanceTo(b.clone().multiplyScalar(2).sub(a));
  seeded(46541, () => {
    for (const ground of ['flat', 'up', 'down']) {
      const h = ground === 'flat' ? () => 0 : (x, z) => (ground === 'up' ? g : -g) * (x * Math.sin(0.4) + z * Math.cos(0.4));
      for (const blowAt of [0.6, 0.6 + DT]) {
        for (const id of [4, 5]) {
          const name = `${ground}, blow at ${blowAt.toFixed(3)}, ${id}`;
          const { a, frames } = poseThrow(3, { h, blowAt, id });
          const d = frames.findIndex((fr) => !fr.alive);
          assert.ok(!a.alive && d >= 2 && a.fallPlan.thrown, `${name}: dead before te`);
          for (let j = d; j < frames.length; j++) {
            const fr = frames[j];
            for (const n of ['calf_l', 'calf_r']) assert.ok(fr[n].y - h(fr[n].x, fr[n].z) >= (ground === 'down' ? -0.1 : -0.03), `${name}: ${n} ${(fr[n].y - h(fr[n].x, fr[n].z)).toFixed(3)} m under the ground at ${fr.t.toFixed(3)}`);
            const [f0, f1] = [frames[j - 2], frames[j - 1]];
            assert.ok(k2(f0.root, f1.root, fr.root) <= 0.03, `${name}: root broke ${k2(f0.root, f1.root, fr.root)} m at ${fr.t}`);
            assert.ok(k2(f0.pelvis, f1.pelvis, fr.pelvis) <= 0.03, `${name}: pelvis broke ${k2(f0.pelvis, f1.pelvis, fr.pelvis)} m at ${fr.t}`);
          }
        }
      }
    }
  });
});

test('what he holds out of the ground as he is thrown fast, on flat ground and slopes: his shield on his arm as he lands on that side and rolls over it (thrown to his left) and his weapon as he gets up and it comes to be held as he stands, their boxes no deeper than 10 cm', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46551, () => {
    for (const ground of ['flat', 'down', 'across']) {
      for (const id of [2, 3, 5, 6, 9]) {
        const h = GROUNDS[ground];
        const { p, frames } = poseThrow(12, { h, id });
        const name = `${ground} ${id} (side ${p.n})`;
        for (const fr of frames) {
          if (!fr.alive || fr.t < p.ts || fr.t > 1.3 + 1e-9) continue;
          for (let i = 0; i < 2; i++) if (fr.items[i] && (i === 0 || p.n === 1)) assert.ok(fr.items[i].low >= -0.1, `${name}: ${i ? 'shield' : 'weapon'} ${fr.items[i].low} m in the ground at ${fr.t}`);
        }
      }
    }
  });
});

// (his trunk's pitch over the level, from his hips' middle to his neck, rad)
const pitchOf = (hip, neck) => Math.asin(Math.max(-1, Math.min(1, (neck.y - hip.y) / neck.distanceTo(hip))));

test('dead in his throw he does not sit up: a blow killing him as he slides (12 m/s, flat ground and a 13° slope): his head no more than 17 cm higher over the ground than as he died, his trunk (hips to neck) pitching up no more than 0.28 rad, on both presets; his root on without a kink (3 cm)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46552, () => {
    for (const ground of ['flat', 'across']) {
      const h = GROUNDS[ground];
      const over = (v) => v.y - h(v.x, v.z);
      for (const blowAt of [0.7, 0.75]) {
        for (const preset of ['medium', 'lowest']) {
          const name = `${preset} ${ground} blow at ${blowAt}`;
          const { a, frames } = preset === 'medium' ? poseThrow(12, { h, blowAt, id: 4 }) : lowThrow(12, { h, blowAt, id: 4, n: 96 });
          assert.ok(!a.alive, `${name}: dead`);
          const d = frames.findIndex((fr) => !fr.alive);
          const head = (fr) => (preset === 'medium' ? fr.head : fr.skull);
          const hips = (fr) => (preset === 'medium' ? fr.thigh_l.clone().add(fr.thigh_r).multiplyScalar(0.5) : fr.pelvis);
          const neck = (fr) => (preset === 'medium' ? fr.neck_01 : fr.neck);
          const ref = frames[d - 1];
          const h0 = over(head(ref));
          const p0 = pitchOf(hips(ref), neck(ref));
          let up = -Infinity;
          let pitch = -Infinity;
          for (let j = d; j < frames.length; j++) {
            up = Math.max(up, over(head(frames[j])) - h0);
            pitch = Math.max(pitch, pitchOf(hips(frames[j]), neck(frames[j])) - p0);
          }
          assert.ok(up <= 0.17, `${name}: his head rose ${up} m after he died`);
          assert.ok(pitch <= 0.28, `${name}: his trunk pitched up ${pitch} rad after he died`);
          // (the step against the one before, about the last frame alive and
          // the first dead)
          for (const c of [d - 1, d]) {
            const kink = frames[c + 1].root.distanceTo(frames[c].root.clone().multiplyScalar(2).sub(frames[c - 1].root));
            assert.ok(kink <= 0.03, `${name}: his root kinked ${kink} m as he died`);
          }
        }
      }
    }
  });
});

test('the realistic body dead in its throw: none of its bones turning faster than THROWN_DEAD_RATE (14 rad/s: 0.23 rad a 60 Hz frame; 0.01 more where it takes that to keep a hand or foot no deeper than 4.5 cm), its hands and feet no deeper than 5 cm; a blow killing him in the saddle, as he lands, in the slide, on his hands and knees or kneeling up, flat ground and a 13° slope', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46553, () => {
    for (const ground of ['flat', 'across']) {
      const h = GROUNDS[ground];
      for (const blowAt of [0.05, 0.5, 0.7, 0.9, 0.95, 1.1, 1.15, 1.2]) {
        for (const id of [4, 5, 6]) {
          const name = `${ground} ${id} blow at ${blowAt}`;
          const { a, frames } = poseThrow(12, { h, blowAt, id });
          assert.ok(!a.alive, `${name}: dead`);
          const d = frames.findIndex((fr) => !fr.alive);
          for (let j = d + 1; j < frames.length; j++) {
            for (let i = 0; i < TURNERS.length; i++) {
              const turn = frames[j].q[i].angleTo(frames[j - 1].q[i]);
              // (a hair over it where the ground's last say, 4.5 cm, needs it)
              assert.ok(turn <= 14 / 60 + 0.01, `${name}: dead, ${TURNERS[i]} turned ${turn} rad at ${frames[j].t}`);
            }
            for (const n of ['hand_l', 'hand_r', 'foot_l', 'foot_r']) assert.ok(frames[j][n].y - h(frames[j][n].x, frames[j][n].z) >= -0.05, `${name}: ${n} in the ground at ${frames[j].t}`);
          }
        }
      }
    }
  });
});

// ---- dead on his hands and knees or getting up (stage 4.6, step 5, part 3)

// His horse killed under him at `speed` on the ground `h` (`standard`: the
// realistic body), then struck dead in the step that begins `tt` s into his
// throw (before it moves him on; after the throw's end, as a man on foot
// again) by a man standing `side` degrees round from the throw's heading (0
// in front, 90 his left, 180 behind; 'arrow': shot from 20 m in front),
// what `ahead` puts where he gets up (and `before` does to him just before
// the blow); his body posed every `pace` steps (0: never), each posed
// frame's points kept. (Math.random seeded with `seed` as his horse dies:
// the same throw on either preset.)
function killedAt(speed, tt, side, { h = () => 0, standard = false, pace = 1, id = 7, n = 140, ahead = null, before = null, seed = 46560 } = {}) {
  const { battle, a, k } = thrown(speed, { h, standard, id, seed });
  const p = a.throwPlan;
  const tp = { ...p };
  if (ahead) ahead(battle, tp);
  const at = Math.round(tt / DT);
  const frames = [];
  let since = 0;
  for (let j = 0; j < n; j++) {
    step(battle, DT, () => {
      if (j !== at || !a.alive) return;
      const arrow = side === 'arrow';
      const ang = ((arrow ? 0 : side) * Math.PI) / 180;
      const dist = arrow ? 20 : 1.2;
      k.pos.set(a.pos.x + dist * (Math.cos(ang) * tp.fx + Math.sin(ang) * tp.fz), 0, a.pos.z + dist * (Math.cos(ang) * tp.fz - Math.sin(ang) * tp.fx));
      k.pos.y = h(k.pos.x, k.pos.z);
      if (before) before(a);
      a.takeDamage(1000, k, arrow ? 'pierce' : 'cut', arrow ? {} : { push: [0, 0] });
    });
    since++;
    if (!pace || since < pace) continue;
    if (a.body) a.body.frameNo = 0;
    a.animate(since * DT);
    since = 0;
    a.rig.root.updateMatrixWorld(true);
    frames.push(bodyFrame(a, j));
  }
  return { battle, a, tp, frames, at };
}
// (his points as drawn: hips' middle, neck, skull, root, knees, feet; the
// realistic body's bones' turns)
function bodyFrame(a, j) {
  const fr = { j, alive: a.alive, root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone() };
  if (a.body) {
    const at = (name) => new THREE.Vector3().setFromMatrixPosition(a.body.bones[name].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
    fr.hips = at('thigh_l').add(at('thigh_r')).multiplyScalar(0.5);
    fr.neck = at('neck_01');
    fr.skull = at('head');
    fr.feet = [at('foot_l'), at('foot_r')];
    fr.bones = TURNERS.map((n) => a.body.bones[n].quaternion.clone());
  } else {
    const r = a.rig;
    const pt = (o, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(o.matrixWorld);
    fr.hips = pt(r.hips, 0, 0, 0);
    fr.neck = pt(r.neck, 0, 0, 0);
    fr.skull = pt(r.neck, 0, 0.185, 0);
    fr.feet = [pt(r.legL, 0, -0.9, 0), pt(r.legR, 0, -0.9, 0)];
  }
  fr.hands = a.body ? ['hand_l', 'hand_r'].map((n) => new THREE.Vector3().setFromMatrixPosition(a.body.bones[n].matrixWorld).applyMatrix4(a.body.object.matrixWorld)) : [a.rig.handL, a.rig.handR].map((o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));
  return fr;
}
// (the simulation's say of how a dead man lies)
const lieOfDead = (a) => [a.fallDir, a.fallTime, a.lie.variant, a.lie.mirror, a.pos.x, a.pos.z, ...Array.from(a.lieAt)].join(',');
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

test('dead on his hands and knees or getting up (from te to the end of his throw) he falls on his face, forward, whoever struck him: face down (FACE_LIES), his head the way his body faces in the throw (the horse\'s way: open ground, no turn), where and how he lies the same whoever struck him and from where (in front, behind, to either side, an arrow), on both presets and posed every step, every 4th or never; at 12, 6 and 3 m/s (slid off onto his knee), flat ground and a 13° slope across; a step before te as dead in his slide, and up again as a man on foot (on his back, struck from in front)', async () => {
  if (built) await loadRealistic();
  seeded(46561, () => {
    for (const ground of ['flat', 'across']) {
      const h = GROUNDS[ground];
      for (const speed of [12, 6, 3]) {
        for (const tt of [0.9, 1.0, 1.1, 1.2, falls.THROW.time - DT]) {
          let ref = null;
          for (const side of [0, 180, 90, 270, 'arrow']) {
            const name = `${ground} ${speed} m/s at ${tt.toFixed(3)} struck from ${side}`;
            const { a, tp } = killedAt(speed, tt, side, { h, n: 130 });
            assert.ok(!a.alive && tt >= tp.te - 1e-9, `${name}: dead from te on`);
            assert.equal(a.fallDir, -1, `${name}: on his face`);
            assert.ok([2, 3].includes(a.lie.variant), `${name}: lies face down (${a.lie.variant})`);
            assert.ok(Math.abs(wrap(Math.atan2(a.lie.dx, a.lie.dz) - Math.atan2(tp.fx, tp.fz))) < 1e-9, `${name}: his head ${Math.atan2(a.lie.dx, a.lie.dz)} not forward ${Math.atan2(tp.fx, tp.fz)}`);
            const lie = lieOfDead(a);
            if (ref == null) ref = lie;
            else assert.equal(lie, ref, `${name}: lies as when struck from in front`);
          }
          // (the same on the realistic body, and posed every 4th step or never)
          for (const [standard, pace] of [[false, 4], [false, 0], ...(built ? [[true, 1]] : [])]) {
            const { a } = killedAt(speed, tt, 0, { h, standard, pace, n: 130 });
            assert.equal(lieOfDead(a), ref, `${ground} ${speed} m/s at ${tt}: ${standard ? 'medium' : 'lowest'} posed every ${pace}`);
          }
        }
        // a step before te, dead in his slide (falls.js planThrownFall: his
        // head the way he slid); up again, a man on foot struck from in front
        const before = killedAt(speed, 0.9 - DT, 0, { h, n: 130 });
        assert.ok(before.a.fallPlan.thrown && before.a.fallDir === -1, `${ground} ${speed} m/s a step before te: his slide's fall`);
        const after = killedAt(speed, falls.THROW.time + DT, 0, { h, n: 130 });
        assert.ok(!after.a.fallPlan.kind && after.a.fallDir === 1, `${ground} ${speed} m/s up again: on his back as a man on foot`);
      }
    }
    // (his body as drawn from te to the end of his throw faces the plan's
    // way: forward is where the body faces, on either preset)
    for (const standard of built ? [false, true] : [false]) {
      for (const speed of [12, 3]) {
        const { battle, a } = thrown(speed, { standard });
        const p = a.throwPlan;
        for (let j = 0; j < 80; j++) {
          step(battle, DT);
          if (a.body) a.body.frameNo = 0;
          a.animate(DT);
          if (p.now < p.te + DT / 2 || p.now > falls.THROW.time - DT / 2) continue;
          const f = new THREE.Vector3(0, 0, 1).applyQuaternion(a.rig.root.quaternion);
          const u = new THREE.Vector3(0, 1, 0).applyQuaternion(a.rig.root.quaternion);
          // (his front over the level, or his up as he is on his hands and knees)
          const v = Math.hypot(f.x, f.z) > 0.3 ? f : u;
          assert.ok(Math.abs(wrap(Math.atan2(v.x, v.z) - Math.atan2(p.fx, p.fz))) < (2 * Math.PI) / 180, `${standard ? 'medium' : 'lowest'} ${speed} m/s at ${p.now}: his body faces ${Math.atan2(v.x, v.z)}, the plan ${Math.atan2(p.fx, p.fz)}`);
        }
      }
    }
  });
});

test('dead on his hands and knees or getting up with something ahead of him: folded up where he is if that is clear (a dead horse ahead: no turn), or turned off a tree or a dead horse no farther round than a quarter, still on his face, his lie off the tree and the horse (and as drawn, the procedural body\'s hands, head and feet); in a ring of trees with room only behind him still on his face (no backward fall: turned no more than a quarter round), and so in a ring tight about where he dies (no room to fold up either: the quarter alone keeps him from turning round); on his face whatever way his body faced', () => {
  seeded(46562, () => {
    const ring = (battle, p, rx, rz, R, most) => {
      for (let d = -most; d <= most; d += 20) {
        const r = (d * Math.PI) / 180;
        const dx = Math.cos(r) * p.fx + Math.sin(r) * p.fz;
        const dz = Math.cos(r) * p.fz - Math.sin(r) * p.fx;
        battle.terrain.obstacles.push({ x: rx + dx * R, z: rz + dz * R, r: 0.25 });
      }
      battle.buildObstacleGrid();
    };
    const ahead = {
      tree: (battle, p, rx, rz) => {
        battle.terrain.obstacles.push({ x: rx + p.fx, z: rz + p.fz, r: 0.3 });
        battle.buildObstacleGrid();
      },
      horse: (battle, p, rx, rz) => {
        battle.deadHorses.push({ pos: { x: rx + p.fx * 1.2, y: 0, z: rz + p.fz * 1.2 }, yaw: Math.atan2(p.fz, -p.fx), fallDir: 1, deadT: 10, fallT: 1, rig: { skinned: false, body: null } });
      },
      ring: (battle, p, rx, rz) => ring(battle, p, rx, rz, 1.3, 110),
    };
    for (const [what, put] of Object.entries(ahead)) {
      for (const speed of [12, 3]) {
        for (const tt of [0.95, 1.1, 1.25]) {
          for (const side of [180, 0]) {
            const name = `${what} ${speed} m/s at ${tt} struck from ${side}`;
            const { a, tp, battle, frames } = killedAt(speed, tt, side, { n: 140, ahead: (b, p) => put(b, p, p.ex + p.gx * p.rise, p.ez + p.gz * p.rise) });
            assert.equal(a.fallDir, -1, `${name}: on his face`);
            const turn = wrap(Math.atan2(a.lie.dx, a.lie.dz) - Math.atan2(tp.fx, tp.fz));
            assert.ok(Math.abs(turn) <= Math.PI / 2 + 1e-9, `${name}: turned ${turn}`);
            if (what === 'horse') assert.equal(turn, 0, `${name}: turned, not folded up where he is`);
            if (what === 'ring') continue;
            for (let i = 0; i < a.lieAt.length; i += 2) {
              const x = a.lieAt[i];
              const z = a.lieAt[i + 1];
              for (const o of battle.terrain.obstacles) assert.ok(Math.hypot(x - o.x, z - o.z) >= o.r, `${name}: lies in the tree`);
              for (const d of battle.deadHorses) assert.ok(!falls.inDeadHorse(d, x, z, 0), `${name}: lies on the dead horse`);
            }
            // (and so as drawn, the procedural body's straight arms too:
            // its hands, head and feet as he lies)
            const last = frames[frames.length - 1];
            for (const v of [...last.hands, last.skull, ...last.feet]) {
              for (const o of battle.terrain.obstacles) assert.ok(Math.hypot(v.x - o.x, v.z - o.z) >= o.r, `${name}: drawn in the tree`);
              for (const d of battle.deadHorses) assert.ok(!falls.inDeadHorse(d, v.x, v.z, 0), `${name}: drawn on the dead horse`);
            }
          }
        }
      }
    }
    // (a ring of trees 0.8 m about where he dies, all round but behind him)
    for (const speed of [12, 3]) {
      for (const tt of [0.95, 1.1, 1.25]) {
        const name = `tight ring ${speed} m/s at ${tt}`;
        const tight = (b, p) => {
          const at = falls.throwAt(p, tt, { x: 0, z: 0 });
          ring(b, p, at.x, at.z, 0.8, 130);
        };
        const { a, tp } = killedAt(speed, tt, 180, { n: 110, ahead: tight });
        assert.equal(a.fallDir, -1, `${name}: on his face`);
        const turn = wrap(Math.atan2(a.lie.dx, a.lie.dz) - Math.atan2(tp.fx, tp.fz));
        assert.ok(Math.abs(turn) <= Math.PI / 2 + 1e-9, `${name}: turned ${turn}`);
      }
    }
    // (his body turned well off the throw's heading as he dies: still on his
    // face, his head the throw's way)
    for (const tt of [0.95, 1.1, 1.25]) {
      const name = `turned 2.2 rad at ${tt}`;
      const { a, tp } = killedAt(12, tt, 0, { n: 110, before: (x) => (x.yaw += 2.2) });
      assert.equal(a.fallDir, -1, `${name}: on his face`);
      assert.ok(Math.abs(wrap(Math.atan2(a.lie.dx, a.lie.dz) - Math.atan2(tp.fx, tp.fz))) < 1e-9, `${name}: his head not the throw's way`);
    }
  });
});

test('dead on his hands and knees or getting up he does not sit up: on all fours, kneeling up, half risen and nearly standing (a blow from te on), struck from in front or behind, on flat ground and a 13° slope across, on both presets: his head no more than 3 cm higher over the ground than as he died, his trunk (hips to neck) pitching up no more than 5°, never over upright (backwards, in the plane of his throw), his hips as drawn on without a jump or a kink (3 cm) and never down below where they come to lie and back up (2 cm); the realistic body\'s bones turning no faster than THROWN_DEAD_RATE (+0.01 rad), its feet no more than 5 cm higher over the ground than as he died and not rising again once he is down', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46563, () => {
    for (const ground of ['flat', 'across']) {
      const h = GROUNDS[ground];
      const over = (v) => v.y - h(v.x, v.z);
      for (const tt of [0.9 + DT, 0.95, 1.05, 1.15, 1.2, falls.THROW.time - DT]) {
        for (const side of [0, 180]) {
          for (const standard of [true, false]) {
            const name = `${standard ? 'medium' : 'lowest'} ${ground} at ${tt.toFixed(3)} struck from ${side}`;
            const { a, tp, frames } = killedAt(12, tt, side, { h, standard, n: 130 });
            assert.ok(!a.alive, `${name}: dead`);
            const d = frames.findIndex((fr) => !fr.alive);
            const ref = frames[d - 1];
            const fx = tp.fx;
            const fz = tp.fz;
            // (the trunk's pitch forward from upright in the plane of his
            // throw: 0 upright, PI/2 lying forward)
            const lean = (fr) => {
              const u = fr.neck.clone().sub(fr.hips).normalize();
              return Math.atan2(u.x * fx + u.z * fz, u.y);
            };
            const h0 = over(ref.skull);
            const p0 = pitchOf(ref.hips, ref.neck);
            const l0 = lean(ref);
            const f0 = ref.feet.map(over);
            const lie = over(frames[frames.length - 1].hips);
            const low = [Infinity, Infinity];
            let down = false;
            let hipsLow = Infinity;
            for (let j = d; j < frames.length; j++) {
              const fr = frames[j];
              assert.ok(over(fr.skull) - h0 <= 0.03, `${name}: his head rose ${over(fr.skull) - h0} m at step ${fr.j}`);
              hipsLow = Math.min(hipsLow, over(fr.hips));
              assert.ok(over(fr.hips) - hipsLow <= 0.02, `${name}: his hips came back up ${over(fr.hips) - hipsLow} m at step ${fr.j}`);
              assert.ok(pitchOf(fr.hips, fr.neck) - p0 <= (5 * Math.PI) / 180, `${name}: his trunk pitched up ${pitchOf(fr.hips, fr.neck) - p0} rad at step ${fr.j}`);
              assert.ok(lean(fr) >= Math.min(l0, 0) - (5 * Math.PI) / 180, `${name}: his trunk went back over upright (${lean(fr)} from ${l0}) at step ${fr.j}`);
              if (!standard) continue;
              for (let i = 0; i < TURNERS.length; i++) {
                const turn = fr.bones[i].angleTo(frames[j - 1].bones[i]);
                if (j > d) assert.ok(turn <= 14 / 60 + 0.01, `${name}: ${TURNERS[i]} turned ${turn} rad at step ${fr.j}`);
              }
              down = down || over(fr.hips) <= lie + 0.03;
              for (let i = 0; i < 2; i++) {
                const y = over(fr.feet[i]);
                assert.ok(y <= f0[i] + 0.05, `${name}: foot ${i} ${y} m over the ground (${f0[i]} as he died) at step ${fr.j}`);
                if (down) {
                  low[i] = Math.min(low[i], y);
                  assert.ok(y <= Math.max(low[i], 0.06) + 0.01, `${name}: foot ${i} rose again to ${y} at step ${fr.j}`);
                }
              }
            }
            // (his hips as drawn, the death frame against the two before
            // carried on, and the next; its own step carried back to the
            // last frame alive)
            for (const c of [d - 1, d]) {
              const kink = frames[c + 1].hips.distanceTo(frames[c].hips.clone().multiplyScalar(2).sub(frames[c - 1].hips));
              assert.ok(kink <= 0.03, `${name}: his hips kinked ${kink} m as he died`);
            }
            const jump = frames[d].hips.clone().multiplyScalar(2).sub(frames[d + 1].hips).distanceTo(frames[d - 1].hips);
            assert.ok(jump <= 0.03, `${name}: his hips jumped ${jump} m as he died`);
          }
        }
      }
    }
  });
});

// (a death first, not looked at: the first one a process makes draws
// numbers for the three.js objects later ones share; Math.random seeded
// with `seed` again after it, and each death seeded just before his horse
// is killed (thrown's `seed`), the deaths after it draw the same numbers
// alone as in the suite)
function warmDeath(seed) {
  poseThrow(12, { blowAt: 0.3, id: 4 });
  Math.random = mulberry32(seed);
}
// (the pose he lies in: the first that leaves him settled, the last the
// game makes of him (Battle.animateAgents))
const lieFrame = (frames) => frames.findIndex((fr) => fr.settled);

test('the realistic body dead in its throw before he lands (a blow at 0.15 to 0.5 s, at 6 and 12 m/s): his skull (gauge.js limbsOf\'s capsule) never more than 6 cm under the ground as he comes down onto his face (600f13f: down to 20.8 cm, his head bone, which the plan\'s 3 cm looks at, no deeper than 2.8 cm), his trunk turned up from his waist for it (SkinnedHuman.trunkUp) straight again in the pose he lies in; flat ground and a 13° slope', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g13 = Math.tan((13 * Math.PI) / 180);
  seeded(46539, () => {
    warmDeath(46539);
    for (const [gname, h] of [['flat', () => 0], ['slope', (x, z) => g13 * z]]) {
      for (const v of [6, 12]) {
        for (const blowAt of [0.15, 0.25, 0.3, 0.5]) {
          for (const id of [4, 7, 11]) {
            const { a, frames } = poseThrow(v, { h, blowAt, id, seed: 46564 });
            const name = `${gname} ${v} m/s, a blow at ${blowAt} s, id ${id}`;
            const e = lieFrame(frames);
            assert.ok(!a.alive && e >= 0, `${name}: dead, and lying by the last frame`);
            for (const fr of frames.slice(0, e + 1)) {
              if (fr.alive) continue;
              const s = fr.limbs.find((l) => l.name === 'head');
              const low = Math.min(s.a.y - h(s.a.x, s.a.z), s.b.y - h(s.b.x, s.b.z)) - s.r;
              assert.ok(low >= -0.06, `${name}: his skull ${(low * 100).toFixed(1)} cm under the ground at ${fr.t.toFixed(3)} s`);
            }
            assert.ok(!(frames[e].up > 0), `${name}: his trunk still turned up ${frames[e].up} rad in the pose he lies in`);
          }
        }
      }
    }
  });
});

test('dead in his throw before te and coming down onto the ground (thrown at 12 and 6 m/s and killed 0.2 or 0.3 s in, on flat ground and a 13° slope up, down and across): his knees (their joints\' middles) no deeper than 6 cm under the ground from his death until he lies, and deeper than 3 cm for no more than two 60 Hz frames, his bones turning no faster than THROWN_DEAD_RATE (SkinnedHuman.deadKnee: his legs near straight, giving way 1/60 s ahead of his body coming down onto them, off the hill) (600f13f: down to 10.5 cm, deeper than 3 cm for 13 to 24 frames)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46562, () => {
    warmDeath(46562);
    for (const speed of [12, 6]) {
      for (const ground of ['flat', 'up', 'down', 'across']) {
        const h = GROUNDS[ground];
        for (const blowAt of [0.2, 0.3]) {
          const name = `${speed} m/s ${ground}, blow at ${blowAt}`;
          const { a, frames } = poseThrow(speed, { h, blowAt, id: 4, seed: 46565 });
          const d = frames.findIndex((fr) => !fr.alive);
          const e = lieFrame(frames);
          assert.ok(!a.alive && d >= 2 && e > d && a.fallPlan.thrown, `${name}: dead before te, and lying by the last frame`);
          let deep = 0;
          for (let j = d; j <= e; j++) {
            const fr = frames[j];
            const knee = Math.min(...['calf_l', 'calf_r'].map((n) => fr[n].y - h(fr[n].x, fr[n].z)));
            assert.ok(knee >= -0.06, `${name}: a knee ${knee.toFixed(3)} m under the ground at ${fr.t.toFixed(3)}`);
            if (knee < -0.03) deep++;
            if (j > d) for (let i = 0; i < TURNERS.length; i++) assert.ok(fr.q[i].angleTo(frames[j - 1].q[i]) <= 14 / 60 + 0.01, `${name}: ${TURNERS[i]} turned ${fr.q[i].angleTo(frames[j - 1].q[i])} rad at ${fr.t.toFixed(3)}`);
          }
          assert.ok(deep <= 2, `${name}: a knee deeper than 3 cm in ${deep} frames`);
        }
      }
    }
  });
});

// (how many times his legs flick from his death (frame `d`) to the pose he
// lies in (`e`): a thigh, calf or foot turning over 0.1 rad from one pose
// to the next and over 0.1 rad back the next; each leg once a pose)
function legFlicks(frames, d, e) {
  let n = 0;
  const w = [];
  for (let j = d + 1; j <= e; j++) {
    for (let leg = 0; leg < 2; leg++) {
      let flick = false;
      for (let i = 3 * leg; i < 3 * leg + 3; i++) {
        const q = frames[j].legQ[i].clone().multiply(frames[j - 1].legQ[i].clone().invert());
        if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        const v = new THREE.Vector3(q.x, q.y, q.z);
        const s = v.length();
        const turn = 2 * Math.atan2(s, q.w);
        v.multiplyScalar(s > 1e-12 ? turn / s : 0);
        if (j > d + 1 && turn > 0.1 && w[i].length() > 0.1 && v.dot(w[i]) < 0) flick = true;
        w[i] = v;
      }
      if (flick) n++;
    }
  }
  return n;
}

test('dead in his throw before te, his feet once down stay down: thrown at 12 and 6 m/s and killed 0.3, 0.45 or 0.6 s in, on flat ground and a 13° slope up, down and across, posed every 60 Hz step, at 30 fps (two steps a pose) and with uneven frames (after 1, 2, 1 and 3 steps in turn): once his pelvis is within 3 cm of how it lies, neither ankle comes back up over the ground more than 3 cm over the lowest it has been since, none rises more than 5 cm in 0.1 s from his death on, and his bones still turn no faster than THROWN_DEAD_RATE (SkinnedHuman.fall: his feet lifted to 2.5 cm under how high they lie once his knees are out of the ground, DEAD_NEAR) (568b0b8: held half in the ground and lifted to how they lie in his fall\'s last frames, killed at 0.6 s across the slope back up 6 to 8 cm, 8.5 cm in 0.1 s)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46571, () => {
    warmDeath(46571);
    for (const [label, gaps] of [['posed every step', [1]], ['2 steps a pose', [2]], ['1, 2, 1 and 3 steps a pose', [1, 2, 1, 3]]]) {
      for (const speed of [12, 6]) {
        for (const ground of ['flat', 'up', 'down', 'across']) {
          const h = GROUNDS[ground];
          for (const blowAt of [0.3, 0.45, 0.6]) {
            const name = `${label}, ${speed} m/s ${ground}, blow at ${blowAt}`;
            const { a, frames } = poseThrow(speed, { h, blowAt, id: 4, seed: 46572, gaps });
            const d = frames.findIndex((fr) => !fr.alive);
            assert.ok(!a.alive && d >= 1 && a.fallPlan.thrown, `${name}: dead before te`);
            const over = (v) => v.y - h(v.x, v.z);
            const lie = over(frames[frames.length - 1].pelvis);
            const low = [Infinity, Infinity];
            let down = false;
            for (let j = d; j < frames.length; j++) {
              const fr = frames[j];
              down = down || over(fr.pelvis) <= lie + 0.03;
              ['foot_l', 'foot_r'].forEach((n, i) => {
                const y = over(fr[n]);
                if (down) {
                  low[i] = Math.min(low[i], y);
                  assert.ok(y <= low[i] + 0.03, `${name}: ${n} back up to ${(y * 100).toFixed(1)} cm from ${(low[i] * 100).toFixed(1)}, ${j - d} poses after his death`);
                }
                // (over the poses of the last 0.1 s, by their steps)
                for (let k = d; k < j; k++) if ((fr.n - frames[k].n) * DT <= 0.1 + 1e-9) assert.ok(y <= over(frames[k][n]) + 0.05, `${name}: ${n} up ${((y - over(frames[k][n])) * 100).toFixed(1)} cm in ${j - k} poses, ${j - d} after his death`);
              });
              // (the bones' turn a pose, by its steps)
              const most = 14 * (j > d ? fr.n - frames[j - 1].n : 0) * DT + 0.01;
              if (j > d) for (let i = 0; i < TURNERS.length; i++) assert.ok(fr.q[i].angleTo(frames[j - 1].q[i]) <= most, `${name}: ${TURNERS[i]} turned ${fr.q[i].angleTo(frames[j - 1].q[i]).toFixed(3)} rad ${j - d} poses after his death`);
            }
          }
        }
      }
    }
  });
});

test('dead in his throw before te, his legs do not flick from pose to pose (a thigh, calf or foot turning over 0.1 rad and over 0.1 rad back the next pose: SkinnedHuman.deadKnee keeping the way it moves his ankle on, its lead over 1/60 s whatever the frame rate): thrown at 12 and 6 m/s and killed 0.15 to 0.5 s in, on flat ground and a 13° slope up, down and across, posed every 60 Hz step at most once a death and 12 times in all, at 30 fps (two steps a pose) at most 3 times and 90 (the knees of step 8d as first made: up to 7 a death at either, 89 and 232 in all; 600f13f: up to once and twice, 3 and 41); at 20 fps (three steps) and with uneven frames (2 and 4 steps in turn; 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2) no more than 568b0b8 (3 times a death and 94; 12 and 505; 8 and 279), and no ankle kicked up over 10 cm in a pose and down over 10 cm the next (his feet lifted and his legs kept out of the dying horse decided once as he dies, DEAD_NEAR: decided pose by pose, 100, 550 and 284 in all, and 4 to 8 kicks of up to 28 cm)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46566, () => {
    warmDeath(46566);
    for (const [gaps, most, all] of [[[1], 1, 12], [[2], 3, 90], [[3], 3, 94], [[2, 4], 12, 505], [[2, 2, 3, 4, 2, 3, 3, 2, 4, 2], 8, 279]]) {
      const label = gaps.length > 1 ? `${gaps.join(', ')} steps a pose in turn` : gaps[0] > 1 ? `${gaps[0]} steps a pose` : 'posed every step';
      let sum = 0;
      for (const speed of [12, 6]) {
        for (const ground of ['flat', 'up', 'down', 'across']) {
          const h = GROUNDS[ground];
          for (let blowAt = 0.15; blowAt < 0.51; blowAt += 0.05) {
            const name = `${label}, ${speed} m/s ${ground}, blow at ${blowAt.toFixed(2)}`;
            const { a, frames } = poseThrow(speed, { h, blowAt, id: 4, seed: 46567, gaps });
            const d = frames.findIndex((fr) => !fr.alive);
            const e = lieFrame(frames);
            assert.ok(!a.alive && d >= 1 && e > d && a.fallPlan.thrown, `${name}: dead before te, and lying by the last frame`);
            const n = legFlicks(frames, d, e);
            assert.ok(n <= most, `${name}: his legs flicked ${n} times`);
            sum += n;
            const over = (v) => v.y - h(v.x, v.z);
            for (let j = d + 1; j < e; j++) {
              for (const foot of ['foot_l', 'foot_r']) {
                const y = over(frames[j][foot]);
                const up = y - over(frames[j - 1][foot]);
                const down = y - over(frames[j + 1][foot]);
                assert.ok(up <= 0.1 || down <= 0.1, `${name}: ${foot} kicked up ${(up * 100).toFixed(1)} cm and down ${(down * 100).toFixed(1)} cm, ${j - d} poses after his death`);
              }
            }
          }
        }
      }
      assert.ok(sum <= all, `${label}: his legs flicked ${sum} times in all`);
    }
  });
});

test('the procedural body dead in its throw, its head as drawn out of the ground (gauge.js drawnHead, Agent.lowHead): a blow at 0.05, 0.3, 0.6, 1.0 or 1.25 s and the 5 hit points as he lands, at 12 and 4 m/s, on flat ground and 13° slopes: its skull (models.js headGeo) never more than 1 cm under the ground, the whole head (face, hair) 3.5 cm as he comes down and 2 cm as he lies (568b0b8: on his side 7 cm, and 13 on his back dead as he lands)', () => {
  seeded(46871, () => {
    for (const ground of ['flat', 'up', 'across']) {
      for (const speed of [12, 4]) {
        for (const [blowAt, hp] of [[0.05, null], [0.3, null], [0.6, null], [1.0, null], [1.25, null], [null, 3]]) {
          const h = GROUNDS[ground];
          const { battle, a, k } = thrown(speed, { h, id: 4 });
          if (hp != null) a.hp = hp;
          const name = `${ground} ${speed} m/s ${blowAt != null ? `blow at ${blowAt}` : '5 hit points'}`;
          let low = Infinity;
          let skull = Infinity;
          for (let j = 0; j < 200 && !a.settled; j++) {
            step(battle, DT, () => {
              if (blowAt != null && a.alive && Math.abs((j + 1) * DT - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
            });
            a.animate(DT);
            a.rig.root.updateMatrixWorld(true);
            if (a.alive) continue;
            const d = drawnHead(a, h);
            low = Math.min(low, d.all);
            skull = Math.min(skull, d.skull);
          }
          assert.ok(!a.alive && a.settled, `${name}: dead and lying`);
          const d = drawnHead(a, h);
          assert.ok(skull >= -0.01, `${name}: his skull ${skull} m under the ground`);
          assert.ok(low >= -0.035, `${name}: his head ${low} m under the ground`);
          assert.ok(d.all >= -0.02, `${name}: his head lies ${d.all} m under the ground`);
        }
      }
    }
  });
});

// (stage 4.6, step 8 part 5: dead in his throw before he lands, his body
// out of the dying horse as the living's is: gauge.js horseRule from his
// leaving the saddle, limbsOf against horsePartsPosed. Step 8 part 6: a pose
// 50 ms after the last alone held as any, his legs let go only at a second
// long one among the two poses before it (SkinnedHuman.fall, DEAD_NEAR); as
// first made, let go at it, the horse rolled onto his far leg as it fell)
test('dead in his throw as his horse dies under him or as he leaves its saddle (a blow at 0.05, 0.1, 0.117 or 0.15 s; 12, 6 and 3 m/s; flat ground and a 13° slope across; the horse falling either way), posed every step, at 30 fps (two steps a pose) and with uneven frames (after 1, 2, 1 and 3 steps in turn: his poses near enough together, DEAD_NEAR; a late pose alone held as any, SkinnedHuman.fall): his body out of the dying horse as it slides and falls, as drawn, as the living\'s is (gauge.js horseRule from his leaving the saddle: apart then, never closer than -1 cm; in it then, no deeper (0.5 cm) and out of it 0.15 s after; in the pose he dies in within 3 cm of that, his root\'s own break as he dies), his far leg carried over its back (SkinnedHuman.deadLegOut); the medium preset (568b0b8: his far leg through its barrel, up to 37 cm past the rule)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46570, () => {
    warmDeath(46570);
    for (const [label, steps] of [['posed every step', [1]], ['2 steps a pose', [2]], ['1, 2, 1 and 3 steps a pose', [1, 2, 1, 3]]]) {
      for (const ground of ['flat', 'across']) {
        for (const speed of [12, 6, 3]) {
          for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
            const name = `${label}, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
            const { a, p, frames } = poseThrow(speed, { h: GROUNDS[ground], blowAt, id: 4, seed, gaps: steps });
            const d = frames.findIndex((fr) => !fr.alive);
            assert.ok(!a.alive && d >= 0, `${name}: dead`);
            let launch = null;
            const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
            const first = { into: -Infinity, deeper: -Infinity, late: -Infinity };
            for (let j = 0; j < frames.length; j++) {
              // (the throw's clock, by the pose's step: it stops as he dies)
              const t = (frames[j].n + 1) * DT;
              const fr = frames[j];
              const gaps = pairGaps(fr.limbs, fr.parts);
              if (!launch && t >= p.ts - 1e-9) launch = gaps;
              if (!launch || fr.alive) continue;
              horseRule(launch, gaps, t - p.ts, j === d ? first : rule);
            }
            assert.ok(first.into <= 0.03 && first.deeper <= 0.03, `${name}: as he dies, into the horse ${first.into.toFixed(3)} m, deeper ${first.deeper.toFixed(3)}`);
            assert.ok(rule.into <= 0 && rule.deeper <= 0 && rule.late <= 0, `${name}: into the horse ${rule.into.toFixed(3)} m, deeper ${rule.deeper.toFixed(3)}, still in ${rule.late.toFixed(3)} 0.15 s after he left the saddle`);
          }
        }
      }
    }
  });
});

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (the same blows, speeds and grounds): his legs carried out of the dying horse\'s body, neck and head as the living\'s (Agent.lowDeadLegOut), none of him more than 9 cm past the horse rule (gauge.js horseRule) after the pose he dies in (568b0b8: 13 cm; what is left is his shins against the procedural horse\'s legs as they are eased from its gallop and folded, which the pose does not know: docs/soldiers-plan.md, step 8 part 5)', () => {
  seeded(46571, () => {
    for (const ground of ['flat', 'across']) {
      for (const speed of [12, 6, 3]) {
        for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
          const name = `lowest ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
          const { battle, a, k, h } = thrown(speed, { h: GROUNDS[ground], id: 4, seed });
          const p = a.throwPlan;
          let launch = null;
          let first = true;
          const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          for (let n = 0; n < 78; n++) {
            const t = (n + 1) * DT;
            step(battle, DT, () => {
              if (a.alive && Math.abs(t - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
            });
            a.animate(DT);
            a.rig.root.updateMatrixWorld(true);
            const gaps = pairGaps(limbsOf(a), horsePartsPosed(h));
            if (!launch && t >= p.ts - 1e-9) launch = gaps;
            if (!launch || a.alive) continue;
            if (first) first = false;
            else horseRule(launch, gaps, t - p.ts, rule);
          }
          assert.ok(!a.alive, `${name}: dead`);
          assert.ok(Math.max(rule.into, rule.deeper, rule.late) <= 0.09, `${name}: into the horse ${rule.into.toFixed(3)} m, deeper ${rule.deeper.toFixed(3)}, still in ${rule.late.toFixed(3)}`);
        }
      }
    }
  });
});

test('the procedural body dead in its throw at 20 fps (three steps a frame, as long as Battle.frame lets one be), its legs not kept out of the dying horse then (Agent.lowDeadLegOut: his poses 50 ms apart, LOW_DEAD_NEAR): thrown at 12 and 6 m/s and killed 0.05 to 0.5 s in, on flat ground and a 13° slope up, down and across, no ankle kicked up over 10 cm in a frame and down over 10 cm the next (kept out of it, 4 such kicks of up to 24.5 cm)', () => {
  seeded(46573, () => {
    for (const ground of ['flat', 'up', 'down', 'across']) {
      for (const speed of [12, 6]) {
        for (let blowAt = 0.05; blowAt < 0.51; blowAt += 0.05) {
          const name = `lowest ${ground} ${speed} m/s, a blow at ${blowAt.toFixed(2)}`;
          const h = GROUNDS[ground];
          const { battle, a, k } = thrown(speed, { h, id: 4, seed: 46574 });
          // (his poses as far apart before his throw as in it, as a battle
          // posing him so all along has them: Agent.poseGap)
          a.poseGap = 3 * DT;
          let ankles = null;
          let up = [0, 0];
          for (let n = 0; n < 90; n++) {
            const t = (n + 1) * DT;
            step(battle, DT, () => {
              if (a.alive && Math.abs(t - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
            });
            if ((n + 1) % 3) continue;
            a.animate(3 * DT);
            a.rig.root.updateMatrixWorld(true);
            if (a.alive) continue;
            const now = [a.rig.legL, a.rig.legR].map((leg) => {
              const v = new THREE.Vector3(0, -0.9, 0).applyMatrix4(leg.matrixWorld);
              return v.y - h(v.x, v.z);
            });
            if (ankles) {
              for (let i = 0; i < 2; i++) assert.ok(up[i] <= 0.1 || ankles[i] - now[i] <= 0.1, `${name}: his ${i ? 'right' : 'left'} ankle kicked up ${(up[i] * 100).toFixed(1)} cm and down ${((ankles[i] - now[i]) * 100).toFixed(1)} cm`);
              up = now.map((y, i) => y - ankles[i]);
            }
            ankles = now;
          }
          assert.ok(!a.alive, `${name}: dead`);
        }
      }
    }
  });
});

// (step 8 part 6: a far leg the dying horse lets go falls under its own
// weight, in the world: against its hip no faster than a limp leg swings
// down from rest, and not ridden up by his trunk as he dives and rolls. Each
// run's worst: an ankle's drop against its hip and in the world, cm a 60 Hz
// frame, and the longest time an ankle is more than 40 cm over his pelvis,
// s; the worst run of all of each named)
function fallWorst(all, name, rows) {
  let hip = 0;
  let world = 0;
  let high = 0;
  for (let j = 1; j < rows.length; j++) {
    const f = rows[j];
    const p = rows[j - 1];
    for (let i = 0; i < f.ankle.length; i++) {
      world = Math.max(world, (p.ankle[i] - f.ankle[i]) / f.per);
      hip = Math.max(hip, (p.ankle[i] - p.hip[i] - (f.ankle[i] - f.hip[i])) / f.per);
    }
    if (Math.max(...f.ankle) - f.pelvis > 0.4) high += f.per / 60;
  }
  for (const [key, v] of [['hip', hip], ['world', world], ['high', high]]) if (!(v <= all[key].v)) all[key] = { v, name };
}

test('dead in his throw as his horse dies under him or as he leaves its saddle (a blow at 0.05, 0.1, 0.117 or 0.15 s; 12, 6 and 3 m/s; flat ground and a 13° slope across), posed every step, at 30 fps (two steps a pose) and with uneven frames (after 1, 2, 1 and 3 steps in turn): his far leg, carried over the dying horse\'s back (SkinnedHuman.deadLegOut), falls from where the horse last held it no faster than under its own weight, in the world (SkinnedHuman.legFloors, deadLegFall, DEAD_LEG_FALL: a limp leg about a still hip from rest, its ankle 5.2 cm a 60 Hz frame at the most let go level, 9 cm let go upright; and with his body as it falls): from his death on, neither ankle drops against its hip more than 9.5 cm a 60 Hz frame, nor more than 15 cm in the world, nor is more than 40 cm over his pelvis longer than 0.15 s (8567cce: let go at THROWN_DEAD_RATE at once, up to 17.9 and 22.7 cm; step 8 part 6 as first made, its turn on his hip bounded, the leg rode up with his trunk, 0.43 s, up to 70 cm over his pelvis)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46570, () => {
    warmDeath(46570);
    const all = { hip: { v: -Infinity }, world: { v: -Infinity }, high: { v: -Infinity } };
    for (const [label, steps] of [['posed every step', [1]], ['2 steps a pose', [2]], ['1, 2, 1 and 3 steps a pose', [1, 2, 1, 3]]]) {
      for (const ground of ['flat', 'across']) {
        for (const speed of [12, 6, 3]) {
          for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
            const name = `${label}, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
            const { a, frames } = poseThrow(speed, { h: GROUNDS[ground], blowAt, id: 4, seed, gaps: steps });
            const d = frames.findIndex((fr) => !fr.alive);
            assert.ok(!a.alive && d >= 0, `${name}: dead`);
            const rows = frames.slice(d).map((f, j, F) => ({ per: j ? f.n - F[j - 1].n : 1, ankle: [f.foot_l.y, f.foot_r.y], hip: [f.thigh_l.y, f.thigh_r.y], pelvis: f.pelvis.y }));
            fallWorst(all, name, rows);
          }
        }
      }
    }
    assert.ok(all.hip.v <= 0.095, `${all.hip.name}: an ankle dropped ${(all.hip.v * 100).toFixed(1)} cm against its hip in a 60 Hz frame`);
    assert.ok(all.world.v <= 0.15, `${all.world.name}: an ankle dropped ${(all.world.v * 100).toFixed(1)} cm in a 60 Hz frame`);
    assert.ok(all.high.v <= 0.15, `${all.high.name}: an ankle more than 40 cm over his pelvis for ${all.high.v.toFixed(3)} s`);
  });
});

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (the same blows and grounds, thrown at 12 and 6 m/s): posed every frame at 60, 40 and 30 fps and with uneven frames (after 1, 2, 1 and 3 steps of 1/60 s in turn: his poses near enough together, LOW_DEAD_NEAR[1]), his far leg carried out of the dying horse (Agent.lowDeadLegOut) falls from where the horse last held it no faster than under its own weight, in the world (Agent.lowLegFall; character.js DEAD_LEG_FALL, fallTurn, freeDrop): from his death on, neither sole drops against its hip more than 9.5 cm a 60 Hz frame, nor more than 15 cm in the world (8567cce: let go at LOW_LEG_RATE at once, up to 11.4 and 18.5 cm; held at 30 fps with a whole pose\'s push, its sole down 10.1 cm against its hip in a 60 Hz frame)', () => {
  seeded(46571, () => {
    const all = { hip: { v: -Infinity }, world: { v: -Infinity }, high: { v: -Infinity } };
    for (const [fps, steps] of [[60, [1]], [40, [1]], [60, [2]], [60, [1, 2, 1, 3]]]) {
      const dt = 1 / fps;
      for (const ground of ['flat', 'across']) {
        for (const speed of [12, 6]) {
          for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
            const name = `lowest, ${fps} fps, ${steps.join(', ')} steps a pose, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
            const h = GROUNDS[ground];
            const { battle, a, k } = thrown(speed, { h, id: 4, seed });
            // (his poses as far apart before his throw as in it: Agent.poseGap)
            a.poseGap = (dt * steps.reduce((s, x) => s + x, 0)) / steps.length;
            const rows = [];
            let since = 0;
            let g = 0;
            for (let n = 0; n < Math.round(1.3 / dt); n++) {
              const t = (n + 1) * dt;
              step(battle, dt, () => {
                if (a.alive && Math.abs(t - blowAt) < dt / 2) a.takeDamage(1000, k, 'cut', {});
              });
              if (++since < steps[g % steps.length]) continue;
              a.animate(since * dt);
              const per = since * dt * 60;
              since = 0;
              g++;
              a.rig.root.updateMatrixWorld(true);
              if (a.alive) continue;
              const legs = [a.rig.legL, a.rig.legR];
              rows.push({ per, ankle: legs.map((leg) => new THREE.Vector3(0, -0.9, 0).applyMatrix4(leg.matrixWorld).y), hip: legs.map((leg) => new THREE.Vector3().setFromMatrixPosition(leg.matrixWorld).y), pelvis: new THREE.Vector3().setFromMatrixPosition(a.rig.hips.matrixWorld).y });
            }
            assert.ok(!a.alive, `${name}: dead`);
            fallWorst(all, name, rows);
          }
        }
      }
    }
    assert.ok(all.hip.v <= 0.095, `${all.hip.name}: a sole dropped ${(all.hip.v * 100).toFixed(1)} cm against its hip in a 60 Hz frame`);
    assert.ok(all.world.v <= 0.15, `${all.world.name}: a sole dropped ${(all.world.v * 100).toFixed(1)} cm in a 60 Hz frame`);
  });
});

// (step 8 part 6: an ankle's and a knee's points on the procedural leg,
// models.js; consecutive dead poses' points over the ground: a kick, up over
// 10 cm in a pose and down over 10 cm the next; the worst such (the lesser
// of the two), its pose and point)
const KICK_ANKLE = new THREE.Vector3(...LEG_ANKLE);
const KICK_KNEE = new THREE.Vector3(...LEG_KNEE);
const KICK_POINTS = ['left ankle', 'left knee', 'right ankle', 'right knee'];
function worstKick(rows) {
  let worst = { m: -Infinity };
  for (let j = 1; j + 1 < rows.length; j++) {
    for (let i = 0; i < rows[j].y.length; i++) {
      const up = rows[j].y[i] - rows[j - 1].y[i];
      const down = rows[j].y[i] - rows[j + 1].y[i];
      const m = Math.min(up, down);
      if (m > worst.m) worst = { m, up, down, i, t: rows[j].t };
    }
  }
  return worst;
}
const kickSaid = (w) => `${w.name}: ${KICK_POINTS[w.i]} kicked up ${(w.up * 100).toFixed(1)} cm and down ${(w.down * 100).toFixed(1)} cm at ${w.t.toFixed(3)} s`;
// (the procedural leg's ankles and knees over the ground, a leg's in a row)
function lowLegOver(a, h) {
  const y = [];
  for (const leg of [a.rig.legL, a.rig.legR]) {
    for (const q of [KICK_ANKLE, KICK_KNEE]) {
      const v = q.clone().applyMatrix4(leg.matrixWorld);
      y.push(v.y - h(v.x, v.z));
    }
  }
  return y;
}

test('the procedural body dead as his horse dies under him or as he leaves its saddle (a blow at 0.017 to 0.117 s; 12, 6 and 3 m/s; flat ground and a 13° slope up, down and across), posed with uneven frames (after 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2 steps in turn) or every step until he dies and farther apart since (those, 2 and 4 steps in turn, every 3rd step: the camera moving off, the frame rate falling): no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (his legs held out of the dying horse only with his poses no farther apart than his limit, LOW_DEAD_NEAR[0] posed every step as he died, and let go for good at the second frame in a row farther apart: Agent.lieRig; one limit for all, 35 ms, as first tried, held through 33 ms poses since with a whole pose\'s push and no LOW_DEAD_RISE: up to 16 cm up and 23 down; with the push and the rise as now, 8.6 up and 12.0 down, its flicks the test below\'s) (8567cce: held on, a leg turned up a long pose\'s turn and let down the next, up to 26 cm up and 31 down)', () => {
  seeded(46591, () => {
    let all = { m: -Infinity };
    for (const [label, gaps, first] of [
      ['2, 2, 3, 4, 2, 3, 3, 2, 4 and 2 steps a pose, as far apart before', [2, 2, 3, 4, 2, 3, 3, 2, 4, 2], false],
      ['every step until he dies, then 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2', [2, 2, 3, 4, 2, 3, 3, 2, 4, 2], true],
      ['every step until he dies, then 2 and 4 in turn', [2, 4], true],
      ['every step until he dies, then every 3rd', [3], true],
    ]) {
      for (const ground of ['flat', 'up', 'down', 'across']) {
        for (const speed of [12, 6, 3]) {
          for (const blowAt of [0.017, 0.033, 0.05, 0.083, 0.117]) {
            const h = GROUNDS[ground];
            const { battle, a, k } = thrown(speed, { h, id: 4, seed: 46592 });
            // (his poses as far apart before his throw as in it, or a step
            // apart: Agent.poseGap)
            a.poseGap = first ? DT : (DT * gaps.reduce((s, x) => s + x, 0)) / gaps.length;
            const rows = [];
            let since = 0;
            let g = 0;
            let need = first ? 1 : gaps[g++];
            for (let n = 0; n < 60; n++) {
              const t = (n + 1) * DT;
              step(battle, DT, () => {
                if (a.alive && Math.abs(t - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
              });
              if (++since < need) continue;
              a.animate(since * DT);
              since = 0;
              need = a.alive && first ? 1 : gaps[g++ % gaps.length];
              a.rig.root.updateMatrixWorld(true);
              if (!a.alive) rows.push({ t, y: lowLegOver(a, h) });
            }
            assert.ok(!a.alive, 'dead');
            const w = worstKick(rows);
            if (w.m > all.m) all = { ...w, name: `${label}, ${ground} ${speed} m/s, a blow at ${blowAt}` };
          }
        }
      }
    }
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

test('the realistic body dead as his horse dies under him or as he leaves its saddle (a blow at 0.033 to 0.133 s; 12 and 6 m/s; flat ground and a 13° slope up, down and across), posed every step until he dies and farther apart since (every 3rd or every 4th step; 2 and 4 steps in turn: the camera moving off, the frame rate falling): no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next, over 15 cm at 2 and 4 steps in turn (his legs let go by the dying horse for good at a pose farther apart than DEAD_NEAR[1] with another among the two before it, a leg it held left where it was, as high over the ground, at that pose: SkinnedHuman.fall, legsLeft; at 2 and 4 steps in turn the first long pose held as a late frame alone, a leg the horse carries up in the short pose before it come down with his body in it: up to 13 cm, docs/soldiers-plan.md, step 8 part 6) (8567cce: held on, a leg turned up a long pose\'s turn and moved on or let go the next, up to 41 cm up and 42 down)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46593, () => {
    warmDeath(46593);
    for (const [gaps, most] of [[[3], 0.1], [[4], 0.1], [[2, 4], 0.15]]) {
      let all = { m: -Infinity };
      for (const ground of ['flat', 'up', 'down', 'across']) {
        for (const speed of [12, 6]) {
          for (const blowAt of [0.033, 0.067, 0.1, 0.133]) {
            const h = GROUNDS[ground];
            const { a, frames } = poseThrow(speed, { h, blowAt, id: 4, seed: 46594, gaps, gap0: DT });
            assert.ok(!a.alive, 'dead');
            const d = frames.findIndex((fr) => !fr.alive);
            const rows = frames.slice(d).map((fr) => ({ t: fr.t, y: ['foot_l', 'calf_l', 'foot_r', 'calf_r'].map((n) => fr[n].y - h(fr[n].x, fr[n].z)) }));
            const w = worstKick(rows);
            if (w.m > all.m) all = { ...w, name: `every step until he dies, then ${gaps.join(' and ')} steps a pose, ${ground} ${speed} m/s, a blow at ${blowAt}` };
          }
        }
      }
      assert.ok(all.m <= most, kickSaid(all));
    }
  });
});

test('dead as his horse dies under him or as he leaves its saddle (a blow at 0.04 to 0.16 s; 12, 6 and 3 m/s; flat ground and a 13° slope up, down and across), posed every frame at a steady 25 fps (steps of 1/25 s) on both presets, his legs not held out of the dying horse (DEAD_NEAR[1], LOW_DEAD_NEAR[1]), and the procedural body at 30 fps, held (its push in a pose no more than LOW_DEAD_NEAR[0] s\'s turn, its sole rising over the ground no faster than LOW_DEAD_RISE): no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (8567cce: held, a leg turned up a whole pose\'s turn and moved on the next, up to 13 cm up and 12 down on the medium preset, 19 and 20 on the lowest at 25 fps)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46595, () => {
    warmDeath(46595);
    let all = { m: -Infinity };
    for (const [standard, fps] of [[true, 25], [false, 25], [false, 30]]) {
      const dt = 1 / fps;
      for (const ground of ['flat', 'up', 'down', 'across']) {
        for (const speed of [12, 6, 3]) {
          for (const blowAt of [0.04, 0.08, 0.12, 0.16]) {
            const h = GROUNDS[ground];
            const { battle, a, k } = thrown(speed, { h, id: 4, seed: 46596, standard });
            if (a.body) a.body.poseGap = dt;
            else a.poseGap = dt;
            const p = a.throwPlan;
            const rows = [];
            for (let n = 0; n < Math.round(1.2 * fps); n++) {
              step(battle, dt, () => {
                if (a.alive && Math.abs(p.now + dt - blowAt) < dt / 2) a.takeDamage(1000, k, 'cut', {});
              });
              if (a.body) a.body.frameNo = 0;
              a.animate(dt);
              a.rig.root.updateMatrixWorld(true);
              if (a.alive) continue;
              let y;
              if (a.body) {
                y = ['foot_l', 'calf_l', 'foot_r', 'calf_r'].map((name) => {
                  const v = new THREE.Vector3().setFromMatrixPosition(a.body.bones[name].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
                  return v.y - h(v.x, v.z);
                });
              } else y = lowLegOver(a, h);
              rows.push({ t: (n + 1) * dt, y });
            }
            assert.ok(!a.alive, 'dead');
            const w = worstKick(rows);
            if (w.m > all.m) all = { ...w, name: `${standard ? 'medium' : 'lowest'} ${fps} fps, ${ground} ${speed} m/s, a blow at ${blowAt}` };
          }
        }
      }
    }
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

test('dead in his throw as his horse dies under him or as he leaves its saddle (a blow at 0.05, 0.1, 0.117 or 0.15 s; 12, 6 and 3 m/s; flat ground and a 13° slope across), posed at an uneven 30 fps (after 4, 4, 4, 5, 4, 4, 3 and 4 steps of 1/120 s in turn: a pose 42 ms after the last now and then): his far leg still carried over the dying horse\'s back, one pose a little late not letting it go (SkinnedHuman.fall, DEAD_NEAR): his body out of the dying horse as the living\'s is (gauge.js horseRule, as at a steady 30 fps), and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next; the medium preset (decided far over 35 ms and let go at the first pose farther apart, as step 8 part 6 was first designed: his far leg let into the horse, 26.5 cm into it at 12 m/s on flat ground, a blow at 0.05 s; 568b0b8, through its barrel, 10.6 cm)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46597, () => {
    warmDeath(46597);
    const dt = 1 / 120;
    for (const ground of ['flat', 'across']) {
      for (const speed of [12, 6, 3]) {
        for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
          const name = `${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
          const h = GROUNDS[ground];
          const { a, p, frames } = poseThrow(speed, { h, blowAt, id: 4, seed, gaps: [4, 4, 4, 5, 4, 4, 3, 4], dt });
          const d = frames.findIndex((fr) => !fr.alive);
          assert.ok(!a.alive && d >= 0, `${name}: dead`);
          let launch = null;
          const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          const first = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          for (let j = 0; j < frames.length; j++) {
            const t = (frames[j].n + 1) * dt;
            const fr = frames[j];
            const gaps = pairGaps(fr.limbs, fr.parts);
            if (!launch && t >= p.ts - 1e-9) launch = gaps;
            if (!launch || fr.alive) continue;
            horseRule(launch, gaps, t - p.ts, j === d ? first : rule);
          }
          assert.ok(first.into <= 0.03 && first.deeper <= 0.03, `${name}: as he dies, into the horse ${first.into.toFixed(3)} m, deeper ${first.deeper.toFixed(3)}`);
          assert.ok(rule.into <= 0 && rule.deeper <= 0 && rule.late <= 0, `${name}: into the horse ${rule.into.toFixed(3)} m, deeper ${rule.deeper.toFixed(3)}, still in ${rule.late.toFixed(3)} 0.15 s after he left the saddle`);
          const w = worstKick(frames.slice(d).map((fr) => ({ t: fr.t, y: ['foot_l', 'calf_l', 'foot_r', 'calf_r'].map((n) => fr[n].y - h(fr[n].x, fr[n].z)) })));
          assert.ok(w.m <= 0.1, kickSaid({ ...w, name }));
        }
      }
    }
  });
});

// (step 8 part 6, review: a frame late now and then inside the dying horse's
// hold, as on the weak laptop (2 % of the medium preset's frames take 3
// refreshes in the player's view; the lowest preset at 59 fps): not letting
// the legs go)
test('dead in his throw as his horse dies under him or as he leaves its saddle (a blow at 0.05, 0.1, 0.117 or 0.15 s; 12, 6 and 3 m/s; flat ground and a 13° slope across), posed every step but for one pose in eight 50 ms after the last (after 1, 1, 1, 1, 1, 1, 1 and 3 steps in turn: a late frame): his far leg still carried over the dying horse\'s back through it (SkinnedHuman.fall: a late pose alone held as any), his body out of the dying horse as the living\'s is (gauge.js horseRule), and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next; the medium preset (step 8 part 6 as first made, let go at the late pose, the horse rolled onto his far leg as it fell: up to 38 cm into it)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46598, () => {
    warmDeath(46598);
    let all = { m: -Infinity };
    for (const ground of ['flat', 'across']) {
      for (const speed of [12, 6, 3]) {
        for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
          const name = `${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
          const h = GROUNDS[ground];
          const { a, p, frames } = poseThrow(speed, { h, blowAt, id: 4, seed, gaps: [1, 1, 1, 1, 1, 1, 1, 3] });
          const d = frames.findIndex((fr) => !fr.alive);
          assert.ok(!a.alive && d >= 0, `${name}: dead`);
          let launch = null;
          const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          const first = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          for (let j = 0; j < frames.length; j++) {
            const t = (frames[j].n + 1) * DT;
            const fr = frames[j];
            const gaps = pairGaps(fr.limbs, fr.parts);
            if (!launch && t >= p.ts - 1e-9) launch = gaps;
            if (!launch || fr.alive) continue;
            horseRule(launch, gaps, t - p.ts, j === d ? first : rule);
          }
          assert.ok(first.into <= 0.03 && first.deeper <= 0.03, `${name}: as he dies, into the horse ${first.into.toFixed(3)} m, deeper ${first.deeper.toFixed(3)}`);
          assert.ok(rule.into <= 0 && rule.deeper <= 0 && rule.late <= 0, `${name}: into the horse ${rule.into.toFixed(3)} m, deeper ${rule.deeper.toFixed(3)}, still in ${rule.late.toFixed(3)} 0.15 s after he left the saddle`);
          const w = worstKick(frames.slice(d).map((fr) => ({ t: fr.t, y: ['foot_l', 'calf_l', 'foot_r', 'calf_r'].map((n) => fr[n].y - h(fr[n].x, fr[n].z)) })));
          if (w.m > all.m) all = { ...w, name };
        }
      }
    }
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (the same blows, speeds and grounds), posed every frame but for one frame in eight 33 ms after the last (a frame dropped at 60 Hz): his legs still carried out of the dying horse through it (Agent.lieRig: a frame a little late alone held as any, the horse\'s push in it no more than in a frame LOW_DEAD_NEAR[0] long), none of him more than 10 cm past the horse rule (gauge.js horseRule) after the pose he dies in (8567cce, held, as here: 9.4 cm; at a steady 60 Hz, 9), and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (step 8 part 6 as first made, let go at the late frame, the horse rolled onto his far leg as it fell: up to 21 cm past the rule; 568b0b8, never held, 14)', () => {
  seeded(46599, () => {
    let all = { m: -Infinity };
    let deep = { m: -Infinity };
    for (const ground of ['flat', 'across']) {
      for (const speed of [12, 6, 3]) {
        for (const [blowAt, seed] of [0.05, 0.1, 0.117, 0.15].flatMap((x) => [[x, 46572], [x, 46571]])) {
          const name = `lowest ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
          const h = GROUNDS[ground];
          const { battle, a, k, h: horse } = thrown(speed, { h, id: 4, seed });
          const p = a.throwPlan;
          const steps = [1, 1, 1, 1, 1, 1, 1, 2];
          a.poseGap = DT;
          let launch = null;
          let first = true;
          let since = 0;
          let g = 0;
          const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
          const rows = [];
          for (let n = 0; n < 78; n++) {
            const t = (n + 1) * DT;
            step(battle, DT, () => {
              if (a.alive && Math.abs(t - blowAt) < DT / 2) a.takeDamage(1000, k, 'cut', {});
            });
            if (++since < steps[g % steps.length]) continue;
            a.animate(since * DT);
            since = 0;
            g++;
            a.rig.root.updateMatrixWorld(true);
            const gaps = pairGaps(limbsOf(a), horsePartsPosed(horse));
            if (!launch && t >= p.ts - 1e-9) launch = gaps;
            if (a.alive) continue;
            rows.push({ t, y: lowLegOver(a, h) });
            if (!launch) continue;
            if (first) first = false;
            else horseRule(launch, gaps, t - p.ts, rule);
          }
          assert.ok(!a.alive, `${name}: dead`);
          const m = Math.max(rule.into, rule.deeper, rule.late);
          if (m > deep.m) deep = { m, name, rule };
          const w = worstKick(rows);
          if (w.m > all.m) all = { ...w, name };
        }
      }
    }
    assert.ok(deep.m <= 0.1, `${deep.name}: into the horse ${deep.rule.into.toFixed(3)} m, deeper ${deep.rule.deeper.toFixed(3)}, still in ${deep.rule.late.toFixed(3)}`);
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

test('dead in his throw as his horse dies under him or as he leaves its saddle (a blow at 0.033 to 0.133 s; 12 and 6 m/s; flat ground and a 13° slope up, down and across), posed every frame until he dies (every 2nd step of 1/120 s) and then 42 ms apart (every 5th): his legs let go by the dying horse at the second pose so late (SkinnedHuman.fall), a leg it held left where it was, as high over the ground, then (legsLeft), no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next; the medium preset', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46600, () => {
    warmDeath(46600);
    let all = { m: -Infinity };
    for (const ground of ['flat', 'up', 'down', 'across']) {
      for (const speed of [12, 6]) {
        for (const blowAt of [0.033, 0.067, 0.1, 0.133]) {
          const h = GROUNDS[ground];
          const { a, frames } = poseThrow(speed, { h, blowAt, id: 4, seed: 46601, gaps: [5], gap0: 1 / 60, dt: 1 / 120 });
          assert.ok(!a.alive, 'dead');
          const d = frames.findIndex((fr) => !fr.alive);
          const w = worstKick(frames.slice(d).map((fr) => ({ t: fr.t, y: ['foot_l', 'calf_l', 'foot_r', 'calf_r'].map((n) => fr[n].y - h(fr[n].x, fr[n].z)) })));
          if (w.m > all.m) all = { ...w, name: `every frame until he dies, then 42 ms apart, ${ground} ${speed} m/s, a blow at ${blowAt}` };
        }
      }
    }
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

// (dead in his throw as thrown.mjs --kgrid kills him: a man `side` degrees
// about the throw's heading 1.2 m off strikes him at `blowAt` s into it,
// pushing him 1.1 m/s to his left; posed every step until he dies and after
// each of `gaps` steps in turn since (the camera moving off, the frame rate
// falling, his poses decided near: SkinnedHuman.poseGap); each pose from his
// death on: its step, his ankles over the ground, m, his thighs' turns and
// whether the dying horse has let each leg go (held at a pose before, not
// at this one: SkinnedHuman.looseFoot's))
function struckThrow(speed, { h, yaw, side = 90, blowAt, gaps, seed }) {
  const { battle, a, k } = thrown(speed, { h, standard: true, id: 4, yaw, seed });
  const p = a.throwPlan;
  a.body.poseGap = DT;
  const rows = [];
  let since = 0;
  let g = -1;
  for (let n = 0; n < Math.round(1.6 / DT); n++) {
    step(battle, DT, () => {
      if (!a.alive || Math.abs(p.now + DT - blowAt) >= DT / 2) return;
      const ang = (side * Math.PI) / 180;
      k.pos.set(a.pos.x + 1.2 * (Math.cos(ang) * p.fx + Math.sin(ang) * p.fz), 0, a.pos.z + 1.2 * (Math.cos(ang) * p.fz - Math.sin(ang) * p.fx));
      k.pos.y = h(k.pos.x, k.pos.z);
      a.takeDamage(1000, k, 'cut', { push: [Math.cos(yaw) * 1.1, -Math.sin(yaw) * 1.1] });
    });
    since++;
    if (g >= 0 && since < gaps[g % gaps.length]) continue;
    a.body.frameNo = 0;
    a.animate(since * DT);
    since = 0;
    if (a.alive) continue;
    g++;
    a.rig.root.updateMatrixWorld(true);
    const y = ['foot_l', 'foot_r'].map((name) => {
      const v = new THREE.Vector3().setFromMatrixPosition(a.body.bones[name].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
      return v.y - h(v.x, v.z);
    });
    const f = a.body.fallen;
    rows.push({ n, y, q: ['thigh_l', 'thigh_r'].map((name) => a.body.bones[name].quaternion.clone()), loose: f.loose ? f.loose.map((x, i) => x && !f.held[i]) : [false, false] });
  }
  return { a, rows };
}

test('dead in his throw as his horse dies under him (struck as thrown.mjs --kgrid strikes, in his throw\'s first or second step; 6 and 3 m/s; 13° slopes four ways), posed every step until he dies and every 3rd or 4th step since: a leg the dying horse let go, falling onto the ground as his body comes down onto it, turned up out of it as far as keeps its foot as high as it lies, whatever the turn takes (SkinnedHuman.looseFoot), and no foot\'s lift lowering it: his ankles 2 cm and more over the ground (as high as it lies, 3.5 cm, but for the ground\'s last passes; the plan\'s limit 3 cm under it; turned up half as far as that takes, 2.0 cm under it) (bfb06a3: the leg\'s fall over as its foot first touched the ground, his hips still 60 cm up, it was swung a 50 ms pose\'s turn on through the ground and the ground\'s passes left it 10.2 cm in it; the feet\'s lift kept from lowering a foot alone, 9.5 cm; the let-go leg turned up out of it but its lift after left to lower it, 12.8 cm)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g13 = Math.tan((13 * Math.PI) / 180);
  seeded(46601, () => {
    warmDeath(46601);
    let worst = { y: Infinity };
    for (const gaps of [[3], [4]]) {
      for (let dir = 4; dir < 8; dir++) {
        const ang = (dir / 8) * 2 * Math.PI;
        const h = (x, z) => g13 * (x * Math.sin(ang) + z * Math.cos(ang));
        for (const [yaw, seed] of [[3.6, 46604], [5.2, 46605]]) {
          for (const speed of [6, 3]) {
            for (const blowAt of [1 / 60, 2 / 60]) {
              const { a, rows } = struckThrow(speed, { h, yaw, blowAt, gaps, seed });
              assert.ok(!a.alive, 'dead');
              for (const r of rows) for (let i = 0; i < 2; i++) if (r.y[i] < worst.y) worst = { y: r.y[i], name: `every ${gaps[0] === 3 ? '3rd' : '4th'} step since, his ${['left', 'right'][i]} ankle, the slope ${dir}/8 of a turn, yaw ${yaw}, ${speed} m/s, a blow at ${blowAt.toFixed(3)} s, step ${r.n}` };
            }
          }
        }
      }
    }
    assert.ok(worst.y >= 0.02, `${worst.name}: ${(worst.y * 100).toFixed(1)} cm over the ground`);
  });
});

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (a blow at 0.033 to 0.167 s; 12, 6 and 3 m/s; flat ground and a 13° slope across), posed every frame at a steady 30 fps (steps of 1/30 s) or every second step of 1/60 s: his far leg carried out of the dying horse (Agent.lieRig: his poses as he died no farther apart than LOW_DEAD_NEAR[1]), no more than 15 of the 120 runs more than 5 cm past the horse rule (gauge.js horseRule) after the pose he dies in and none more than 14 cm, and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (step 8 part 6, held at 40 fps and more alone: his far leg through the procedural horse\'s barrel, 67 runs over 5 cm, 29 over 10, up to 13.8 cm)', () => {
  seeded(46602, () => {
    let all = { m: -Infinity };
    let deep = { m: -Infinity };
    let over = 0;
    let runs = 0;
    for (const [dt, pace] of [[1 / 30, 1], [DT, 2]]) {
      for (const ground of ['flat', 'across']) {
        for (const speed of [12, 6, 3]) {
          for (const [blowAt, seed] of [0.033, 0.067, 0.1, 0.133, 0.167].flatMap((x) => [[x, 46572], [x, 46571]])) {
            const name = `lowest, ${pace === 1 ? '30 fps' : 'every second 60 Hz step'}, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
            const h = GROUNDS[ground];
            const { battle, a, k, h: horse } = thrown(speed, { h, id: 4, seed });
            const p = a.throwPlan;
            // (his poses as far apart before his throw as in it: Agent.poseGap)
            a.poseGap = dt * pace;
            let launch = null;
            let first = true;
            const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
            const rows = [];
            for (let n = 0; n < Math.round(1.3 / dt); n++) {
              const t = (n + 1) * dt;
              step(battle, dt, () => {
                if (a.alive && Math.abs(t - blowAt) < dt / 2) a.takeDamage(1000, k, 'cut', {});
              });
              if ((n + 1) % pace) continue;
              a.animate(dt * pace);
              a.rig.root.updateMatrixWorld(true);
              const gaps = pairGaps(limbsOf(a), horsePartsPosed(horse));
              if (!launch && t >= p.ts - 1e-9) launch = gaps;
              if (a.alive) continue;
              rows.push({ t, y: lowLegOver(a, h) });
              if (!launch) continue;
              if (first) first = false;
              else horseRule(launch, gaps, t - p.ts, rule);
            }
            assert.ok(!a.alive, `${name}: dead`);
            const m = Math.max(rule.into, rule.deeper, rule.late);
            runs++;
            if (m > 0.05) over++;
            if (m > deep.m) deep = { m, name, rule };
            const w = worstKick(rows);
            if (w.m > all.m) all = { ...w, name };
          }
        }
      }
    }
    assert.ok(over <= 15, `${over} of ${runs} runs more than 5 cm past the horse rule`);
    assert.ok(deep.m <= 0.14, `${deep.name}: into the horse ${deep.rule.into.toFixed(3)} m, deeper ${deep.rule.deeper.toFixed(3)}, still in ${deep.rule.late.toFixed(3)}`);
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});

test('the procedural body dead as his horse dies under him or as he leaves its saddle (a blow at 0.008 to 0.142 s; 12, 9 and 6 m/s; flat ground and a 13° slope up, down and across), posed every frame at a steady 30 fps, every second step of 1/60 s or at an uneven 30 fps (after 4, 4, 4, 5, 4, 4, 3 and 4 steps of 1/120 s in turn): his far leg held out of the dying horse (LOW_DEAD_NEAR[1]), pushed out of it no more than LOW_DEAD_NEAR[0] s\'s turn a pose and its sole rising over the ground no faster than LOW_DEAD_RISE (Agent.lowLegRise), no sole, ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (pushed a pose\'s turn up to LOW_DEAD_NEAR[0] s\'s alone: a sole up 10.3 cm and down 12.3; a whole pose\'s turn: up 13.4 and down 11.9; step 8 part 6, not held at 30 fps: 1.5 cm)', () => {
  seeded(46603, () => {
    let all = { m: -Infinity };
    const SOLE = new THREE.Vector3(0, -0.9, 0);
    for (const [label, dt, gaps] of [['30 fps', 1 / 30, [1]], ['every second 60 Hz step', DT, [2]], ['an uneven 30 fps', 1 / 120, [4, 4, 4, 5, 4, 4, 3, 4]]]) {
      for (const ground of ['flat', 'up', 'down', 'across']) {
        for (const speed of [12, 9, 6]) {
          for (const [blowAt, seed] of [0.008, 0.025, 0.042, 0.058, 0.075, 0.092, 0.108, 0.125, 0.142].flatMap((x) => [[x, 46604], [x, 46605]])) {
            const h = GROUNDS[ground];
            const { battle, a, k } = thrown(speed, { h, id: 4, seed });
            // (his poses as far apart before his throw as in it: Agent.poseGap)
            a.poseGap = (dt * gaps.reduce((s, x) => s + x, 0)) / gaps.length;
            const rows = [];
            let since = 0;
            let g = 0;
            let hit = false;
            for (let n = 0; n < Math.round(1.2 / dt); n++) {
              const t = (n + 1) * dt;
              step(battle, dt, () => {
                if (a.alive && !hit && t >= blowAt - 1e-9) {
                  hit = true;
                  a.takeDamage(1000, k, 'cut', {});
                }
              });
              if (++since < gaps[g % gaps.length]) continue;
              a.animate(since * dt);
              since = 0;
              g++;
              a.rig.root.updateMatrixWorld(true);
              if (a.alive) continue;
              // (his ankles and knees, then his soles, over the ground)
              const y = lowLegOver(a, h);
              for (const leg of [a.rig.legL, a.rig.legR]) {
                const v = SOLE.clone().applyMatrix4(leg.matrixWorld);
                y.push(v.y - h(v.x, v.z));
              }
              rows.push({ t, y });
            }
            assert.ok(!a.alive, 'dead');
            const w = worstKick(rows);
            if (w.m > all.m) all = { ...w, name: `lowest, ${label}, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}` };
          }
        }
      }
    }
    assert.ok(all.m <= 0.1, `${all.name}: ${[...KICK_POINTS, 'left sole', 'right sole'][all.i]} kicked up ${(all.up * 100).toFixed(1)} cm and down ${(all.down * 100).toFixed(1)} cm at ${all.t.toFixed(3)} s`);
  });
});

test('dead in his throw as his horse dies under him (struck as thrown.mjs --kgrid strikes, in his throw\'s 8th or 10th step; 3 m/s; 13° slopes eight ways), posed every 60 Hz step: a leg the dying horse let go, turned up out of the ground (SkinnedHuman.looseFoot) as high as it lies but for THROWN_DEAD_DEEP[0], the feet\'s lift after it taking it the rest of the way at its rate, its thigh turning no more than 0.005 rad a frame over THROWN_DEAD_RATE (14 rad/s: 0.233 rad a 60 Hz frame) (turned up as high as it lies at 60 Hz too: 0.262 rad, in 8 of the 32 runs)', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g13 = Math.tan((13 * Math.PI) / 180);
  seeded(46610, () => {
    warmDeath(46610);
    let worst = { v: -Infinity };
    for (let dir = 0; dir < 8; dir++) {
      const ang = (dir / 8) * 2 * Math.PI;
      const h = (x, z) => g13 * (x * Math.sin(ang) + z * Math.cos(ang));
      for (const [yaw, seed] of [[0.5, 46611], [2.1, 46612]]) {
        for (const blowAt of [8 / 60, 10 / 60]) {
          const { a, rows } = struckThrow(3, { h, yaw, blowAt, gaps: [1], seed });
          assert.ok(!a.alive, 'dead');
          for (let j = 1; j < rows.length; j++) {
            for (let i = 0; i < 2; i++) {
              if (!rows[j].loose[i]) continue;
              const v = rows[j].q[i].angleTo(rows[j - 1].q[i]) / (rows[j].n - rows[j - 1].n);
              if (v > worst.v) worst = { v, name: `his ${['left', 'right'][i]} thigh, the slope ${dir}/8 of a turn, yaw ${yaw}, a blow at ${blowAt.toFixed(3)} s, step ${rows[j].n}` };
            }
          }
        }
      }
    }
    assert.ok(worst.v <= 14 / 60 + 0.005, `${worst.name}: turned ${worst.v.toFixed(3)} rad in a 60 Hz frame`);
  });
});

// (the procedural legs' turns from one pose to the next turning back, both
// over 0.1 rad: a flick (thrown.mjs deadLegFlicks, look.mjs's rule); how
// many in the poses `qs` (each pose: both legs' turns on the hips))
function lowFlicks(qs) {
  let n = 0;
  const w = [new THREE.Vector3(), new THREE.Vector3()];
  const v = new THREE.Vector3();
  for (let j = 1; j < qs.length; j++) {
    for (let b = 0; b < 2; b++) {
      const q = qs[j][b].clone().multiply(qs[j - 1][b].clone().invert());
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      v.set(q.x, q.y, q.z);
      const s = v.length();
      v.multiplyScalar(s > 1e-12 ? (2 * Math.atan2(s, q.w)) / s : 0);
      if (j > 1 && v.length() > 0.1 && w[b].length() > 0.1 && v.dot(w[b]) < 0) n++;
      w[b].copy(v);
    }
  }
  return n;
}

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (a blow at 0.008 to 0.25 s; 12, 9, 6 and 3 m/s; flat ground and a 13° slope up, down and across), posed every step until he dies and 2 and 4 steps apart in turn since, or 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2, or at 30 fps (every second step) until he dies and every 3rd step since (the camera moving off, the frame rate falling): no more than 2 of each\'s 384 deaths with his legs flicking (a leg turned over 0.1 rad from one pose to the next and over 0.1 rad back the next, 3 times and more a death: thrown.mjs deadLegFlicks), and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (his limit decided as he died, LOW_DEAD_NEAR, his legs let go for good at the second frame in a row longer than it: Agent.lieRig. One limit for all, 35 ms, posed every step until he died and his legs held on through his long poses since: 9 and 44 such deaths; with his limit 35 ms never let go, at 30 fps until he died: 15; bfb06a3: 0, 1 and 0)', () => {
  seeded(46606, () => {
    for (const [label, before, gaps] of [
      ['every step until he dies, then 2 and 4 in turn', 1, [2, 4]],
      ['every step until he dies, then 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2', 1, [2, 2, 3, 4, 2, 3, 3, 2, 4, 2]],
      ['every second step until he dies, then every 3rd', 2, [3]],
    ]) {
      let flicking = 0;
      let all = { m: -Infinity };
      const names = [];
      for (const ground of ['flat', 'up', 'down', 'across']) {
        for (const speed of [12, 9, 6, 3]) {
          for (const blowAt of [0.008, 0.017, 0.033, 0.05, 0.067, 0.083, 0.1, 0.117, 0.133, 0.15, 0.2, 0.25]) {
            for (const seed of [46607, 46608]) {
              const name = `${label}, ${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
              const h = GROUNDS[ground];
              const { battle, a, k } = thrown(speed, { h, id: 4, seed });
              // (his poses as far apart before his throw as in it: Agent.poseGap)
              a.poseGap = before * DT;
              const qs = [];
              const rows = [];
              let since = 0;
              let g = 0;
              let hit = false;
              let alive = true;
              for (let n = 0; n < Math.round(2.2 / DT); n++) {
                const t = (n + 1) * DT;
                step(battle, DT, () => {
                  if (a.alive && !hit && t >= blowAt - 1e-9) {
                    hit = true;
                    a.takeDamage(1000, k, 'cut', {});
                  }
                });
                // (posed as he lives and in the step he dies in, then at
                // the gaps from the first)
                since++;
                if (since < (a.alive ? before : alive ? 1 : gaps[g % gaps.length])) continue;
                a.animate(since * DT);
                since = 0;
                if (!a.alive && !alive) g++;
                alive = a.alive;
                a.rig.root.updateMatrixWorld(true);
                if (a.alive) continue;
                qs.push([a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()]);
                rows.push({ t, y: lowLegOver(a, h) });
              }
              assert.ok(!a.alive, `${name}: dead`);
              if (lowFlicks(qs) >= 3) {
                flicking++;
                names.push(name);
              }
              const w = worstKick(rows);
              if (w.m > all.m) all = { ...w, name };
            }
          }
        }
      }
      assert.ok(flicking <= 2, `${label}: ${flicking} deaths flicking (${names.slice(0, 3).join('; ')})`);
      assert.ok(all.m <= 0.1, kickSaid(all));
    }
  });
});

test('the procedural body dead in its throw as his horse dies under him or as he leaves its saddle (a blow at 0.004 to 0.167 s; 12, 9, 6 and 3 m/s; flat ground and a 13° slope up, down and across), posed after 8, 8, 9 and 9 steps of 1/240 s in turn (33 and 37.5 ms frames, a 240 Hz screen at about 28 fps): his far leg held out of the dying horse through them (his limit LOW_DEAD_NEAR[1], a frame counted long for the let-go only past LOW_DEAD_LONG), no more than 45 of the 288 runs more than 10 cm past the horse rule (gauge.js horseRule) after the pose he dies in and none more than 16 cm, and no ankle or knee kicked up over 10 cm in a pose and down over 10 cm the next (let go at the second 37.5 ms frame in a row, the horse rolled onto his far leg as it fell from where it had held it: 112 runs, up to 20.8 cm; bfb06a3, never held, 84 runs, 13.8 cm)', () => {
  // (his run: the worst past the horse rule after the pose he dies in, and
  // the worst kick)
  const dt = 1 / 240;
  const gaps = [8, 8, 9, 9];
  const run = (ground, speed, blowAt, seed) => {
    const h = GROUNDS[ground];
    const { battle, a, k, h: horse } = thrown(speed, { h, id: 4, seed });
    const p = a.throwPlan;
    // (his poses as far apart before his throw as in it: Agent.poseGap)
    a.poseGap = (dt * gaps.reduce((s, x) => s + x, 0)) / gaps.length;
    let launch = null;
    let first = true;
    const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
    const rows = [];
    let since = 0;
    let g = 0;
    let hit = false;
    for (let n = 0; n < Math.round(1.3 / dt); n++) {
      const t = (n + 1) * dt;
      step(battle, dt, () => {
        if (a.alive && !hit && t >= blowAt - 1e-9) {
          hit = true;
          a.takeDamage(1000, k, 'cut', {});
        }
      });
      if (++since < gaps[g % gaps.length]) continue;
      a.animate(since * dt);
      since = 0;
      g++;
      a.rig.root.updateMatrixWorld(true);
      const pg = pairGaps(limbsOf(a), horsePartsPosed(horse));
      if (!launch && t >= p.ts - 1e-9) launch = pg;
      if (a.alive) continue;
      rows.push({ t, y: lowLegOver(a, h) });
      if (!launch) continue;
      if (first) first = false;
      else horseRule(launch, pg, t - p.ts, rule);
    }
    assert.ok(!a.alive, 'dead');
    return { m: Math.max(rule.into, rule.deeper, rule.late), rule, kick: worstKick(rows) };
  };
  seeded(46609, () => {
    // (a death first, not looked at, so that this test draws the same
    // numbers alone as in the suite: warmDeath's; each run seeded as his
    // horse is killed)
    run('flat', 12, 0.05, 46572);
    let all = { m: -Infinity };
    let deep = { m: -Infinity };
    let over = 0;
    let runs = 0;
    for (const ground of ['flat', 'up', 'down', 'across']) {
      for (const speed of [12, 9, 6, 3]) {
        for (const blowAt of [0.004, 0.017, 0.033, 0.05, 0.067, 0.083, 0.1, 0.133, 0.167]) {
          for (const seed of [46572, 46571]) {
            const name = `${ground} ${speed} m/s, a blow at ${blowAt}, seed ${seed}`;
            const { m, rule, kick } = run(ground, speed, blowAt, seed);
            runs++;
            if (m > 0.1) over++;
            if (m > deep.m) deep = { m, name, rule };
            if (kick.m > all.m) all = { ...kick, name };
          }
        }
      }
    }
    assert.ok(over <= 45, `${over} of ${runs} runs more than 10 cm past the horse rule`);
    assert.ok(deep.m <= 0.16, `${deep.name}: into the horse ${deep.rule.into.toFixed(3)} m, deeper ${deep.rule.deeper.toFixed(3)}, still in ${deep.rule.late.toFixed(3)}`);
    assert.ok(all.m <= 0.1, kickSaid(all));
  });
});
