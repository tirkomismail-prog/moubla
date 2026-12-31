// Riders whose horses are killed under them (stage 4.6, step 5,
// docs/soldiers-plan.md "Скинутий вершник"), measured in Node without a
// browser: the game's Agent (killHorse, takeDamage, integrate, updateAction,
// die, animate) on a stub battle whose horses, grid and separation are the
// game's (Battle.prototype: addCorpseHorse, updateHorses, the trees' grid,
// rebuildGrid, nearby, separate, bump), the realistic body on the realistic
// horse (dist/characters.js, the medium preset) or the procedural ones
// (--low, the lowest preset).
//
// 250 horse deaths under living riders with a seed (--seed, 46501 by
// default; Math.random one stream of its own for each case):
// - ground (200): 50 on each ground, flat; a 13° slope (its way drawn); by
//   trees and rocks (2 to 6 within 0.8 to 5 m); by the map's edge (1 to 6
//   m from it, riding along it or at it); the horse at 0 to 14 m/s (i *
//   7.31 mod 14); a dead horse lying 1.5 to 4 m off in one case of five; a
//   man standing on either side where a full throw would land in one of
//   seven;
// - speed (8): 4.0, 3.9, 14, 15, 17 m/s, backing at 2 m/s, a tree 2.5 m
//   ahead at 12 m/s (the horse's slide cut short), a ring of 24 trees;
// - blows (26): at 12 m/s on each ground, a blow killing him 0.05, 0.3,
//   0.6, 1.0 and 1.25 s into his throw (20); the 5 hit points of his fall
//   killing him at 4, 8, 12 and 14 m/s (4); heavy blows that do not kill at
//   0.05, 0.3, 0.6 and 1.0 s, and an arrow at 0.5 s (2);
// - armed (8): the bench army's riders (a knight with his lance and shield,
//   a horse archer with his bow and shield) at 11 to 14 m/s;
// - crowd (8): at 11 to 14 m/s, nine men about: five standing on and by his
//   path, four walking across it.
// Each rides 20 frames first (60 Hz); then his horse is killed and he is
// followed frame by frame (60 Hz, a step each: updateAction, integrate,
// separate, updateHorses, as Battle.step; his body posed every frame) for
// 2.2 s.
//
// The gauges (each event; then their spread): how long he cannot act (from
// the horse's death until busy() is false, s); the throw's phases (the
// plan's: in the saddle, in the air, rolling and sliding (and how far, m),
// getting up; their sum); his path's length (pos, m), how far he is to the
// side of the horse's way as he lands and as he is up (m); his body
// (gauge.js limbsOf) against the dead horse as it slides and falls (drawn:
// horsePartsPosed) from as he leaves the saddle (gauge.js horseRule, its
// clock from then); the least gap from his body to it from his landing on
// (drawn, m), and from his pelvis to its body as the plan has it (m); the
// landing, the slide's end and where he is up against the living there then
// (m past their radius); his pos off his pelvis over the ground (m, from
// 0.05 s, and before); separation's move of him in a step once he is up
// (m, over 1 s); getting up: his feet planted (sole under 3 cm, ankle slower
// than 0.3 m/s) sliding (cm), the realistic body's knees planted too, the
// soles of the feet he stands on over the ground (cm; on the 13° slope
// apart), his pelvis under the ground; the root's jump as he is thrown
// (against the saddle's frames, cm and degrees) and as he dies in the throw
// (cm; degrees against the last frame alive turned on as it turned, and
// with his own spin) and where he lies then (under the ground,
// in a tree, on a dead horse, the rule of 4.5 on the slope, his things off
// him); a bone's turn in a 60 Hz frame (the medium preset), the procedural
// legs' in a 30 Hz frame; his lowest points under the ground (alive, and
// all through); what he holds (his weapon, his shield on his arm): its box's
// lowest corner over the ground (cm; each apart too) and how long it is
// under it (s), and its turn in the world in a 60 Hz frame from his leaving
// the saddle until he is up (rad, the most); the realistic body's elbows and
// knees (their joints' middles) over the ground (cm, the least); his body
// (limbsOf) into a tree's or a rock's trunk from 0.3 s on while he lives
// (cm, as saddle.mjs measures it); the horse:
// how far it slid along its way (m), whether it lies on ground he could
// walk on and off the trees (and how deep the deepest trunk is in its body
// as it lies, m), the side it lies on against the side he lands on (drawn),
// its root's jump as it dies (cm) and its change of step from frame to
// frame over its first 0.5 s (cm: its braking), its bones' turn in a frame in
// its first 0.3 s (rad), the procedural barrel's middle over the ground (m,
// the least and at the end); how long killHorse took and his pose a frame
// (us). The gauges are this tree's whatever tree runs (--root: the same
// instrument before and after; what needs a throw's plan is null before
// step 5). And what the simulation alone has of each case as one number
// (simDigest: the plan, each frame's pos, hp, action, the horse's place and
// the men's, how he lies), and of all of them: equal for two trees whose
// simulation is the same, whatever their poses.
//
// --kgrid (step 5 part 3): in place of these, a blow killing him every 0.05
// s from te to the end of his throw (and before te, a step before it, at it,
// in the throw's last step, a step after it, up again) by a man from eight
// sides about the throw's heading or an arrow, flat and on a 13° slope, at
// 12, 6 and 3 m/s; and turned off a tree, a dead horse, bodies or a ring of
// trees ahead of where he gets up. Its gauges a death (out.k, out.kb; by
// phase in summary.k: before te, from te on, up again): on his back or face
// as the simulation has it and as drawn, his head's way against the
// throw's heading (fallHeading's turn), his head's rise and his trunk's
// pitch up after his death, through upright, over his head, his trunk's
// turn about the upright beyond that turn, the root's jump, kink and turn
// at death (and the living throw's own kink) and the drawn pelvis' (the
// realistic pelvis bone, the procedural hips), bones' rate, dead feet and
// knees, points under the ground, the lying rules; the drawn hips' pitch
// up, the pelvis' rise, the skull's, neck's, chest's and pelvis' break of
// speed at death (and the living's before), how soon the pelvis and head go
// down, how far the pelvis and the skull come back up over their lowest
// since he died, the skull (limbsOf's capsule) at its deepest under the
// ground dead. --hz N (steps of 1/N s) and --pace N (his body posed every Nth step)
// for the same at other frame rates and levels of detail of poses; --gaps
// a,b,... (step 8 part 5) for uneven ones: his body posed after a steps,
// then b, ... in turn (from the first again in each case; their pops by the
// time, 0.1 s), as a battle with uneven frames poses those posed every frame
// or every second (character.js due).
// --kgrid --sweep: the blow in every step from the throw's first to te's in
// place of those times, and no turned cases: every moment of a death before
// te (Agent.thrownFallRoot), each a case.
// Dead in his throw (step 8 part 5): the same horse rule for his body dead
// (horseRule against the same gaps as he left the saddle) from his death on,
// until 1.3 s (horseIntoDead, horseDeeperDead, horseLateDead: the living's
// keys stay his alone) and to the end of the case (…All); the worst pair
// (his capsule / the horse's part), when (s after his death), how deep and
// how far past the rule (horseDeadWorst: b, of, afterS, t, depthCm, and his
// pelvis' capsule's gap and his pos against the horse's body as the plan has
// it then), how long any pair broke it (horseDeadBrokeS) and how deep the
// drawn horse has him in the last frame (horseDeadEndCm); his dead feet's
// rise counted from when the horse lets them go (tl + 0.1 s) or his death
// if later (deadFootRiseOffHorseCm); and, alive, how high his feet go over
// the ground from his leaving the saddle until the horse lets them go
// against as he left it (liveFootRiseCm: the living throw's far leg over
// the horse's back, to set the dead one's against).
// Dead in his throw (step 8 part 6), killed in his first step too: his
// ankles' fastest drop in a 60 Hz frame from his death on, in the world
// (deadAnkleDropCm: his body's own fall in it) and against their hips
// (deadAnkleHipDropCm: a limp leg falls 5.2 to 9 cm a frame at the most,
// character.js DEAD_LEG_FALL), that drop's speed-up from pose to pose
// (deadAnkleHipJerkCm, his body's turn in it), and his ankles and knees up
// over 10 cm in a pose and down over 10 cm the next (deadAnkleKicks,
// deadKneeKicks; the worst, the lesser of the two: …KickCm); the procedural
// body's ankle its sole here (LOW_LEG[1]), its knee LOW_LEG[0]. And his legs'
// bones turning back from one pose to the next, both turns over 0.1 rad
// (deadLegFlicks: their count; a flick, 3 and more a death, look.mjs's
// rule), against the dying horse's hold of his legs (SkinnedHuman.deadLegOut,
// Agent.lowDeadLegOut: DEAD_NEAR[1], LOW_DEAD_NEAR). --gap0 S: his body
// posed every S s while he lives and in the step he dies in (and his poses
// that far apart before his throw), the cadence asked (--pace, --gaps, its
// gaps from the first) only from that pose on: a body posed every frame near
// the camera as he dies (--gap0 0.0166667) whose poses then come farther
// apart (the camera moving off, the frame rate falling) (step 8 part 6, as
// first made: only his poses' time apart before his throw set so, posed at
// the cadence asked while he lived, its smoothed gap (poseGap) drifting to
// it before he died: a third or so of these deaths decided near). Step 8
// part 6's review also sweeps a late frame now and then inside the dying
// horse's hold (--gaps 1,1,1,1,1,1,1,3 on the medium preset, a 50 ms pose in
// eight; 1,1,1,1,1,1,1,2 and 3 on the lowest) and uneven 30 and 40 fps
// (--hz 120 --gaps 4,4,4,5,4,4,3,4; 3,3,3,4,3,3,2,3).
// Dead in his throw (step 8 part 7): his ankles' lowest over the ground from
// his death on, and which and when (deadFootLowCm, deadFootLowOf; the plan's
// limit 3 cm: deadFootUnder3, k.before footUnder3): a leg the dying horse
// let go, falling onto the ground as his body came down onto it
// (character.js looseFoot). And the procedural body's: the dying horse's
// hold of his legs as he died, how far apart his poses may come for it
// (lowHoldMs, ms: Agent's LOW_DEAD_NEAR, 25 posed at 40 fps and more, 35 at
// 30 fps, 0 not held; -1 held, on code from before part 7), when it let
// them go for good (lowLetGoS, s after his death; lowLetGo, how many), and
// his soles' fastest rise over the ground from a pose to the next of a leg
// it held, with his limit 35 ms, before te (lowHeldSoleRiseMs, m/s; over
// 2.05, lowHeldSoleRiseOver2: a leg held at 30 fps rising no faster than
// LOW_DEAD_RISE but for the horse's push and the ground's).
// --corner (step 8b): in place of these, horses killed riding into the
// map's corner (the last way left, falls.js cutThrow: no way of the throw
// on ground he could walk on all the way) and straight at its edge, 0.05 to
// 2.5 m from it, at 3, 6, 12 and 14 m/s; alive or killed 0.05, 0.3 and 0.6 s
// in. Each case's dead thighs (their capsules' lowest surface over the
// ground, cm: deadThighCm) and how far past the walkable limit he ends
// (endPastM), with the rest.
//
//   node tools/measure/thrown.mjs [--low] [--out FILE] [--seed N] [--root DIR] [--only i,j] [--grid | --kgrid [--sweep]] [--hz N] [--pace N | --gaps a,b,...] [--gap0 S]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg('root') || path.join(HERE, '../..'));
const LOW = process.argv.includes('--low');
const seed = Number(arg('seed')) || 46501;
const ONLY = arg('only') ? new Set(arg('only').split(',').map(Number)) : null;
const DUMP = arg('dump') ? new Set(arg('dump').split(',').map(Number)) : null;
const DUMP_DIR = process.argv[process.argv.indexOf('--dump') + 2] || '.';

if (!LOW) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(HERE, '../../dist/characters.js'), 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
}
const THREE = await import('three');
const ch = await import(`${ROOT}/src/battle/character.js`);
if (!LOW) await ch.loadCharacters();
const { Agent } = await import(`${ROOT}/src/battle/agent.js`);
const { Battle } = await import(`${ROOT}/src/battle/battle.js`);
const { BattleTerrain } = await import(`${ROOT}/src/battle/terrain.js`);
const G = await import(path.join(HERE, '../../src/battle/gauge.js'));
const { lowest } = await import(path.join(HERE, '../../src/battle/grips.js'));
const { mulberry32 } = await import(`${ROOT}/src/core/rng.js`);
const { stature: statureOf } = await import(`${ROOT}/src/battle/stature.js`);
const falls = await import(`${ROOT}/src/battle/falls.js`);
const STEP5 = !!falls.THROW;
// (the procedural body dead in his throw: whether the dying horse held each
// leg in the pose being made, as Agent.lowDeadLegOut answers (null: not
// looked at, his legs out of its reach or let go): runCase's fr.lowHeld,
// partTwo's lowHeldSoleRiseMs. Its answer only kept, nothing changed)
const LOW_HELD = [null, null];
if (Agent.prototype.lowDeadLegOut) {
  const out = Agent.prototype.lowDeadLegOut;
  Agent.prototype.lowDeadLegOut = function (o, ...rest) {
    const held = out.call(this, o, ...rest);
    LOW_HELD[o === this.rig.legR ? 1 : 0] = held > 0;
    return held;
  };
}
Math.random = mulberry32(seed);
const rnd = mulberry32(seed + 1);

// ---- the stub battle ----------------------------------------------------------------------------

const SIZE = 256;
const LIM = SIZE / 2 - 2;
const ground = { f: () => 0 };
const terrain = {
  type: 'plains',
  size: SIZE,
  half: SIZE / 2,
  obstacles: [],
  heightAt: (x, z) => ground.f(x, z),
  // (the tree's own terrain.js walkable, its limit size / 2 - 2: no fort
  // here)
  walkable: BattleTerrain.prototype.walkable,
};
const battle = {
  terrain,
  scene: new THREE.Scene(),
  camera: new THREE.PerspectiveCamera(),
  gfx: { standard: !LOW },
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
      const h = new THREE.Object3D();
      h.userData.prop = { geo };
      return h;
    },
    remove(h) {
      if (h.parent) h.parent.remove(h);
      h.userData.prop = null;
    },
    toWorld() {},
  },
  hud: { message() {} },
  fx: { spawn() {} },
  sound() {},
  onDeath(a) {
    this.corpses.push(a);
  },
  areEnemies: (a, b) => a.team !== b.team,
};
for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump']) battle[m] = Battle.prototype[m];
battle.camera.position.set(0, 1e4, 0);

// ---- the cases ------------------------------------------------------------------------------------

const KINDS = ['flat', 'slope', 'trees', 'edge'];
const ARMED = [
  { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' },
  { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' },
];
function trees(c, n0 = 2, n1 = 6) {
  const n = n0 + Math.floor(rnd() * (n1 - n0 + 1));
  for (let k = 0; k < n; k++) {
    const rock = rnd() < 0.2;
    const r = rock ? 1.0 * (0.6 + rnd() * 0.6) : 0.35 * (0.8 + rnd() * 0.6);
    const d = r + 0.85 + rnd() * (5 - 0.85);
    const a = rnd() * 2 * Math.PI;
    c.obstacles.push({ x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, r });
  }
}
function base(i, group, kind, v) {
  const c = { i, group, kind, v, x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [], blows: [], hp: null, men: [] };
  if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
  if (kind === 'trees') trees(c);
  if (kind === 'edge') {
    const off = 1 + rnd() * 5;
    c.x = LIM - off;
    c.z = (rnd() - 0.5) * 40;
    c.yaw = rnd() < 0.5 ? (rnd() < 0.5 ? 0 : Math.PI) : Math.PI / 2 + (rnd() - 0.5) * 0.6;
  }
  return c;
}
const cases = [];
for (let i = 0; i < 200; i++) {
  const c = base(i, 'ground', KINDS[i % 4], (i * 7.31) % 14);
  if (i % 5 === 4) c.dead = { d: 1.5 + rnd() * 2.5, ang: rnd() * 2 * Math.PI, yaw: rnd() * 2 * Math.PI };
  // (a man where a full throw would land, on either side)
  if (i % 7 === 6) {
    const along = Math.min(6, 0.4 * c.v) * 0.234 + 0.875 * c.v * 0.4;
    for (const s of [1, -1]) c.men.push({ along, aside: 1.1 * s, walk: 0 });
  }
  cases.push(c);
}
for (const v of [4.0, 3.9, 14, 15, 17, -2, 12, 12]) {
  const i = cases.length;
  const c = base(i, 'speed', 'flat', v);
  if (i === 206) c.obstacles.push({ x: c.x + Math.sin(c.yaw) * 2.5, z: c.z + Math.cos(c.yaw) * 2.5, r: 0.4 });
  if (i === 207) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const d = 2.2 + 1.6 * (k % 3);
      c.obstacles.push({ x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, r: 0.35 });
    }
  }
  cases.push(c);
}
for (let g = 0; g < 4; g++) {
  for (const at of [0.05, 0.3, 0.6, 1.0, 1.25]) {
    const c = base(cases.length, 'blows', KINDS[g], 12);
    c.blows.push({ at, dmg: 1000 });
    cases.push(c);
  }
}
for (const v of [4, 8, 12, 14]) {
  const c = base(cases.length, 'blows', 'flat', v);
  c.hp = 3;
  cases.push(c);
}
{
  const c = base(cases.length, 'blows', 'flat', 12);
  for (const at of [0.05, 0.3, 0.6, 1.0]) c.blows.push({ at, dmg: 13 });
  cases.push(c);
  const d = base(cases.length, 'blows', 'flat', 12);
  d.blows.push({ at: 0.5, dmg: 15, arrow: true });
  cases.push(d);
}
for (let k = 0; k < 8; k++) {
  const c = base(cases.length, 'armed', 'flat', 11 + (k % 4));
  c.loadout = ARMED[k % 2];
  cases.push(c);
}
for (let k = 0; k < 8; k++) {
  const c = base(cases.length, 'crowd', 'flat', 11 + (k % 4));
  for (let m = 0; m < 5; m++) c.men.push({ along: 2 + rnd() * 8, aside: (rnd() - 0.5) * 5, walk: 0 });
  for (let m = 0; m < 4; m++) c.men.push({ along: 3 + rnd() * 7, aside: (m % 2 ? 1 : -1) * (2 + rnd() * 2), walk: (m % 2 ? -1 : 1) * (1 + rnd() * 1.5) });
  cases.push(c);
}

// (--grid: in place of these, deaths at every moment of the throw for the
// dead body's gauges: a blow killing him every 0.05 s from 0.05 to 1.25 s,
// on flat ground and the 13° slope, at 12 and 6 m/s (100); the 5 hit points
// of his landing killing him, the same four (4))
if (process.argv.includes('--grid')) {
  cases.length = 0;
  for (const kind of ['flat', 'slope']) {
    for (const v of [12, 6]) {
      for (let n = 1; n <= 25; n++) {
        const c = base(cases.length, 'grid', kind, v);
        c.blows.push({ at: n * 0.05, dmg: 1000 });
        cases.push(c);
      }
      const c = base(cases.length, 'grid', kind, v);
      c.hp = 3;
      cases.push(c);
    }
  }
}

// (--kgrid, step 5 part 3: a blow killing him every 0.05 s from te to the
// end of the throw and some before and after, by killers from eight sides
// about the throw's heading (0 in front, 90 his left, 180 behind) and an
// arrow from 20 m front-left; flat and 13 degree slope; 12, 6 and 3 m/s
// (slid off); and turned by what lies ahead of where he gets up: a tree, a
// dead horse, bodies, a ring of trees with room only behind him. A blow
// `at` s lands in the step that begins at - 1/60 s into the throw (before
// that step moves it on): at 0.9 he dies a step before te (planThrownFall),
// at 0.9 + 1/60 at te exactly, at 1.3 in the throw's last step, at 1.3 +
// 1/60 up, a man on foot again)
const KILLERS = [0, 45, 90, 135, 180, 225, 270, 315, 'arrow'];
const KTIMES = [0.3, 0.6, 0.85, 0.9, 0.9 + 1 / 60, 0.92, 0.97, 1.02, 1.07, 1.12, 1.17, 1.22, 1.27, 1.3, 1.3 + 1 / 60, 1.4];
// (--sweep: a blow in every step of 1/hz s from the first to te's, 0.9 s)
const SWEEP = process.argv.includes('--sweep');
if (SWEEP) {
  const hz = Number(arg('hz')) || 60;
  KTIMES.length = 0;
  for (let n = 1; n <= Math.round(0.9 * hz); n++) KTIMES.push(n / hz);
}
if (process.argv.includes('--kgrid')) {
  cases.length = 0;
  let kn = 0;
  const only = arg('ktimes') ? arg('ktimes').split(',').map(Number) : KTIMES;
  for (const kind of ['flat', 'slope']) {
    for (const v of [12, 6, 3]) {
      for (const side of KILLERS) {
        for (const at of KTIMES) {
          const c = base(kn++, 'kgrid', kind, v);
          if (!only.some((x) => Math.abs(x - at) < 1e-6)) continue;
          c.blows.push({ at, dmg: 1000, arrow: side === 'arrow' });
          c.killer = side;
          cases.push(c);
        }
      }
    }
  }
  for (const v of SWEEP ? [] : [12, 3]) {
    for (const side of [0, 180]) {
      for (const at of [0.92, 1.07, 1.27]) {
        for (const ahead of ['tree', 'horse', 'bodies', 'treeBodies', 'ring']) {
          const c = base(kn++, 'kturn', 'flat', v);
          c.blows.push({ at, dmg: 1000 });
          c.killer = side;
          c.ahead = ahead;
          cases.push(c);
        }
      }
    }
  }
}

// (--corner, step 8b: horses killed riding into the map's corner (LIM,
// LIM), d m from both edges, their heading about its diagonal, or straight
// at its edge d m from it; alive, or killed 0.05, 0.3 or 0.6 s in)
if (process.argv.includes('--corner')) {
  cases.length = 0;
  let kn = 0;
  for (const v of [3, 6, 12, 14]) {
    for (const d of [0.05, 0.3, 0.6, 1, 1.5, 2, 2.5]) {
      for (const turn of [-0.6, -0.3, 0, 0.3, 0.6]) {
        for (const kill of [null, 0.05, 0.3, 0.6]) {
          const c = base(kn++, 'corner', 'flat', v);
          c.x = LIM - d;
          c.z = LIM - d;
          c.yaw = Math.PI / 4 + turn;
          if (kill != null) c.blows.push({ at: kill, dmg: 1000 });
          cases.push(c);
        }
      }
    }
    for (const d of [0.8, 1.2, 1.6, 2, 2.5]) {
      for (const turn of [-0.2, 0, 0.2]) {
        for (const kill of [null, 0.3]) {
          const c = base(kn++, 'edgeAt', 'flat', v);
          c.x = LIM - d;
          c.z = 0;
          c.yaw = Math.PI / 2 + turn;
          if (kill != null) c.blows.push({ at: kill, dmg: 1000 });
          cases.push(c);
        }
      }
    }
  }
}

function setGround(c) {
  if (c.kind === 'slope') {
    const g = Math.tan((13 * Math.PI) / 180);
    const sx = Math.sin(c.slopeDir);
    const sz = Math.cos(c.slopeDir);
    ground.f = (x, z) => g * (x * sx + z * sz);
  } else ground.f = () => 0;
  terrain.obstacles = c.obstacles;
  battle.buildObstacleGrid();
}

const v3 = () => new THREE.Vector3();
function bone(a, name, out = v3()) {
  if (a.body) return G.boneAt(a, name, out);
  const r = a.rig;
  const o = { pelvis: r.hips, head: r.neck, hand_l: r.handL, hand_r: r.handR }[name];
  if (o) return out.setFromMatrixPosition(o.matrixWorld);
  const leg = name === 'foot_l' ? r.legL : r.legR;
  return out.fromArray([0, -0.9, 0]).applyMatrix4(leg.matrixWorld);
}
const POINTS = ['head', 'pelvis', 'hand_l', 'hand_r', 'foot_l', 'foot_r'];
// (his legs' bones, a leg's in a row: the realistic thigh, calf and foot;
// the procedural legs: deadLegFlicks)
const LEG_BONES_MED = ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const legBones = (a) => (a.body ? LEG_BONES_MED.map((n) => a.body.bones[n]) : [a.rig.legL, a.rig.legR]);
// (a turn from q0 to q1, as a rotation vector (its axis times its angle),
// into `out`)
const TQ = [new THREE.Quaternion(), new THREE.Quaternion()];
function turnVec(q0, q1, out) {
  const q = TQ[0].copy(q1).multiply(TQ[1].copy(q0).invert());
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const sn = Math.hypot(q.x, q.y, q.z);
  return out.set(q.x, q.y, q.z).multiplyScalar(sn > 1e-12 ? (2 * Math.atan2(sn, q.w)) / sn : 0);
}
const TURNERS_MED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r'];
function turners(a) {
  if (a.body) return TURNERS_MED.map((n) => a.body.bones[n]);
  const r = a.rig;
  return [r.torso, r.neck, r.legL, r.legR, r.armL, r.armR];
}
function poseAll(a, dt = DT) {
  if (a.body) a.body.frameNo = 0;
  a.animate(dt);
  a.rig.root.updateMatrixWorld(true);
}
// (--hz N: steps of 1/N s, 60 by default; --pace N: his body posed (and
// measured) every Nth step of his throw, on by the time since: as a battle
// poses those far off, Battle.animateAgents)
const DT = 1 / (Number(arg('hz')) || 60);
const FRAMES = Math.round(2.2 / DT);
const PACE = Number(arg('pace')) || 1;
const GAPS = arg('gaps') ? arg('gaps').split(',').map(Number) : null;
const GAP0 = arg('gap0') ? Number(arg('gap0')) : 0;
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r3 = (x) => (x == null || !Number.isFinite(x) ? x ?? null : +x.toFixed(3));
// (the way a horse's root points about the upright: its forward along the
// ground, whatever its roll onto its side)
const HY = new THREE.Vector3();
const hyawOf = (h) => {
  HY.set(0, 0, 1).applyQuaternion(h.rig.root.quaternion);
  return Math.atan2(HY.x, HY.z);
};
// (the dead horse's body lying, in its frame: falls.js DEAD_ACROSS, DEAD_ALONG)
const DEAD_ACROSS = [-0.65, 0.95];
const DEAD_ALONG = [-0.1, 1.4];
function boxGap(h, cx, cz, x, z, fd, yaw = h.yaw) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const rx = x - cx;
  const rz = z - cz;
  const lat = rx * c - rz * s - fd * DEAD_ACROSS[0];
  const alg = rx * s + rz * c - DEAD_ALONG[0];
  const dx = Math.max(0, Math.abs(lat) - DEAD_ACROSS[1]);
  const dz = Math.max(0, Math.abs(alg) - DEAD_ALONG[1]);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(DEAD_ACROSS[1] - Math.abs(lat), DEAD_ALONG[1] - Math.abs(alg));
}
function slideAt(d, T, t) {
  if (!d || !(T > 0)) return 0;
  const x = t >= T ? 1 : t <= 0 ? 0 : t / T;
  return d * x * (2 - x);
}
// (a dead horse's way as it died and its swing round as it falls at t s,
// falls.js slideTurn; trees before part 2 of step 5: its yaw, none)
const wayOf = (h) => h.slideYaw ?? h.yaw;
const turnOf = (h, t) => (falls.slideTurn ? falls.slideTurn(h.slideTurn || 0, t) : 0);
// (a plan's numbers for the digest: its horse's swing round left out where
// there is none, so that a throw with none has the digest it had before)
const planVals = (q) => Object.entries(q).filter(([k, v]) => k !== 'hturn' || v !== 0).map(([, v]) => v).join(',');

// ---- step 5 part 2: the thrown body's pose, point by point --------------------------------------
// (each frame: his neck, head, chest, shoulders, hips, knees, elbows, wrists
// and ankles in the world; the realistic head's forward and up (its rest
// pose's, character.js t.headRestQ, turned as it is turned); the head's and
// the upper arms' capsules (gauge.js limbsOf) at their lowest over the
// ground. The procedural body's: its rig's joints, its knee and ankle half
// and all of its leg's length down, its head 0.185 m up its neck)
const LOW_LEG = [new THREE.Vector3(0, -0.45, 0), new THREE.Vector3(0, -0.9, 0)];
// (the helmets' looks the procedural head is gauged with, models.js
// helmetGeo; '' none)
const HEAD_LOOKS = ['', 'hood', 'fur', 'cap', 'nasal', 'spangen', 'kettle', 'spiked', 'great'];
const SKULL = new THREE.Vector3(0, 0.185, 0);
const HM = new THREE.Matrix4();
const HQ = new THREE.Quaternion();
const HV = new THREE.Vector3();
const HS = new THREE.Vector3();
let headAxes = null;
const gy = (p) => p.y - ground.f(p.x, p.z);
function bodyPoints(a, fr) {
  if (a.body) {
    const at = (n) => G.boneAt(a, n, v3());
    fr.neck = at('neck_01');
    fr.skull = fr.head;
    fr.chest = at('spine_03');
    fr.sh = [at('upperarm_l'), at('upperarm_r')];
    fr.hip = [at('thigh_l'), at('thigh_r')];
    fr.knee = [fr.calf_l, fr.calf_r];
    fr.elbow = [fr.lowerarm_l, fr.lowerarm_r];
    fr.wrist = [fr.hand_l, fr.hand_r];
    fr.ankle = [fr.foot_l, fr.foot_r];
    fr.knuck = [at('middle_01_l'), at('middle_01_r')];
    fr.hipUp = at('spine_01').sub(fr.pelvis).normalize();
    if (!headAxes) {
      const inv = a.body.t.headRestQ.clone().invert();
      headAxes = { f: new THREE.Vector3(0, 0, 1).applyQuaternion(inv), u: new THREE.Vector3(0, 1, 0).applyQuaternion(inv) };
    }
    HM.multiplyMatrices(a.body.object.matrixWorld, a.body.bones.head.matrixWorld).decompose(HV, HQ, HS);
    fr.headF = headAxes.f.clone().applyQuaternion(HQ);
    fr.headU = headAxes.u.clone().applyQuaternion(HQ);
    // (the pelvis bone's turn in the world as drawn)
    HM.multiplyMatrices(a.body.object.matrixWorld, a.body.bones.pelvis.matrixWorld).decompose(HV, HQ, HS);
    fr.pq = HQ.clone();
  } else {
    const r = a.rig;
    const w = (o, p) => (p ? p.clone().applyMatrix4(o.matrixWorld) : v3().setFromMatrixPosition(o.matrixWorld));
    fr.neck = w(r.neck);
    fr.skull = w(r.neck, SKULL);
    fr.chest = fr.neck;
    fr.sh = [w(r.armL), w(r.armR)];
    fr.hip = [w(r.legL), w(r.legR)];
    fr.knee = [w(r.legL, LOW_LEG[0]), w(r.legR, LOW_LEG[0])];
    fr.elbow = null;
    fr.hipUp = v3().set(0, 1, 0).applyQuaternion(r.hips.getWorldQuaternion(HQ));
    fr.pq = HQ.clone();
    fr.wrist = [fr.hand_l, fr.hand_r];
    fr.ankle = [fr.foot_l, fr.foot_r];
  }
  const low = (l, end) => (end ? gy(l.b) : Math.min(gy(l.a), gy(l.b))) - l.r;
  let head = Infinity;
  let shoulder = Infinity;
  let chest = Infinity;
  for (const l of fr.limbs) {
    if (l.name === 'head') head = Math.min(head, low(l));
    else if (l.name === 'upperarm_l' || l.name === 'upperarm_r') shoulder = Math.min(shoulder, gy(l.a) - l.r);
    else if (l.name === 'arm') shoulder = Math.min(shoulder, gy(l.a) - l.r);
    else if (l.name === 'spine_03' || l.name === 'trunk') chest = Math.min(chest, l.name === 'trunk' ? low(l, true) : low(l));
  }
  fr.headLow = head;
  fr.shoulderLow = shoulder;
  fr.chestLow = chest;
}
// (the bend of the joint at b, a to b to c: 0 straight, rad)
function bendOf(p, q, r) {
  const u = q.clone().sub(p).normalize();
  const w = r.clone().sub(q).normalize();
  return Math.acos(Math.max(-1, Math.min(1, u.dot(w))));
}
// (the line from p to q over the level, degrees)
function elev(p, q) {
  return (Math.asin(Math.max(-1, Math.min(1, (q.y - p.y) / Math.max(1e-6, p.distanceTo(q))))) * 180) / Math.PI;
}
const mid = (fr, k) => fr[k][0].clone().add(fr[k][1]).multiplyScalar(0.5);
// (his trunk's up (from the hips' middle to the neck), its front and its
// roll about its length: 0 his front facing down, +-90 on a side, +-180 on
// his back; null with the trunk nearly upright)
function trunkOf(fr) {
  const up = fr.neck.clone().sub(mid(fr, 'hip')).normalize();
  const s = fr.sh[1].clone().sub(fr.sh[0]);
  s.addScaledVector(up, -s.dot(up)).normalize();
  const front = new THREE.Vector3().crossVectors(up, s).normalize();
  let roll = null;
  if (Math.abs(up.y) <= 0.85) {
    const down = new THREE.Vector3(0, -1, 0);
    down.addScaledVector(up, -down.dot(up)).normalize();
    roll = (Math.atan2(new THREE.Vector3().crossVectors(front, down).dot(up), front.dot(down)) * 180) / Math.PI;
  }
  return { up, front, roll };
}
// (the hip's flexion: the thigh from the hip to the knee forward of the
// line down the trunk, in the plane of the trunk's up and front, degrees)
function hipFlex(fr, i, T) {
  const th = fr.knee[i].clone().sub(fr.hip[i]);
  return (Math.atan2(th.dot(T.front), -th.dot(T.up)) * 180) / Math.PI;
}
const unwrap = (xs) => {
  const u = [xs[0]];
  for (let j = 1; j < xs.length; j++) {
    let x = xs[j];
    while (x - u[j - 1] > 180) x -= 360;
    while (x - u[j - 1] < -180) x += 360;
    u.push(x);
  }
  return u;
};

// The part-3 gauges of a death (out.k): what the simulation has (on his
// back or face, the way his head goes against the throw's heading, where
// his pelvis lies from where he died), the drawn body as it lies (its
// trunk's roll: 0 face down, 180 on the back; the way its head goes), its
// trunk's pitch in the plane of its lean as he died (signed: down forward
// is up to 90) and its heading's travel about the upright.
const ANG = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const DEG = 180 / Math.PI;
function partThree(a, c, tp, frames, out) {
  const d = frames.findIndex((f) => !f.alive);
  if (d < 1 || !tp) return;
  const ref = frames[d - 1];
  const last = frames[frames.length - 1];
  const fwd = Math.atan2(tp.fx, tp.fz);
  const K = {};
  out.k = K;
  K.side = c.killer ?? null;
  K.ahead = c.ahead ?? null;
  K.tt = c.diedTT != null ? r3(c.diedTT) : null;
  // (by the moment of his throw the blow found him in: before te, from te
  // while still thrown, or up again; as Agent.die tells them)
  const tt = c.diedTT ?? ref.t;
  K.phase = c.diedOn === false || tt >= 1.3 - 1e-9 ? 'after' : tt < tp.te ? 'before' : 'rise';
  K.slow = tp.slow;
  K.simBack = a.fallDir > 0;
  K.variant = a.lie ? a.lie.variant : null;
  K.simHeadDeg = a.lie ? r3(ANG(Math.atan2(a.lie.dx, a.lie.dz) - fwd) * DEG) : null;
  K.fallTime = r3(a.fallTime);
  K.planned = !!(a.fallPlan && a.fallPlan.kind && a.fallPlan.thrown);
  if (a.lie && c.diedPos) {
    const gx = a.lie.g.x - c.diedPos[0];
    const gz = a.lie.g.z - c.diedPos[1];
    K.lieAlongM = r3(gx * tp.fx + gz * tp.fz);
    K.lieAcrossM = r3(gx * tp.fz - gz * tp.fx);
  }
  const up = (f) => f.neck.clone().sub(mid(f, 'hip')).normalize();
  const T1 = trunkOf(last);
  K.drawnRoll = T1.roll == null ? null : r3(T1.roll);
  K.drawnBack = T1.roll != null && Math.abs(T1.roll) > 90;
  const u1 = up(last);
  K.drawnHeadDeg = r3(ANG(Math.atan2(u1.x, u1.z) - fwd) * DEG);
  // (the plane of his lean as he died: his trunk's up over the level, or
  // the throw's heading if he was near upright)
  const u0 = up(ref);
  let lx = u0.x;
  let lz = u0.z;
  const lh = Math.hypot(lx, lz);
  if (lh < Math.sin(10 / DEG)) {
    lx = tp.fx;
    lz = tp.fz;
  } else {
    lx /= lh;
    lz /= lh;
  }
  const th = (u) => Math.atan2(u.x * lx + u.z * lz, u.y) * DEG;
  const elevOf = (u) => Math.asin(Math.max(-1, Math.min(1, u.y))) * DEG;
  const th0 = th(u0);
  let thMin = th0;
  let elevMax = elevOf(u0);
  let elevMin = elevOf(u0);
  // (the way his body heads about the upright: his trunk's up as it lies
  // (whatever its roll), its front as it stands, between as it tips)
  const headingOf = (f) => {
    const T = trunkOf(f);
    const w = Math.abs(T.up.y);
    const v = T.up.clone().multiplyScalar(1 - w).addScaledVector(T.front, w);
    return Math.atan2(v.x, v.z);
  };
  // (and the way his trunk's length points over the level while it is not
  // near upright: its turn about the upright, frame by frame, all of it and
  // net, from the first such frame dead; his roll about his length does not
  // turn it)
  let hPrev = null;
  let h0 = null;
  let travel = 0;
  for (let j = d - 1; j < frames.length; j++) {
    const u = up(frames[j]);
    if (j >= d) {
      thMin = Math.min(thMin, th(u));
      elevMax = Math.max(elevMax, elevOf(u));
      elevMin = Math.min(elevMin, elevOf(u));
    }
    if (Math.abs(u.y) > 0.7) continue;
    const h = Math.atan2(u.x, u.z);
    if (hPrev != null) travel += Math.abs(ANG(h - hPrev));
    else h0 = h;
    hPrev = h;
  }
  if (h0 == null) {
    h0 = 0;
    hPrev = 0;
  }
  K.pitch0Deg = r3(th0);
  K.pitchUpSignedDeg = r3(th0 - thMin);
  K.elev0Deg = r3(elevOf(u0));
  K.elevMaxDeg = r3(elevMax);
  K.elevMinDeg = r3(elevMin);
  K.passVert = thMin < -5 && elevMax > 80;
  K.overHead = elevMin < -40;
  K.yawTravelDeg = r3(travel * DEG);
  // (the living throw's own root second difference in its last frames)
  let ak = 0;
  for (let j = Math.max(2, d - 4); j < d; j++) ak = Math.max(ak, frames[j].root.distanceTo(frames[j - 1].root.clone().multiplyScalar(2).sub(frames[j - 2].root)));
  K.aliveKinkCm = r3(ak * 100);
  K.yawNetDeg = r3(ANG(hPrev - h0) * DEG);
}

// The part-2 gauges of a case (out.x): the body dead in his throw (its
// feet over the ground and over his pelvis against as they were as he died,
// their rise after touchdown, the knees' bend, the bones' turn and the
// root's second difference in a frame); in the air (head to feet, a foot
// over the head, the feet over the pelvis, the first of the head, the
// shoulders and the chest to touch the ground); the slide (the trunk's roll
// about its length, the knees, the hips' flexion); on his hands and knees
// (the head, the hands and the knees, the elbows, the trunk); the dead horse
// against the trunks and the ground's edge.
function partTwo(a, c, tp, frames, out, h, place, deadTurn) {
  const X = {};
  out.x = X;
  // (--dump i,j DIR: every frame's points of those cases, over the ground,
  // into DIR/dump_<preset>_<i>.json)
  if (DUMP && DUMP.has(c.i)) {
    const P = (v) => (v ? [r3(v.x), r3(gy(v)), r3(v.z)] : null);
    const rows = frames.map((f) => {
      const T = trunkOf(f);
      return { t: r3(f.t), alive: f.alive, roll: r3(T.roll), pelvis: P(f.pelvis), skull: P(f.skull), neck: P(f.neck), sh: f.sh.map(P), hip: f.hip.map(P), knee: f.knee.map(P), ankle: f.ankle.map(P), elbow: f.elbow ? f.elbow.map(P) : null, wrist: f.wrist.map(P), knuck: f.knuck ? f.knuck.map(P) : null, headLow: r3(f.headLow), shoulderLow: r3(f.shoulderLow), gaze: f.headF ? r3((Math.asin(f.headF.y) * 180) / Math.PI) : null };
    });
    fs.writeFileSync(path.join(DUMP_DIR, `dump_${LOW ? 'low' : 'med'}_${c.i}.json`), JSON.stringify({ i: c.i, v: c.v, kind: c.kind, plan: tp, rows }));
  }
  const k = a.stature.height;
  const D2R = Math.PI / 180;
  const at = (t) => frames.reduce((x, y) => (Math.abs(y.t - t) < Math.abs(x.t - t) ? y : x));
  // ---- dead in the throw: every death
  const d = frames.findIndex((f) => !f.alive);
  // (step 8 part 6: from his death on, his ankles' fastest drop in a 60 Hz
  // frame, in the world (deadAnkleDropCm, his body's own fall in it) and
  // against their hips (deadAnkleHipDropCm: a limp leg swinging down about
  // a still hip under its own weight, 5.2 cm a frame at the most let go
  // level, 9 let go upright, character.js DEAD_LEG_FALL); that drop's
  // speed-up from one pose to the next, cm a 60 Hz frame each frame
  // (deadAnkleHipJerkCm: 1.5 g at the ankle is 0.41, his body's turn adds
  // to it); his ankles and knees kicked up over 10 cm over the ground in a
  // pose and down over 10 cm the next (deadAnkleKicks, deadKneeKicks; the
  // worst, the lesser of the two, cm); killed in his first step too)
  if (d >= 0) {
    let drop = 0;
    let hip = 0;
    let jerk = 0;
    const kick = [0, 0, 0, 0];
    for (let i = 0; i < 2; i++) {
      let v0 = NaN;
      let t0 = 0;
      for (let j = d + 1; j < frames.length; j++) {
        const f = frames[j];
        const p = frames[j - 1];
        const dt = f.t - p.t;
        drop = Math.max(drop, (p.ankle[i].y - f.ankle[i].y) / (dt * 60));
        const v = (p.ankle[i].y - p.hip[i].y - (f.ankle[i].y - f.hip[i].y)) / (dt * 60);
        hip = Math.max(hip, v);
        if (v0 === v0) jerk = Math.max(jerk, (v - v0) / ((dt + t0) * 30));
        v0 = v;
        t0 = dt;
        if (j + 1 >= frames.length) continue;
        const n = frames[j + 1];
        for (let o = 0; o < 2; o++) {
          const pt = o ? 'knee' : 'ankle';
          const up = gy(f[pt][i]) - gy(p[pt][i]);
          const down = gy(f[pt][i]) - gy(n[pt][i]);
          if (up > 0.1 && down > 0.1) kick[2 * o]++;
          kick[2 * o + 1] = Math.max(kick[2 * o + 1], Math.min(up, down));
        }
      }
    }
    X.deadAnkleDropCm = r3(drop * 100);
    X.deadAnkleHipDropCm = r3(hip * 100);
    X.deadAnkleHipJerkCm = r3(jerk * 100);
    X.deadAnkleKicks = kick[0];
    X.deadAnkleKickCm = r3(kick[1] * 100);
    X.deadKneeKicks = kick[2];
    X.deadKneeKickCm = r3(kick[3] * 100);
    // (his legs' bones turning back from one pose to the next, both turns
    // over 0.1 rad against each other: a big reversal, look.mjs's; their
    // count from his death on (deadLegFlicks; a flick, 3 and more a death))
    let flicks = 0;
    const w0 = frames[d].legQ.map(() => new THREE.Vector3());
    const w1 = new THREE.Vector3();
    for (let j = d + 1; j < frames.length; j++) {
      for (let b = 0; b < w0.length; b++) {
        turnVec(frames[j - 1].legQ[b], frames[j].legQ[b], w1);
        if (j > d + 1 && w1.length() > 0.1 && w0[b].length() > 0.1 && w1.dot(w0[b]) < 0) flicks++;
        w0[b].copy(w1);
      }
    }
    X.deadLegFlicks = flicks;
    // (step 8 part 7, the procedural body: the dying horse's hold of his
    // legs as he died, how far apart his poses may come for it, ms
    // (lowHoldMs: 25 posed at 40 fps and more, 35 at 30, 0 not held; -1
    // held, its limit not kept, as before part 7), and when it let them go
    // for good, s after his death (lowLetGoS: null, never); his soles'
    // fastest rise over the ground from one pose to the next, before te, of
    // a leg it held in that pose and looked at in the one before, his limit
    // 35 ms and the pose longer than 20 ms, m/s (lowHeldSoleRiseMs: where
    // Agent.lowLegRise keeps such a leg's sole rising no faster than
    // LOW_DEAD_RISE, from LOW_DEAD_RISE_DT on; over it, the horse's push out
    // of itself or the ground's after it; 0 on code from before part 7.
    // Step 8 part 7 as first made: every pose of his limit, both legs, held
    // or not, 231 deaths over 2.05 m/s at 60 Hz, where the rule never acts)
    if (!a.body) {
      const held = frames.slice(d).find((f) => f.lowHold !== null && f.lowHold !== undefined);
      X.lowHoldMs = !held ? null : held.lowHold === true ? -1 : Math.round(held.lowHold * 1000);
      const go = frames.findIndex((f, j) => j > d && !f.lowHold && frames[j - 1].lowHold);
      X.lowLetGoS = go > 0 ? r3(frames[go].t - frames[d].t) : null;
      let rise = 0;
      for (let j = d + 1; j < frames.length; j++) {
        const f = frames[j];
        const dt = f.t - frames[j - 1].t;
        if (!(f.lowHold > 0.03) || dt <= 0.02 + 1e-9 || (tp && f.t > tp.te) || !f.lowHeld || !frames[j - 1].lowHeld) continue;
        for (let i = 0; i < 2; i++) if (f.lowHeld[i] && frames[j - 1].lowHeld[i] !== null) rise = Math.max(rise, (gy(f.ankle[i]) - gy(frames[j - 1].ankle[i])) / dt);
      }
      X.lowHeldSoleRiseMs = r3(rise);
    }
  }
  if (d >= 1 && tp) {
    const ref = frames[d - 1];
    X.diedT = r3(ref.t);
    X.diedPhase = ref.t < tp.ts ? 'saddle' : ref.t < tp.tl - 1e-9 ? 'air' : ref.t < tp.te - 1e-9 ? 'slide' : ref.t < 1.3 ? 'rise' : 'up';
    const h0 = ref.ankle.map(gy);
    const r0 = ref.ankle.map((p) => p.y - ref.pelvis.y);
    const last = frames[frames.length - 1];
    const lieY = gy(last.pelvis);
    let td = frames.findIndex((f, j) => j >= d && gy(f.pelvis) <= lieY + 0.03);
    if (td < 0) td = frames.length - 1;
    let rise = -Infinity;
    let over = -Infinity;
    let rebound = 0;
    let reboundP = 0;
    const lo = [Infinity, Infinity];
    const loP = [Infinity, Infinity];
    const b0 = a.body ? [0, 1].map((i) => bendOf(ref.hip[i], ref.knee[i], ref.ankle[i])) : null;
    const b1 = a.body ? [0, 1].map((i) => bendOf(last.hip[i], last.knee[i], last.ankle[i])) : null;
    let knee = -Infinity;
    let kneeLie = -Infinity;
    let turn2 = 0;
    let kink2 = 0;
    // (his skull and neck over the ground and his trunk's pitch (hips to
    // neck over the level) against as they were as he died: a dead body
    // does not sit up)
    const sk0 = gy(ref.skull);
    const nk0 = gy(ref.neck);
    const pt0 = elev(mid(ref, 'hip'), ref.neck);
    let headUp = -Infinity;
    let neckUp = -Infinity;
    let pitchUp = -Infinity;
    for (let j = d; j < frames.length; j++) {
      const f = frames[j];
      headUp = Math.max(headUp, gy(f.skull) - sk0);
      neckUp = Math.max(neckUp, gy(f.neck) - nk0);
      pitchUp = Math.max(pitchUp, elev(mid(f, 'hip'), f.neck) - pt0);
      for (let i = 0; i < 2; i++) {
        const g = gy(f.ankle[i]);
        const p = f.ankle[i].y - f.pelvis.y;
        rise = Math.max(rise, g - h0[i]);
        over = Math.max(over, p - Math.max(r0[i], 0));
        // (rising again once down, but out of the ground: an ankle under
        // 0.06 m, character.js RIDE_FALL.foot)
        if (j >= td) {
          lo[i] = Math.min(lo[i], g);
          loP[i] = Math.min(loP[i], p);
          rebound = Math.max(rebound, g - Math.max(lo[i], 0.06));
          reboundP = Math.max(reboundP, p - loP[i]);
        }
        if (b0) {
          const bb = bendOf(f.hip[i], f.knee[i], f.ankle[i]);
          knee = Math.max(knee, bb - b0[i]);
          kneeLie = Math.max(kneeLie, bb - Math.max(b0[i], b1[i]));
        }
      }
      if (j >= d + 2) {
        const [f0, f1] = [frames[j - 2], frames[j - 1]];
        const spun = f1.q.clone().multiply(f0.q.clone().invert()).multiply(f1.q);
        turn2 = Math.max(turn2, (f.q.angleTo(spun) * 180) / Math.PI);
        kink2 = Math.max(kink2, f.pelvis.distanceTo(f1.pelvis.clone().multiplyScalar(2).sub(f0.pelvis)));
      }
    }
    // (his ankles over the ground, and the realistic body's toes (its
    // balls): from his death on, an ankle's rise over the lowest it has
    // been since (down into the ground or onto it and back up, or swung up
    // as he comes down) and the most of it within 0.1 s (a pop); from td on
    // (his pelvis within 3 cm of how it lies), an ankle's and the toes' rise
    // over their lowest since, with no 6 cm allowance (deadFootReboundCm's),
    // and an ankle over the ground less his pelvis over the ground, its rise
    // over its lowest since (deadFootOverPelvisReboundCm against the ground:
    // the world's y changes with the body's turn on a slope); cm
    // (character.js fall, DEAD_NEAR)
    {
      const W = GAPS ? Math.round(0.1 / DT) : Math.max(1, Math.round(0.1 / (DT * PACE)));
      let up = 0;
      let pop = 0;
      let gnd = 0;
      let rel = 0;
      let toes = 0;
      for (let i = 0; i < 2; i++) {
        const ball = a.body ? (i ? 'ball_r' : 'ball_l') : null;
        let lo = Infinity;
        let loT = Infinity;
        let loR = Infinity;
        let loB = Infinity;
        for (let j = d; j < frames.length; j++) {
          const f = frames[j];
          const g = gy(f.ankle[i]);
          lo = Math.min(lo, g);
          up = Math.max(up, g - lo);
          for (let w = Math.max(d, j - W); w < j; w++) if (!GAPS || f.t - frames[w].t <= 0.1 + 1e-9) pop = Math.max(pop, g - gy(frames[w].ankle[i]));
          if (j < td) continue;
          loT = Math.min(loT, g);
          gnd = Math.max(gnd, g - loT);
          const r = g - gy(f.pelvis);
          loR = Math.min(loR, r);
          rel = Math.max(rel, r - loR);
          if (ball) {
            const b = gy(f[ball]);
            loB = Math.min(loB, b);
            toes = Math.max(toes, b - loB);
          }
        }
      }
      X.deadFootUpCm = r3(up * 100);
      X.deadFootPopCm = r3(pop * 100);
      X.deadFootGroundReboundCm = r3(gnd * 100);
      X.deadFootOverPelvisGroundReboundCm = r3(rel * 100);
      if (a.body) X.deadToesReboundCm = r3(toes * 100);
    }
    X.deadFootRiseCm = r3(rise * 100);
    // (step 8 part 5: the same rise counted from when the dying horse lets
    // his legs go (tl + 0.1 s, character.js THROWN_NEAR: deadLegOut) or his
    // death if later, over his feet's height then)
    {
      const j0 = frames.findIndex((f, j) => j >= d && f.t >= tp.tl + 0.1 - 1e-9);
      if (j0 >= 0) {
        const g0 = frames[j0].ankle.map(gy);
        let r = -Infinity;
        for (let j = j0; j < frames.length; j++) for (let i = 0; i < 2; i++) r = Math.max(r, gy(frames[j].ankle[i]) - g0[i]);
        X.deadFootRiseOffHorseCm = r3(r * 100);
      }
    }
    X.deadFootReboundCm = r3(rebound * 100);
    X.deadFootOverPelvisCm = r3(over * 100);
    X.deadFootOverPelvisReboundCm = r3(reboundP * 100);
    X.deadFootAtDeathCm = r3(Math.max(...h0) * 100);
    // (step 8 part 7: his ankles' lowest over the ground from his death on,
    // which and when (`l@t`: his left, t s after his horse was killed); the
    // procedural body's its soles (character.js looseFoot: bfb06a3, posed
    // every step until he died and every 3rd since, a let-go leg's ankle 39.5
    // cm in the ground for a pose))
    {
      let low = Infinity;
      let of = null;
      for (let j = d; j < frames.length; j++) {
        for (let i = 0; i < 2; i++) {
          const g = gy(frames[j].ankle[i]);
          if (g < low) {
            low = g;
            of = `${i ? 'r' : 'l'}@${frames[j].t.toFixed(3)}`;
          }
        }
      }
      X.deadFootLowCm = r3(low * 100);
      X.deadFootLowOf = of;
    }
    X.deadHeadRiseCm = r3(headUp * 100);
    X.deadNeckRiseCm = r3(neckUp * 100);
    X.deadPitchUpDeg = r3(pitchUp);
    X.deadTouchT = r3(frames[td].t);
    if (b0) {
      X.deadKneeBendRad = r3(knee);
      X.deadKneeOverLieRad = r3(kneeLie);
    }
    X.deadTurnMax = r3(deadTurn);
    X.deadRootTurn2Deg = r3(turn2);
    X.deadPelvisKink2Cm = r3(kink2 * 100);
  }
  if (!tp) return;
  const fast = !tp.slow;
  const { ts, tl, te } = tp;
  // ---- the throw: head to feet, a foot over the head, the trunk head down
  let hf = -90;
  let overW = 0;
  let overG = 0;
  let down = -90;
  let feetUp = -Infinity;
  let feetLate = -Infinity;
  for (const f of frames) {
    if (!f.alive || f.t < ts - 1e-9 || f.t > 1.3 + 1e-9) continue;
    for (let i = 0; i < 2; i++) hf = Math.max(hf, elev(f.skull, f.ankle[i]));
    if (Math.max(f.ankle[0].y, f.ankle[1].y) - f.skull.y > 0.3) overW += DT;
    if (f.t <= tl + 0.1 + 1e-9 && Math.max(gy(f.ankle[0]), gy(f.ankle[1])) - gy(f.skull) > 0.3) overG += DT;
    down = Math.max(down, -elev(mid(f, 'hip'), f.neck));
    if (f.t >= ts + 0.1 - 1e-9 && f.t <= tl + 1e-9) feetUp = Math.max(feetUp, Math.max(f.ankle[0].y, f.ankle[1].y) - f.pelvis.y);
    if (f.t >= tl - 0.15 - 1e-9 && f.t <= tl + 1e-9) feetLate = Math.max(feetLate, Math.max(f.ankle[0].y, f.ankle[1].y) - f.pelvis.y);
  }
  // (alive, from leaving the saddle until up: the pelvis' second difference
  // in a frame, the most, cm (the landing's own frames apart: the plan's
  // break of speed there))
  let kink = 0;
  let kinkAt = null;
  for (let j = 2; j < frames.length; j++) {
    const [f0, f1, f] = [frames[j - 2], frames[j - 1], frames[j]];
    if (!f.alive || f0.t < ts - 1e-9 || f.t > 1.3 + 1e-9 || Math.abs(f1.t - tl) <= DT + 1e-9) continue;
    const kk = f.pelvis.distanceTo(f1.pelvis.clone().multiplyScalar(2).sub(f0.pelvis));
    if (kk > kink) {
      kink = kk;
      kinkAt = f1.t;
    }
  }
  X.alivePelvisKinkCm = r3(kink * 100);
  X.alivePelvisKinkAt = r3(kinkAt);
  X.headFeetDeg = r3(hf);
  X.footOverHeadS = r3(overW);
  X.footOverHeadGndS = r3(overG);
  X.headDownDeg = r3(down);
  if (fast) {
    X.airFeetOverPelvisCm = r3(feetUp * 100);
    X.airFeetLateCm = r3(feetLate * 100);
  }
  // ---- the first of the head, the shoulders and the chest to touch the
  // ground (within 2 cm), from ts to 0.2 s after the landing; alive (and
  // dead if he died at the landing); the shoulder's touch against the
  // landing's moment, the head over the shoulder then
  const landDeath = out.diedAt != null && out.diedAt >= tl - 0.02 && out.diedAt <= tl + 0.2;
  if (fast && (a.alive || out.diedAt > tl + 0.2 || landDeath)) {
    let first = null;
    let shoulderT = null;
    let headOver = null;
    for (const f of frames) {
      if ((!f.alive && !landDeath) || f.t < ts - 1e-9 || f.t > tl + 0.2 + 1e-9) continue;
      const parts = { head: f.headLow, shoulder: f.shoulderLow, chest: f.chestLow };
      if (!first) {
        const hit = Object.entries(parts).filter(([, v]) => v <= 0.02);
        if (hit.length) first = hit.sort((x, y) => x[1] - y[1]).map((x) => x[0]).join('+');
      }
      if (shoulderT == null && f.shoulderLow <= 0.02) {
        shoulderT = f.t - tl;
        headOver = f.headLow - f.shoulderLow;
      }
    }
    X.firstUpper = first;
    X.shoulderTouchDt = r3(shoulderT);
    X.headOverShoulderCm = headOver == null ? null : r3(headOver * 100);
  }
  // ---- the slide (tl..te, alive through te): the trunk's roll about its
  // length (its size, the ends, a move back away from the front, the most in
  // a frame), the knees (bent 20 degrees, both; their range; the least), the
  // upper thigh drawn forward by te - 0.1
  if (fast && frames.every((f) => f.alive || f.t > te + 1e-9)) {
    const rolls = [];
    const kb = [[], []];
    let bent = 0;
    let n = 0;
    for (const f of frames) {
      if (f.t < tl - 1e-9 || f.t > te + 1e-9) continue;
      const T = trunkOf(f);
      if (T.roll != null) rolls.push({ t: f.t, r: T.roll });
      if (a.body) {
        const b = [0, 1].map((i) => bendOf(f.hip[i], f.knee[i], f.ankle[i]));
        kb[0].push(b[0]);
        kb[1].push(b[1]);
        if (Math.min(b[0], b[1]) >= 20 * D2R) bent++;
        n++;
      }
    }
    if (rolls.length > 1) {
      const u = unwrap(rolls.map((x) => x.r));
      X.slideRoll0 = r3(Math.abs(u[0]));
      const ie = rolls.findIndex((x) => x.t >= te - 0.05 - 1e-9);
      X.slideRollEnd = r3(Math.abs(u[ie < 0 ? u.length - 1 : ie]));
      X.slideRollDeg = r3(Math.abs(u[u.length - 1] - u[0]));
      let step = 0;
      let back = 0;
      let low = Infinity;
      for (let j = 0; j < u.length; j++) {
        if (j) step = Math.max(step, Math.abs(u[j] - u[j - 1]));
        if (rolls[j].t < tl + 0.03 - 1e-9) continue;
        low = Math.min(low, Math.abs(u[j]));
        back = Math.max(back, Math.abs(u[j]) - low);
      }
      X.slideRollStepDeg = r3(step);
      X.slideRollBackDeg = r3(back);
    }
    if (a.body && n) {
      X.slideKneeBentShare = r3(bent / n);
      X.slideKneeMinDeg = r3(Math.min(...kb[0], ...kb[1]) / D2R);
      const range = kb.map((b) => (Math.max(...b) - Math.min(...b)) / D2R);
      X.slideKneeRangeDeg = [r3(Math.min(...range)), r3(Math.max(...range))];
      const f = at(te - 0.1);
      const T = trunkOf(f);
      X.slideHipFlexDeg = r3(Math.max(hipFlex(f, 0, T), hipFlex(f, 1, T)));
    }
  }
  // ---- on his hands and knees: from te until a hand leaves the ground (its
  // wrist 3 cm over its height at te; at most 0.25 s); the head until 1.3
  if (fast) {
    const j0 = frames.findIndex((f) => f.t >= te - 1e-9);
    const f0 = frames[j0];
    if (f0 && f0.alive) {
      const w0 = f0.wrist.map(gy);
      let j1 = j0;
      while (j1 + 1 < frames.length && frames[j1 + 1].alive && frames[j1 + 1].t <= te + 0.25 && frames[j1 + 1].wrist.every((w, i) => gy(w) < w0[i] + 0.03)) j1++;
      X.quadHoldS = r3(frames[j1].t - te);
      let head = Infinity;
      for (let j = j0; j < frames.length && frames[j].t <= 1.3 + 1e-9; j++) if (frames[j].alive) head = Math.min(head, gy(frames[j].skull) / k);
      X.quadHeadM = r3(head);
      const fm = at(te - 0.1);
      X.headTe01M = fm.alive ? r3(gy(fm.skull) / k) : null;
      // (the hand over the ground: the realistic body's knuckles (the middle
      // finger's root, 1.5 cm over what touches, flat or on its knuckles),
      // the procedural one's wrist less 0.06 k; the knee's contact height by
      // design, 0.065 k)
      const handAt = (f, i) => (f.knuck ? gy(f.knuck[i]) - 0.015 : gy(f.wrist[i]) - 0.06 * k);
      let hsl = 0;
      let ksl = 0;
      let el = Infinity;
      let gaze = Infinity;
      let headLow = Infinity;
      const gap = { hand: [Infinity, -Infinity], knee: [Infinity, -Infinity] };
      for (let j = j0; j <= j1; j++) {
        const f = frames[j];
        for (let i = 0; i < 2; i++) {
          hsl = Math.max(hsl, Math.hypot(f.wrist[i].x - f0.wrist[i].x, f.wrist[i].z - f0.wrist[i].z));
          ksl = Math.max(ksl, Math.hypot(f.knee[i].x - f0.knee[i].x, f.knee[i].z - f0.knee[i].z));
          if (f.elbow) el = Math.min(el, 180 - bendOf(f.sh[i], f.elbow[i], f.wrist[i]) / D2R);
          const gh = handAt(f, i);
          const gk = gy(f.knee[i]) - 0.065 * k;
          gap.hand = [Math.min(gap.hand[0], gh), Math.max(gap.hand[1], gh)];
          gap.knee = [Math.min(gap.knee[0], gk), Math.max(gap.knee[1], gk)];
        }
        headLow = Math.min(headLow, f.headLow / k);
        if (f.headF) gaze = Math.min(gaze, (Math.asin(Math.max(-1, Math.min(1, f.headF.y))) * 180) / Math.PI);
      }
      X.quadHandGapCm = gap.hand.map((x) => r3(x * 100));
      X.quadKneeGapCm = a.body ? gap.knee.map((x) => r3(x * 100)) : null;
      X.quadHandSlideCm = r3(hsl * 100);
      X.quadKneeSlideCm = r3(ksl * 100);
      X.quadElbowDeg = el === Infinity ? null : r3(el);
      X.quadHeadLowK = r3(headLow);
      X.quadGazeDeg = gaze === Infinity ? null : r3(gaze);
      X.quadTrunkDeg = r3(elev(f0.pelvis, f0.neck));
      const fb = at(te - 0.1);
      if (fb.alive) X.preHandSlideCm = r3(Math.max(...[0, 1].map((i) => Math.hypot(f0.wrist[i].x - fb.wrist[i].x, f0.wrist[i].z - fb.wrist[i].z))) * 100);
    }
  }
  // ---- the dead horse: its room among the trunks where it died and where
  // it lies (falls.js deadRoom's: its box's gap less the trunk's radius less
  // 0.1), and its box's four corners on ground walkable from its middle
  if (h && h.pos) {
    const fd = h.fallDir || 1;
    // (where it died: its box as it would lie there the way it went)
    const room = (x, z, y) => Math.min(Infinity, ...c.obstacles.map((o) => boxGap(h, x, z, o.x, o.z, fd, y) - o.r - 0.1));
    X.horseRoom0 = c.obstacles.length ? r3(room(place.x, place.z, wayOf(h))) : null;
    X.horseRoom1 = c.obstacles.length ? r3(room(h.pos.x, h.pos.z, h.yaw)) : null;
    const corners = (x, z, y) => {
      const fx = Math.sin(y);
      const fz = Math.cos(y);
      for (let q = 0; q < 4; q++) {
        const lat = fd * DEAD_ACROSS[0] + (q & 1 ? DEAD_ACROSS[1] : -DEAD_ACROSS[1]);
        const alg = DEAD_ALONG[0] + (q & 2 ? DEAD_ALONG[1] : -DEAD_ALONG[1]);
        if (!terrain.walkable(x, z, x + lat * fz + alg * fx, z - lat * fx + alg * fz)) return false;
      }
      return true;
    };
    X.horseCorners0 = corners(place.x, place.z, wayOf(h));
    X.horseCorners1 = corners(h.pos.x, h.pos.z, h.yaw);
    X.horseCrush = r3(h.slideCrush ?? null);
    X.horseTurnRad = r3(h.slideTurn || 0);
  }
}

// (the lowest corner of the boxes of the things in his hands over the
// ground (m): his weapon, his shield on his arm; null: none)
const IM = new THREE.Matrix4();
function itemLow(a, only = -1) {
  let low = Infinity;
  const items = [a.weaponMesh, a.activeShield && a.activeShield() ? a.shieldMesh : null];
  for (let j = 0; j < 2; j++) {
    const m = items[j];
    if (only >= 0 && j !== only) continue;
    if (!m || !m.parent) continue;
    const geo = m.userData.prop && m.userData.prop.geo;
    if (!geo) continue;
    if (!geo.boundingBox) geo.computeBoundingBox();
    m.updateWorldMatrix(true, false);
    const space = m.userData.space;
    if (space) {
      space.updateWorldMatrix(true, false);
      IM.multiplyMatrices(space.matrixWorld, m.matrixWorld);
    } else IM.copy(m.matrixWorld);
    low = Math.min(low, lowest(ground.f, geo.boundingBox, IM));
  }
  return low === Infinity ? null : low;
}

// (a case the same whatever ran before it: each man's id and build its own,
// not the next of the module's count, and Math.random drawn afresh for him
// as he is made; and for the case where it matters, as the first dead horse
// is killed, as his ride starts and as his horse is killed. What the men,
// their horses and their things are made of draws it once for each new
// kind (three.js ids; a horse's coat by the module's count): all of those
// made before the first case, warmUp)
const caseRandom = (c, n) => (Math.random = mulberry32(((seed * 1000 + c.i) * 4 + n) >>> 0));
function man(opts, id) {
  Math.random = mulberry32((seed * 7919 + id) >>> 0);
  const x = new Agent(battle, { ...opts, stature: statureOf(id) });
  x.id = id;
  return x;
}
function warmUp() {
  const kinds = [{ weapons: ['sword_fine'], shield: 'shield_heater', armor: 'mail', helmet: null, horse: 'courser' }, { weapons: ['sword_fine'], shield: 'shield_heater', armor: 'padded', helmet: null, horse: 'courser' }, ...ARMED, { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null, horse: 'courser' }, { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null }];
  for (const loadout of kinds) {
    for (let n = 0; n < 40; n++) {
      const x = new Agent(battle, { team: 0, x: 0, z: 0, loadout });
      if (x.rig && x.rig.root.parent) x.rig.root.parent.remove(x.rig.root);
    }
  }
  battle.agents.length = 0;
}
warmUp();

function runCase(c) {
  caseRandom(c, 0);
  setGround(c);
  battle.corpses.length = 0;
  battle.looseHorses.length = 0;
  battle.deadHorses.length = 0;
  battle.agents.length = 0;
  battle.risen.length = 0;
  battle.time = 0;
  const a = man({ team: 0, x: c.x, z: c.z, yaw: c.yaw, loadout: c.loadout || { weapons: ['sword_fine'], shield: 'shield_heater', armor: c.i % 3 === 0 ? 'mail' : 'padded', helmet: null, horse: 'courser' } }, 200000 + c.i);
  a.pos.y = ground.f(c.x, c.z);
  a.horse.yaw = c.yaw;
  a.yaw = c.yaw;
  battle.scene.add(a.rig.root);
  battle.agents.push(a);
  if (c.dead) {
    const o = man({ team: 0, x: c.x, z: c.z, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null, horse: 'courser' } }, 250000 + c.i);
    const { d, ang } = c.dead;
    o.pos.set(c.x + Math.sin(ang) * d, 0, c.z + Math.cos(ang) * d);
    o.pos.y = ground.f(o.pos.x, o.pos.z);
    o.horse.yaw = c.dead.yaw;
    o.horse.speed = 0;
    o.hp = 1e6;
    caseRandom(c, 1);
    o.killHorse(null);
    if (o.throwPlan) o.throwPlan.on = false;
    o.setAction('idle');
    o.pos.set(1e4, 0, 1e4);
    battle.scene.remove(o.rig.root);
    for (let k = 0; k < 40; k++) battle.updateHorses(DT);
  }
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const lx = fz;
  const lz = -fx;
  // the men about him (team 0, his own side: no blows), placed by where he
  // is as his horse dies
  const men = c.men.map((m, j) => {
    const x = man({ team: 0, x: c.x + fx * m.along + lx * m.aside, z: c.z + fz * m.along + lz * m.aside, yaw: c.yaw, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } }, 300000 + c.i * 20 + j);
    x.pos.y = ground.f(x.pos.x, x.pos.z);
    battle.agents.push(x);
    battle.scene.remove(x.rig.root);
    x.walk = m.walk;
    return x;
  });
  // ride (started back so he is where the case puts him as it dies)
  a.ride.throttle = Math.abs(c.v) > 0.5 ? 1 : 0;
  a.pos.x = c.x - fx * c.v * DT * 20;
  a.pos.z = c.z - fz * c.v * DT * 20;
  const roots = [];
  const hroots = [];
  let rideClean = true;
  caseRandom(c, 2);
  for (let k = 0; k < 20; k++) {
    a.horse.speed = c.v;
    a.horse.yaw = c.yaw;
    a.ride.turn = 0;
    battle.time += DT;
    const wx = a.pos.x;
    const wz = a.pos.z;
    a.integrate(DT);
    // (pushed off a tree in the last frames: no straight ride to measure a
    // jump against)
    if (k >= 17 && Math.abs(Math.hypot(a.pos.x - wx, a.pos.z - wz) - Math.abs(c.v) * DT) > 0.01) rideClean = false;
    a.horse.speed = c.v;
    if (a.horse.rig.skinned) a.horse.rig.frameNo = 0;
    poseAll(a);
    roots.push({ r: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone() });
    a.horse.rig.root.updateMatrixWorld(true);
    hroots.push(a.horse.rig.root.position.clone());
  }
  // (his poses as far apart before his throw as in it, as a battle posing
  // him so all along has them (character.js poseGap, Agent.poseGap: his
  // fall's near or far, DEAD_NEAR); the frames ridden above are posed every
  // step, for the jumps measured against them. --gap0 S: S s apart instead,
  // as a body posed every frame near the camera whose poses then come
  // farther apart, and posed so until he dies: GAP0)
  const gap0 = GAP0 || DT * (GAPS ? GAPS.reduce((s, x) => s + x, 0) / GAPS.length : PACE);
  if (a.body) a.body.poseGap = gap0;
  else a.poseGap = gap0;
  const k = man({ team: 1, x: a.pos.x + lx * 1.5, z: a.pos.z + lz * 1.5, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } }, 400000 + c.i);
  const h = a.horse;
  const place = a.pos.clone();
  const limbs0 = G.limbsOf(a);
  if (c.hp != null) a.hp = c.hp;
  // (separation's move of him in each step)
  let sepMove = null;
  const sepOrig = battle.separate;
  battle.separate = function () {
    const x = a.pos.x;
    const z = a.pos.z;
    sepOrig.call(this);
    sepMove = Math.hypot(a.pos.x - x, a.pos.z - z);
  };
  // (the grid as the step that kills it has it: the living about, falls.js;
  // the men walking already)
  for (const m of men) m.vel.set(lx * m.walk, 0, lz * m.walk);
  battle.rebuildGrid();
  caseRandom(c, 3);
  const t0 = performance.now();
  a.killHorse(k);
  const killUs = (performance.now() - t0) * 1000;
  const tp = STEP5 && a.throwPlan && a.throwPlan.thrown ? { ...a.throwPlan } : null;
  if (c.ahead && tp) {
    const rx = tp.ex + tp.gx * tp.rise;
    const rz = tp.ez + tp.gz * tp.rise;
    const ax = tp.fx;
    const az = tp.fz;
    const bx = az;
    const bz = -ax;
    if (c.ahead === 'tree' || c.ahead === 'treeBodies') {
      c.obstacles.push({ x: rx + ax * 1.0, z: rz + az * 1.0, r: 0.3 });
      terrain.obstacles = c.obstacles;
      battle.buildObstacleGrid();
    }
    if (c.ahead === 'ring') {
      // (trunks all round where he gets up but behind him: room only that way)
      for (let d = -110; d <= 110; d += 20) {
        const r = (d * Math.PI) / 180;
        const dx = Math.cos(r) * ax + Math.sin(r) * bx;
        const dz = Math.cos(r) * az + Math.sin(r) * bz;
        c.obstacles.push({ x: rx + dx * 1.3, z: rz + dz * 1.3, r: 0.25 });
      }
      terrain.obstacles = c.obstacles;
      battle.buildObstacleGrid();
    }
    if (c.ahead === 'horse') battle.deadHorses.push({ pos: { x: rx + ax * 1.2, y: 0, z: rz + az * 1.2 }, yaw: Math.atan2(bx, bz), fallDir: 1, deadT: 10, fallT: 1, rig: { skinned: false, body: null }, fake: true });
    if (c.ahead === 'bodies' || c.ahead === 'treeBodies') {
      for (const along of [0.8, 1.4]) {
        const pts = new Float64Array(2 * 12);
        for (let j = 0; j < 12; j++) {
          const w = -1 + (2 * j) / 11;
          pts[2 * j] = rx + ax * along + bx * w;
          pts[2 * j + 1] = rz + az * along + bz * w;
        }
        const lx0 = rx + ax * along;
        const lz0 = rz + az * along;
        battle.corpses.push({ lieAt: pts, disposed: false, lieX: () => lx0, lieZ: () => lz0, fake: true });
      }
    }
  }
  const out = { i: c.i, group: c.group, kind: c.kind, v: r3(c.v), killUs: +killUs.toFixed(1), rideClean };
  if (tp) {
    out.plan = { kind: tp.kind, tries: tp.tries, slow: tp.slow, living: tp.living, flip: tp.flip, ts: r3(tp.ts), air: r3(tp.tl - tp.ts), roll: r3(tp.te - tp.tl), rise: r3(1.3 - tp.te), sum: tp.ts + (tp.tl - tp.ts) + (tp.te - tp.tl) + (1.3 - tp.te), slideM: r3(Math.hypot(tp.ex - tp.lx, tp.ez - tp.lz)), vf: r3(tp.vf), u: r3(tp.u), vy: r3(tp.vy), hd: r3(tp.hd), ht: r3(tp.ht), n: tp.n };
  }
  // (what the simulation alone has of him, his horse and the men about, as
  // one number: the plan, then each frame, then how he lies; the pose must
  // not change it)
  let sim = tp ? planVals(tp) : '';
  const tl = tp ? tp.tl : 0.5;
  const ts = tp ? tp.ts : 0.1;
  const te = tp ? tp.te : 0.9;
  const frames = [];
  const tops = turners(a);
  let prevQ = tops.map((o) => o.quaternion.clone());
  let lowLegs = a.body ? null : [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
  let busyUntil = null;
  let diedAt = null;
  let blowsShortened = false;
  let poseUs = 0;
  let poseN = 0;
  let turnMax = 0;
  let deadTurn = 0;
  let lowLegMax = 0;
  let launch = null;
  const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
  // (step 8 part 5: the same rule for him dead (horseRule, against the same
  // gaps as he left the saddle), from his death on: until 1.3 s, as the
  // living's, and on to the end (All); the worst pair (his capsule, the
  // horse's part), when (s after his death) and how deep (m, its gap's
  // negative); how deep the drawn horse has him in the last frame; how long
  // (s) any pair broke it)
  const ruleDead = { into: -Infinity, deeper: -Infinity, late: -Infinity };
  const ruleDeadAll = { into: -Infinity, deeper: -Infinity, late: -Infinity };
  const worstDead = { b: -Infinity, of: null, at: null, t: null, depth: null, pelvisGap: null, planGap: null };
  let deadBrokeS = 0;
  let deadEndDepth = null;
  // (alive, his ankles over the ground as he left the saddle, and their
  // most over that until the horse lets them go: liveFootRiseCm)
  let liveFoot0 = null;
  let liveFootRise = -Infinity;
  // (the realistic horse's bones: their turn in a frame in its first 0.3 s
  // dead, the most; the procedural one's body and legs)
  const hbones = h.rig.skinned ? Object.values(h.rig.bones) : [h.rig.body, ...h.rig.legs];
  let hq = hbones.map((o) => o.quaternion.clone());
  let horseTurn = 0;
  let t = 0;
  // (--gaps: the steps since his last pose, and the gap's turn)
  let since = 0;
  let gap = 0;
  // (--gap0: posed every gap0 s while he lives and in the step he dies in,
  // the cadence asked from that pose on, its gaps from the first)
  const step0 = GAP0 ? Math.max(1, Math.round(GAP0 / DT)) : 0;
  let early = step0 > 0;
  for (let f = 0; f < FRAMES; f++) {
    battle.time += DT;
    battle.rebuildGrid();
    for (const m of men) {
      if (!m.alive) continue;
      m.vel.set(lx * m.walk, 0, lz * m.walk);
      m.move.x = 0;
      m.move.z = 0;
    }
    for (const x of battle.agents) if (x.alive) x.updateAction(DT);
    for (const b of c.blows) {
      if (!b.done && t + DT >= b.at - 1e-9 && a.alive) {
        b.done = true;
        const was = a.action.s;
        if (c.killer != null && tp) {
          const ang = c.killer === 'arrow' ? Math.PI / 4 : (c.killer * Math.PI) / 180;
          const dist = c.killer === 'arrow' ? 20 : 1.2;
          const dx = Math.cos(ang) * tp.fx + Math.sin(ang) * tp.fz;
          const dz = Math.cos(ang) * tp.fz - Math.sin(ang) * tp.fx;
          k.pos.set(a.pos.x + dx * dist, 0, a.pos.z + dz * dist);
          k.pos.y = ground.f(k.pos.x, k.pos.z);
          c.diedTT = a.throwPlan ? a.throwPlan.now : null;
          c.diedOn = a.throwPlan ? a.throwPlan.on : null;
          c.diedPos = [a.pos.x, a.pos.z];
        }
        a.takeDamage(b.dmg, k, b.arrow ? 'pierce' : 'cut', b.arrow ? {} : { push: [lx * 1.1, lz * 1.1] });
        if (a.alive && was === 'thrown' && a.action.s !== 'thrown') blowsShortened = true;
        if (a.alive && !STEP5 && a.action.s === 'stun') blowsShortened = true;
      }
    }
    for (const x of battle.agents) {
      if (x.walk && x.alive) {
        x.pos.x += x.vel.x * DT;
        x.pos.z += x.vel.z * DT;
        x.pos.y = ground.f(x.pos.x, x.pos.z);
        continue;
      }
      x.integrate(DT);
    }
    battle.rebuildGrid();
    sepMove = null;
    battle.separate();
    battle.updateHorses(DT);
    t += DT;
    sim += `;${a.pos.x},${a.pos.y},${a.pos.z},${a.vel.x},${a.vel.z},${a.hp},${a.alive},${a.action.s},${a.radius},${h.pos.x},${h.pos.z},${h.deadT},${h.fallDir}`;
    for (const m of men) sim += `,${m.pos.x},${m.pos.z}`;
    if (a.alive && busyUntil == null && !a.busy()) busyUntil = t;
    if (!a.alive && diedAt == null) diedAt = t;
    since++;
    if (early) {
      if (a.alive && since < step0) continue;
      if (!a.alive) {
        early = false;
        gap = -1;
      }
    } else if (GAPS ? since < GAPS[gap % GAPS.length] : step0 ? since < PACE : (f + 1) % PACE) continue;
    const pdt = since * DT;
    since = 0;
    gap++;
    const p0 = performance.now();
    LOW_HELD[0] = LOW_HELD[1] = null;
    poseAll(a, pdt);
    if (a.alive || !a.settled) {
      poseUs += (performance.now() - p0) * 1000;
      poseN++;
    }
    h.rig.root.updateMatrixWorld(true);
    if (h.rig.skinned) h.rig.frameNo = 0;
    if (t <= 0.3 + 1e-9) for (let j = 0; j < hbones.length; j++) horseTurn = Math.max(horseTurn, hbones[j].quaternion.angleTo(hq[j]));
    hq = hbones.map((o) => o.quaternion.clone());
    const fr = { t, alive: a.alive, thrown: a.alive && (a.action.s === 'thrown' || a.action.s === 'stun'), pos: a.pos.clone(), root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone(), sep: sepMove, hroot: h.rig.root.position.clone(), hyaw: hyawOf(h) };
    for (const n of POINTS) fr[n] = bone(a, n);
    // (the realistic body's knees; what he holds, its box's lowest corner
    // over the ground (m))
    if (a.body) for (const n of ['calf_l', 'calf_r', 'ball_l', 'ball_r']) fr[n] = bone(a, n);
    fr.itemLow = itemLow(a);
    fr.itemLows = [itemLow(a, 0), itemLow(a, 1)];
    // (what he holds, its turn in the world since the frame before, rad)
    fr.itemQ = [a.weaponMesh, a.activeShield && a.activeShield() ? a.shieldMesh : null].map((m) => (m && m.parent ? m.getWorldQuaternion(new THREE.Quaternion()) : null));
    if (a.body) for (const n of ['lowerarm_l', 'lowerarm_r']) fr[n] = bone(a, n);
    fr.limbs = G.limbsOf(a);
    // (his legs' bones' turns, for flicks: partTwo, deadLegFlicks)
    fr.legQ = legBones(a).map((o) => o.quaternion.clone());
    // (the procedural body dead in his throw: how far apart his poses may
    // come with his legs held out of the dying horse, as Agent.lieRig has it
    // (null till decided, 0 not or no longer held: LOW_DEAD_NEAR); partTwo,
    // lowHoldMs, lowLetGoS)
    if (!a.body) fr.lowHold = a.lie && a.lie.rig && a.lie.rig.prev ? a.lie.rig.prev.near : null;
    // (and whether it held each leg in this pose: LOW_HELD)
    if (!a.body) fr.lowHeld = [LOW_HELD[0], LOW_HELD[1]];
    bodyPoints(a, fr);
    // (the procedural head as drawn, and with each helmet: gauge.js drawnHead)
    if (!a.body && !a.alive) fr.dh = G.drawnHead(a, ground.f, HEAD_LOOKS);
    fr.parts = G.horsePartsPosed(h);
    // (the procedural barrel's middle over the ground under it: gauge.js
    // LOW_HORSE_PARTS, 1.3 m up its body)
    if (!h.rig.skinned) {
      const b = new THREE.Vector3(0, 1.3, 0).applyMatrix4(h.rig.body.matrixWorld);
      fr.barrel = b.y - ground.f(b.x, b.z);
    }
    // (its head in its root's frame, how high: the realistic one's head
    // bone (its bones in that frame already), the procedural one's (gauge.js
    // LOW_HORSE_PARTS); its roll apart)
    if (h.rig.skinned) fr.horseHead = new THREE.Vector3().setFromMatrixPosition(h.rig.bones.head.matrixWorld).y;
    else fr.horseHead = h.rig.root.worldToLocal(new THREE.Vector3(0, 2.07, 1.16).applyMatrix4(h.rig.body.matrixWorld)).y;
    fr.men = men.map((m) => [m.pos.x, m.pos.z, m.radius]);
    for (let j = 0; j < tops.length; j++) {
      const turn = tops[j].quaternion.angleTo(prevQ[j]);
      // (the landing frame apart: the plan's own break)
      if (Math.abs(t - tl) > DT + 1e-9 && turn > turnMax) {
        turnMax = turn;
        out.boneTurnOf = `${a.body ? TURNERS_MED[j] : j}@${t.toFixed(3)}`;
      }
      // (dead, after the frame he died in: the most)
      if (!a.alive && t > diedAt + DT / 2 && turn > deadTurn) {
        deadTurn = turn;
        out.deadTurnOf = `${a.body ? TURNERS_MED[j] : j}@${t.toFixed(3)}`;
      }
    }
    prevQ = tops.map((o) => o.quaternion.clone());
    if (!a.body && f % 2 === 1) {
      const now = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
      for (let j = 0; j < 2; j++) lowLegMax = Math.max(lowLegMax, now[j].angleTo(lowLegs[j]));
      lowLegs = now;
    }
    if (launch == null && t >= ts - 1e-9) launch = G.pairGaps(fr.limbs, fr.parts);
    if (launch && a.alive && t <= 1.3) G.horseRule(launch, G.pairGaps(fr.limbs, fr.parts), t - ts, rule);
    // (until the horse lets his legs go: tl + 0.1 s, character.js
    // THROWN_NEAR)
    if (tp && a.alive && t >= ts - 1e-9 && t < tp.tl + 0.1 - 1e-9) {
      if (!liveFoot0) liveFoot0 = fr.ankle.map(gy);
      for (let i = 0; i < 2; i++) liveFootRise = Math.max(liveFootRise, gy(fr.ankle[i]) - liveFoot0[i]);
    }
    if (launch && !a.alive) {
      const gg = G.pairGaps(fr.limbs, fr.parts);
      if (t <= 1.3 + 1e-9) G.horseRule(launch, gg, t - ts, ruleDead);
      G.horseRule(launch, gg, t - ts, ruleDeadAll);
      let fb = -Infinity;
      let deep = 0;
      for (let i = 0; i < gg.length; i++) {
        for (let j = 0; j < gg[i].length; j++) {
          const g0 = launch[i][j];
          const g = gg[i][j];
          let b = g0 >= 0 ? -G.HORSE_TOUCH - g : g0 - G.HORSE_DEEPER - g;
          if (g0 < 0 && t - ts >= G.HORSE_OUT) b = Math.max(b, -g);
          deep = Math.max(deep, -g);
          if (b > fb) fb = b;
          if (b > worstDead.b) {
            worstDead.b = b;
            worstDead.of = `${fr.limbs[i].name}/${fr.parts[j].name}`;
            worstDead.at = t - diedAt;
            worstDead.t = t;
            worstDead.depth = -g;
            const pl = fr.limbs.findIndex((l) => l.name === 'pelvis' || l.name === 'trunk');
            worstDead.pelvisGap = Math.min(...gg[pl]);
            // (his pos against the horse's body as the plan has it then: as
            // landGapPlanM)
            const w = slideAt(h.slideD || 0, h.slideT || 0, t);
            const cx = (h.x0 ?? place.x) + Math.sin(wayOf(h)) * w;
            const cz = (h.z0 ?? place.z) + Math.cos(wayOf(h)) * w;
            worstDead.planGap = boxGap(h, cx, cz, a.pos.x, a.pos.z, h.fallDir || 1, wayOf(h) + turnOf(h, t));
          }
        }
      }
      if (fb > 0) deadBrokeS += pdt;
      if (f >= FRAMES - (GAPS ? Math.max(...GAPS) : PACE)) deadEndDepth = deep;
    }
    frames.push(fr);
  }
  battle.separate = sepOrig;
  out.helplessS = busyUntil == null ? null : r3(busyUntil);
  out.blowsShortened = c.blows.some((b) => b.dmg < 100) ? blowsShortened : null;
  out.diedAt = diedAt == null ? null : r3(diedAt);
  out.poseUs = +(poseUs / Math.max(1, poseN)).toFixed(1);
  // the root's jump as he is thrown: the first frame against the saddle's
  // last two (cm, degrees more than the frame before turned)
  {
    const [p2, p1] = roots.slice(-2);
    const f0 = frames[0];
    const guess = p1.r.clone().multiplyScalar(2).sub(p2.r);
    out.throwRootJumpCm = r3(f0.root.distanceTo(guess) * 100);
    out.throwRootTurnDeg = r3((Math.abs(f0.q.angleTo(p1.q) - p1.q.angleTo(p2.q)) * 180) / Math.PI);
    const [h2, h1] = hroots.slice(-2);
    out.horseRootJumpCm = r3(frames[0].hroot.distanceTo(h1.clone().multiplyScalar(2).sub(h2)) * 100);
    // (its body's turn about the upright in a frame, from its last frame
    // alive (its way) over its first 0.8 s: the most, rad)
    {
      let yawPrev = c.yaw;
      let most = 0;
      for (const x of frames) {
        if (x.t > 0.8 + 1e-9) break;
        most = Math.max(most, Math.abs(Math.atan2(Math.sin(x.hyaw - yawPrev), Math.cos(x.hyaw - yawPrev))));
        yawPrev = x.hyaw;
      }
      out.horseYawStepRad = r3(most);
    }
    // (its root's change of step from frame to frame over its first 0.5 s:
    // the most, cm; braking at a m/s² it is a / 3600 m)
    {
      const hr = [h2, h1, ...frames.filter((x) => x.t <= 0.5 + 1e-9).map((x) => x.hroot)];
      let most = 0;
      for (let j = 2; j < hr.length; j++) most = Math.max(most, hr[j].clone().sub(hr[j - 1]).sub(hr[j - 1].clone().sub(hr[j - 2])).setY(0).length());
      out.horseBrakeCm = r3(most * 100);
    }
    // (his pelvis' speed in the first frames against the plan's: the horse's
    // slide's in the saddle)
    if (tp) {
      const v = frames[1].pelvis.clone().sub(frames[0].pelvis).setY(0).length() / DT;
      const want = Math.abs((slideAt(tp.hd, tp.ht, 2 * DT) - slideAt(tp.hd, tp.ht, DT)) / DT);
      out.pelvisV0 = r3(v);
      out.pelvisV0Ratio = want > 0.5 ? r3(v / want) : null;
    }
  }
  // the path, how far aside, pos off the pelvis
  const upto = frames.findIndex((x) => x.t > 1.3 + 1e-9);
  const thrownFrames = frames.slice(0, upto < 0 ? frames.length : upto);
  let path = 0;
  for (let j = 1; j < thrownFrames.length; j++) if (thrownFrames[j].alive) path += thrownFrames[j].pos.distanceTo(thrownFrames[j - 1].pos);
  path += frames[0].pos.distanceTo(place);
  out.pathM = r3(path);
  const aside = (p) => Math.abs((p.x - place.x) * lx + (p.z - place.z) * lz);
  const at = (tt) => frames.reduce((x, y) => (Math.abs(y.t - tt) < Math.abs(x.t - tt) ? y : x));
  const fl = at(tl);
  const fe = at(te);
  const fu = at(1.3);
  out.asideLand = r3(aside(fl.pos));
  out.asideUp = r3(aside(fu.pos));
  // (in the saddle; from leaving it until he gets up; getting up; and up,
  // standing, 0.3 s on: the body's own standing offset)
  let posPelvis = 0;
  let posPelvisEarly = 0;
  let posPelvisRise = 0;
  let posPelvisUp = null;
  for (const fr of frames) {
    if (!fr.alive || !(fr.t < 1.3 - 1e-9 || fr.t > 1.6 - 1e-9)) continue;
    const d = Math.hypot(fr.pelvis.x - fr.pos.x, fr.pelvis.z - fr.pos.z);
    if (fr.t > 1.6 - 1e-9) posPelvisUp = Math.max(posPelvisUp ?? 0, d);
    else if (fr.t >= te - 1e-9) posPelvisRise = Math.max(posPelvisRise, d);
    else if (fr.t >= ts - 1e-9) posPelvis = Math.max(posPelvis, d);
    else posPelvisEarly = Math.max(posPelvisEarly, d);
  }
  out.posPelvisM = r3(posPelvis);
  out.posPelvisEarlyM = r3(posPelvisEarly);
  out.posPelvisRiseM = r3(posPelvisRise);
  out.posPelvisUpM = r3(posPelvisUp);
  out.horseInto = r3(rule.into);
  out.horseDeeper = r3(rule.deeper);
  out.horseLate = r3(rule.late);
  if (liveFoot0 && a.alive) out.liveFootRiseCm = r3(liveFootRise * 100);
  if (ruleDead.into !== -Infinity || ruleDeadAll.into !== -Infinity) {
    out.horseIntoDead = r3(ruleDead.into);
    out.horseDeeperDead = r3(ruleDead.deeper);
    out.horseLateDead = r3(ruleDead.late);
    out.horseIntoDeadAll = r3(ruleDeadAll.into);
    out.horseDeeperDeadAll = r3(ruleDeadAll.deeper);
    out.horseLateDeadAll = r3(ruleDeadAll.late);
    out.horseDeadWorst = { b: r3(worstDead.b), of: worstDead.of, afterS: r3(worstDead.at), t: r3(worstDead.t), depthCm: r3(worstDead.depth * 100), pelvisGapCm: r3(worstDead.pelvisGap * 100), planGapM: r3(worstDead.planGap) };
    out.horseDeadBrokeS = r3(deadBrokeS);
    out.horseDeadEndCm = deadEndDepth == null ? null : r3(deadEndDepth * 100);
  }
  // the gap to the dead horse from his landing to 1.3 s: drawn (his body
  // against its parts), and his pelvis against its body as the plan has it
  // (as it slides, its side as it lies)
  let gapDrawn = Infinity;
  let gapPlan = Infinity;
  for (const fr of thrownFrames) {
    if (fr.t < tl - 1e-9) continue;
    gapDrawn = Math.min(gapDrawn, ...G.pairGaps(fr.limbs, fr.parts).flat());
    const w = slideAt(h.slideD || 0, h.slideT || 0, fr.t);
    const cx = (h.x0 ?? place.x) + Math.sin(wayOf(h)) * w;
    const cz = (h.z0 ?? place.z) + Math.cos(wayOf(h)) * w;
    gapPlan = Math.min(gapPlan, boxGap(h, cx, cz, fr.pos.x, fr.pos.z, h.fallDir || 1, wayOf(h) + turnOf(h, fr.t)));
  }
  out.landGapDrawnM = r3(gapDrawn);
  out.landGapPlanM = r3(gapPlan);
  // the living about: the landing, the slide's end and where he is up
  if (men.length) {
    const gapMen = (fr) => Math.min(...fr.men.map(([x, z, r]) => Math.hypot(fr.pos.x - x, fr.pos.z - z) - r));
    out.livingLandM = r3(gapMen(fl));
    out.livingEndM = r3(gapMen(fe));
    out.livingUpM = r3(gapMen(fu));
  }
  // separation once he is up (1 s): the most it moved him in a step
  let sep = 0;
  for (const fr of frames) if (fr.t > (busyUntil ?? 99) - 1e-9 && fr.t <= (busyUntil ?? 99) + 1 && fr.sep != null) sep = Math.max(sep, fr.sep);
  out.sepMaxCm = busyUntil == null ? null : r3(sep * 100);
  // getting up: planted feet sliding, the pelvis under the ground; on the
  // slope the soles as he stands
  if (a.alive) {
    let footSlide = 0;
    let pelvisLow = Infinity;
    for (let j = 1; j < thrownFrames.length; j++) {
      const fr = thrownFrames[j];
      const pf = thrownFrames[j - 1];
      if (fr.t < te - 1e-9) continue;
      pelvisLow = Math.min(pelvisLow, fr.pelvis.y - ground.f(fr.pelvis.x, fr.pelvis.z));
      for (const n of ['foot_l', 'foot_r']) {
        const sole = fr[n].y - ground.f(fr[n].x, fr[n].z);
        const speed = fr[n].distanceTo(pf[n]) / DT;
        if (sole < 0.03 + (a.body ? 0.1 : 0) && speed < 0.3) footSlide = Math.max(footSlide, Math.hypot(fr[n].x - pf[n].x, fr[n].z - pf[n].z));
      }
    }
    out.riseFootSlideCm = r3(footSlide * 100);
    // (the realistic body's knees planted on the ground (under 13 cm, slower
    // than 0.3 m/s) as he gets up, sliding (cm); the soles of the feet he
    // stands on (planted, the toes 4 cm under the ankle at least) over the
    // ground as he gets up (cm: the ankle less its height standing))
    if (a.body) {
      let kneeSlide = 0;
      let soleLo = Infinity;
      let soleHi = -Infinity;
      const ankle = a.body.t.ankleY * a.body.k;
      for (let j = 1; j < thrownFrames.length; j++) {
        const fr = thrownFrames[j];
        const pf = thrownFrames[j - 1];
        if (fr.t < te - 1e-9) continue;
        for (const n of ['calf_l', 'calf_r']) {
          const h = fr[n].y - ground.f(fr[n].x, fr[n].z);
          if (h < 0.13 && fr[n].distanceTo(pf[n]) / DT < 0.3) kneeSlide = Math.max(kneeSlide, Math.hypot(fr[n].x - pf[n].x, fr[n].z - pf[n].z));
        }
        for (const n of ['foot_l', 'foot_r']) {
          const sole = fr[n].y - ground.f(fr[n].x, fr[n].z) - ankle;
          if (fr[n].y - fr[n === 'foot_l' ? 'ball_l' : 'ball_r'].y < 0.04) continue;
          if (sole < 0.1 && fr[n].distanceTo(pf[n]) / DT < 0.3) {
            soleLo = Math.min(soleLo, sole);
            soleHi = Math.max(soleHi, sole);
          }
        }
      }
      out.riseKneeSlideCm = r3(kneeSlide * 100);
      out.riseSoleLoCm = soleLo === Infinity ? null : r3(soleLo * 100);
      out.riseSoleHiCm = soleHi === -Infinity ? null : r3(soleHi * 100);
    }
    out.risePelvisLowM = r3(pelvisLow);
    const last = frames[frames.length - 1];
    out.standSoleCm = r3(Math.min(...['foot_l', 'foot_r'].map((n) => (last[n].y - ground.f(last[n].x, last[n].z)) * 100)));
  }
  // dead in the throw: the root's jump as he dies (the death frame against
  // the two before), where he lies
  if (diedAt != null && diedAt > 0) {
    const d = frames.findIndex((x) => !x.alive);
    if (d >= 2) {
      const [f0, f1, f2] = [frames[d - 2], frames[d - 1], frames[d]];
      // (as step 4: the fall's first frame less its own speed since, against
      // the last frame alive; and the speed's break: against that frame
      // carried on at the speed it had)
      const f3 = frames[d + 1];
      const start = f2.root.clone().sub(f3.root).add(f2.root);
      out.deathRootJumpCm = r3(start.distanceTo(f1.root) * 100);
      // (the turn: against the last frame alive turned on as it turned
      // the frame before; and as it was, his own spin then included)
      const spun = f1.q.clone().multiply(f0.q.clone().invert()).multiply(f1.q);
      out.deathRootTurnDeg = r3((f2.q.angleTo(spun) * 180) / Math.PI);
      out.deathRootSpinDeg = r3((f2.q.angleTo(f1.q) * 180) / Math.PI);
      out.deathRootKinkCm = r3(f2.root.distanceTo(f1.root.clone().multiplyScalar(2).sub(f0.root)) * 100);
      out.deathRootKinkDeg = r3((Math.abs(f2.q.angleTo(f1.q) - f1.q.angleTo(f0.q)) * 180) / Math.PI);
      if (f3) out.deathRootKinkNextCm = r3(f3.root.distanceTo(f2.root.clone().multiplyScalar(2).sub(f1.root)) * 100);
      // (the same of the body as drawn: its pelvis, and its turn)
      if (f3) out.deathPelvisJumpCm = r3(f2.pelvis.clone().sub(f3.pelvis).add(f2.pelvis).distanceTo(f1.pelvis) * 100);
      out.deathPelvisKinkCm = r3(f2.pelvis.distanceTo(f1.pelvis.clone().multiplyScalar(2).sub(f0.pelvis)) * 100);
      if (f3) out.deathPelvisKinkNextCm = r3(f3.pelvis.distanceTo(f2.pelvis.clone().multiplyScalar(2).sub(f1.pelvis)) * 100);
      const spunP = f1.pq.clone().multiply(f0.pq.clone().invert()).multiply(f1.pq);
      out.deathPelvisTurnDeg = r3((f2.pq.angleTo(spunP) * 180) / Math.PI);
    }
  }
  // the procedural head as drawn, dead (gauge.js drawnHead: the head's
  // mesh, its skull's ellipsoid; each helmet's look in place of his own)
  // under the ground: at its deepest (cm), when (s after his death, and as
  // a share of his fall's time), as he lies (cm, his fall over), and the
  // way he lies (LIE's variant, mirror)
  if (!a.alive && !a.body) {
    const dead = frames.filter((f) => f.dh);
    if (dead.length) {
      const cm = (v) => r3(v * 100);
      let lo = Infinity;
      let at = 0;
      let sk = Infinity;
      let first = null;
      const looks = {};
      for (const f of dead) {
        if (f.dh.all < lo) {
          lo = f.dh.all;
          at = f.t;
        }
        if (first == null && f.dh.all < -0.03) first = f.t;
        sk = Math.min(sk, f.dh.skull);
        for (const [n, v] of Object.entries(f.dh.looks)) looks[n] = Math.min(looks[n] ?? Infinity, v);
      }
      const last = dead[dead.length - 1];
      out.drawnHead = {
        cm: cm(lo),
        atS: r3(at - diedAt),
        atShare: r3((at - diedAt) / a.fallTime),
        under3AtShare: first == null ? null : r3((first - diedAt) / a.fallTime),
        skullCm: cm(sk),
        lyingCm: a.settled ? cm(last.dh.all) : null,
        lyingSkullCm: a.settled ? cm(last.dh.skull) : null,
        looksCm: Object.fromEntries(Object.entries(looks).map(([n, v]) => [n, cm(v)])),
        lyingLooksCm: a.settled ? Object.fromEntries(Object.entries(last.dh.looks).map(([n, v]) => [n, cm(v)])) : null,
        lie: `${a.lie.variant}${a.lie.mirror > 0 ? '+' : '-'}`,
        kind: a.lie.rise ? 'rise' : a.lie.thrown ? 'throw' : 'land',
      };
    }
  }
  if (!a.alive) {
    const last = frames[frames.length - 1];
    const under = {};
    for (const n of POINTS) under[n] = r3((last[n].y - ground.f(last[n].x, last[n].z)) * 100);
    out.lieOverCm = under;
    // (his skull as he lies, once his fall is over: limbsOf's capsule, its
    // lowest surface over the ground, cm)
    out.lieSkullCm = a.settled ? r3(last.headLow * 100) : null;
    out.lieInTrunk = POINTS.some((n) => c.obstacles.some((o) => Math.hypot(last[n].x - o.x, last[n].z - o.z) < o.r));
    out.lieOnDeadHorse = POINTS.some((n) => battle.deadHorses.some((dh) => falls.inDeadHorse(dh, last[n].x, last[n].z, 0)));
    if (a.drops) {
      const limbs = G.limbsOf(a);
      let far = 0;
      for (const d of a.drops.list) {
        const cc = d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position);
        const near = Math.min(...limbs.map((l) => G.segSeg(l.a.clone().setY(0), l.b.clone().setY(0), cc.clone().setY(0), cc.clone().setY(0)).d));
        far = Math.max(far, near);
      }
      out.itemsFarM = r3(far);
    }
  }
  // (alive: the lowest of him and of what he holds over the ground)
  {
    const low = {};
    for (const n of POINTS) low[n] = Infinity;
    let item = Infinity;
    let itemUnder = 0;
    for (const fr of frames) {
      if (!fr.alive) continue;
      for (const n of POINTS) low[n] = Math.min(low[n], fr[n].y - ground.f(fr[n].x, fr[n].z));
      if (fr.itemLow != null) {
        item = Math.min(item, fr.itemLow);
        if (fr.itemLow < -0.01) itemUnder += DT;
      }
    }
    out.lowAliveCm = Object.fromEntries(POINTS.map((n) => [n, low[n] === Infinity ? null : r3(low[n] * 100)]));
    out.itemLowCm = item === Infinity ? null : r3(item * 100);
    out.itemUnderS = r3(itemUnder);
  }
  // (what he holds turning, from his leaving the saddle until he is up:
  // the most in a 60 Hz frame, rad, his weapon and his shield; the
  // realistic body's elbows and knees (the joints' middles) over the
  // ground, the least, cm; his body (gauge.js limbsOf) into a tree's or a
  // rock's trunk from 0.3 s on (the gap in the ground's plane less the
  // capsule's and the trunk's radius, as saddle.mjs's): the most, cm)
  {
    const turn = [0, 0];
    const turnAt = [0, 0];
    let elbow = Infinity;
    let knee = Infinity;
    let trunk = -Infinity;
    for (let j = 0; j < frames.length; j++) {
      const fr = frames[j];
      if (!fr.alive || fr.t > 1.3 + 1e-9 || fr.t < ts - 1e-9) continue;
      const pr = frames[j - 1];
      if (pr && pr.alive) {
        for (let i = 0; i < 2; i++) {
          const q = fr.itemQ[i] && pr.itemQ[i] ? fr.itemQ[i].angleTo(pr.itemQ[i]) : 0;
          if (q > turn[i]) {
            turn[i] = q;
            turnAt[i] = fr.t;
          }
        }
      }
      if (a.body) {
        for (const n of ['lowerarm_l', 'lowerarm_r']) elbow = Math.min(elbow, fr[n].y - ground.f(fr[n].x, fr[n].z));
        for (const n of ['calf_l', 'calf_r']) knee = Math.min(knee, fr[n].y - ground.f(fr[n].x, fr[n].z));
      }
      if (fr.t >= 0.3 - 1e-9) {
        for (const l of fr.limbs) {
          for (const o of c.obstacles) {
            const d = G.segSeg(l.a.clone().setY(0), l.b.clone().setY(0), new THREE.Vector3(o.x, 0, o.z), new THREE.Vector3(o.x, 0, o.z)).d;
            trunk = Math.max(trunk, o.r + l.r - d);
          }
        }
      }
    }
    // (and each one's lowest corner over the ground, alive, cm)
    for (let i = 0; i < 2; i++) {
      const lows = frames.filter((x) => x.alive && x.itemLows[i] != null).map((x) => x.itemLows[i]);
      out[i ? 'shieldLowCm' : 'weaponLowCm'] = lows.length ? r3(Math.min(...lows) * 100) : null;
    }
    out.itemTurnAt = turnAt.map((x) => r3(x));
    out.weaponTurnRad = a.weaponMesh ? r3(turn[0]) : null;
    out.shieldTurnRad = a.shieldMesh ? r3(turn[1]) : null;
    if (a.body) {
      out.elbowLowCm = r3(elbow * 100);
      out.kneeLowCm = r3(knee * 100);
    }
    out.trunkInCm = c.obstacles.length ? r3(Math.max(0, trunk) * 100) : null;
  }
  // (and of his whole body: the lowest of the capsules round his bones,
  // gauge.js limbsOf, their surface over the ground under each end, cm;
  // alive, and all through)
  {
    let alive = Infinity;
    let all = Infinity;
    let of = null;
    for (const fr of frames) {
      for (const l of fr.limbs) {
        const low = Math.min(l.a.y - ground.f(l.a.x, l.a.z), l.b.y - ground.f(l.b.x, l.b.z)) - l.r;
        if (low < all) {
          all = low;
          of = `${l.name}@${fr.t.toFixed(3)}`;
        }
        if (fr.alive) alive = Math.min(alive, low);
      }
    }
    out.lowShapeCm = r3(all * 100);
    out.lowShapeOf = of;
    out.lowShapeAliveCm = alive === Infinity ? null : r3(alive * 100);
  }
  // the lowest of him under the ground while he is thrown and as he dies
  {
    const low = {};
    for (const n of POINTS) low[n] = Infinity;
    for (const fr of frames) for (const n of POINTS) low[n] = Math.min(low[n], fr[n].y - ground.f(fr[n].x, fr[n].z));
    out.lowCm = Object.fromEntries(POINTS.map((n) => [n, r3(low[n] * 100)]));
  }
  out.boneTurnMax = r3(turnMax);
  if (!a.body) out.lowLegMax = r3(lowLegMax);
  // the horse: its slide, where it lies, its side against his
  {
    const slid = (h.pos.x - place.x) * fx + (h.pos.z - place.z) * fz;
    out.horseSlideM = r3(slid);
    out.horseSlideWant = r3(Math.min(0.4 * Math.abs(c.v), 6));
    // (off the trunks where it lies; or no nearer them than where it died)
    const roomAt = (x, z, y) => Math.min(Infinity, ...c.obstacles.map((o) => boxGap(h, x, z, o.x, o.z, h.fallDir || 1, y) - o.r - 0.1));
    const room = roomAt(h.pos.x, h.pos.z, h.yaw);
    out.horseClearOfTrunks = room >= -1e-9;
    out.horseNoNearer = room >= Math.min(0, roomAt(place.x, place.z, wayOf(h))) - 1e-9;
    // (how deep the deepest trunk is in its body as it lies, m: 0 none)
    out.horseTrunkInM = r3(Math.max(0, -Math.min(Infinity, ...c.obstacles.map((o) => boxGap(h, h.pos.x, h.pos.z, o.x, o.z, h.fallDir || 1) - o.r))));
    out.horseOnWalkable = terrain.walkable(place.x, place.z, h.pos.x, h.pos.z) && Math.abs(h.pos.x) < LIM && Math.abs(h.pos.z) < LIM;
    const lastParts = frames[frames.length - 1].parts;
    const barrel = lastParts[0].a.clone().add(lastParts[0].b).multiplyScalar(0.5);
    const hs = Math.sign((barrel.x - place.x) * lx + (barrel.z - place.z) * lz);
    const ms = Math.sign((fl.pelvis.x - place.x) * lx + (fl.pelvis.z - place.z) * lz);
    out.horseSideOpposite = hs !== 0 && ms !== 0 ? hs !== ms : null;
    if (!h.rig.skinned) {
      const bl = frames.filter((x) => x.barrel != null).map((x) => x.barrel);
      out.barrelLowM = r3(Math.min(...bl));
      out.barrelEndM = r3(bl[bl.length - 1]);
    }
    out.horseBoneTurn = r3(horseTurn);
    // (its head dropped in its first 0.6 s: the most, m)
    out.horseHeadDropM = r3(Math.max(...frames.filter((x) => x.t <= 0.6 + 1e-9).map((x) => frames[0].horseHead - x.horseHead)));
  }
  // (dead, the realistic body's thighs: their capsules' (gauge.js limbsOf)
  // lowest surface over the ground, cm; where his pos ends against the
  // map's walkable limit, m past it)
  {
    const d = frames.findIndex((f) => !f.alive);
    if (d >= 0 && a.body) {
      let th = Infinity;
      for (let j = d; j < frames.length; j++) {
        for (const l of frames[j].limbs) {
          if (l.name.startsWith('thigh')) th = Math.min(th, l.a.y - ground.f(l.a.x, l.a.z) - l.r, l.b.y - ground.f(l.b.x, l.b.z) - l.r);
        }
      }
      out.deadThighCm = r3(th * 100);
    }
    out.endPastM = r3(Math.max(Math.abs(a.pos.x), Math.abs(a.pos.z)) - LIM);
  }
  partTwo(a, c, tp, frames, out, h, place, deadTurn);
  partThree(a, c, tp, frames, out);
  partThreeBody(a, c, tp, frames, out);
  if (!a.alive) sim += `;${planVals(a.fallPlan)};${a.fallTime};${a.lieAt ? Array.from(a.lieAt).join(',') : ''}`;
  if (h.slideTurn) sim += `;T${h.slideTurn}`;
  let hash = 0x811c9dc5;
  for (let j = 0; j < sim.length; j++) hash = Math.imul(hash ^ sim.charCodeAt(j), 16777619);
  out.simDigest = (hash >>> 0).toString(16);
  return out;
}

const results = [];
const t0 = Date.now();
// (--rev: the cases run last to first, their results kept in their order:
// each case's simDigest must be the same either way, and alone with --only)
for (const c of process.argv.includes('--rev') ? [...cases].reverse() : cases) {
  if (ONLY && !ONLY.has(c.i)) continue;
  try {
    results.push(runCase(c));
  } catch (e) {
    results.push({ i: c.i, group: c.group, error: String(e && e.stack) });
  }
}
results.sort((p, q) => p.i - q.i);
const ok = results.filter((r) => !r.error);
const vals = (k, f = () => true) => ok.filter(f).map((r) => r[k]).filter((x) => x != null && Number.isFinite(x));
const spread = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: r3(s[0]), p10: r3(q(0.1)), p50: r3(q(0.5)), p90: r3(q(0.9)), max: r3(s[s.length - 1]) };
};
const fast = (r) => r.plan && !r.plan.slow;
// (the procedural head as drawn, dead: its spread, how many under 3, 5 and
// 8 cm, as he lies too; by how he died (in his throw before te, on his
// hands and knees or getting up, as he landed) and the way he lies; with
// each helmet)
function drawnSummary(rs) {
  if (!rs.length) return null;
  const by = (f) => {
    const o = {};
    for (const r of rs) (o[f(r)] ||= []).push(r);
    return Object.fromEntries(Object.entries(o).map(([k, xs]) => [k, { n: xs.length, min: Math.min(...xs.map((r) => r.drawnHead.cm)), under3: xs.filter((r) => r.drawnHead.cm < -3).length, lyingMin: Math.min(...xs.map((r) => r.drawnHead.lyingCm ?? Infinity)) }]));
  };
  const lying = rs.filter((r) => r.drawnHead.lyingCm != null);
  return {
    cm: spread(rs.map((r) => r.drawnHead.cm)),
    under3: rs.filter((r) => r.drawnHead.cm < -3).length,
    under5: rs.filter((r) => r.drawnHead.cm < -5).length,
    under8: rs.filter((r) => r.drawnHead.cm < -8).length,
    lyingCm: spread(lying.map((r) => r.drawnHead.lyingCm)),
    lyingUnder3: lying.filter((r) => r.drawnHead.lyingCm < -3).length,
    skullCm: spread(rs.map((r) => r.drawnHead.skullCm)),
    skullUnder3: rs.filter((r) => r.drawnHead.skullCm < -3).length,
    under3AtShare: spread(rs.map((r) => r.drawnHead.under3AtShare).filter((x) => x != null)),
    byKind: by((r) => r.drawnHead.kind),
    byLie: by((r) => r.drawnHead.lie),
    looks: Object.fromEntries(HEAD_LOOKS.map((l) => l || 'none').map((n) => [n, { min: Math.min(...rs.map((r) => r.drawnHead.looksCm[n])), under3: rs.filter((r) => r.drawnHead.looksCm[n] < -3).length, lyingMin: Math.min(...lying.map((r) => r.drawnHead.lyingLooksCm[n])), lyingUnder3: lying.filter((r) => r.drawnHead.lyingLooksCm[n] < -3).length }])),
  };
}
const summary = {
  tree: ROOT,
  // (every case's simDigest as one: equal for two trees whose simulation is the same)
  simDigest: (() => {
    let x = 0x811c9dc5;
    const all = results.map((r) => r.simDigest || r.error || '').join(';');
    for (let j = 0; j < all.length; j++) x = Math.imul(x ^ all.charCodeAt(j), 16777619);
    return (x >>> 0).toString(16);
  })(),
  preset: LOW ? 'lowest' : 'medium',
  cases: results.length,
  drawnHead: LOW ? drawnSummary(ok.filter((r) => r.drawnHead)) : null,
  errors: results.filter((r) => r.error).length,
  seconds: (Date.now() - t0) / 1000,
  helplessS: spread(vals('helplessS')),
  helpless13: ok.filter((r) => r.helplessS != null && Math.abs(r.helplessS - 1.3) <= DT + 1e-9).length,
  helplessN: ok.filter((r) => r.helplessS != null).length,
  blowsShortened: ok.filter((r) => r.blowsShortened === true).length,
  plan: STEP5
    ? {
        kinds: ok.reduce((m, r) => ((m[r.plan.kind] = (m[r.plan.kind] || 0) + 1), m), {}),
        living0: ok.filter((r) => r.plan.living === 0).length,
        flip: ok.filter((r) => r.plan.flip).length,
        sumExact: ok.filter((r) => Math.abs(r.plan.sum - 1.3) < 1e-12).length,
        fastTs: spread(ok.filter(fast).map((r) => r.plan.ts)),
        fastAir: spread(ok.filter(fast).map((r) => r.plan.air)),
        fastRoll: spread(ok.filter(fast).map((r) => r.plan.roll)),
        fastRise: spread(ok.filter(fast).map((r) => r.plan.rise)),
        slideM: spread(ok.filter(fast).map((r) => r.plan.slideM)),
        tries: spread(ok.map((r) => r.plan.tries)),
        vy: spread(ok.filter(fast).map((r) => r.plan.vy)),
      }
    : null,
  pathM: spread(vals('pathM')),
  asideLand: spread(vals('asideLand', (r) => r.v >= 4)),
  asideUp: spread(vals('asideUp')),
  horseInto: spread(vals('horseInto')),
  horseDeeper: spread(vals('horseDeeper')),
  horseLate: spread(vals('horseLate')),
  horseRuleBroken: ok.filter((r) => r.horseInto > 0 || r.horseDeeper > 0 || r.horseLate > 0).length,
  // (step 8 part 5: dead in his throw, until 1.3 s and to the end (All);
  // how deep the drawn horse has him at the end; alive, his feet's rise
  // from his leaving the saddle until the horse lets them go)
  horseIntoDead: spread(vals('horseIntoDead')),
  horseDeeperDead: spread(vals('horseDeeperDead')),
  horseLateDead: spread(vals('horseLateDead')),
  horseRuleBrokenDead: ok.filter((r) => r.horseIntoDead > 0 || r.horseDeeperDead > 0 || r.horseLateDead > 0).length,
  horseRuleBrokenDeadAll: ok.filter((r) => r.horseIntoDeadAll > 0 || r.horseDeeperDeadAll > 0 || r.horseLateDeadAll > 0).length,
  horseDeadEndCm: spread(vals('horseDeadEndCm', (r) => r.horseDeadEndCm > 0)),
  liveFootRiseCm: spread(vals('liveFootRiseCm')),
  landGapDrawnM: spread(vals('landGapDrawnM')),
  landGapDrawnUnder03: ok.filter((r) => r.landGapDrawnM < 0.3).length,
  landGapPlanM: spread(vals('landGapPlanM')),
  landGapPlanUnder03: ok.filter((r) => r.landGapPlanM < 0.3).length,
  livingLandM: spread(vals('livingLandM')),
  livingUpM: spread(vals('livingUpM')),
  livingUnder05: ok.filter((r) => r.livingLandM != null && Math.min(r.livingLandM, r.livingEndM, r.livingUpM) < 0.5).length,
  livingN: ok.filter((r) => r.livingLandM != null).length,
  posPelvisM: spread(vals('posPelvisM')),
  posPelvisEarlyM: spread(vals('posPelvisEarlyM')),
  posPelvisRiseM: spread(vals('posPelvisRiseM')),
  posPelvisUpM: spread(vals('posPelvisUpM')),
  sepMaxCm: spread(vals('sepMaxCm')),
  sepCrowdMaxCm: spread(vals('sepMaxCm', (r) => r.group === 'crowd' || r.livingLandM != null)),
  riseFootSlideCm: spread(vals('riseFootSlideCm')),
  risePelvisLowM: spread(vals('risePelvisLowM')),
  standSoleCmSlope: spread(vals('standSoleCm', (r) => r.kind === 'slope')),
  throwRootJumpCm: spread(vals('throwRootJumpCm', (r) => r.rideClean)),
  throwRootTurnDeg: spread(vals('throwRootTurnDeg', (r) => r.rideClean)),
  horseRootJumpCm: spread(vals('horseRootJumpCm', (r) => r.rideClean)),
  horseRootJumpAllCm: spread(vals('horseRootJumpCm')),
  horseYawStepRad: spread(vals('horseYawStepRad')),
  rideUnclean: ok.filter((r) => !r.rideClean).length,
  pelvisV0Ratio: spread(vals('pelvisV0Ratio', (r) => r.v >= 4)),
  deathRootJumpCm: spread(vals('deathRootJumpCm')),
  deathRootTurnDeg: spread(vals('deathRootTurnDeg')),
  deathRootKinkCm: spread(vals('deathRootKinkCm')),
  deathRootKinkDeg: spread(vals('deathRootKinkDeg')),
  deaths: ok.filter((r) => r.diedAt != null).length,
  diedAt: spread(vals('diedAt')),
  lieInTrunk: ok.filter((r) => r.lieInTrunk).length,
  lieOnDeadHorse: ok.filter((r) => r.lieOnDeadHorse).length,
  deadThighCm: spread(vals('deadThighCm')),
  deadThighUnder12: ok.filter((r) => r.deadThighCm < -12).length,
  endPastM: spread(vals('endPastM')),
  endPast: ok.filter((r) => r.endPastM > 1e-3).length,
  lieUnder3: ok.filter((r) => r.lieOverCm && ['head', 'pelvis', 'foot_l', 'foot_r'].some((n) => r.lieOverCm[n] < -3)).length,
  lieSlopeOff: ok.filter((r) => r.lieOverCm && r.kind === 'slope' && POINTS.some((n) => r.lieOverCm[n] < (n.startsWith('hand') ? -5 : -3) || r.lieOverCm[n] > 30)).length,
  lieSkullCm: spread(vals('lieSkullCm')),
  itemsFarM: spread(vals('itemsFarM')),
  lowCm: Object.fromEntries(POINTS.map((n) => [n, spread(ok.map((r) => r.lowCm[n]))])),
  lowAliveCm: Object.fromEntries(POINTS.map((n) => [n, spread(ok.map((r) => r.lowAliveCm[n]).filter((x) => x != null))])),
  itemLowCm: spread(vals('itemLowCm')),
  lowShapeCm: spread(vals('lowShapeCm')),
  lowShapeAliveCm: spread(vals('lowShapeAliveCm')),
  itemUnderS: spread(vals('itemUnderS')),
  riseKneeSlideCm: spread(vals('riseKneeSlideCm')),
  riseSoleSlope: { lo: spread(vals('riseSoleLoCm', (r) => r.kind === 'slope')), hi: spread(vals('riseSoleHiCm', (r) => r.kind === 'slope')) },
  riseSoleFlat: { lo: spread(vals('riseSoleLoCm', (r) => r.kind !== 'slope')), hi: spread(vals('riseSoleHiCm', (r) => r.kind !== 'slope')) },
  deathRootSpinDeg: spread(vals('deathRootSpinDeg')),
  boneTurnMax: spread(vals('boneTurnMax')),
  lowLegMax: spread(vals('lowLegMax')),
  horseSlideM: spread(vals('horseSlideM', (r) => r.v >= 11 && r.v <= 14)),
  horseSlideErr: spread(ok.filter((r) => r.group !== 'speed' && r.kind === 'flat').map((r) => r.horseSlideM - Math.sign(r.v) * r.horseSlideWant)),
  horseClearOfTrunks: ok.filter((r) => r.horseClearOfTrunks).length,
  horseNoNearer: ok.filter((r) => r.horseNoNearer).length,
  weaponTurnRad: spread(vals('weaponTurnRad')),
  shieldTurnRad: spread(vals('shieldTurnRad')),
  weaponLowCm: spread(vals('weaponLowCm')),
  shieldLowCm: spread(vals('shieldLowCm')),
  itemTurnOver03: ok.filter((r) => r.weaponTurnRad > 0.3 || r.shieldTurnRad > 0.3).length,
  itemTurnOver1: ok.filter((r) => r.weaponTurnRad > 1 || r.shieldTurnRad > 1).length,
  elbowLowCm: spread(vals('elbowLowCm')),
  kneeLowCm: spread(vals('kneeLowCm')),
  jointUnder5: ok.filter((r) => r.elbowLowCm < -5 || r.kneeLowCm < -5).length,
  trunkInCm: spread(vals('trunkInCm')),
  trunkOver2: ok.filter((r) => r.trunkInCm > 2).length,
  horseTrunkIn: ok.filter((r) => r.horseTrunkInM > 0).length,
  horseTrunkInM: spread(vals('horseTrunkInM', (r) => r.horseTrunkInM > 0)),
  horseBrakeCm: spread(vals('horseBrakeCm', (r) => r.rideClean)),
  horseBrakeAllCm: spread(vals('horseBrakeCm')),
  horseOnWalkable: ok.filter((r) => r.horseOnWalkable).length,
  horseSideOpposite: ok.filter((r) => r.horseSideOpposite === true).length,
  horseSideJudged: ok.filter((r) => r.horseSideOpposite != null).length,
  barrelLowM: spread(vals('barrelLowM')),
  barrelEndM: spread(vals('barrelEndM')),
  horseBoneTurn: spread(vals('horseBoneTurn')),
  horseHeadDropM: spread(vals('horseHeadDropM', (r) => r.v >= 11 && r.v <= 14)),
  killUs: spread(vals('killUs')),
  poseUs: spread(vals('poseUs')),
  x: partTwoSummary(),
  k: partThreeSummary(),
};


// The drawn body about his death (out.kb, deaths in a throw): the hips'
// own pitch up after it (in the plane of the throw's heading, degrees: his
// pelvis' up, hips to spine_01 (the procedural hips' up); and the rig's
// root's, which carries on unseen), the thighs' swing (degrees, 0.5 s), the
// second difference of the skull, the neck, the chest and the pelvis (cm;
// the most over the first 8 frames dead, and the living's over the 6
// before), the pelvis' rise over its height as he died (cm), and how long
// until the pelvis is 5 cm lower and the skull 10 cm (s); the skull
// (limbsOf's capsule, its lowest surface: fr.headLow) at its lowest over
// the ground dead (cm).
function partThreeBody(a, c, tp, frames, out) {
  const d = frames.findIndex((f) => !f.alive);
  if (d < 2 || !tp || !out.k) return;
  const R = {};
  out.kb = R;
  const ref = frames[d - 1];
  const fx = tp.fx;
  const fz = tp.fz;
  const pitchOf = (u) => (Math.atan2(u.x * fx + u.z * fz, u.y) * 180) / Math.PI;
  const rootUp = (f) => new THREE.Vector3(0, 1, 0).applyQuaternion(f.q);
  let hipUp = -Infinity;
  let rootUpMost = -Infinity;
  const h0 = pitchOf(ref.hipUp);
  const r0 = pitchOf(rootUp(ref));
  for (let j = d; j < frames.length; j++) {
    hipUp = Math.max(hipUp, h0 - pitchOf(frames[j].hipUp));
    rootUpMost = Math.max(rootUpMost, r0 - pitchOf(rootUp(frames[j])));
  }
  R.hipPitchUpDeg = r3(hipUp);
  R.rootPitchUpDeg = r3(rootUpMost);
  const thigh = (f, i) => {
    const v = f.knee[i].clone().sub(f.hip[i]).normalize();
    return (Math.atan2(v.x * fx + v.z * fz, -v.y) * 180) / Math.PI;
  };
  let th = 0;
  for (let i = 0; i < 2; i++) {
    const t0 = thigh(ref, i);
    for (let j = d; j < frames.length && frames[j].t <= ref.t + 0.5 + 1e-9; j++) th = Math.max(th, Math.abs(thigh(frames[j], i) - t0));
  }
  R.thighSwingDeg = r3(th);
  const k2 = (key, j) => frames[j][key].distanceTo(frames[j - 1][key].clone().multiplyScalar(2).sub(frames[j - 2][key])) * 100;
  for (const key of ['skull', 'neck', 'chest', 'pelvis']) {
    let m = 0;
    for (let j = d; j < Math.min(frames.length, d + 8); j++) m = Math.max(m, k2(key, j));
    R[`${key}KinkCm`] = r3(m);
    let la = 0;
    for (let j = Math.max(2, d - 6); j < d; j++) la = Math.max(la, k2(key, j));
    R[`${key}AliveKinkCm`] = r3(la);
  }
  const y0 = gy(ref.pelvis);
  const j5 = frames.findIndex((f, j) => j >= d && gy(f.pelvis) < y0 - 0.05);
  R.pelvisDrop5S = j5 < 0 ? null : r3(frames[j5].t - ref.t);
  let pr = -Infinity;
  for (let j = d; j < frames.length; j++) pr = Math.max(pr, gy(frames[j].pelvis) - y0);
  R.pelvisRiseCm = r3(pr * 100);
  const s0 = gy(ref.skull);
  const j10 = frames.findIndex((f, j) => j >= d && gy(f.skull) < s0 - 0.1);
  R.headDrop10S = j10 < 0 ? null : r3(frames[j10].t - ref.t);
  // (his knees (their joints' middles) at their lowest over the ground dead,
  // cm)
  let kl = Infinity;
  for (let j = d; j < frames.length; j++) for (let i = 0; i < 2; i++) kl = Math.min(kl, gy(frames[j].knee[i]));
  R.kneeLowCm = r3(kl * 100);
  let sl = Infinity;
  for (let j = d; j < frames.length; j++) sl = Math.min(sl, frames[j].headLow);
  R.skullLowCm = r3(sl * 100);
  // (the pelvis' and skull's rise over their lowest since he died: down
  // through where they lie and back up, cm)
  for (const key of ['pelvis', 'skull']) {
    let lo = Infinity;
    let rb = 0;
    for (let j = d; j < frames.length; j++) {
      const y = gy(frames[j][key]);
      lo = Math.min(lo, y);
      rb = Math.max(rb, y - lo);
    }
    R[`${key}ReboundCm`] = r3(rb * 100);
  }
}

// (the part-3 gauges: deaths by phase (before te, from te to the end of
// the throw, after it), how many miss each target, the most)
function partThreeSummary() {
  const xs = ok.filter((r) => r.k);
  const by = {};
  for (const ph of ['before', 'rise', 'after']) {
    const rs = xs.filter((r) => r.k.phase === ph);
    if (!rs.length) continue;
    const mx = (f) => {
      const v = rs.map(f).filter((x) => x != null && Number.isFinite(x));
      return v.length ? r3(Math.max(...v)) : null;
    };
    const mn = (f) => {
      const v = rs.map(f).filter((x) => x != null && Number.isFinite(x));
      return v.length ? r3(Math.min(...v)) : null;
    };
    const n = (f) => rs.filter(f).length;
    const med = (v) => {
      const w = v.filter((x) => x != null && Number.isFinite(x)).sort((p, q) => p - q);
      return w.length ? r3(w[Math.floor(w.length / 2)]) : null;
    };
    by[ph] = {
      n: rs.length,
      simBack: n((r) => r.k.simBack),
      drawnBack: n((r) => r.k.drawnBack),
      simHeadAbsMaxDeg: mx((r) => Math.abs(r.k.simHeadDeg)),
      simHeadOff10: n((r) => Math.abs(r.k.simHeadDeg) > 10),
      drawnVsSimMaxDeg: mx((r) => Math.abs(ANG((r.k.drawnHeadDeg - r.k.simHeadDeg) / DEG) * DEG)),
      lieAlongM: [mn((r) => r.k.lieAlongM), mx((r) => r.k.lieAlongM)],
      lieAcrossAbsMaxM: mx((r) => Math.abs(r.k.lieAcrossM)),
      headRiseMaxCm: mx((r) => r.x && r.x.deadHeadRiseCm),
      headRiseOver3: n((r) => r.x && r.x.deadHeadRiseCm > 3),
      pitchUpMaxDeg: mx((r) => r.x && r.x.deadPitchUpDeg),
      pitchUpOver5: n((r) => r.x && r.x.deadPitchUpDeg > 5),
      pitchUpSignedMaxDeg: mx((r) => r.k.pitchUpSignedDeg),
      passVert: n((r) => r.k.passVert),
      overHead: n((r) => r.k.overHead),
      spinMaxDeg: mx((r) => r.k.yawTravelDeg - Math.abs(r.k.yawNetDeg)),
      yawTravelOverTurn: mx((r) => r.k.yawTravelDeg - Math.abs(r.k.simHeadDeg)),
      yawNetVsSimMaxDeg: mx((r) => Math.abs(ANG((r.k.yawNetDeg - r.k.simHeadDeg) / DEG) * DEG)),
      yawOverTurn10: n((r) => r.k.yawTravelDeg - Math.abs(r.k.simHeadDeg) > 10),
      turnOver90: n((r) => Math.abs(r.k.simHeadDeg) > 90 + 1e-6),
      hipPitchUpMaxDeg: mx((r) => r.kb && r.kb.hipPitchUpDeg),
      hipPitchUpOver5: n((r) => r.kb && r.kb.hipPitchUpDeg > 5),
      rootFramePitchUpMaxDeg: mx((r) => r.kb && r.kb.rootPitchUpDeg),
      thighSwingMaxDeg: mx((r) => r.kb && r.kb.thighSwingDeg),
      skullKinkMaxCm: mx((r) => r.kb && r.kb.skullKinkCm),
      skullKinkMedCm: med(rs.map((r) => r.kb && r.kb.skullKinkCm)),
      skullAliveKinkMaxCm: mx((r) => r.kb && r.kb.skullAliveKinkCm),
      neckKinkMaxCm: mx((r) => r.kb && r.kb.neckKinkCm),
      chestKinkMaxCm: mx((r) => r.kb && r.kb.chestKinkCm),
      pelvisKinkMaxCm: mx((r) => r.kb && r.kb.pelvisKinkCm),
      pelvisAliveKinkMaxCm: mx((r) => r.kb && r.kb.pelvisAliveKinkCm),
      pelvisRiseMaxCm: mx((r) => r.kb && r.kb.pelvisRiseCm),
      pelvisRiseOver3: n((r) => r.kb && r.kb.pelvisRiseCm > 3),
      pelvisDrop5MaxS: mx((r) => r.kb && r.kb.pelvisDrop5S),
      pelvisDrop5MedS: med(rs.map((r) => r.kb && r.kb.pelvisDrop5S)),
      headDrop10MaxS: mx((r) => r.kb && r.kb.headDrop10S),
      kneeOverLieMaxRad: mx((r) => r.x && r.x.deadKneeOverLieRad),
      kneeOverLie03: n((r) => r.x && r.x.deadKneeOverLieRad > 0.3),
      kneeLowMinCm: mn((r) => r.kb && r.kb.kneeLowCm),
      kneeUnder5: n((r) => r.kb && r.kb.kneeLowCm < -5),
      jumpMaxCm: mx((r) => r.deathRootJumpCm),
      jumpOver3: n((r) => r.deathRootJumpCm > 3),
      kinkMaxCm: mx((r) => r.deathRootKinkCm),
      kinkOver3: n((r) => r.deathRootKinkCm > 3),
      kinkNextMaxCm: mx((r) => r.deathRootKinkNextCm),
      kinkNextOver3: n((r) => r.deathRootKinkNextCm > 3),
      aliveKinkMaxCm: mx((r) => r.k.aliveKinkCm),
      kinkOverAlive: n((r) => Math.max(r.deathRootKinkCm || 0, r.deathRootKinkNextCm || 0) > Math.max(3, r.k.aliveKinkCm + 0.3)),
      turnMaxDeg: mx((r) => r.deathRootTurnDeg),
      turnOver3: n((r) => r.deathRootTurnDeg > 3),
      kinkDegMax: mx((r) => r.deathRootKinkDeg),
      pelvisJumpMaxCm: mx((r) => r.deathPelvisJumpCm),
      pelvisJumpOver3: n((r) => r.deathPelvisJumpCm > 3),
      pelvisKinkAtMaxCm: mx((r) => Math.max(r.deathPelvisKinkCm ?? 0, r.deathPelvisKinkNextCm ?? 0)),
      pelvisKinkAtOver3: n((r) => Math.max(r.deathPelvisKinkCm ?? 0, r.deathPelvisKinkNextCm ?? 0) > 3),
      pelvisTurnMaxDeg: mx((r) => r.deathPelvisTurnDeg),
      pelvisTurnOver3: n((r) => r.deathPelvisTurnDeg > 3),
      pelvisKinkOver3: n((r) => r.kb && r.kb.pelvisKinkCm > 3),
      skullKinkOver5: n((r) => r.kb && r.kb.skullKinkCm > 5),
      pelvisReboundMaxCm: mx((r) => r.kb && r.kb.pelvisReboundCm),
      pelvisReboundOver2: n((r) => r.kb && r.kb.pelvisReboundCm > 2),
      pelvisReboundOver4: n((r) => r.kb && r.kb.pelvisReboundCm > 4),
      skullReboundMaxCm: mx((r) => r.kb && r.kb.skullReboundCm),
      skullLowMinCm: mn((r) => r.kb && r.kb.skullLowCm),
      skullUnder5: n((r) => r.kb && r.kb.skullLowCm < -5),
      skullUnder8: n((r) => r.kb && r.kb.skullLowCm < -8),
      lieSkullMinCm: mn((r) => r.lieSkullCm),
      boneRateMax: mx((r) => r.x && r.x.deadTurnMax),
      boneRateOver: n((r) => r.x && r.x.deadTurnMax > 14 / 60 + 0.005),
      pelvisKink2MaxCm: mx((r) => r.x && r.x.deadPelvisKink2Cm),
      rootTurn2MaxDeg: mx((r) => r.x && r.x.deadRootTurn2Deg),
      // (step 8 part 7: his ankles' lowest over the ground dead, and how many
      // under the plan's 3 cm)
      footLowMinCm: mn((r) => r.x && r.x.deadFootLowCm),
      footUnder3: n((r) => r.x && r.x.deadFootLowCm < -3),
      footRiseMaxCm: mx((r) => r.x && r.x.deadFootRiseCm),
      footRiseOver5: n((r) => r.x && r.x.deadFootRiseCm > 5),
      footReboundOver1: n((r) => r.x && r.x.deadFootReboundCm > 1),
      // (the dead feet's rebound: partTwo, deadFootUpCm and on)
      footOverPelvisReboundMaxCm: mx((r) => r.x && r.x.deadFootOverPelvisReboundCm),
      footOverPelvisReboundOver5: n((r) => r.x && r.x.deadFootOverPelvisReboundCm > 5),
      footOverPelvisGroundReboundMaxCm: mx((r) => r.x && r.x.deadFootOverPelvisGroundReboundCm),
      footOverPelvisGroundReboundOver5: n((r) => r.x && r.x.deadFootOverPelvisGroundReboundCm > 5),
      footGroundReboundMaxCm: mx((r) => r.x && r.x.deadFootGroundReboundCm),
      footGroundReboundOver3: n((r) => r.x && r.x.deadFootGroundReboundCm > 3),
      footUpMaxCm: mx((r) => r.x && r.x.deadFootUpCm),
      footUpOver5: n((r) => r.x && r.x.deadFootUpCm > 5),
      footPopMaxCm: mx((r) => r.x && r.x.deadFootPopCm),
      footPopOver5: n((r) => r.x && r.x.deadFootPopCm > 5),
      toesReboundMaxCm: mx((r) => r.x && r.x.deadToesReboundCm),
      toesReboundOver5: n((r) => r.x && r.x.deadToesReboundCm > 5),
      lowMinCm: mn((r) => Math.min(...POINTS.map((p) => r.lowCm[p]))),
      lowUnder5: n((r) => POINTS.some((p) => r.lowCm[p] < -5)),
      lowShapeMinCm: mn((r) => r.lowShapeCm),
      lieInTrunk: n((r) => r.lieInTrunk),
      lieOnDeadHorse: n((r) => r.lieOnDeadHorse),
      lieUnder3: n((r) => r.lieOverCm && ['head', 'pelvis', 'foot_l', 'foot_r'].some((p) => r.lieOverCm[p] < -3)),
      lieSlopeOff: n((r) => r.lieOverCm && r.kind === 'slope' && POINTS.some((p) => r.lieOverCm[p] < (p.startsWith('hand') ? -5 : -3) || r.lieOverCm[p] > 30)),
      touchLateS: mx((r) => r.x && r.x.deadTouchT - r.diedAt - r.k.fallTime),
      // (step 8 part 5: the horse rule dead, until 1.3 s and to the end; the
      // deepest and the farthest past it of those that break it, cm; the
      // dead feet's rise from when the horse lets them go)
      horseRuleBrokenDead: n((r) => r.horseIntoDead > 0 || r.horseDeeperDead > 0 || r.horseLateDead > 0),
      horseRuleBrokenDeadAll: n((r) => r.horseIntoDeadAll > 0 || r.horseDeeperDeadAll > 0 || r.horseLateDeadAll > 0),
      horseDeadDepthMaxCm: mx((r) => (r.horseDeadWorst && r.horseDeadWorst.b > 0 ? r.horseDeadWorst.depthCm : null)),
      horseDeadBreachMaxCm: mx((r) => (r.horseDeadWorst && r.horseDeadWorst.b > 0 ? r.horseDeadWorst.b * 100 : null)),
      footRiseOffHorseMaxCm: mx((r) => r.x && r.x.deadFootRiseOffHorseCm),
      footRiseOffHorseOver5: n((r) => r.x && r.x.deadFootRiseOffHorseCm > 5),
      // (step 8 part 6: the dead ankles' drop a 60 Hz frame, in the world and
      // against the hip, and its speed-up; kicks of the ankles and knees)
      ankleDropMaxCm: mx((r) => r.x && r.x.deadAnkleDropCm),
      ankleDropOver15: n((r) => r.x && r.x.deadAnkleDropCm > 15),
      ankleHipDropMaxCm: mx((r) => r.x && r.x.deadAnkleHipDropCm),
      ankleHipDropOver9: n((r) => r.x && r.x.deadAnkleHipDropCm > 9),
      ankleHipJerkMaxCm: mx((r) => r.x && r.x.deadAnkleHipJerkCm),
      ankleKicks: n((r) => r.x && r.x.deadAnkleKicks > 0),
      ankleKickMaxCm: mx((r) => r.x && r.x.deadAnkleKickCm),
      kneeKicks: n((r) => r.x && r.x.deadKneeKicks > 0),
      kneeKickMaxCm: mx((r) => r.x && r.x.deadKneeKickCm),
      // (and his legs flicking: 3 and more big reversals)
      legFlicks: n((r) => r.x && r.x.deadLegFlicks >= 3),
    };
  }
  return by;
}

// (the part-2 gauges' spread, and how many cases miss each target)
function partTwoSummary() {
  const xs = ok.filter((r) => r.x);
  const xv = (f, g = () => true) => xs.filter(g).map((r) => f(r.x, r)).filter((x) => x != null && Number.isFinite(x));
  const count = (f) => xs.filter((r) => f(r.x, r)).length;
  const dead = (r) => r.x.deadFootRiseCm != null;
  const tally = (f, g = () => true) => xs.filter(g).reduce((m, r) => ((m[f(r.x)] = (m[f(r.x)] || 0) + 1), m), {});
  return {
    deaths: xs.filter(dead).length,
    deadByPhase: tally((x) => x.diedPhase, dead),
    deadFootLowCm: spread(xv((x) => x.deadFootLowCm)),
    deadFootUnder3: count((x) => x.deadFootLowCm < -3),
    deadFootRiseCm: spread(xv((x) => x.deadFootRiseCm)),
    deadFootRiseOver5: count((x) => x.deadFootRiseCm > 5),
    deadFootRiseOffHorseCm: spread(xv((x) => x.deadFootRiseOffHorseCm)),
    deadFootRiseOffHorseOver5: count((x) => x.deadFootRiseOffHorseCm > 5),
    deadAnkleDropCm: spread(xv((x) => x.deadAnkleDropCm)),
    deadAnkleDropOver15: count((x) => x.deadAnkleDropCm > 15),
    deadAnkleHipDropCm: spread(xv((x) => x.deadAnkleHipDropCm)),
    deadAnkleHipDropOver9: count((x) => x.deadAnkleHipDropCm > 9),
    deadAnkleKicks: count((x) => x.deadAnkleKicks > 0),
    deadAnkleKickCm: spread(xv((x) => x.deadAnkleKickCm)),
    deadKneeKicks: count((x) => x.deadKneeKicks > 0),
    deadKneeKickCm: spread(xv((x) => x.deadKneeKickCm)),
    deadLegFlicks: spread(xv((x) => x.deadLegFlicks)),
    deadLegFlickOver3: count((x) => x.deadLegFlicks >= 3),
    lowHeldSoleRiseMs: spread(xv((x) => x.lowHeldSoleRiseMs)),
    lowHeldSoleRiseOver2: count((x) => x.lowHeldSoleRiseMs > 2.05),
    lowHoldMs: tally((x) => x.lowHoldMs, (r) => r.x.lowHoldMs !== undefined),
    lowLetGo: count((x) => x.lowLetGoS != null),
    lowLetGoS: spread(xv((x) => x.lowLetGoS)),
    deadFootReboundCm: spread(xv((x) => x.deadFootReboundCm)),
    deadFootReboundOver1: count((x) => x.deadFootReboundCm > 1),
    deadFootOverPelvisCm: spread(xv((x) => x.deadFootOverPelvisCm)),
    deadFootOverPelvisOver5: count((x) => x.deadFootOverPelvisCm > 5),
    deadFootOverPelvisReboundCm: spread(xv((x) => x.deadFootOverPelvisReboundCm)),
    deadFootOverPelvisReboundOver1: count((x) => x.deadFootOverPelvisReboundCm > 1),
    deadFootOverPelvisReboundOver5: count((x) => x.deadFootOverPelvisReboundCm > 5),
    deadFootOverPelvisGroundReboundCm: spread(xv((x) => x.deadFootOverPelvisGroundReboundCm)),
    deadFootOverPelvisGroundReboundOver5: count((x) => x.deadFootOverPelvisGroundReboundCm > 5),
    deadFootGroundReboundCm: spread(xv((x) => x.deadFootGroundReboundCm)),
    deadFootGroundReboundOver3: count((x) => x.deadFootGroundReboundCm > 3),
    deadFootUpCm: spread(xv((x) => x.deadFootUpCm)),
    deadFootUpOver5: count((x) => x.deadFootUpCm > 5),
    deadFootPopCm: spread(xv((x) => x.deadFootPopCm)),
    deadFootPopOver5: count((x) => x.deadFootPopCm > 5),
    deadToesReboundCm: spread(xv((x) => x.deadToesReboundCm)),
    deadToesReboundOver5: count((x) => x.deadToesReboundCm > 5),
    deadHeadRiseCm: spread(xv((x) => x.deadHeadRiseCm)),
    deadHeadRiseOver5: count((x) => x.deadHeadRiseCm > 5),
    deadNeckRiseCm: spread(xv((x) => x.deadNeckRiseCm)),
    deadNeckRiseOver5: count((x) => x.deadNeckRiseCm > 5),
    deadPitchUpDeg: spread(xv((x) => x.deadPitchUpDeg)),
    deadPitchUpOver10: count((x) => x.deadPitchUpDeg > 10),
    deadKneeBendRad: spread(xv((x) => x.deadKneeBendRad)),
    deadKneeBendOver03: count((x) => x.deadKneeBendRad > 0.3),
    deadKneeOverLieRad: spread(xv((x) => x.deadKneeOverLieRad)),
    deadKneeOverLieOver03: count((x) => x.deadKneeOverLieRad > 0.3),
    deadTurnMax: spread(xv((x) => x.deadTurnMax, (r) => dead(r))),
    deadTurnOver: count((x) => x.deadTurnMax > 14 / 60 + 0.005),
    deadRootTurn2Deg: spread(xv((x) => x.deadRootTurn2Deg)),
    deadPelvisKink2Cm: spread(xv((x) => x.deadPelvisKink2Cm)),
    alivePelvisKinkCm: spread(xv((x) => x.alivePelvisKinkCm)),
    alivePelvisKinkOver3: count((x) => x.alivePelvisKinkCm > 3),
    headFeetDeg: spread(xv((x) => x.headFeetDeg, fast)),
    headFeetOver40: count((x, r) => fast(r) && x.headFeetDeg > 40),
    footOverHeadS: spread(xv((x) => x.footOverHeadS, fast)),
    footOverHeadOver01: count((x, r) => fast(r) && x.footOverHeadS > 0.1 + 1e-9),
    footOverHeadGndS: spread(xv((x) => x.footOverHeadGndS, fast)),
    footOverHeadGndOver01: count((x, r) => fast(r) && x.footOverHeadGndS > 0.1 + 1e-9),
    airFeetOverPelvisCm: spread(xv((x) => x.airFeetOverPelvisCm, fast)),
    airFeetOverPelvisOver20: count((x, r) => fast(r) && x.airFeetOverPelvisCm > 20),
    airFeetLateCm: spread(xv((x) => x.airFeetLateCm, fast)),
    airFeetLateOver20: count((x, r) => fast(r) && x.airFeetLateCm > 20),
    headDownDeg: spread(xv((x) => x.headDownDeg, fast)),
    firstUpper: tally((x) => x.firstUpper, (r) => fast(r) && r.x.firstUpper !== undefined),
    headFirst: count((x, r) => fast(r) && x.firstUpper && x.firstUpper.includes('head')),
    shoulderTouchDt: spread(xv((x) => x.shoulderTouchDt, fast)),
    shoulderLate: count((x, r) => fast(r) && x.firstUpper !== undefined && !(x.shoulderTouchDt != null && x.shoulderTouchDt <= 0.05 + 1e-9)),
    headOverShoulderCm: spread(xv((x) => x.headOverShoulderCm, fast)),
    headOverShoulderUnder5: count((x, r) => fast(r) && x.headOverShoulderCm != null && x.headOverShoulderCm < 5),
    slideRollDeg: spread(xv((x) => x.slideRollDeg, fast)),
    slideRollUnder70: count((x, r) => fast(r) && x.slideRollDeg != null && x.slideRollDeg < 70),
    slideRoll0: spread(xv((x) => x.slideRoll0, fast)),
    slideRoll0Under60: count((x, r) => fast(r) && x.slideRoll0 != null && x.slideRoll0 < 60),
    slideRollEnd: spread(xv((x) => x.slideRollEnd, fast)),
    slideRollEndOver20: count((x, r) => fast(r) && x.slideRollEnd != null && x.slideRollEnd > 20),
    slideRollBackDeg: spread(xv((x) => x.slideRollBackDeg, fast)),
    slideRollBackOver3: count((x, r) => fast(r) && x.slideRollBackDeg > 3),
    slideRollStepDeg: spread(xv((x) => x.slideRollStepDeg, fast)),
    slideKneeBentShare: spread(xv((x) => x.slideKneeBentShare, fast)),
    slideKneeBentUnder06: count((x, r) => fast(r) && x.slideKneeBentShare != null && x.slideKneeBentShare < 0.6),
    slideKneeMinDeg: spread(xv((x) => x.slideKneeMinDeg, fast)),
    slideKneeRangeMinDeg: spread(xv((x) => x.slideKneeRangeDeg && x.slideKneeRangeDeg[0], fast)),
    slideKneeRangeMaxDeg: spread(xv((x) => x.slideKneeRangeDeg && x.slideKneeRangeDeg[1], fast)),
    slideKneeRangeUnder30: count((x, r) => fast(r) && x.slideKneeRangeDeg && x.slideKneeRangeDeg[1] < 30),
    slideHipFlexDeg: spread(xv((x) => x.slideHipFlexDeg, fast)),
    slideHipFlexUnder35: count((x, r) => fast(r) && x.slideHipFlexDeg != null && x.slideHipFlexDeg < 35),
    quadHoldS: spread(xv((x) => x.quadHoldS, fast)),
    quadHeadM: spread(xv((x) => x.quadHeadM, fast)),
    quadHeadUnder045: count((x, r) => fast(r) && x.quadHeadM != null && x.quadHeadM < 0.45),
    headTe01M: spread(xv((x) => x.headTe01M, fast)),
    quadHeadLowK: spread(xv((x) => x.quadHeadLowK, fast)),
    quadHeadLowUnder02: count((x, r) => fast(r) && x.quadHeadLowK != null && x.quadHeadLowK < 0.2),
    quadGazeDeg: spread(xv((x) => x.quadGazeDeg, fast)),
    quadGazeUnder30: count((x, r) => fast(r) && x.quadGazeDeg != null && x.quadGazeDeg < -30),
    quadHandGapLoCm: spread(xv((x) => x.quadHandGapCm && x.quadHandGapCm[0], fast)),
    quadHandGapHiCm: spread(xv((x) => x.quadHandGapCm && x.quadHandGapCm[1], fast)),
    quadKneeGapLoCm: spread(xv((x) => x.quadKneeGapCm && x.quadKneeGapCm[0], fast)),
    quadKneeGapHiCm: spread(xv((x) => x.quadKneeGapCm && x.quadKneeGapCm[1], fast)),
    quadGapOff: count((x, r) => fast(r) && x.quadHandGapCm && [...x.quadHandGapCm, ...(x.quadKneeGapCm || [])].some((g) => g < -0.5 || g > 4)),
    quadHandSlideCm: spread(xv((x) => x.quadHandSlideCm, fast)),
    quadKneeSlideCm: spread(xv((x) => x.quadKneeSlideCm, fast)),
    quadSlideOver2: count((x, r) => fast(r) && (x.quadHandSlideCm > 2 || x.quadKneeSlideCm > 2)),
    preHandSlideCm: spread(xv((x) => x.preHandSlideCm, fast)),
    quadElbowDeg: spread(xv((x) => x.quadElbowDeg, fast)),
    quadElbowUnder140: count((x, r) => fast(r) && x.quadElbowDeg != null && x.quadElbowDeg < 140),
    quadTrunkDeg: spread(xv((x) => x.quadTrunkDeg, fast)),
    quadTrunkOver30: count((x, r) => fast(r) && x.quadTrunkDeg != null && Math.abs(x.quadTrunkDeg) > 30),
    // (the horse: lies in less room than where it died (and in a trunk);
    // its box's corners off walkable ground where it died on it; the
    // landing's living rule kept by the plan yet broken by where he is)
    horseBad: count((x) => x.horseRoom1 != null && x.horseRoom1 < Math.min(0, x.horseRoom0) - 1e-6),
    horseBadClean: count((x, r) => r.rideClean && x.horseRoom1 != null && x.horseRoom1 < Math.min(0, x.horseRoom0) - 1e-6),
    horseCornersOff: count((x) => x.horseCorners0 && !x.horseCorners1),
    horseCrushed: count((x) => x.horseCrush > 1e-9),
    horseTurned: count((x) => Math.abs(x.horseTurnRad || 0) > 1e-9),
    horseTurnRad: spread(xv((x) => (Math.abs(x.horseTurnRad || 0) > 1e-9 ? Math.abs(x.horseTurnRad) : null))),
    livingBroken: count((x, r) => r.livingLandM != null && r.plan && r.plan.living === 1 && Math.min(r.livingLandM, r.livingEndM, r.livingUpM) < 0.5),
  };
}
const outFile = arg('out');
if (outFile) fs.writeFileSync(outFile, JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary, null, 1));
