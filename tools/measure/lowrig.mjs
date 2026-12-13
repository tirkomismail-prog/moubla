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
import * as THREE from 'three';
import { mulberry32 } from '../../src/core/rng.js';
import { Agent } from '../../src/battle/agent.js';
import { duelSummary, runDuels, runStances, stanceSummary } from '../../src/benchmodes.js';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const seed = Number(arg('seed')) || 46301;
const random = Math.random;
Math.random = mulberry32(seed);

const flat = () => 0;
// what of a battle the soldiers ask for here
const battle = {
  terrain: { type: 'plains', heightAt: flat, walkable: () => true },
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
  // (a horse killed under its rider: Agent.killHorse; it lies where it fell)
  deadHorses: [],
  addCorpseHorse(h) {
    h.pos = h.pos.clone();
    h.fallT = 0;
    h.fallDir = 1;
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
// by the 5 hit points his horse's death takes: `horse`, Agent.killHorse):
// his legs and root frame by frame at 30 Hz
function saddleDeath(speed, horse = false) {
  const a = man(0, 'sword_fine', 'shield_heater', 'courser', 30, 30);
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
    a.hp = 3;
    a.killHorse(killer);
  } else a.die(killer, 'cut');
  const turns = [];
  let jump = null;
  let first = null;
  for (let i = 0; i < 24; i++) {
    a.integrate(dt);
    a.animateRig(dt);
    const now = legs();
    turns.push(+Math.max(now[0].angleTo(last[0]), now[1].angleTo(last[1])).toFixed(3));
    last = now;
    if (!jump) {
      jump = {
        m: +a.rig.root.position.distanceTo(root0).toFixed(3),
        down: +(root0.y - a.rig.root.position.y).toFixed(3),
        side: +Math.hypot(a.rig.root.position.x - root0.x, a.rig.root.position.z - root0.z).toFixed(3),
        // (less the way the horse would have carried him in the frame)
        vsHorse: +Math.hypot(a.rig.root.position.x - root0.x, a.rig.root.position.y - root0.y, a.rig.root.position.z - root0.z - speed * dt).toFixed(3),
        deg: +((a.rig.root.quaternion.angleTo(q0) * 180) / Math.PI).toFixed(1),
      };
      first = a.rig.root.position.clone();
    } else if (i === 1) {
      // (he died at the end of the frame before: the start of the fall is
      // the first frame less its own speed over one frame; the saddle's root
      // was where he died)
      const v = a.rig.root.position.clone().sub(first);
      jump.atDeath = +first.clone().sub(v).distanceTo(root0).toFixed(3);
    }
  }
  return { speed, horse, rootJump: jump, legTurnPerFrame: turns.slice(0, 8), legTurnMax: Math.max(...turns), over03: turns.filter((t) => t > 0.3).length };
}

const saddle = [saddleDeath(0), saddleDeath(5), saddleDeath(10), saddleDeath(14), saddleDeath(12, true)];
// the body in a blow (stage 4.6 step 3: Agent.lowBody), as ?duel's on the
// realistic body
const stances = stanceSummary(await runStances(battle, { foot: cast.foot, foe: cast.foe }));
Math.random = random;

const report = {
  preset: 'low',
  seed,
  date: new Date().toISOString(),
  duels: { byWhoAndDistance: duels.byWhoAndDistance, summary: duels.summary, arms: duels.arms, cases: duels.cases },
  stances: { sum: stances.sum, lines: stances.lines },
  saddleDeath: saddle,
  note: 'gaps in m (<= 0: the blade touches the body), gauge.js; legTurn in rad per 30 Hz frame',
};
const out = arg('out');
const text = JSON.stringify(report, null, 1);
if (out) fs.writeFileSync(out, text);
else console.log(text);
console.error(duels.summary.join('\n'));
console.error(stances.lines.join('\n'));
console.error(report.saddleDeath.map((s) => `rider killed${s.horse ? ' with his horse' : ''} at ${s.speed} m/s: root jumps ${s.rootJump.m} m (${s.rootJump.down} down, ${s.rootJump.side} aside, ${s.rootJump.deg}°; at his death ${s.rootJump.atDeath} m), legs up to ${s.legTurnMax} rad a frame`).join('\n'));
