// The lowest graphics preset (the procedural body, models.js buildHuman),
// measured in Node without a browser, as tests/poses.test.js builds its
// soldiers: the game's Agent on a stub battle (flat ground, no scene drawn).
// Stage 4.6's measurements (docs/soldiers-plan.md, "Як перевіримо"):
// - duels: the same as bench.html?duel (src/benchmodes.js runDuels: every
//   weapon and direction, on foot at 0.57, 0.91, 1 and 1.24 of the AI's
//   distance, against a rider, a rider standing and at 10 m/s), the blade's
//   gap from the body at T.hitAt (src/battle/gauge.js);
// - the body in a blow (src/benchmodes.js runStances: Agent.lowBody's
//   hips, turn and legs apart, the feet);
// - a rider killed in the saddle (at 0, 5, 10 and 14 m/s, and by his
//   horse's death at 12 m/s): how far his
//   legs turn in each 30 Hz frame at the start of his fall (the largest
//   angle either leg's rotation changes by, rad) and how far the pose rig's
//   root jumps from his last frame in the saddle to his first falling (m,
//   and degrees it turns; atDeath: the saddle's root carried on to the
//   moment he dies against the fall's start, the first frame less the
//   fall's own speed: a jump, whatever speed the fall leaves at).
// Math.random a seeded stream (mulberry32, --seed N, 46301 by default) for
// the whole run, the soldiers' build and their falls: a run replays exactly
// in the same build.
// Prints the JSON (or writes it: --out FILE).
//   node tools/measure/lowrig.mjs [--out FILE] [--seed N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
// (the game's tree, --root DIR (this one by default); the gauges this
// tree's, whichever tree runs: the same instrument before and after)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg('root') || path.join(HERE, '../..'));
const { mulberry32 } = await import(`${ROOT}/src/core/rng.js`);
const { Agent } = await import(`${ROOT}/src/battle/agent.js`);
const { duelSummary, runDuels, runStances, stanceSummary } = await import(`${ROOT}/src/benchmodes.js`);
const { planHorseSlide } = await import(`${ROOT}/src/battle/falls.js`);
const G = await import(path.join(HERE, '../../src/battle/gauge.js'));
const seed = Number(arg('seed')) || 46301;
const random = Math.random;
Math.random = mulberry32(seed);

const flat = () => 0;
// (the ground: flat, or a slope for the deaths on foot, footDeaths)
const ground = { f: flat };
// what of a battle the soldiers ask for here
const battle = {
  terrain: { type: 'plains', heightAt: (x, z) => ground.f(x, z), walkable: () => true },
  scene: new THREE.Scene(),
  camera: new THREE.PerspectiveCamera(),
  gfx: { standard: false },
  settings: {},
  attackSeq: 1,
  time: 0,
  corpses: [],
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
  sound() {},
  releaseHorse(h) {
    h.pos = h.pos.clone();
    h.rider = null;
  },
  // (a horse killed under its rider: Agent.killHorse; it falls to its
  // left, sliding on as Battle.addCorpseHorse has it: falls.js
  // planHorseSlide, no random number)
  deadHorses: [],
  risen: [],
  addCorpseHorse(h) {
    h.pos = h.pos.clone();
    h.fallT = 0;
    h.fallDir = 1;
    h.deadT = 0;
    h.x0 = h.pos.x;
    h.z0 = h.pos.z;
    h.speed0 = h.speed;
    h.slideYaw = h.yaw;
    planHorseSlide(h, this.terrain, this);
    this.deadHorses.push(h);
  },
  onDeath() {},
  areEnemies: (a, b) => a.team !== b.team,
  // (whom a blow will hit: strike.js, combat.js pickMeleeTarget)
  agents: [],
  nearby() {
    return this.agents;
  },
};
battle.camera.position.set(4, 2, 1);
battle.camera.updateMatrixWorld();

const man = (team, weapon, shield, horse = null, x = 0, z = 0) => {
  const a = new Agent(battle, { team, x, z, loadout: { weapons: [weapon], shield, armor: 'padded', helmet: null, horse } });
  battle.scene.add(a.rig.root);
  battle.agents.push(a);
  return a;
};
const cast = {
  foot: man(0, 'sword_arming', 'shield_heater'),
  rider: man(0, 'sword_fine', 'shield_heater', 'courser', 5, 5),
  foe: man(1, 'axe_war', 'shield_round', null, 10, 10),
  foeRider: man(1, 'sabre', 'shield_steppe', 'steppe_horse', 15, 15),
};
const duels = duelSummary(await runDuels(battle, cast));

// A rider killed in the saddle at `speed` (m/s), a blow from his left (or
// his horse killed under him, `horse`, Agent.killHorse: thrown off it, from
// step 5, and dead of the 5 hit points of his fall as he lands): his legs
// and root frame by frame at 30 Hz
function saddleDeath(speed, horse = false, hp = 3) {
  const a = man(0, 'sword_fine', 'shield_heater', 'courser', 30, 30);
  // (the same throw each time: his id the throw's sideways speed is drawn by)
  a.id = 4601;
  const killer = { pos: new THREE.Vector3(29, 0, 30) };
  a.horse.speed = speed;
  const dt = 1 / 30;
  for (let i = 0; i < 10; i++) {
    a.pos.z += speed * dt;
    a.animateRig(dt);
  }
  a.rig.root.updateMatrixWorld(true);
  const legs = () => [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
  let last = legs();
  const root0 = a.rig.root.position.clone();
  const q0 = a.rig.root.quaternion.clone();
  if (horse) {
    a.hp = hp;
    a.killHorse(killer);
  } else a.die(killer, 'cut');
  const turns = [];
  let jump = null;
  let first = null;
  // (his root each frame and whether he is alive: thrown, he dies of the
  // 5 hit points as he lands, frames later)
  const roots = [[root0.clone().sub(new THREE.Vector3(0, 0, speed * dt)), q0.clone()], [root0.clone(), q0.clone()]];
  let wasAlive = a.alive;
  for (let i = 0; i < 24; i++) {
    a.integrate(dt);
    a.animateRig(dt);
    const now = legs();
    turns.push(+Math.max(now[0].angleTo(last[0]), now[1].angleTo(last[1])).toFixed(3));
    last = now;
    const r = a.rig.root.position.clone();
    const q = a.rig.root.quaternion.clone();
    if (!jump) {
      jump = {
        m: +r.distanceTo(root0).toFixed(3),
        down: +(root0.y - r.y).toFixed(3),
        side: +Math.hypot(r.x - root0.x, r.z - root0.z).toFixed(3),
        // (less the way the horse would have carried him in the frame)
        vsHorse: +Math.hypot(r.x - root0.x, r.y - root0.y, r.z - root0.z - speed * dt).toFixed(3),
        deg: +((q.angleTo(q0) * 180) / Math.PI).toFixed(1),
      };
      first = r.clone();
    } else if (i === 1 && !horse) {
      // (he died at the end of the frame before: the start of the fall is
      // the first frame less its own speed over one frame; the saddle's root
      // was where he died)
      const v = r.clone().sub(first);
      jump.atDeath = +first.clone().sub(v).distanceTo(root0).toFixed(3);
    }
    if (horse && wasAlive && !a.alive) {
      // (thrown, dead as he lands: the first frame dead against the last
      // two alive carried on, m, and its turn more than theirs, degrees)
      const [[r2, q2], [r1, q1]] = roots.slice(-2);
      jump.deathFrame = i;
      jump.atDeath = +r.distanceTo(r1.clone().multiplyScalar(2).sub(r2)).toFixed(3);
      jump.deathDeg = +((Math.abs(q.angleTo(q1) - q1.angleTo(q2)) * 180) / Math.PI).toFixed(2);
    }
    wasAlive = a.alive;
    roots.push([r, q]);
  }
  // (thrown and not killed: the same frames' root against the two before
  // carried on, at the frame he dies in the other: the landing's own break)
  if (horse && hp > 100) {
    const at = (i) => roots[i + 2];
    return { roots, kink: (i) => +at(i)[0].distanceTo(at(i - 1)[0].clone().multiplyScalar(2).sub(at(i - 2)[0])).toFixed(3), kinkDeg: (i) => +((Math.abs(at(i)[1].angleTo(at(i - 1)[1]) - at(i - 1)[1].angleTo(at(i - 2)[1])) * 180) / Math.PI).toFixed(2) };
  }
  return { speed, horse, rootJump: jump, legTurnPerFrame: turns.slice(0, 8), legTurnMax: Math.max(...turns), over03: turns.filter((t) => t > 0.3).length };
}

const saddle = [saddleDeath(0), saddleDeath(5), saddleDeath(10), saddleDeath(14), saddleDeath(12, true)];
{
  // (the thrown one's death against the same throw not killed: how much of
  // the jump is his landing's own)
  const s = saddle[4];
  const twin = saddleDeath(12, true, 1000);
  s.rootJump.landingAlive = twin.kink(s.rootJump.deathFrame);
  s.rootJump.landingAliveDeg = twin.kinkDeg(s.rootJump.deathFrame);
}
// the body in a blow (stage 4.6 step 3: Agent.lowBody), as ?duel's on the
// realistic body
const stances = stanceSummary(await runStances(battle, { foot: cast.foot, foe: cast.foe }));

// Men killed on foot (stage 4.6 step 8 part 5): FOOT_IDS of them (the way
// each lies by his id: Agent.lieOf, every LIE and its mirror) by a blow from
// each of eight sides 1.5 m off, on flat ground and on a 13° slope (its way
// by turns); each stands 10 frames (60 Hz), then falls, followed frame by
// frame (a step each, posed every frame: Agent.integrate, animate) for
// 1.7 s. Their heads as drawn (gauge.js drawnHead: the head's mesh, the
// skull's ellipsoid, each helmet's look in place of his own) under the
// ground: at the deepest in the fall and as he lies (cm), when (a share of
// his fall), the way he lies (LIE's variant and mirror); and his bones'
// turns in a frame (rad, the most: the procedural rig's parts).
const FOOT_IDS = 12;
const HEAD_LOOKS = ['', 'hood', 'fur', 'cap', 'nasal', 'spangen', 'kettle', 'spiked', 'great'];
function footDeath(i) {
  const slope = i % 2 === 1;
  if (slope) {
    const way = (i * 2.399) % (2 * Math.PI);
    const g = Math.tan((13 * Math.PI) / 180);
    ground.f = (x, z) => g * (x * Math.sin(way) + z * Math.cos(way));
  } else ground.f = flat;
  const x = 40 + (i % 8) * 6;
  const z = 40 + Math.floor(i / 8) * 6;
  const yaw = (i * 0.7) % (2 * Math.PI);
  const a = new Agent(battle, { team: 0, x, z, yaw, loadout: { weapons: ['sword_arming'], shield: 'shield_heater', armor: 'padded', helmet: null } });
  a.id = 7000 + Math.floor(i / 16);
  a.pos.y = ground.f(x, z);
  battle.scene.add(a.rig.root);
  const side = ((i >> 1) % 8) * (Math.PI / 4);
  const killer = { pos: new THREE.Vector3(x + 1.5 * Math.sin(yaw + side), 0, z + 1.5 * Math.cos(yaw + side)) };
  const dt = 1 / 60;
  for (let f = 0; f < 10; f++) a.animate(dt);
  a.die(killer, 'cut');
  const out = { i, slope, side: +side.toFixed(3), lie: `${a.lie.variant}${a.lie.mirror > 0 ? '+' : '-'}`, fallTime: +a.fallTime.toFixed(3) };
  const parts = [a.rig.torso, a.rig.neck, a.rig.legL, a.rig.legR, a.rig.armL, a.rig.armR];
  let prev = parts.map((o) => o.quaternion.clone());
  let lo = Infinity;
  let at = 0;
  let turn = 0;
  let neckTurn = 0;
  let last = null;
  const looks = {};
  for (let f = 0; f < 102 && !a.settled; f++) {
    a.integrate(dt);
    a.animate(dt);
    a.rig.root.updateMatrixWorld(true);
    const d = G.drawnHead(a, ground.f, HEAD_LOOKS);
    if (d.all < lo) {
      lo = d.all;
      at = a.fallS / a.fallTime;
    }
    for (const [n, v] of Object.entries(d.looks)) looks[n] = Math.min(looks[n] ?? Infinity, v);
    for (let j = 0; j < parts.length; j++) {
      const q = parts[j].quaternion.angleTo(prev[j]);
      turn = Math.max(turn, q);
      if (j === 1) neckTurn = Math.max(neckTurn, q);
    }
    prev = parts.map((o) => o.quaternion.clone());
    last = d;
  }
  const cm = (v) => +(v * 100).toFixed(2);
  Object.assign(out, { settled: !!a.settled, cm: cm(lo), atShare: +at.toFixed(3), lyingCm: cm(last.all), skullLyingCm: cm(last.skull), looksCm: Object.fromEntries(Object.entries(looks).map(([n, v]) => [n, cm(v)])), lyingLooksCm: Object.fromEntries(Object.entries(last.looks).map(([n, v]) => [n, cm(v)])), turnMax: +turn.toFixed(3), neckTurnMax: +neckTurn.toFixed(3) });
  battle.scene.remove(a.rig.root);
  ground.f = flat;
  return out;
}
const foot = [];
for (let i = 0; i < FOOT_IDS * 16; i++) foot.push(footDeath(i));
const footSum = (() => {
  const by = {};
  for (const x of foot) (by[x.lie] ||= []).push(x);
  const lo = (xs, f) => +Math.min(...xs.map(f)).toFixed(2);
  return {
    n: foot.length,
    settled: foot.filter((x) => x.settled).length,
    cmMin: lo(foot, (x) => x.cm),
    under3: foot.filter((x) => x.cm < -3).length,
    lyingMin: lo(foot, (x) => x.lyingCm),
    lyingUnder3: foot.filter((x) => x.lyingCm < -3).length,
    lyingMax: +Math.max(...foot.map((x) => x.lyingCm)).toFixed(2),
    turnMax: +Math.max(...foot.map((x) => x.turnMax)).toFixed(3),
    neckTurnMax: +Math.max(...foot.map((x) => x.neckTurnMax)).toFixed(3),
    byLie: Object.fromEntries(Object.entries(by).map(([k, xs]) => [k, { n: xs.length, min: lo(xs, (x) => x.cm), lyingMin: lo(xs, (x) => x.lyingCm), lyingMax: +Math.max(...xs.map((x) => x.lyingCm)).toFixed(2), under3: xs.filter((x) => x.cm < -3).length }])),
    looks: Object.fromEntries(HEAD_LOOKS.map((l) => l || 'none').map((n) => [n, { min: lo(foot, (x) => x.looksCm[n]), lyingMin: lo(foot, (x) => x.lyingLooksCm[n]), lyingUnder3: foot.filter((x) => x.lyingLooksCm[n] < -3).length }])),
  };
})();
Math.random = random;

const report = {
  preset: 'low',
  seed,
  date: new Date().toISOString(),
  duels: { byWhoAndDistance: duels.byWhoAndDistance, summary: duels.summary, arms: duels.arms, cases: duels.cases },
  stances: { sum: stances.sum, lines: stances.lines },
  saddleDeath: saddle,
  footDeath: { summary: footSum, each: foot },
  note: 'gaps in m (<= 0: the blade touches the body), gauge.js; legTurn in rad per 30 Hz frame',
};
const out = arg('out');
const text = JSON.stringify(report, null, 1);
if (out) fs.writeFileSync(out, text);
else console.log(text);
console.error(duels.summary.join('\n'));
console.error(stances.lines.join('\n'));
console.error(
  report.saddleDeath
    .map((s) =>
      s.horse
        ? `rider thrown off his dying horse at ${s.speed} m/s: his root off the saddle's way ${s.rootJump.vsHorse} m (${s.rootJump.deg}°) as he leaves it; dead of the 5 hit points as he lands (frame ${s.rootJump.deathFrame}): root jumps ${s.rootJump.atDeath} m (${s.rootJump.deathDeg}°; not killed, his landing alone ${s.rootJump.landingAlive} m, ${s.rootJump.landingAliveDeg}°); legs up to ${s.legTurnMax} rad a frame`
        : `rider killed at ${s.speed} m/s: root jumps ${s.rootJump.m} m (${s.rootJump.down} down, ${s.rootJump.side} aside, ${s.rootJump.deg}°; at his death ${s.rootJump.atDeath} m), legs up to ${s.legTurnMax} rad a frame`,
    )
    .join('\n'),
);
