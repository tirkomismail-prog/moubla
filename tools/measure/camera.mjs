// The player's camera (stage 4.6, step 6, docs/soldiers-plan.md "Камера
// гравця"), measured in Node without a browser: the game's
// Battle.prototype.updateCamera (and onDeath, toggleMount, cycleSpectate,
// cameraAimPoint; camera.js where the tree has it) on a stub battle whose
// agents, horses, grid and separation are the game's (as tests/thrown.test.js
// and tools/measure/thrown.mjs stub it), the player's frames as
// Battle.frame runs them: at most 0.05 s, two steps of the simulation over
// 0.025 s, then updateCamera once with the frame's time.
//
// Sets of cases (--set, `std` by default; `all` every one):
// - std: his horse killed under him at 0, 3, 6, 12, 14 and 17 m/s on flat
//   ground; at 12 m/s down, up and across the 13 degree slope, 6 m/s down;
//   with a tree 2.5 m ahead (and down the slope at 9, 12 and 14 m/s), a
//   rider beside him, the mouse turning, the horse
//   turning on the rein or speeding up, a 5 cm push just before (separation),
//   a rider veering into him (his separation's contact 1 to 2 frames before
//   it), rows of trees beside his way from 6 m behind to 6 m ahead. Killed in
//   the saddle at 0, 6, 12, 14 and 17 m/s, on the slopes, with the mouse or
//   the rein turning, pushed, crowded, by the rows of trees. Killed thrown
//   0.3, 0.6 s into it (before te: falls.js planThrownFall), 0.95, 1.0, 1.2 s
//   (te on); killed by the 5 hit points as he lands at 12 and 6 m/s; killed
//   0.05 and 0.2 s after he is up; his horse and he killed in one step. Killed
//   on foot (the killer at his side, in front, behind; on the slope), walking,
//   by an arrow from 20 m, pushed, by the rows of trees. Dismounting and
//   mounting (Battle.toggleMount), killed or his horse killed 0.2 s after
//   dismounting, dismounting on the rein. Riding at 14 m/s and walking, no
//   event (the camera bit for bit as before);
// - sweep: 100 horse deaths and 100 killed in the saddle at 6 to 14 m/s
//   among 2 to 6 trees drawn 1 to 10 m ahead, 1.3 to 4 m aside;
// - grid: thrown.mjs's 250 horse deaths drawn as it draws them (its seed
//   46501): 50 each on flat ground, a 13 degree slope, by trees and rocks
//   (2 to 6 within 0.8 to 5 m), by the map's edge, at 0 to 14 m/s, a dead
//   horse lying near in one of five, men where a full throw lands in one of
//   seven; 4.0, 3.9, 14, 15, 17 m/s, backing, a tree 2.5 m ahead, a ring of
//   trees; blows killing him 0.05 to 1.25 s into his throw on each ground,
//   the 5 hit points of his landing at 4 to 14 m/s, blows that do not kill;
//   the bench army's riders; a crowd about;
// - kgrid: thrown.mjs --kgrid's deaths in the throw: a blow every 0.05 s
//   from te to its end (and before te, at it, after it, up again) by a man
//   from eight sides or an arrow, flat and 13 degrees, at 12, 6 and 3 m/s;
// - sgrid: saddle.mjs's 240 deaths in the saddle drawn as it draws them (its
//   seed 46401): flat, slope, trees and rocks, the map's edge, 0 to 14 m/s,
//   the blow from ahead, aside or behind, a dead horse near in one of five;
//   20 by the 5 hit points of a horse's death; 20 of the bench army's riders.
// Each at 30, 60 and 144 frames a second and on uneven frames (--rates;
// UNEVEN, its phase --phase; `spike`: one 0.05 s frame and then 0.004 s
// frames just before the event); --fine: the simulation in steps of 1/720 s
// at every rate, the camera every so many of them, against 60 Hz (the
// camera's own difference across rates).
//
// The gauges, from the event on while the camera is on him (`pre`: the two
// frames before it, where today's camera is his pos and any push shows):
// the point it follows (pivot, as camProbe gets it) over the ground under
// it and under his body (H, cm in a 60 Hz frame: the change a second over
// 60); the pivot's and the camera's own velocity change in a frame (m/s in
// a 60 Hz frame: the acceleration between the frames' middles over 60; the
// event's own frame apart, `ev`) and their kinks: an acceleration's change
// over at least 1/60 s more than KINK m/s^2 a 1/60 s; the distance (the
// filtered one camProbe gets, and the camera's from the pivot): from 10 to
// 90 % of its way and until within 5 cm of where it ends, up to his death
// (the summary's dist1090 over the changes of more than 2 m, the plan's 5.4
// -> 3.1 m and back), and from it until the camera leaves him (distDeath);
// the hold on his body once he is killed (how
// long; whether he lay then: fallT 1; the camera's jump then); his drawn
// pelvis and head in view (64 degrees, 16:9) and the lowest the pelvis comes
// on the screen (-1 its bottom edge); the line from the camera to his pelvis
// through a trunk or the dead horse (share of frames); the camera over the
// ground, off trunks and off the dead horse (its box on the ground, and
// in it as tall as it lies); the aim point
// (cameraAimPoint, while he can shoot) against the one it settles on, and
// when it is within 0.1 and 1 degree of it for good (aimSettled,
// aimSettled1); how
// many random numbers updateCamera drew. And over each set the worst at
// each rate.
//
// node tools/measure/camera.mjs [--root TREE] [--set std|sweep|grid|kgrid|sgrid|all] [--only a,b] [--rates 30,60,144,uneven] [--out F] [--fine] [--pitch P] [--phase N] [--time] [--medium] [--aims]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg('root') || path.join(HERE, '../..'));
const MEDIUM = process.argv.includes('--medium');
const ONLY = arg('only') ? new Set(arg('only').split(',')) : null;
const RATES = (arg('rates') || '30,60,144,uneven').split(',');
const PITCH = arg('pitch') != null ? Number(arg('pitch')) : 0.12;
const SETS = (arg('set') || 'std').split(',');
const OUT = arg('out');
const TIME = process.argv.includes('--time');
const FINE = process.argv.includes('--fine');
const PHASE = Number(arg('phase') || 0);
// (--aims: every frame's aim point kept in the output, to set one tree's
// against another's)
const AIMS = process.argv.includes('--aims');
const TIMES = {};
// an acceleration's change over 1/60 s past this (m/s^2) is a kink: the
// third-order S curve of the 1.2 m drop at 6/s changes it by 4.3 at most, a
// second-order spring at 4/s by 19 at once
const KINK = 8;

if (MEDIUM) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'dist/characters.js'), 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
}
const THREE = await import('three');
const ch = await import(`${ROOT}/src/battle/character.js`);
if (MEDIUM) await ch.loadCharacters();
const { Agent } = await import(`${ROOT}/src/battle/agent.js`);
const { Battle } = await import(`${ROOT}/src/battle/battle.js`);
const CM = fs.existsSync(`${ROOT}/src/battle/camera.js`) ? await import(`${ROOT}/src/battle/camera.js`) : null;
const G = await import(path.join(HERE, '../../src/battle/gauge.js'));
const { mulberry32 } = await import(`${ROOT}/src/core/rng.js`);
const { stature: statureOf } = await import(`${ROOT}/src/battle/stature.js`);
const { slideAt, slideTurn } = await import(`${ROOT}/src/battle/falls.js`);

// ---- the stub battle --------------------------------------------------------------------------------

const SIZE = 256;
const LIM = SIZE / 2 - 2;
const SLOPE = Math.tan((13 * Math.PI) / 180);
function makeBattle(h, obstacles) {
  const terrain = {
    type: 'plains',
    size: SIZE,
    half: SIZE / 2,
    obstacles,
    heightAt: h,
    walkable(x0, z0, x1, z1) {
      if (Math.abs(x1) > LIM || Math.abs(z1) > LIM) return false;
      const d = Math.hypot(x1 - x0, z1 - z0) || 1e-3;
      return Math.abs(h(x1, z1) - h(x0, z0)) / d <= 1.25;
    },
  };
  const b = {
    terrain,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 1500),
    gfx: { standard: MEDIUM },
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
    camYaw: 0,
    camPitch: PITCH,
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
        o.userData.prop = null;
      },
      toWorld() {},
    },
    hud: { message() {}, centerMsg() {}, showHint() {} },
    fx: { spawn() {} },
    sound() {},
    // (a couched lance hits no one here)
    resolveCouch() {},
    areEnemies: (a, c) => !!a && !!c && a.team !== c.team,
    groupOf: () => ({ order: 'hold' }),
  };
  for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump', 'updateCamera', 'onDeath', 'toggleMount', 'cycleSpectate', 'cameraAimPoint']) b[m] = Battle.prototype[m];
  // (the camera's state where the tree has one: Battle's constructor)
  if (CM) b.cam = CM.camState();
  b.buildObstacleGrid();
  return b;
}
const RIDER = { weapons: ['sword_fine', 'lance'], shield: 'shield_heater', armor: 'padded', helmet: null, horse: 'courser' };
const FOOT = { weapons: ['sword_fine'], shield: 'shield_heater', armor: 'padded', helmet: null };
const ARMED = [
  { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' },
  { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' },
];
function agent(b, opts) {
  const a = new Agent(b, { stature: opts.isPlayer ? undefined : statureOf(opts.n || 3), ...opts });
  if (a.horse) a.horse.yaw = a.yaw = opts.yaw || 0;
  a.pos.y = b.terrain.heightAt(a.pos.x, a.pos.z);
  b.agents.push(a);
  return a;
}

// one step of the battle as Battle.step has it (no AI): `pre` before the
// soldiers act (where a blow or killHorse comes in Battle.step), `post`
// after they moved (where an arrow comes: Projectiles.update)
function step(b, dt, pre, post) {
  b.time += dt;
  b.rebuildGrid();
  if (pre) pre(dt);
  for (const a of b.agents) if (a.alive) a.updateAction(dt);
  for (const a of b.agents) {
    if (a.walk && a.alive) {
      a.pos.x += a.vel.x * dt;
      a.pos.z += a.vel.z * dt;
      a.pos.y = b.terrain.heightAt(a.pos.x, a.pos.z);
      continue;
    }
    a.integrate(dt);
  }
  b.rebuildGrid();
  b.separate();
  b.updateHorses(dt);
  if (post) post(dt);
}

// ---- the cases ---------------------------------------------------------------------------------------

const EVENT = 1.0; // s of riding or standing first
const AFTER = 3.0; // s followed after the event
const CASES = [];
const add = (set, name, o) => CASES.push({ set, name, v: 0, ground: 'flat', kind: 'horse', ...o });
// std
{
  const S = 'std';
  for (const v of [12, 6, 3, 0, 14, 17]) add(S, `horse${v}`, { v });
  for (const g of ['down', 'up', 'across']) add(S, `horse12${g}`, { v: 12, ground: g });
  add(S, 'horse6down', { v: 6, ground: 'down' });
  add(S, 'horse12tree', { v: 12, tree: 2.5 });
  // (down the slope, the tree stopping his dead horse: the camera, low over
  // the ground's edge behind him, passes over it as he is thrown on)
  for (const v of [9, 12, 14]) add(S, `horse${v}treeDown`, { v, tree: 2.5, ground: 'down' });
  add(S, 'horse12rider', { v: 12, rider: true });
  add(S, 'horse12turn', { v: 12, turn: 3 });
  add(S, 'horse12rein', { v: 12, rein: 1 });
  add(S, 'horse12accel', { v: 12, accel: true });
  add(S, 'horse12nudge', { v: 12, nudge: 0.05, push: true });
  add(S, 'horse12crowd', { v: 12, crowd: true, push: true });
  add(S, 'horse12crowd2', { v: 12, crowd: true, crowdAng: 0.25, crowdL: 4.58, push: true });
  add(S, 'horse12crowd3', { v: 12, crowd: true, crowdAng: 0.25, crowdL: 4.4, push: true });
  for (const v of [12, 6, 0, 14, 17]) add(S, `saddle${v}`, { kind: 'saddle', v });
  for (const g of ['down', 'up', 'across']) add(S, `saddle12${g}`, { kind: 'saddle', v: 12, ground: g });
  add(S, 'saddle12turn', { kind: 'saddle', v: 12, turn: -3 });
  add(S, 'saddle12rein', { kind: 'saddle', v: 12, rein: 1 });
  add(S, 'saddle12accel', { kind: 'saddle', v: 12, accel: true });
  add(S, 'saddle12nudge', { kind: 'saddle', v: 12, nudge: 0.05, push: true });
  add(S, 'saddle12crowd', { kind: 'saddle', v: 12, crowd: true, push: true });
  add(S, 'saddle12crowd2', { kind: 'saddle', v: 12, crowd: true, crowdAng: 0.25, crowdL: 4.58, push: true });
  for (const tt of [0.3, 0.6, 0.95, 1.0, 1.2]) add(S, `thrown12die${tt}`, { kind: 'thrownDie', v: 12, tt });
  add(S, 'thrown14die0.3', { kind: 'thrownDie', v: 14, tt: 0.3 });
  add(S, 'thrown3die1.0', { kind: 'thrownDie', v: 3, tt: 1.0 });
  add(S, 'land5', { kind: 'land5', v: 12 });
  add(S, 'land5slow', { kind: 'land5', v: 6 });
  add(S, 'upDie0.05', { v: 12, later: { at: 1.35, what: 'die' } });
  add(S, 'upDie0.2', { v: 12, later: { at: 1.5, what: 'die' } });
  add(S, 'both12', { kind: 'both', v: 12 });
  add(S, 'both3', { kind: 'both', v: 3 });
  add(S, 'foot', { kind: 'foot' });
  add(S, 'footFront', { kind: 'foot', from: 'front' });
  add(S, 'footBack', { kind: 'foot', from: 'back' });
  add(S, 'footSlope', { kind: 'foot', from: 'front', ground: 'down' });
  add(S, 'footWalk', { kind: 'footWalk' });
  add(S, 'footNudge', { kind: 'foot', nudge: 0.05, push: true });
  add(S, 'arrow', { kind: 'arrow' });
  add(S, 'horse12arrow', { v: 12, arrowHorse: true });
  add(S, 'saddle12arrow', { kind: 'saddle', v: 12, arrowRider: true });
  add(S, 'dismount', { kind: 'dismount' });
  add(S, 'mount', { kind: 'mount' });
  add(S, 'mountFar', { kind: 'mount', far: true });
  add(S, 'dismountRein', { kind: 'dismount', rein: 1 });
  add(S, 'dismountDie', { kind: 'dismount', later: { at: 0.2, what: 'die' } });
  add(S, 'dismountHorse', { kind: 'dismount', later: { at: 0.2, what: 'killMyHorse' } });
  for (const al of [-6, -4, -2, 0, 2, 4, 6]) {
    const trees = [-1.4, 1.4].map((lat) => [al, lat]);
    add(S, `horse12trees${al}`, { v: 12, trees });
    add(S, `saddle12trees${al}`, { kind: 'saddle', v: 12, trees });
    add(S, `foottrees${al}`, { kind: 'foot', trees });
  }
  add(S, 'ride14', { kind: 'steady', v: 14 });
  add(S, 'walk', { kind: 'steadyWalk' });
}
// sweep
{
  const R = mulberry32(777);
  for (let k = 0; k < 100; k++) {
    const v = [6, 8, 10, 12, 14][k % 5];
    const trees = [];
    const n = 2 + Math.floor(R() * 5);
    for (let i = 0; i < n; i++) {
      const al = 1 + R() * 9;
      let lat = (R() * 2 - 1) * 4;
      if (Math.abs(lat) < 1.3) lat = Math.sign(lat || 1) * 1.3;
      trees.push([al, lat]);
    }
    add('sweep', `sw${k}saddle${v}`, { kind: 'saddle', v, trees });
    add('sweep', `sw${k}horse${v}`, { v, trees });
  }
}
// grid: tools/measure/thrown.mjs's cases, drawn as it draws them
{
  const rnd = mulberry32(46501 + 1);
  const KINDS = ['flat', 'slope', 'trees', 'edge'];
  const trees = (c) => {
    const n = 2 + Math.floor(rnd() * 5);
    for (let k = 0; k < n; k++) {
      const rock = rnd() < 0.2;
      const r = rock ? 1.0 * (0.6 + rnd() * 0.6) : 0.35 * (0.8 + rnd() * 0.6);
      const d = r + 0.85 + rnd() * (5 - 0.85);
      const a = rnd() * 2 * Math.PI;
      c.obstacles.push([c.x + Math.sin(a) * d, c.z + Math.cos(a) * d, r]);
    }
  };
  const base = (i, kind, v) => {
    const c = { set: 'grid', name: `g${i}`, kind: 'horse', v, ground: kind === 'slope' ? 'slope' : 'flat', x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [], blows: [], men: [] };
    if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
    if (kind === 'trees') trees(c);
    if (kind === 'edge') {
      const off = 1 + rnd() * 5;
      c.x = LIM - off;
      c.z = (rnd() - 0.5) * 40;
      c.yaw = rnd() < 0.5 ? (rnd() < 0.5 ? 0 : Math.PI) : Math.PI / 2 + (rnd() - 0.5) * 0.6;
    }
    return c;
  };
  const g = [];
  for (let i = 0; i < 200; i++) {
    const c = base(i, KINDS[i % 4], (i * 7.31) % 14);
    if (i % 5 === 4) c.dead = { d: 1.5 + rnd() * 2.5, ang: rnd() * 2 * Math.PI, yaw: rnd() * 2 * Math.PI };
    if (i % 7 === 6) {
      const along = Math.min(6, 0.4 * c.v) * 0.234 + 0.875 * c.v * 0.4;
      for (const s of [1, -1]) c.men.push({ along, aside: 1.1 * s, walk: 0 });
    }
    g.push(c);
  }
  for (const v of [4.0, 3.9, 14, 15, 17, -2, 12, 12]) {
    const i = g.length;
    const c = base(i, 'flat', v);
    if (i === 206) c.obstacles.push([c.x + Math.sin(c.yaw) * 2.5, c.z + Math.cos(c.yaw) * 2.5, 0.4]);
    if (i === 207) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * 2 * Math.PI;
        const d = 2.2 + 1.6 * (k % 3);
        c.obstacles.push([c.x + Math.sin(a) * d, c.z + Math.cos(a) * d, 0.35]);
      }
    }
    g.push(c);
  }
  for (let k = 0; k < 4; k++) {
    for (const at of [0.05, 0.3, 0.6, 1.0, 1.25]) {
      const c = base(g.length, KINDS[k], 12);
      c.blows.push({ at, dmg: 1000 });
      g.push(c);
    }
  }
  for (const v of [4, 8, 12, 14]) {
    const c = base(g.length, 'flat', v);
    c.hp = 3;
    g.push(c);
  }
  {
    const c = base(g.length, 'flat', 12);
    for (const at of [0.05, 0.3, 0.6, 1.0]) c.blows.push({ at, dmg: 13 });
    g.push(c);
    const d = base(g.length, 'flat', 12);
    d.blows.push({ at: 0.5, dmg: 15, arrow: true });
    g.push(d);
  }
  for (let k = 0; k < 8; k++) {
    const c = base(g.length, 'flat', 11 + (k % 4));
    c.loadout = ARMED[k % 2];
    g.push(c);
  }
  for (let k = 0; k < 8; k++) {
    const c = base(g.length, 'flat', 11 + (k % 4));
    for (let m = 0; m < 5; m++) c.men.push({ along: 2 + rnd() * 8, aside: (rnd() - 0.5) * 5, walk: 0 });
    for (let m = 0; m < 4; m++) c.men.push({ along: 3 + rnd() * 7, aside: (m % 2 ? 1 : -1) * (2 + rnd() * 2), walk: (m % 2 ? -1 : 1) * (1 + rnd() * 1.5) });
    g.push(c);
  }
  for (const c of g) if (c.men.length) c.push = true;
  CASES.push(...g);
}
// kgrid: tools/measure/thrown.mjs --kgrid's deaths in the throw
{
  const rnd = mulberry32(46501 + 1);
  const KILLERS = [0, 45, 90, 135, 180, 225, 270, 315, 'arrow'];
  const KTIMES = [0.3, 0.6, 0.85, 0.9, 0.9 + 1 / 60, 0.92, 0.97, 1.02, 1.07, 1.12, 1.17, 1.22, 1.27, 1.3, 1.3 + 1 / 60, 1.4];
  let kn = 0;
  for (const kind of ['flat', 'slope']) {
    for (const v of [12, 6, 3]) {
      for (const side of KILLERS) {
        for (const at of KTIMES) {
          const c = { set: 'kgrid', name: `k${kn++}`, kind: 'horse', v, ground: kind === 'slope' ? 'slope' : 'flat', x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [], blows: [{ at, dmg: 1000, arrow: side === 'arrow' }], men: [], killer: side };
          if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
          CASES.push(c);
        }
      }
    }
  }
}
// sgrid: tools/measure/saddle.mjs's cases, drawn as it draws them
{
  const rnd = mulberry32(46401 + 1);
  const KINDS = ['flat', 'slope', 'trees', 'edge'];
  const BLOWS = ['front', 'side', 'behind'];
  const caseOf = (i, horseDeath, armed = false) => {
    const kind = armed ? 'flat' : KINDS[i % 4];
    const c = { set: 'sgrid', name: `s${i}${horseDeath ? 'h' : armed ? 'a' : ''}`, kind: 'saddle', v: (i * 7.31) % 14, from: BLOWS[i % 3], ground: kind === 'slope' ? 'slope' : 'flat', x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [], blows: [], men: [] };
    if (horseDeath || armed) c.v = 11 + (i % 4);
    if (horseDeath) c.kind = 'land5';
    if (armed) c.loadout = ARMED[i % 2];
    if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
    if (kind === 'trees') {
      const n = 2 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k++) {
        const rock = rnd() < 0.2;
        const r = rock ? 1.0 * (0.6 + rnd() * 0.6) : 0.35 * (0.8 + rnd() * 0.6);
        const d = r + 0.85 + rnd() * (5 - 0.85);
        const a = rnd() * 2 * Math.PI;
        c.obstacles.push([Math.sin(a) * d, Math.cos(a) * d, r]);
      }
    }
    if (!armed && i % 5 === 4) c.dead = { d: 1.5 + rnd() * 2.5, ang: rnd() * 2 * Math.PI, yaw: rnd() * 2 * Math.PI };
    if (kind === 'edge') {
      const off = 1 + rnd() * 5;
      c.x = LIM - off;
      c.z = (rnd() - 0.5) * 40;
      c.yaw = rnd() < 0.5 ? (rnd() < 0.5 ? 0 : Math.PI) : Math.PI / 2 + (rnd() - 0.5) * 0.6;
    }
    return c;
  };
  for (let i = 0; i < 200; i++) CASES.push(caseOf(i, false));
  for (let i = 0; i < 20; i++) CASES.push(caseOf(i, true));
  for (let i = 0; i < 20; i++) CASES.push(caseOf(i, false, true));
}

const UNEVEN = [0.016, 0.033, 0.007, 0.05, 0.021, 0.012, 0.045, 0.0167, 0.028, 0.009, 0.05, 0.05, 0.004];
const UNEVEN_FINE = [12, 24, 5, 36, 15, 9, 32, 12, 20, 6, 36, 36, 3];
function frameTimes(rate) {
  if (FINE) {
    let i = PHASE;
    if (rate === 'uneven') return () => UNEVEN_FINE[i++ % UNEVEN_FINE.length] / 720;
    return () => Math.round(720 / Number(rate)) / 720;
  }
  if (rate === 'spike') {
    let t = 0;
    return () => {
      const d = t > 0.9 && t < 0.95 ? 0.05 : t >= 0.95 && t < 0.99 ? 0.004 : 1 / 60;
      t += d;
      return d;
    };
  }
  if (rate === 'uneven') {
    let i = PHASE;
    return () => UNEVEN[i++ % UNEVEN.length];
  }
  const dt = 1 / Number(rate);
  return () => dt;
}

function groundOf(c, yaw) {
  if (c.ground === 'flat') return () => 0;
  // (down: the slope falls the way he rides; up: rises; across: to his
  // left; slope: its own way)
  const way = c.ground === 'slope' ? c.slopeDir : c.ground === 'down' ? yaw + Math.PI : c.ground === 'up' ? yaw : yaw + Math.PI / 2;
  const sx = Math.sin(way);
  const sz = Math.cos(way);
  return (x, z) => SLOPE * (x * sx + z * sz);
}

// the drawn body's points (gauge.js boneAt on the realistic body, the
// procedural rig's joints)
function bone(a, name, out = new THREE.Vector3()) {
  if (a.body) return G.boneAt(a, name, out);
  const r = a.rig;
  const o = { pelvis: r.hips, head: r.neck }[name];
  return out.setFromMatrixPosition(o.matrixWorld);
}

// a dead horse's lying box (falls.js DEAD_ACROSS, DEAD_ALONG) where it is
// drawn (along its slide, swung round as it falls: Battle.updateHorses; then
// where it lies, h.pos, h.yaw): the gap from (x, z) to it (m; less than 0
// inside)
const DEAD_ACROSS = [-0.65, 0.95];
const DEAD_ALONG = [-0.1, 1.4];
// (how tall it lies, as the line to his pelvis takes it: blocked)
const DEAD_TOP = 1;
function boxGap(h, x, z) {
  let yaw = h.yaw;
  let px = h.pos.x;
  let pz = h.pos.z;
  if (h.slideYaw !== undefined) {
    const w = slideAt(h.slideD, h.slideT, h.deadT);
    px = h.x0 + Math.sin(h.slideYaw) * w;
    pz = h.z0 + Math.cos(h.slideYaw) * w;
    yaw = h.slideYaw + slideTurn(h.slideTurn, h.deadT);
  }
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const rx = x - px;
  const rz = z - pz;
  const fd = h.fallDir || 1;
  const lat = rx * c - rz * s - fd * DEAD_ACROSS[0];
  const alg = rx * s + rz * c - DEAD_ALONG[0];
  const dx = Math.max(0, Math.abs(lat) - DEAD_ACROSS[1]);
  const dz = Math.max(0, Math.abs(alg) - DEAD_ALONG[1]);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(DEAD_ACROSS[1] - Math.abs(lat), DEAD_ALONG[1] - Math.abs(alg));
}
// the line from the camera to his pelvis: through a trunk (taken as tall),
// or through the dead horse's box lower than 1 m over the ground
function blocked(b, cam, pel, obstacles) {
  const dx = pel.x - cam.x;
  const dz = pel.z - cam.z;
  const L2 = dx * dx + dz * dz || 1e-9;
  for (const o of obstacles) {
    const t = Math.min(1, Math.max(0, ((o.x - cam.x) * dx + (o.z - cam.z) * dz) / L2));
    if (Math.hypot(cam.x + dx * t - o.x, cam.z + dz * t - o.z) < o.r) return true;
  }
  for (const h of b.deadHorses) {
    for (let k = 1; k < 20; k++) {
      const t = k / 20;
      const x = cam.x + dx * t;
      const z = cam.z + dz * t;
      const y = cam.y + (pel.y - cam.y) * t;
      if (y - b.terrain.heightAt(x, z) < 1.0 && boxGap(h, x, z) < 0) return true;
    }
  }
  return false;
}

function run(c, rate) {
  // (each run of the case strikes its blows afresh)
  if (c.blows) for (const bl of c.blows) bl.done = false;
  const yaw = c.yaw ?? 0.4;
  const h = groundOf(c, yaw);
  const obstacles = [];
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // (his right)
  const lx = fz;
  const lz = -fx;
  // (where the event is: c.x, c.z; he rides there from v s back)
  const ex = c.x || 0;
  const ez = c.z || 0;
  const x0 = ex - fx * c.v * EVENT;
  const z0 = ez - fz * c.v * EVENT;
  if (c.tree) obstacles.push({ x: ex + fx * c.tree, z: ez + fz * c.tree, r: 0.4 });
  if (c.trees) for (const [al, lat] of c.trees) obstacles.push({ x: ex + fx * al - fz * lat, z: ez + fz * al + fx * lat, r: 0.35 });
  if (c.obstacles) for (const [x, z, r] of c.obstacles) obstacles.push({ x, z, r });
  const b = makeBattle(h, obstacles);
  const random = Math.random;
  Math.random = mulberry32(46601);
  const mounted = !['foot', 'footWalk', 'arrow', 'steadyWalk'].includes(c.kind);
  const p = agent(b, { team: 0, x: x0, z: z0, yaw, isPlayer: true, loadout: mounted ? c.loadout || RIDER : FOOT });
  p.id = 7;
  b.player = p;
  b.camYaw = yaw;
  // (an ally 30 m off, whom the camera goes to; the killer by the event)
  const ally = agent(b, { team: 0, x: ex + 30, z: ez, yaw: 0, loadout: FOOT, n: 5 });
  ally.hp = ally.maxHp = 1e6;
  const kx = c.from === 'front' ? ex + fx * 1.5 : c.from === 'back' || c.from === 'behind' ? ex - fx * 1.5 : ex + lx * 3;
  const kz = c.from === 'front' ? ez + fz * 1.5 : c.from === 'back' || c.from === 'behind' ? ez - fz * 1.5 : ez + lz * 3;
  const killer = agent(b, { team: 1, x: kx, z: kz, yaw: 0, loadout: FOOT, n: 9 });
  killer.hp = killer.maxHp = 1e6;
  const archer = c.kind === 'arrow' || c.arrowHorse || c.arrowRider ? agent(b, { team: 1, x: ex + fx * 20 + lx * 6, z: ez + fz * 20 + lz * 6, yaw: 0, loadout: FOOT, n: 11 }) : null;
  if (c.rider) {
    const r = agent(b, { team: 0, x: x0 - fz * 2.2, z: z0 + fx * 2.2, yaw, loadout: RIDER, n: 4 });
    r.hp = r.maxHp = 1e6;
    r.horse.hp = r.horse.maxHp = 1e6;
  }
  let crowd = null;
  if (c.crowd) {
    const L = c.crowdL || 1.6;
    crowd = agent(b, { team: 0, x: x0 - Math.cos(yaw) * L, z: z0 + Math.sin(yaw) * L, yaw, loadout: RIDER, n: 4 });
    crowd.hp = crowd.maxHp = 1e6;
    crowd.horse.hp = crowd.horse.maxHp = 1e6;
  }
  // (a dead horse lying near: thrown.mjs's)
  if (c.dead) {
    const o = agent(b, { team: 0, x: ex + Math.sin(c.dead.ang) * c.dead.d, z: ez + Math.cos(c.dead.ang) * c.dead.d, yaw: c.dead.yaw, loadout: RIDER, n: 13 });
    o.horse.speed = 0;
    o.hp = 1e6;
    o.killHorse(null);
    if (o.throwPlan) o.throwPlan.on = false;
    o.setAction('idle');
    o.pos.set(1e4, 0, 1e4);
    b.agents.splice(b.agents.indexOf(o), 1);
    for (let k = 0; k < 40; k++) b.updateHorses(1 / 60);
  }
  // (men about: standing or walking across his way)
  const men = (c.men || []).map((m, j) => {
    const x = agent(b, { team: 0, x: ex + fx * m.along + lx * m.aside, z: ez + fz * m.along + lz * m.aside, yaw, loadout: FOOT, n: 20 + j });
    x.hp = x.maxHp = 1e6;
    x.walk = m.walk;
    x.vel.set(lx * m.walk, 0, lz * m.walk);
    return x;
  });
  void men;
  // (a mount: dismounted 0.3 s in, back on at the event; `far`: the horse
  // ridden 2.9 m off meanwhile)
  if (p.horse) p.horse.hp = p.horse.maxHp = 1e6;
  // (as many hit points as the case wants: thrown.mjs's blows on his own)
  if (c.kind === 'land5') p.hp = p.maxHp = 5;
  else if (c.hp != null) p.hp = c.hp;
  else if (!c.blows || !c.blows.length) p.hp = p.maxHp = 1e6;
  b.rebuildGrid();
  const nextDt = frameTimes(rate);
  const poseRandom = mulberry32(46602);
  // (the simulation's random numbers from here: the same in every run,
  // whatever building the men drew, three.js objects made the first time
  // and all)
  Math.random = mulberry32(46603);
  const rows = [];
  // (what separation and the trunks push him, when: Battle.separate,
  // collideObstacles)
  const pushes = [];
  const sep = b.separate;
  b.separate = function () {
    const x = p.pos.x;
    const z = p.pos.z;
    sep.call(this);
    const d = Math.hypot(p.pos.x - x, p.pos.z - z);
    if (d > 1e-4) pushes.push([b.time, d]);
  };
  const coll = b.collideObstacles;
  b.collideObstacles = function (a) {
    const x = a.pos.x;
    const z = a.pos.z;
    coll.call(this, a);
    const d = Math.hypot(a.pos.x - x, a.pos.z - z);
    if (a === p && d > 1e-4) pushes.push([b.time, d]);
  };
  let done = false;
  let deathAt = null;
  let liesAt = null;
  let eventAt = null;
  let dismounted = false;
  let nudged = false;
  let laterDone = false;
  let draws = 0;
  let arrowed = false;
  const riding = () => p.alive && p.horse && !done && !arrowed;
  const kill = (by, dtype) => p.die(by, dtype);
  const pre = (dt) => {
    // (riding on at his speed until the event; walking)
    if (riding() && (c.kind !== 'mount' || !dismounted)) {
      p.horse.speed = c.accel ? Math.min(c.v, 5.5 * (b.time + 1.2)) : c.v;
      if (!c.rein) p.horse.yaw = yaw;
    }
    if (c.rein && p.alive && p.horse && !done) p.ride.turn = c.rein;
    if (c.nudge && !nudged && b.time >= EVENT - 0.02 - 1e-9) {
      nudged = true;
      p.pos.x += lx * c.nudge;
      p.pos.z += lz * c.nudge;
    }
    if (crowd && crowd.alive && crowd.horse && !done) {
      crowd.horse.speed = c.v;
      crowd.horse.yaw = crowd.yaw = yaw + (c.crowdAng || 0.06);
    }
    if ((c.kind === 'footWalk' || c.kind === 'steadyWalk') && p.alive) {
      p.move.x = fx;
      p.move.z = fz;
      p.faceYaw = yaw;
    }
    if (c.kind === 'mount' && !dismounted && b.time >= 0.3) {
      dismounted = true;
      const hh = p.horse;
      b.toggleMount();
      // (the horse led off: back on it at the event from as far)
      if (c.far) {
        hh.pos.x += lx * 1.8;
        hh.pos.z += lz * 1.8;
      }
    }
    if (!done && !arrowed && eventAt == null && b.time >= EVENT - 1e-9 && c.kind !== 'thrownDie') {
      done = true;
      eventAt = b.time;
      if (c.kind === 'steady' || c.kind === 'steadyWalk') {
        done = false;
        return;
      }
      // (an arrow: after the soldiers moved, post)
      if (c.arrowHorse || c.arrowRider) {
        done = false;
        return;
      }
      if (c.kind === 'horse' || c.kind === 'land5') p.killHorse(killer);
      else if (c.kind === 'both') {
        p.killHorse(killer);
        kill(killer, 'cut');
      } else if (c.kind === 'saddle' || c.kind === 'foot' || c.kind === 'footWalk') kill(killer, 'cut');
      else if (c.kind === 'arrow') kill(archer, 'pierce');
      else if (c.kind === 'dismount' || c.kind === 'mount') b.toggleMount();
    }
    if (c.later && eventAt != null && !laterDone && b.time >= eventAt + c.later.at - 1e-9) {
      laterDone = true;
      if (c.later.what === 'die' && p.alive) kill(killer, 'cut');
      if (c.later.what === 'killMyHorse') {
        const hh = b.looseHorses[0];
        if (hh) hh.hp = 0;
      }
    }
    if (c.kind === 'thrownDie') {
      if (eventAt == null && b.time >= EVENT - 1e-9) {
        eventAt = b.time;
        p.killHorse(killer);
      } else if (!done && eventAt != null && p.throwPlan.now >= c.tt - 1e-9) {
        done = true;
        kill(killer, 'cut');
      }
    }
    // (thrown.mjs's blows, `at` s after his horse's death, by a man from
    // c.killer degrees about his throw's heading or an arrow)
    if (c.blows && eventAt != null && p.alive) {
      for (const bl of c.blows) {
        // (as thrown.mjs: in the step that begins `at` - dt into his throw)
        if (bl.done || b.time - eventAt + dt < bl.at - 1e-9) continue;
        bl.done = true;
        const tp = p.throwPlan;
        if (c.killer != null && tp) {
          const ang = c.killer === 'arrow' ? Math.PI / 4 : (c.killer * Math.PI) / 180;
          const d = c.killer === 'arrow' ? 20 : 1.2;
          const dx = Math.cos(ang) * tp.fx + Math.sin(ang) * tp.fz;
          const dz = Math.cos(ang) * tp.fz - Math.sin(ang) * tp.fx;
          killer.pos.set(p.pos.x + dx * d, 0, p.pos.z + dz * d);
          killer.pos.y = h(killer.pos.x, killer.pos.z);
        }
        p.takeDamage(bl.dmg, killer, bl.arrow ? 'pierce' : 'cut', bl.arrow ? {} : { push: [lx * 1.1, lz * 1.1] });
      }
    }
  };
  // (an arrow after the soldiers moved, as Projectiles.update has it)
  const post = () => {
    if ((c.arrowHorse || c.arrowRider) && eventAt != null && !done && !arrowed) {
      arrowed = true;
      done = true;
      if (c.arrowHorse) p.killHorse(archer);
      else kill(archer, 'pierce');
    }
  };
  try {
    while (b.time < EVENT + AFTER - 1e-9) {
      const dt = Math.min(nextDt(), 0.05);
      // (the mouse turning the camera c.turn rad/s from the event on)
      if (c.turn && eventAt != null) b.camYaw += c.turn * dt;
      const steps = FINE ? Math.round(dt * 720) : dt > 0.025 ? 2 : 1;
      for (let i = 0; i < steps; i++) {
        step(b, dt / steps, pre, post);
        if (!p.alive && deathAt == null) deathAt = b.time;
        if (!p.alive && liesAt == null && p.fallT >= 1) liesAt = b.time;
      }
      let seen = null;
      b.camProbe = (pivot, dist) => (seen = { pivot: pivot.clone(), dist, same: pivot });
      const rnd0 = Math.random;
      let n = 0;
      Math.random = () => {
        n++;
        return rnd0();
      };
      const t0 = TIME ? performance.now() : 0;
      const modeWas = b.cam ? b.cam.mode : 0;
      b.updateCamera(dt);
      if (TIME) {
        const us = (performance.now() - t0) * 1000;
        const phase = eventAt == null ? 'steady' : b.cam && modeWas !== b.cam.mode ? 'event' : b.cam && b.cam.still ? 'steady' : 'transient';
        (TIMES[phase] = TIMES[phase] || []).push(us);
      }
      Math.random = rnd0;
      draws += n;
      b.camera.updateMatrixWorld();
      // (the body posed as Battle.animateAgents poses it; with random
      // numbers of its own, so that the simulation draws the same at every
      // rate: --fine)
      const sim = Math.random;
      Math.random = poseRandom;
      for (const a of b.agents) if (a.alive || !a.settled) a.animate(dt);
      Math.random = sim;
      p.rig.root.updateMatrixWorld(true);
      const focus = b.camFocus !== undefined ? b.camFocus : p.alive ? p : b.camTarget;
      const pel = bone(p, 'pelvis');
      const head = bone(p, 'head');
      const np = pel.clone().project(b.camera);
      const nh = head.clone().project(b.camera);
      const cam = b.camera.position.clone();
      const inv = (q) => Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && q.z < 1;
      let trunk = Infinity;
      for (const o of obstacles) trunk = Math.min(trunk, Math.hypot(cam.x - o.x, cam.z - o.z) - o.r);
      let dead = Infinity;
      for (const dh of b.deadHorses) dead = Math.min(dead, boxGap(dh, cam.x, cam.z));
      // (and inside it as tall as it lies, DEAD_TOP: over it is not in it)
      const deadIn = dead < 0 ? Math.max(dead, cam.y - h(cam.x, cam.z) - DEAD_TOP) : dead;
      let aim = null;
      if (p.alive && p.action.s !== 'thrown') {
        const ap = b.cameraAimPoint();
        aim = [ap.x, ap.y, ap.z];
      }
      rows.push({
        t: b.time,
        dt,
        pivot: seen ? seen.pivot : null,
        pivotObj: seen ? seen.same : null,
        dist: seen ? seen.dist : null,
        cam,
        focus: focus === p ? 'player' : focus ? `a${focus.id}` : null,
        groundF: focus ? h(focus.pos.x, focus.pos.z) : 0,
        groundP: seen ? h(seen.pivot.x, seen.pivot.z) : 0,
        alive: p.alive,
        thrown: p.action.s === 'thrown',
        fallT: p.fallT,
        pelvisIn: inv(np),
        headIn: inv(nh),
        pelvisY: np.y,
        pelvisX: np.x,
        blocked: blocked(b, cam, pel, obstacles),
        camOver: cam.y - h(cam.x, cam.z),
        trunk,
        dead,
        deadIn,
        aim,
        pos: [p.pos.x, p.pos.y, p.pos.z],
        posV: new THREE.Vector3(p.pos.x, 0, p.pos.z),
        vel: new THREE.Vector3(p.vel.x, 0, p.vel.z),
        mode: b.cam ? b.cam.mode : 0,
        w: b.cam ? b.cam.w : null,
      });
    }
  } finally {
    Math.random = random;
  }
  return { rows, eventAt, deathAt, liesAt, draws, yaw, pushes };
}

// ---- the gauges --------------------------------------------------------------------------------------

const r3 = (x) => (x == null || !Number.isFinite(x) ? (x ?? null) : +x.toFixed(3));
// a path's velocity at the frames' middles and its acceleration between
// them: the most velocity change in a 60 Hz frame (|a| / 60) from frame i1
// on, and the most change of acceleration over at least 1/60 s (m/s^2 a
// 1/60 s) between accelerations from i1 on, the kinks past KINK
function motion(rows, key, i1, iEnd, skip = null) {
  const v = [];
  const a = [];
  for (let i = Math.max(1, i1 - 2); i < iEnd; i++) {
    const r = rows[i];
    const q = rows[i - 1];
    if (!r[key] || !q[key]) continue;
    v[i] = { t: r.t - r.dt / 2, x: (r[key].x - q[key].x) / r.dt, y: (r[key].y - q[key].y) / r.dt, z: (r[key].z - q[key].z) / r.dt };
    const u = v[i - 1];
    if (u) {
      const d = v[i].t - u.t;
      a[i] = { t: (v[i].t + u.t) / 2, x: (v[i].x - u.x) / d, y: (v[i].y - u.y) / d, z: (v[i].z - u.z) / d };
    }
  }
  let dv = 0;
  for (let i = i1; i < iEnd; i++) if (a[i] && !(skip && skip[i])) dv = Math.max(dv, Math.hypot(a[i].x, a[i].y, a[i].z) / 60);
  let jerk = 0;
  let kinks = 0;
  for (let i = i1 + 1; i < iEnd; i++) {
    if (!a[i] || (skip && (skip[i] || skip[i - 1] || skip[i - 2]))) continue;
    // (the acceleration at least 1/60 s before, from i1 on)
    let j = i - 1;
    while (j > i1 && a[j] && a[i].t - a[j].t < 1 / 60 - 1e-9) j--;
    if (!a[j] || a[i].t - a[j].t < 1 / 60 - 1e-9) continue;
    const k = (Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y, a[i].z - a[j].z) / (a[i].t - a[j].t)) * (1 / 60);
    if (k > KINK) kinks++;
    jerk = Math.max(jerk, k);
  }
  return { dv, jerk, kinks };
}

function measure(c, res) {
  const { rows, eventAt, deathAt, liesAt } = res;
  const i0 = rows.findIndex((r) => r.t >= eventAt - 1e-9);
  // (the frames on him: until the camera follows someone else)
  let iSwitch = rows.length;
  for (let i = i0; i < rows.length; i++) {
    if (rows[i].focus !== 'player') {
      iSwitch = i;
      break;
    }
  }
  const out = { name: c.name };
  // the pivot's height over the ground under it and under his body
  let hP = 0;
  let hB = 0;
  for (let i = i0; i < iSwitch; i++) {
    const r = rows[i];
    const q = rows[i - 1];
    if (!r.pivot || !q || !q.pivot) continue;
    hP = Math.max(hP, Math.abs(r.pivot.y - r.groundP - (q.pivot.y - q.groundP)) / r.dt);
    hB = Math.max(hB, Math.abs(r.pivot.y - r.groundF - (q.pivot.y - q.groundF)) / r.dt);
  }
  out.hCm = r3((hP / 60) * 100);
  out.hBodyCm = r3((hB / 60) * 100);
  // the pivot's and the camera's motion from the event's frame on (where he
  // was pushed just before it, from two frames after it: the push shows in
  // those as it does today, the camera on his pos until then)
  // (pushed: the case has a push, or his pos's velocity changed by more
  // than the limit in the two frames before the event, a trunk's or
  // separation's push; those frames are today's camera on his pos)
  // (the last 0.05 s before it, three frames at least)
  let iPre = i0;
  while (iPre > 3 && (rows[iPre - 1].t > eventAt - 0.05 || i0 - iPre < 3)) iPre--;
  // (or something touching him: a trunk he slides along, a man, his pos
  // turning other than his velocity, Agent.vel, by more than 1.5 m/s^2)
  let touched = false;
  for (let i = Math.max(iPre, 3); i < i0; i++) {
    const r = rows[i];
    const q = rows[i - 1];
    const o = rows[i - 2];
    const ap = r.posV.clone().sub(q.posV).divideScalar(r.dt).sub(q.posV.clone().sub(o.posV).divideScalar(q.dt)).divideScalar((r.dt + q.dt) / 2);
    const av = r.vel.clone().sub(q.vel).divideScalar(r.dt);
    if (ap.distanceTo(av) > 1.5) touched = true;
  }
  // (pushed by separation or a trunk in the 0.05 s up to it)
  if (res.pushes.some(([t]) => t > eventAt - 0.05 - 1e-9 && t <= eventAt + 1e-9)) touched = true;
  out.touched = touched;
  const pushed = c.push || touched || motion(rows, 'pivot', iPre, i0).dv > 0.5;
  let i1 = i0;
  if (pushed) while (i1 < rows.length - 1 && rows[i1 - 2].t < eventAt - 1e-9) i1++;
  out.pushed = pushed;
  // (and on his pos again, up from his throw, where separation or a
  // trunk pushes it: today's camera too)
  const skip = [];
  {
    const v = [];
    for (let i = Math.max(1, i0 - 2); i < iSwitch; i++) {
      const r = rows[i];
      const q = rows[i - 1];
      v[i] = r.posV.clone().sub(q.posV).divideScalar(r.dt);
      if (v[i - 1]) {
        const acc = v[i].distanceTo(v[i - 1]) / ((r.dt + q.dt) / 2) / 60;
        if (acc > 0.5 && r.mode === 0) skip[i] = skip[i + 1] = skip[i - 1] = true;
      }
    }
  }
  out.skipped = skip.filter(Boolean).length;
  const mp = motion(rows, 'pivot', i1, iSwitch, skip);
  const mc = motion(rows, 'cam', i1, iSwitch, skip);
  out.dv = r3(mp.dv);
  out.jerk = r3(mp.jerk);
  out.kinks = mp.kinks;
  out.camDv = r3(mc.dv);
  out.camJerk = r3(mc.jerk);
  out.camKinks = mc.kinks;
  // (from the event's frame all the same; the two frames before it)
  out.dvAll = r3(motion(rows, 'pivot', i0, iSwitch).dv);
  out.camDvAll = r3(motion(rows, 'cam', i0, iSwitch).dv);
  out.preDv = r3(motion(rows, 'pivot', iPre, i0).dv);
  let camStep = 0;
  for (let i = i0; i < iSwitch; i++) camStep = Math.max(camStep, rows[i].cam.distanceTo(rows[i - 1].cam));
  out.camStep = r3(camStep);
  out.w = [...new Set(rows.slice(i0, iSwitch).map((r) => r3(r.w)))].slice(0, 4);
  // the distance: the one camProbe gets (the filtered distance the camera
  // stands at behind the pivot before the ground's edge, not the target it
  // goes for) and the camera's own from the pivot; up to the frame he is
  // killed (`dist`, `camDist`: the change his horse's death, his throw or
  // his mounting makes), and from it to the frame the camera leaves him
  // (`distDeath`: what the hold on his body does, cut off where it ends)
  const span = (vals, ts) => {
    const from = vals[0];
    const to = vals[vals.length - 1];
    if (Math.abs(to - from) < 0.05) return { from: r3(from), to: r3(to), s5: 0, s1090: 0 };
    let end = vals.length - 1;
    while (end > 0 && Math.abs(vals[end - 1] - to) <= 0.05) end--;
    const at = (f) => {
      const x = from + (to - from) * f;
      for (let k = 0; k < vals.length; k++) if ((to - from) * (vals[k] - x) >= 0) return ts[k];
      return ts[ts.length - 1];
    };
    return { from: r3(from), to: r3(to), s5: r3(ts[end] - ts[0]), s1090: r3(at(0.9) - at(0.1)) };
  };
  let iDeath = iSwitch;
  if (deathAt != null) {
    const k = rows.findIndex((r) => r.t >= deathAt - 1e-9);
    if (k >= 0 && k < iSwitch) iDeath = k;
  }
  const seg = rows.slice(Math.max(0, i0 - 1), Math.max(i0 + 1, iDeath));
  const ts = seg.map((r) => r.t);
  out.dist = span(seg.map((r) => r.dist), ts);
  out.camDist = span(seg.map((r) => r.cam.distanceTo(r.pivot)), ts);
  if (deathAt != null && iDeath < iSwitch) {
    const dseg = rows.slice(Math.max(0, iDeath - 1), iSwitch);
    out.distDeath = span(
      dseg.map((r) => r.dist),
      dseg.map((r) => r.t),
    );
  }
  // the hold on the dead body
  if (deathAt != null) {
    const sw = rows[iSwitch];
    out.death = r3(deathAt - eventAt);
    out.lies = liesAt == null ? null : r3(liesAt - deathAt);
    out.hold = sw ? r3(sw.t - deathAt) : null;
    out.holdLying = sw ? sw.fallT >= 1 - 1e-9 : null;
    // (did the camera leave him in the very frame he came to lie, or later)
    out.holdLate = sw && liesAt != null ? r3(sw.t - liesAt) : null;
    out.switchJump = sw && rows[iSwitch - 1] ? r3(sw.cam.distanceTo(rows[iSwitch - 1].cam)) : null;
  }
  // his body in view while the camera is on him
  const view = rows.slice(i0, iSwitch);
  out.pelvisIn = r3(view.filter((r) => r.pelvisIn).length / Math.max(1, view.length));
  out.headIn = r3(view.filter((r) => r.headIn).length / Math.max(1, view.length));
  out.pelvisYMin = r3(Math.min(...view.map((r) => r.pelvisY)));
  out.pelvisXMax = r3(Math.max(...view.map((r) => Math.abs(r.pelvisX))));
  out.blocked = r3(view.filter((r) => r.blocked).length / Math.max(1, view.length));
  // the camera's clearance
  const after = rows.slice(i0, iSwitch);
  out.camOverMin = r3(Math.min(...after.map((r) => r.camOver)));
  out.trunkMin = r3(Math.min(...after.map((r) => r.trunk)));
  out.deadHorseMin = r3(Math.min(...after.map((r) => r.dead)));
  out.deadHorseIn = r3(Math.min(...after.map((r) => r.deadIn)));
  // (one pivot object handed to camProbe all the way; the random numbers)
  out.pivotObjects = new Set(rows.map((r) => r.pivotObj).filter(Boolean)).size;
  out.draws = res.draws;
  // the aim point against the one it settles on (the last frame he can
  // shoot), and when it is within 0.1 degree of it for good
  const alive = rows.filter((r) => r.aim && r.t >= eventAt);
  if (alive.length > 2 && !c.turn) {
    const last = alive[alive.length - 1];
    const sy = Math.sin(res.yaw) * 0.45;
    const cy = Math.cos(res.yaw) * 0.45;
    const angOf = (r) => {
      const d1 = new THREE.Vector3(r.aim[0] - r.pos[0] - sy, r.aim[1] - r.pos[1] - 1.5, r.aim[2] - r.pos[2] - cy).normalize();
      const d2 = new THREE.Vector3(last.aim[0] - last.pos[0] - sy, last.aim[1] - last.pos[1] - 1.5, last.aim[2] - last.pos[2] - cy).normalize();
      return (d1.angleTo(d2) * 180) / Math.PI;
    };
    let most = 0;
    let mostAim = 0;
    for (const r of alive) {
      most = Math.max(most, angOf(r));
      mostAim = Math.max(mostAim, Math.hypot(r.aim[0] - last.aim[0], r.aim[2] - last.aim[2]) - Math.hypot(r.pos[0] - last.pos[0], r.pos[2] - last.pos[2]));
    }
    out.aimDeg = r3(most);
    out.aimM = r3(mostAim);
    let k = alive.length - 1;
    while (k > 0 && angOf(alive[k - 1]) <= 0.1) k--;
    out.aimSettled = r3(alive[k].t - eventAt);
    // (and within 1 degree for good)
    k = alive.length - 1;
    while (k > 0 && angOf(alive[k - 1]) <= 1) k--;
    out.aimSettled1 = r3(alive[k].t - eventAt);
    if (AIMS) out.aims = alive.map((r) => [r.t, ...r.aim, ...r.pos]);
  }
  return out;
}

// a run's pivot and camera against the 60 Hz run's at the same time after
// the event (the most, m; linear between the reference's frames)
function against(ref, res) {
  const R = ref.rows;
  const at = (t, key) => {
    let k = R.findIndex((r) => r.t >= t - 1e-9);
    if (k < 0) return null;
    if (k === 0) k = 1;
    const a = R[k - 1];
    const c = R[k];
    if (a.focus !== c.focus || !a[key] || !c[key]) return null;
    const f = (t - a.t) / (c.t - a.t);
    return a[key].clone().lerp(c[key], Math.min(1, Math.max(0, f)));
  };
  let piv = 0;
  let cam = 0;
  for (const r of res.rows) {
    const t = r.t - res.eventAt + ref.eventAt;
    if (r.t < res.eventAt || t > ref.eventAt + 2.5) continue;
    // (on the same man: the hold's end is a step's time apart at most)
    if (r.focus !== 'player' || R.find((x) => x.t >= t)?.focus !== 'player') continue;
    const p = at(t, 'pivot');
    const q = at(t, 'cam');
    if (!p || !q || !r.pivot) continue;
    piv = Math.max(piv, p.distanceTo(r.pivot));
    cam = Math.max(cam, q.distanceTo(r.cam));
  }
  return { pivot: r3(piv), cam: r3(cam) };
}

// (the first battle a process builds makes the three.js objects later ones
// share, each drawing a number for its UUID: one run and thrown away first,
// so that a case draws the same numbers alone as among the others)
run({ set: 'warm', name: 'warm', v: 12, ground: 'flat', kind: 'saddle' }, '60');
const results = [];
const t0 = performance.now();
for (const c of CASES) {
  if (!SETS.includes('all') && !SETS.includes(c.set)) continue;
  if (ONLY && !ONLY.has(c.name)) continue;
  const byRate = {};
  // (once first, thrown away: its men may make three.js objects that later
  // ones share, each drawing a random number, the first time)
  run(c, RATES[0]);
  for (const rate of RATES) byRate[rate] = run(c, rate);
  if (TIME) for (let k = 0; k < 20; k++) for (const rate of RATES) run(c, rate);
  const row = { set: c.set, name: c.name, rates: {} };
  for (const rate of RATES) {
    const m = measure(c, byRate[rate]);
    if (byRate['60'] && rate !== '60') m.vs60 = against(byRate['60'], byRate[rate]);
    row.rates[rate] = m;
  }
  results.push(row);
  if (c.set === 'std' || ONLY) {
    console.log(
      c.name.padEnd(18),
      RATES.map((rt) => {
        const x = row.rates[rt];
        return `${rt}: H ${x.hCm}/${x.hBodyCm} dv ${x.dv}(${x.dvAll}) j ${x.jerk} cam ${x.camDv}(${x.camDvAll}) cj ${x.camJerk} D ${x.dist.s1090} hold ${x.hold ?? '-'}${x.holdLying === false ? '!' : ''} in ${x.pelvisIn} y ${x.pelvisYMin}${x.vs60 ? ` vs60 ${x.vs60.pivot}/${x.vs60.cam}` : ''}`;
      }).join(' | '),
    );
  }
}
// the worst over each set at each rate
const summary = {};
for (const set of [...new Set(results.map((r) => r.set))]) {
  summary[set] = {};
  for (const rt of RATES) {
    const xs = results.filter((r) => r.set === set).map((r) => ({ name: r.name, ...r.rates[rt] }));
    const worst = (k, lo = false) => {
      let best = null;
      for (const x of xs) {
        const v = typeof k === 'function' ? k(x) : x[k];
        if (v == null || !Number.isFinite(v)) continue;
        if (!best || (lo ? v < best[0] : v > best[0])) best = [r3(v), x.name];
      }
      return best;
    };
    const held = xs.filter((x) => x.hold != null);
    summary[set][rt] = {
      n: xs.length,
      hCm: worst('hCm'),
      hBodyCm: worst('hBodyCm'),
      dv: worst('dv'),
      dvAll: worst('dvAll'),
      jerk: worst('jerk'),
      kinks: xs.reduce((s, x) => s + x.kinks, 0),
      camDv: worst('camDv'),
      camDvAll: worst('camDvAll'),
      camJerk: worst('camJerk'),
      camKinks: xs.reduce((s, x) => s + x.camKinks, 0),
      // (the plan's 5.4 -> 3.1 m and back: a change of more than 2 m before
      // any death; the others, partial or reversed, apart)
      dist1090: worst((x) => (x.dist.s1090 > 0 && Math.abs(x.dist.to - x.dist.from) > 2 ? x.dist.s1090 : null), true),
      dist1090Partial: worst((x) => (x.dist.s1090 > 0 && Math.abs(x.dist.to - x.dist.from) <= 2 ? x.dist.s1090 : null), true),
      distDeath1090: worst((x) => (x.distDeath && x.distDeath.s1090 > 0 ? x.distDeath.s1090 : null), true),
      held: held.length,
      holdMin: worst('hold', true),
      holdMax: worst('hold'),
      holdNotLying: held.filter((x) => !x.holdLying).length,
      holdLate: worst('holdLate'),
      pelvisOut: xs.filter((x) => x.pelvisIn < 1).length,
      pelvisIn: worst('pelvisIn', true),
      pelvisYMin: worst('pelvisYMin', true),
      blocked: worst('blocked'),
      blockedCases: xs.filter((x) => x.blocked > 0).length,
      camOverMin: worst('camOverMin', true),
      trunkMin: worst('trunkMin', true),
      deadHorseMin: worst('deadHorseMin', true),
      deadHorseIn: worst('deadHorseIn', true),
      draws: xs.reduce((s, x) => s + x.draws, 0),
      aimDeg: worst('aimDeg'),
      vs60pivot: worst((x) => (x.vs60 ? x.vs60.pivot : null)),
      vs60cam: worst((x) => (x.vs60 ? x.vs60.cam : null)),
    };
  }
}
for (const [set, s] of Object.entries(summary)) for (const [rt, x] of Object.entries(s)) console.log(`${set} ${rt}`, JSON.stringify(x));
if (TIME) {
  const med = (xs) => {
    const y = [...xs].sort((a, b) => a - b);
    return y[Math.floor(y.length / 2)];
  };
  console.log('updateCamera us/call', JSON.stringify(Object.fromEntries(Object.entries(TIMES).map(([k, v]) => [k, { n: v.length, median: +med(v).toFixed(3), p90: +[...v].sort((a, b) => a - b)[Math.floor(v.length * 0.9)].toFixed(3), max: +v.reduce((m, x) => (x > m ? x : m), 0).toFixed(2) }]))));
}
console.log(`${results.length} cases, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ root: ROOT, medium: MEDIUM, pitch: PITCH, fine: FINE, phase: PHASE, rates: RATES, summary, results }, null, 1));
