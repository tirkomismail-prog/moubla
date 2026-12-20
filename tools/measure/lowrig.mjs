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
import { planHorseSlide } from '../../src/battle/falls.js';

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
console.error(
  report.saddleDeath
    .map((s) =>
      s.horse
        ? `rider thrown off his dying horse at ${s.speed} m/s: his root off the saddle's way ${s.rootJump.vsHorse} m (${s.rootJump.deg}°) as he leaves it; dead of the 5 hit points as he lands (frame ${s.rootJump.deathFrame}): root jumps ${s.rootJump.atDeath} m (${s.rootJump.deathDeg}°; not killed, his landing alone ${s.rootJump.landingAlive} m, ${s.rootJump.landingAliveDeg}°); legs up to ${s.legTurnMax} rad a frame`
        : `rider killed at ${s.speed} m/s: root jumps ${s.rootJump.m} m (${s.rootJump.down} down, ${s.rootJump.side} aside, ${s.rootJump.deg}°; at his death ${s.rootJump.atDeath} m), legs up to ${s.legTurnMax} rad a frame`,
    )
    .join('\n'),
);
