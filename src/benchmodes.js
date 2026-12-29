// The measurements of stage 4.6 (docs/soldiers-plan.md, "Як перевіримо"),
// the same before and after each of its steps:
// - bench.html?melee: a foot melee of 75 on 75 where nobody dies: frame
//   times (as the benchmark's rows), then the blows (and the frames of the
//   hits as drawn), feet and spines in simulated frames;
// - bench.html?falls: the benchmark's army with its real hit points, riders
//   killed in the saddle and horses killed under living riders at a steady
//   rate: frame times, then the falls in simulated frames;
// - bench.html?duel: one blow at a time, every weapon and direction, at the
//   distances the AI fights at: where the blade is against the body;
// - bench.html?balance(=N): N seeded foot battles of 65 on 65, simulated
//   only: kills a minute, how long, hits, blocks and misses, who won.
// Options: ?quick (short windows, to see that it works), ?seed=N (the
// battle's stream: ?melee, ?falls, ?balance's first); ?melee&hp (with their
// real hit points: the shares of hits, blocks and misses as they fight to
// the death, 2 x 900 simulated frames, 60 s, or until the battle ends; no
// frame times if it ended) and &frames=N (N simulated frames in each of
// its two passes).
// Math.random is a seeded stream (mulberry32) for the whole of each battle
// (?melee, ?falls, ?balance): while the battle runs (its frames, the
// simulated ones), the page's own between them (whatever else on the page
// draws, a timer, does not take from the battle's), so that runs before and
// after a change can be compared. Simulated at a fixed step (?balance and
// the passes of ?melee and ?falls) a battle replays exactly in the same
// build; the page's frames come as fast as they come. three.js draws from
// it for every new object, so a build that makes more or fewer objects
// replays differently: the spread between seeds is the tolerance.
// The report is window.__benchReport (tools/measure/bench.cjs saves it).
import * as THREE from 'three';
import { mulberry32 } from './core/rng.js';
import { approachAngle, wrapAngle } from './core/util.js';
import { T, isBlocked, pickMeleeTarget, requiredBlock } from './battle/combat.js';
import { meleeWant } from './battle/ai.js';
import { trackStrike, blowStep, strikeHit, blowSide } from './battle/strike.js';
import { Agent } from './battle/agent.js';
import { FRAME_SPLIT } from './battle/camera.js';
import { armsGauge, bladeOf, blowGauge, bodyGauge, bodyOf, closest, crossGauge, gaps, riderGauge, handOf, horseParts, horsePartsPosed, horseRule, limbsOf, pairGaps, updateWorld } from './battle/gauge.js';
import {
  ARMY, ATTACKING, BATTLE_SEED, BUILD, MEASURE, ORBIT_SPEED, WARMUP,
  calibrate, closeView, deviceInfo, follow, frameStamps, measure, openBattle as openField, orbit, pacing, panel, refreshOf, resultPanel, viewAt, wait,
} from './bench.js';

export const MODES = ['melee', 'falls', 'duel', 'balance'];

// ?melee and ?balance: one-handers with shields, spears and two-handers on
// both sides (velmar_sergeant: sword, mace or axe and a heater; footman:
// sword or war spear and a kite; the sword sister: a greatsword; the Nord
// veteran: axe, great axe or sword and a round shield (and throwing axes);
// the huscarl: great axe, fine sword or axe; the Rodan spearman: a war
// spear and a pavise)
const MELEE_ARMY = {
  allies: [['velmar_sergeant', 25], ['velmar_footman', 25], ['merc_sword_sister', 25]],
  enemies: [['nord_veteran', 25], ['nord_huscarl', 25], ['rodan_trained_spearman', 25]],
};
const BALANCE_ARMY = {
  allies: [['velmar_sergeant', 22], ['velmar_footman', 22], ['merc_sword_sister', 21]],
  enemies: [['nord_veteran', 22], ['nord_huscarl', 22], ['rodan_trained_spearman', 21]],
};
const SEEDS = { melee: 46001, falls: 46101, balance: 46201 };
// the simulated frames: as the game's at 30 frames a second (two steps)
const SIM_DT = 1 / 30;
// the soldiers posed every frame (character.js POSE_DIST[0])
const NEAR = 17;
// a foot on the ground: its sole lower than this (m) ...
const PLANTED_H = 0.03;
// ... and slower than this (m/s)
const PLANTED_V = 0.3;
// the pelvis on the ground: lower than this over it (m)
const PELVIS_DOWN = 0.25;
// how long a fall is followed (s), how long a rider who lost his horse
const FALL_WATCH = 1.5;
const THROWN_WATCH = 1.3;
// (a thrown rider once he is up, before step 5: separation watched this
// long, s, as long as step 5 brings it back slowly at least; dead in his
// throw, his root followed this much longer, s)
const THROWN_SEP = 0.3;
const THROWN_DEAD = 0.1;
const DEATH_WATCH = 3;

// ---- statistics --------------------------------------------------------------------------

const r3 = (x) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(3));
export function stats(list) {
  const s = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const q = (p) => r3(s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]);
  return { n: s.length, p10: q(0.1), p50: q(0.5), p90: q(0.9), p95: q(0.95), max: r3(s[s.length - 1]), mean: r3(s.reduce((a, b) => a + b, 0) / s.length) };
}
const shareOf = (list, f) => (list.length ? r3(list.filter(f).length / list.length) : null);
function spread(list) {
  const s = list.filter(Number.isFinite);
  if (!s.length) return { n: 0 };
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, s.length - 1));
  return { n: s.length, mean: r3(mean), sd: r3(sd), min: r3(Math.min(...s)), max: r3(Math.max(...s)) };
}
const cm = (m) => (m == null ? '–' : Math.round(m * 100));
// a number as the page writes it (a decimal comma, at most `digits` places)
const num = (x, digits = 1) => (x == null || !Number.isFinite(x) ? '–' : x.toLocaleString('uk-UA', { maximumFractionDigits: digits, useGrouping: false }));

// a row of frame times (bench.js measure), with how its frames were paced
async function timedRow(game, ctx, seconds, fields) {
  const r = await measure(game, seconds);
  return { ...fields, ...r, pacing: pacing(r.stamps, ctx.refresh) };
}

// ---- the battle -----------------------------------------------------------------------------

// A field battle of `army` (bench.js openBattle: each soldier from his own
// stream, armySeed; the HUD hidden; nobody dies unless `realHp`); from then
// on Math.random the stream `seed` while it runs (inStream: its frames, and
// what the modes simulate). ctx.device: what the run is made on (bench.js
// deviceInfo, and the drawing buffer's size).
async function openBattle(game, ctx, { preset = 'medium', army, armySeed, realHp = false, seed = null }) {
  const b = await openField(game, {
    preset,
    army,
    armySeed,
    realHp,
    opened: seed == null ? null : (battle) => {
      battle.benchStream = mulberry32(seed);
      const frame = battle.frame;
      battle.frame = (dt) => inStream(battle, () => frame.call(battle, dt), false);
    },
  });
  if (!ctx.device) {
    const gl = b.renderer.getContext();
    ctx.device = { ...(await deviceInfo(b.renderer, ctx.refresh)), buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}` };
  }
  return b;
}

// `fn` with Math.random the battle's own stream (openBattle), the one it
// was put back after; `quiet`: no sounds meanwhile (the game's sounds are
// let through or not by the wall clock, audio.js allow, and some draw from
// Math.random: a simulation replays only without them)
function inStream(b, fn, quiet = true) {
  const random = Math.random;
  if (b.benchStream) Math.random = b.benchStream;
  if (quiet) b.sound = () => {};
  try {
    return fn();
  } finally {
    Math.random = random;
    if (quiet) delete b.sound;
  }
}

// The battle's frames without drawing (Battle.frame's simulation and
// posing, as at 30 frames a second: two steps), the camera put where
// `view` puts it first; the page's own loop stopped meanwhile (nothing drawn,
// nothing moved but by these). Returns what gives the loop back.
function simulateOnly(b) {
  const frame = b.frame;
  b.frame = () => {};
  return () => {
    delete b.frame;
    if (b.frame !== frame) b.frame = frame;
  };
}
function simFrame(b, view, dt = SIM_DT) {
  const steps = dt > FRAME_SPLIT ? 2 : 1;
  for (let i = 0; i < steps && !b.ended; i++) b.step(dt / steps);
  if (b.ended) return false;
  if (view) view(dt);
  b.updateCamera(dt);
  b.camera.updateMatrixWorld();
  b.animateAgents(dt);
  b.fx.update(dt);
  b.scene.updateMatrixWorld();
  return true;
}
const orbitView = (b) => {
  let angle = 0;
  return (dt) => {
    angle += ORBIT_SPEED * dt;
    viewAt(b, angle);
  };
};
const closeSim = (b) => {
  b.benchClose = null;
  return () => closeView(b);
};

// Run `frames` simulated frames in chunks (the page shows `text` and how far
// it is between them), `each` after every frame
async function simulate(b, frames, view, each, show, text) {
  const back = simulateOnly(b);
  try {
    for (let i = 0; i < frames && !b.ended; ) {
      const end = Math.min(frames, i + 30);
      inStream(b, () => {
        for (; i < end; i++) {
          if (!simFrame(b, view)) break;
          each(i);
        }
      });
      show(`${text} (${i} з ${frames} кадрів)…`);
      await wait(0);
    }
  } finally {
    back();
  }
}

// ---- a pose at an exact moment -----------------------------------------------------------

// Pose `a` as he is now (the rig, and his realistic body whatever the level
// of detail of poses: SkinnedHuman.poseNow), nothing eased on (dt 0), his
// world matrices up to date; what the rig keeps of the pose (the way his
// body faces, his hips in the saddle, where he looks) and his horse's
// pending time and turn put back as they were.
function poseExact(a) {
  const hr = a.horse && a.horse.rig;
  const keep = [a.bodyYaw, a.seatTurn, a.look, a.lookYaw];
  const horse = hr && hr.skinned ? [hr.pending, hr.prevYaw] : null;
  if (horse) hr.pending = 0;
  a.animateRig(0);
  if (a.body) a.body.poseNow(a);
  [a.bodyYaw, a.seatTurn, a.look, a.lookYaw] = keep;
  if (horse) [hr.pending, hr.prevYaw] = horse;
  updateWorld(a);
}
// `look` at `a` posed at the time `t` of his action, then his action's time
// and pose put back exactly
function atMoment(a, t, look) {
  const act = a.action;
  const keep = act.t;
  act.t = t;
  poseExact(a);
  const out = look();
  act.t = keep;
  poseExact(a);
  return out;
}

// ---- the blows of a battle (?melee, ?balance) ---------------------------------------------

// Counts every melee hit check (Battle.probe): missed (nobody in the
// blow's reach and arc: findMeleeTarget), blocked (isBlocked, as
// resolveMelee asks it), hit (the man or his horse). With `gauge`, each
// check that found someone (its outcome: 'hit', 'horse' or 'block'), the
// attacker posed at T.hitAt of his swing (atMoment): his blade against what
// the rule hit (blowGauge: the man's body, or his horse's barrel), or,
// blocked, against the defender's body. And then (frame(), after the frame
// the check was made in: as it is drawn, the attacker not posed again) the
// same of his blade as that frame posed him; whether the frame showed the
// pose of the hit (Agent.animate: his rig posed as at the hit, Agent._hit,
// and his realistic body posed in the frame, whatever the level of detail
// of poses would have done); how far his blade's grip and point are from
// where they are with him posed so at the frame's end (within DRAWN_SAME:
// the same but for the one he hit, posed after him in the frame) and from
// where the check's forced pose put them (as far from him: he and the one
// he hit moved on over the rest of the frame); by how far he is from the
// camera (POSE_BANDS: posed every frame, every second, every fourth).
const DRAWN_SAME = 0.01;
const POSE_BANDS = [17, 45];
function blowProbe(b, gauge) {
  const rec = { checks: 0, miss: 0, block: 0, hit: 0, horse: 0, samples: [], pending: [], drawn: [], defence: [] };
  // (his blade's grip and point as far from where he stands)
  const rel = (att, blade) => [blade.grip.clone().sub(att.pos), blade.tip.clone().sub(att.pos)];
  b.probe = (att, hit, dir) => {
    rec.checks++;
    if (!hit) {
      rec.miss++;
      return;
    }
    const t = hit.target;
    const outcome = hit.horse ? 'horse' : isBlocked(att, t, dir) ? 'block' : 'hit';
    rec[outcome]++;
    // (the man the blow meets: his block raised, where the attacker stands
    // off the way he aims, whether he is the one the man fights: defenceSummary)
    if (!hit.horse) {
      const up = t.action.s === 'block' && t.action.t >= T.blockRaise;
      const rel = Math.abs(wrapAngle(Math.atan2(att.pos.x - t.pos.x, att.pos.z - t.pos.z) - t.aimYaw));
      rec.defence.push({ outcome, up, rel, shield: !!t.activeShield(), mutual: !!t.ai && t.ai.target === att, mounted: !!att.horse });
    }
    if (!gauge || !att.weaponMesh) return;
    let forced = null;
    const g = atMoment(att, T.hitAt * att.action.dur, () => {
      const blade = bladeOf(att);
      forced = rel(att, blade);
      return blowGauge(blade, t, b.terrain);
    });
    // (whether his realistic body is posed before the frame is drawn: how
    // many times it was, SkinnedHuman.poses)
    rec.pending.push({ att, t, outcome, forced, poses: att.body ? att.body.poses : 0 });
    const w = att.weapon;
    // (a horse hit: against the horse)
    const gap = outcome === 'horse' ? g.horse : g.gap;
    rec.samples.push({
      outcome,
      w: att.weapons[att.wi],
      cls: w.cls,
      dir,
      mounted: !!att.horse,
      vsRider: !!t.horse,
      dist: Math.hypot(t.pos.x - att.pos.x, t.pos.z - att.pos.z),
      gap,
      depth: Math.max(0, -gap),
      legs: g.legs,
      horse: g.horse,
      tipH: g.tipH,
    });
  };
  rec.frame = () => {
    const cam = b.camera.position;
    for (const p of rec.pending) {
      const { att, t } = p;
      if (!att.weaponMesh) continue;
      const blade = bladeOf(att);
      const g = blowGauge(blade, t, b.terrain);
      const [grip, tip] = rel(att, blade);
      const d = cam.distanceTo(att.pos);
      // (the rig posed as at the hit: Agent.rightPose's frame of the hit;
      // and so, his realistic body posed in the frame)
      const posed = !att.body || att.body.poses > p.poses;
      const shown = att._shown.q.angleTo(att._hit.q) < 1e-4 && Math.abs(att._shown.wrist - att._hit.wrist) < 1e-4 && posed;
      // (the pose of the hit now: as drawn if the frame showed it, but for
      // the one he hit, posed after him)
      att.hitFrame = true;
      poseExact(att);
      att.hitFrame = false;
      const [hg, ht] = rel(att, bladeOf(att));
      rec.drawn.push({
        outcome: p.outcome,
        gap: p.outcome === 'horse' ? g.horse : g.gap,
        shown,
        same: Math.max(grip.distanceTo(hg), tip.distanceTo(ht)),
        moved: Math.max(grip.distanceTo(p.forced[0]), tip.distanceTo(p.forced[1])),
        band: d < POSE_BANDS[0] ? 'near' : d < POSE_BANDS[1] ? 'mid' : 'far',
      });
    }
    rec.pending.length = 0;
  };
  return rec;
}

// The blows as the frame of each check drew them (blowProbe's drawn): how
// many, the blade within 15 cm of what the rule hit, the frame showing the
// pose of the hit, its blade within DRAWN_SAME of where the pose of the hit
// at the frame's end puts it, the gap, how far from those and from the
// check's forced pose; of the hits (and horse hits) and the blocks apart;
// the hits by the camera's distance.
function drawnSummary(list) {
  const of = (l) => ({
    n: l.length,
    within15cm: shareOf(l, (x) => x.gap <= 0.15),
    showsHitPose: shareOf(l, (x) => x.shown),
    sameWithin1cm: shareOf(l, (x) => x.same <= DRAWN_SAME),
    gap: stats(l.map((x) => x.gap)),
    sameCm: stats(l.map((x) => x.same * 100)),
    movedSinceCheckCm: stats(l.map((x) => x.moved * 100)),
  });
  const struck = list.filter((x) => x.outcome !== 'block');
  return {
    struck: of(struck),
    block: of(list.filter((x) => x.outcome === 'block')),
    byBand: Object.fromEntries(['near', 'mid', 'far'].map((k) => [k, of(struck.filter((x) => x.band === k))])),
  };
}
// The gauged checks `s`: the blade's gap and depth, the distance, and the
// same by the kind of blow
function gaugeSummary(s) {
  const by = {};
  for (const x of s) (by[`${x.cls}${x.mounted ? '@horse' : ''}:${x.dir}${x.vsRider ? '>rider' : ''}`] ||= []).push(x);
  return {
    n: s.length,
    gap: stats(s.map((x) => x.gap)),
    gapWithin15cm: shareOf(s, (x) => x.gap <= 0.15),
    depth: stats(s.map((x) => x.depth)),
    dist: stats(s.map((x) => x.dist)),
    byKind: Object.fromEntries(Object.entries(by).sort().map(([k, v]) => [k, { n: v.length, gap: stats(v.map((x) => x.gap)), within15cm: shareOf(v, (x) => x.gap <= 0.15), depth50: stats(v.map((x) => x.depth)).p50, tipH50: stats(v.map((x) => x.tipH)).p50 }])),
  };
}
// The shares of the outcomes, and the gauges: `struck` the checks that hit
// (the man, or his horse against the horse: the plan's "the one the rule
// really hit"), and each outcome apart
// The men the blows met (blowProbe's defence): how many had their block
// raised as the blow landed, how many of those it covered (isBlocked: the
// attacker within its arc, the right way), how far off the way the man aims
// the attacker stood (rad), and of those he fought himself (mutual: his AI's
// target) apart: why a change of the AI's moves changes the share of blocks
function defenceSummary(l) {
  const of = (x) => {
    const up = x.filter((d) => d.up);
    const rel = stats(x.map((d) => d.rel));
    return {
      n: x.length,
      raised: shareOf(x, (d) => d.up),
      coveredIfRaised: shareOf(up, (d) => d.outcome === 'block'),
      blocked: shareOf(x, (d) => d.outcome === 'block'),
      rel: { p10: rel.p10, p50: rel.p50, p90: rel.p90 },
      relOver14IfRaised: shareOf(up, (d) => d.rel > 1.4),
    };
  };
  const foot = l.filter((d) => !d.mounted);
  return { all: of(foot), mutual: of(foot.filter((d) => d.mutual)), other: of(foot.filter((d) => !d.mutual)), shield: of(foot.filter((d) => d.shield)), noShield: of(foot.filter((d) => !d.shield)) };
}

function blowSummary(rec) {
  const s = rec.samples;
  const n = Math.max(1, rec.checks);
  return {
    checks: rec.checks,
    shares: { hit: r3(rec.hit / n), horse: r3(rec.horse / n), block: r3(rec.block / n), miss: r3(rec.miss / n) },
    defence: rec.defence ? defenceSummary(rec.defence) : null,
    gauged: s.length,
    struck: gaugeSummary(s.filter((x) => x.outcome !== 'block')),
    byOutcome: Object.fromEntries(['hit', 'horse', 'block'].map((k) => [k, gaugeSummary(s.filter((x) => x.outcome === k))])),
  };
}

// ---- feet, spines, the legs in a blow (?melee) -------------------------------------------

// the heights of the ankle and the ball of the foot over the soles in the
// model's rest pose (the soles on the ground), from its template
let soleRest = null;
function restHeights(body) {
  if (soleRest) return soleRest;
  const scene = body.t.scene;
  scene.updateMatrixWorld(true);
  const y = (name) => scene.getObjectByName(name).getWorldPosition(new THREE.Vector3()).y;
  const q = (name) => scene.getObjectByName(name).getWorldQuaternion(new THREE.Quaternion());
  soleRest = { ankle: y('foot_l'), ball: y('ball_l'), pelvisQ: q('pelvis'), chestQ: q('spine_03') };
  return soleRest;
}
const W = { m: new THREE.Matrix4(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), s: new THREE.Vector3(), f: new THREE.Vector3() };
// a bone's place in the world (the realistic body's bones are in its own space)
function boneAt(a, name, out) {
  return out.setFromMatrixPosition(W.m.multiplyMatrices(a.body.object.matrixWorld, a.body.bones[name].matrixWorld));
}
// the way a bone faces (its rest pose's forward, +z, turned as it is turned
// from its rest, in the body's own space), as a heading about its up
function boneHeading(a, name, restQ) {
  a.body.bones[name].matrixWorld.decompose(W.s, W.q, W.f);
  W.q.multiply(W.q2.copy(restQ).invert());
  W.v.set(0, 0, 1).applyQuaternion(W.q);
  return Math.atan2(W.v.x, W.v.z);
}

// Per frame, the soldiers on foot within NEAR of the camera (posed every
// frame): their feet (a foot is planted when, the frame before, its sole
// was lower than PLANTED_H over the ground and it moved slower than
// PLANTED_V; its slide: how far its ankle then moved along the ground in the
// frame; and the feet near the ground moving faster than PLANTED_V), and in
// an attack their spines' twist (rig: the pose rig's torso turn less the
// hips' turn, SkinnedHuman.hipYaw, as the scouting measured it; bones: the
// heading of the chest, spine_03, less that of the pelvis, each from its
// rest pose). Every AI soldier on foot in a swing: the weight of his walk,
// run and walk-back clips together.
const NO_STANCE = { on: false, ik: false, w: 0, out: 0 };
function bodyWatch(b) {
  const feet = new Map();
  const slides = [];
  let nearGround = 0;
  let fastNear = 0;
  let footFrames = 0;
  let frames = 0;
  const twist = { windup: [], hold: [], swing: [], recover: [] };
  const walk = { windup: [], hold: [], swing: [], recover: [] };
  // (stage 4.6, step 3: the stance, stance.js) the AI in a swing on a walk
  // clip with his legs not held by the stance; in a stance; the stance's
  // planted feet's slides and its knees; the AI's speed across the line to
  // his foe from his windup until the foot is back (Agent.footBack); where
  // a blow's step lands (its foot from his foe's middle and from anyone
  // else's; the share of blows with no step, and anyone else's from where
  // the steps that moved it land: strike.js planStep)
  const legsWalk = [];
  const inStance = [];
  const stanceSlides = [];
  const knees = [];
  const across = [];
  const stepFoe = [];
  const stepOther = [];
  const stepMoved = [];
  let stepN = 0;
  let stepNone = 0;
  const landed = new Map();
  return {
    frame(dt) {
      frames++;
      const cam = b.camera.position;
      const seen = new Set();
      for (const a of b.agents) {
        if (!a.alive || a.horse || a.isPlayer) continue;
        const s = a.action.s;
        // (the low graphics' rig: its stance, Agent.lowBody, none till its
        // first blow; no clips, its walk's legs)
        const L = a.body ? a.body.legs : a._legs || NO_STANCE;
        if (ATTACKING.has(s)) {
          if (a.body) {
            const acts = a.body.actions;
            const wk = (acts.walk ? acts.walk.weight : 0) + (acts.run ? acts.run.weight : 0) + (acts.walk_back ? acts.walk_back.weight : 0);
            walk[s].push(wk);
            if (s === 'swing') legsWalk.push(wk > 0.5 && !(L.on && L.ik && L.w >= 0.5));
          }
          inStance.push(L.on && L.w >= 0.5);
        }
        const t = a.ai && a.ai.target;
        if (t && t.alive && (b.time || 0) < a.footBack) {
          const dx = t.pos.x - a.pos.x;
          const dz = t.pos.z - a.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          across.push(Math.abs((a.vel.x * dz - a.vel.z * dx) / d));
        }
        // (a step just landed: its foot against those about him)
        const key0 = a.id;
        if (L.on && L.out === 1 && L.landed && landed.get(key0) !== L.blowId) {
          landed.set(key0, L.blowId);
          const f = L.feet[L.blowFoot];
          const foe = a.strike.target || t;
          let other = Infinity;
          for (const o of b.nearby(f.x, f.z, 1.5)) {
            if (o === a || o === foe || !o.alive) continue;
            other = Math.min(other, Math.hypot(o.pos.x - f.x, o.pos.z - f.z));
          }
          if (foe) stepFoe.push(Math.hypot(foe.pos.x - f.x, foe.pos.z - f.z));
          if (Number.isFinite(other)) stepOther.push(other);
          // (no step: no room for it, his foot where it stood)
          stepN++;
          if (!L.len) stepNone++;
          else if (Number.isFinite(other)) stepMoved.push(other);
        }
        if (cam.distanceTo(a.pos) >= NEAR) continue;
        const rest = a.body ? restHeights(a.body) : null;
        const k = a.body ? a.body.k : 1;
        const low = a.body ? null : bodyGauge(a, b.terrain);
        for (const side of ['l', 'r']) {
          let ankle;
          let h;
          if (low) {
            const f = low.feet[side === 'l' ? 0 : 1];
            ankle = f.ankle;
            h = f.sole;
          } else {
            ankle = boneAt(a, `foot_${side}`, W.v);
            const ball = boneAt(a, `ball_${side}`, W.w);
            h = Math.min(ankle.y - b.terrain.heightAt(ankle.x, ankle.z) - rest.ankle * k, ball.y - b.terrain.heightAt(ball.x, ball.z) - rest.ball * k);
          }
          const key = `${a.id}${side}`;
          seen.add(key);
          footFrames++;
          const prev = feet.get(key);
          let v = null;
          if (prev) {
            const d = Math.hypot(ankle.x - prev.x, ankle.z - prev.z);
            v = d / dt;
            if (prev.h < PLANTED_H && prev.v != null && prev.v < PLANTED_V) {
              slides.push(d);
              if (prev.stance) stanceSlides.push(d);
            }
          }
          if (h < PLANTED_H) {
            nearGround++;
            if (v != null && v > PLANTED_V) fastNear++;
          }
          feet.set(key, { x: ankle.x, z: ankle.z, h, v, stance: L.on && L.ik && L.w > 0.5 });
        }
        if (a.body && L.on && L.ik && L.w > 0.5) for (const f of bodyGauge(a, b.terrain).feet) if (f.sole < PLANTED_H) knees.push(f.knee);
        if (ATTACKING.has(s)) {
          // (the low graphics' rig: its torso against its hips)
          if (low) {
            const t = Math.abs(wrapAngle(low.chestYaw - low.pelvisYaw));
            twist[s].push([t, t]);
          } else {
            const rig = Math.abs(wrapAngle(a.rig.torso.rotation.y - a.body.hipYaw - (a.seatTurn || 0)));
            const bones = Math.abs(wrapAngle(boneHeading(a, 'spine_03', rest.chestQ) - boneHeading(a, 'pelvis', rest.pelvisQ)));
            twist[s].push([rig, bones]);
          }
        }
      }
      // (a foot out of sight starts again when it comes back)
      for (const key of feet.keys()) if (!seen.has(key)) feet.delete(key);
    },
    summary() {
      const tw = (list, i) => ({ n: list.length, over09: shareOf(list, (x) => x[i] > 0.9), over1: shareOf(list, (x) => x[i] > 1), p50: stats(list.map((x) => x[i])).p50, p90: stats(list.map((x) => x[i])).p90, max: stats(list.map((x) => x[i])).max });
      const swingRecover = [...twist.swing, ...twist.recover];
      return {
        frames,
        feet: {
          footFrames,
          planted: slides.length,
          slideCm: { p50: cm(stats(slides).p50), p95: cm(stats(slides).p95), p99: cm(slides.length ? [...slides].sort((x, y) => x - y)[Math.floor(0.99 * (slides.length - 1))] : null), max: cm(stats(slides).max) },
          slideOver3cm: shareOf(slides, (d) => d > 0.03),
          nearGround,
          fastNearGround: fastNear,
          fastNearShare: r3(fastNear / Math.max(1, nearGround)),
          fastNearPerFrame: r3(fastNear / Math.max(1, frames)),
        },
        spine: {
          swingRecover: { rig: tw(swingRecover, 0), bones: tw(swingRecover, 1) },
          byState: Object.fromEntries(Object.entries(twist).map(([s, l]) => [s, { rig: tw(l, 0), bones: tw(l, 1) }])),
        },
        walkClips: {
          swingOver05: shareOf(walk.swing, (w) => w > 0.5),
          swingFrames: walk.swing.length,
          byState: Object.fromEntries(Object.entries(walk).map(([s, l]) => [s, { n: l.length, over05: shareOf(l, (w) => w > 0.5) }])),
          // (the legs on the walk: and not held by the stance)
          swingLegsWalk: shareOf(legsWalk, (x) => x),
        },
        stance: {
          attackShare: shareOf(inStance, (x) => x),
          planted: stanceSlides.length,
          slideCm: { p50: cm(stats(stanceSlides).p50), p95: cm(stats(stanceSlides).p95), max: cm(stats(stanceSlides).max) },
          slideOver3cm: shareOf(stanceSlides, (d) => d > 0.03),
          knee: { p95: stats(knees).p95, max: stats(knees).max },
          acrossMs: { n: across.length, p50: stats(across).p50, p95: stats(across).p95, max: stats(across).max },
          step: { n: stepFoe.length, foeMin: stats(stepFoe).p10 != null ? r3(Math.min(...stepFoe)) : null, under05: shareOf(stepFoe, (d) => d < 0.5), otherMin: stepOther.length ? r3(Math.min(...stepOther)) : null, under04: shareOf(stepOther, (d) => d < 0.4), none: stepN ? r3(stepNone / stepN) : null, movedOtherMin: stepMoved.length ? r3(Math.min(...stepMoved)) : null, movedUnder04: shareOf(stepMoved, (d) => d < 0.4) },
        },
      };
    },
  };
}

// ---- ?melee -----------------------------------------------------------------------------

async function meleeMode(game, show, ctx) {
  const { quick, hp, low } = ctx;
  const preset = low ? 'low' : 'medium';
  const seed = ctx.seed ?? SEEDS.melee;
  const warmup = quick ? 1 : WARMUP;
  const span = quick ? 3 : MEASURE;
  // (with their real hit points: 2 x 30 s, the plan's 60 s)
  const frames = ctx.frames || (quick ? 90 : hp ? 900 : 600);
  show('Піша січа 75 на 75: військо сходиться…');
  const b = await openBattle(game, ctx, { preset, army: MELEE_ARMY, armySeed: BATTLE_SEED, seed, realHp: hp });
  // (the armies 130 m apart: until most of them fight, or, with their real
  // hit points, the first of them dies; at most 40 s)
  for (let s = 0; s < 40 && !b.ended; s++) {
    inStream(b, () => b.debugSimulate(1));
    const alive = b.agents.filter((a) => a.alive);
    if (alive.length < b.agents.length) break;
    if (alive.filter((a) => ATTACKING.has(a.action.s) || a.action.s === 'block').length > alive.length * 0.3) break;
  }
  const contactAt = +b.time.toFixed(1);
  // 1. the blows, feet and spines, in simulated frames (not drawn: they
  // replay exactly from the seed), from the orbit and from close by; with
  // their real hit points, until the battle ends
  const passes = {};
  const probes = [];
  for (const [name, view] of [['orbit', orbitView(b)], ['close', closeSim(b)]]) {
    if (b.ended) break;
    const probe = blowProbe(b, true);
    probes.push(probe);
    // (window.__benchNoWatch: the feet and spines not watched, for a timing
    // of the passes that the watch's own work does not touch)
    const watch = typeof window !== 'undefined' && window.__benchNoWatch ? null : bodyWatch(b);
    const t0 = b.time;
    try {
      await simulate(b, frames, view, () => {
        if (watch) watch.frame(SIM_DT);
        probe.frame();
      }, show, `Піша січа: удари, стопи й хребет (${name === 'orbit' ? 'обліт' : 'ближній вид'})`);
    } finally {
      b.probe = null;
    }
    passes[name] = { seconds: +(b.time - t0).toFixed(1), blows: blowSummary(probe), drawn: drawnSummary(probe.drawn), ...(watch ? watch.summary() : {}) };
  }
  // (the battle over: who is left, and no frame times)
  const ended = b.ended ? { at: +b.time.toFixed(1), alive: [0, 1].map((s) => b.agents.filter((a) => a.alive && a.team === s).length) } : null;
  // 2. frame times (the page's own frames, drawn)
  const results = [];
  if (!ended) {
    b.setRenderHeight(900);
    const cam = orbit(b);
    show('Піша січа: обліт, 900p…');
    await wait(warmup * 1000);
    results.push(await timedRow(game, ctx, span, { preset, height: 900, view: 'orbit' }));
    cam.stop();
    const unfollow = follow(b);
    show('Піша січа: ближній вид, 900p…');
    await wait(warmup * 1000);
    results.push(await timedRow(game, ctx, span, { preset, height: 900, view: 'close' }));
    unfollow();
  }
  // the blows of both passes together; the feet and spines from close by
  // (from the orbit, 30 m off, nobody is within NEAR)
  const blows = blowSummary(probes.reduce((all, p) => {
    for (const k of ['checks', 'miss', 'block', 'hit', 'horse']) all[k] += p[k];
    all.samples.push(...p.samples);
    all.defence.push(...p.defence);
    return all;
  }, { checks: 0, miss: 0, block: 0, hit: 0, horse: 0, samples: [], defence: [] }));
  const drawn = drawnSummary(probes.flatMap((p) => p.drawn));
  const fought = Object.values(passes).reduce((t, p) => t + p.seconds, 0);
  const o = passes.close && passes.close.feet ? passes.close : null;
  const st = blows.struck;
  const bl = blows.byOutcome.block;
  return {
    army: MELEE_ARMY,
    preset,
    seed,
    realHp: hp,
    frames,
    contactAt,
    simulatedSeconds: +fought.toFixed(1),
    ended,
    // (horses killed under living riders: Agent.killHorse, each a dead horse
    // lying; stage 4.6 step 5 changed what follows one)
    horseDeaths: b.deadHorses.length,
    results,
    blows,
    drawn,
    passes,
    summary: [
      `Удари за ${num(fought)} с бою${hp ? ' (справжнє здоров\'я)' : ''}: ${blows.checks} перевірок; влучань ${pc(blows.shares.hit)}, у коня ${pc(blows.shares.horse)}, блоків ${pc(blows.shares.block)}, промахів ${pc(blows.shares.miss)}`,
      ended ? `Бій скінчився на ${num(ended.at)} с (живих ${ended.alive[0]} і ${ended.alive[1]}): без замірів кадрів` : null,
      `Клинок у мить перевірки від влученого (${st.n}): p10/p50/p90 ${cm(st.gap.p10)}/${cm(st.gap.p50)}/${cm(st.gap.p90)} см; не далі 15 см — ${pc(st.gapWithin15cm)}`,
      `Заблоковані (${bl.n}): клинок від тіла захисника p50 ${cm(bl.gap.p50)} см`,
      `Кадр влучання, як намальований (${drawn.struck.n}): клинок не далі 15 см — ${pc(drawn.struck.within15cm)}, поза влучання — ${pc(drawn.struck.showsHitPose)} (ближче 17 м ${pc(drawn.byBand.near.showsHitPose)}, 17–45 м ${pc(drawn.byBand.mid.showsHitPose)}, далі ${pc(drawn.byBand.far.showsHitPose)})`,
      o ? `Стопи: ковзання p50/p95 ${o.feet.slideCm.p50}/${o.feet.slideCm.p95} см за кадр; стоп біля землі швидше 0,3 м/с — ${pc(o.feet.fastNearShare)}` : null,
      o ? `Хребет (удар і відновлення, кістки): понад 0,9 рад ${pc(o.spine.swingRecover.bones.over09)}, понад 1 рад ${pc(o.spine.swingRecover.bones.over1)}, найбільше ${num(o.spine.swingRecover.bones.max, 2)} рад` : null,
      o ? `Кадри удару ШІ з кліпом ходи (вага > 0,5): ${pc(o.walkClips.swingOver05)}; ноги на кліпі ходи, не в стійці: ${pc(o.walkClips.swingLegsWalk)}` : null,
      o ? `Стійка: ${pc(o.stance.attackShare)} кадрів атаки; стопа в ній ковзає p50/p95/макс ${o.stance.slideCm.p50}/${o.stance.slideCm.p95}/${o.stance.slideCm.max} см, понад 3 см ${pc(o.stance.slideOver3cm)}; коліно від стопи p95 ${num(o.stance.knee.p95, 2)}, макс ${num(o.stance.knee.max, 2)} рад` : null,
      o ? `ШІ в ударі впоперек лінії до ворога: p50/p95/макс ${num(o.stance.acrossMs.p50, 2)}/${num(o.stance.acrossMs.p95, 2)}/${num(o.stance.acrossMs.max, 2)} м/с; крок (${o.stance.step.n}): до ворога ≥ ${num(o.stance.step.foeMin, 2)} м (ближче 0,5 — ${pc(o.stance.step.under05)}), до інших ≥ ${num(o.stance.step.otherMin, 2)} м (ближче 0,4 — ${pc(o.stance.step.under04)}; без кроку ${pc(o.stance.step.none)}, з кроком ближче 0,4 — ${pc(o.stance.step.movedUnder04)})` : null,
    ].filter(Boolean),
  };
}
const pc = (x) => (x == null ? '–' : `${Math.round(x * 100)} %`);

// ---- ?falls ------------------------------------------------------------------------------

// the nearest living enemy of `a` within `r` (m), or null
function nearestEnemy(b, a, r) {
  let best = null;
  let bd = r;
  for (const o of b.agents) {
    if (!o.alive || !b.areEnemies(a, o)) continue;
    const d = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}
// the pelvis in the world (the realistic body's bone, the procedural one's hips)
function pelvisAt(a, out) {
  if (a.body) return boneAt(a, 'pelvis', out);
  a.rig.hips.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(a.rig.hips.matrixWorld);
}
// (how upright his body is as posed, stage 4.6 step 4: his trunk, pelvis to
// neck, over the level; the higher of his legs, hip to foot, over it; and
// the higher of his feet over it from his head's middle: degrees)
const SKULL = new THREE.Vector3(0, 0.185, 0);
const rise = (p, q) => (Math.asin(Math.max(-1, Math.min(1, (q.y - p.y) / Math.max(1e-6, p.distanceTo(q))))) * 180) / Math.PI;
function bodyLines(a, pelvis) {
  const v = () => new THREE.Vector3();
  let neck, head, hips, feet;
  if (a.body) {
    neck = boneAt(a, 'neck_01', v());
    head = boneAt(a, 'head', v());
    hips = [boneAt(a, 'thigh_l', v()), boneAt(a, 'thigh_r', v())];
    feet = [boneAt(a, 'foot_l', v()), boneAt(a, 'foot_r', v())];
  } else {
    const r = a.rig;
    r.root.updateMatrixWorld(true);
    neck = v().setFromMatrixPosition(r.neck.matrixWorld);
    head = SKULL.clone().applyMatrix4(r.neck.matrixWorld);
    hips = [v().setFromMatrixPosition(r.legL.matrixWorld), v().setFromMatrixPosition(r.legR.matrixWorld)];
    feet = [v(0, -0.9, 0).applyMatrix4(r.legL.matrixWorld), v(0, -0.9, 0).applyMatrix4(r.legR.matrixWorld)];
  }
  return { axis: rise(pelvis, neck), legUp: Math.max(rise(hips[0], feet[0]), rise(hips[1], feet[1])), headFoot: Math.max(rise(head, feet[0]), rise(head, feet[1])) };
}
// (whether his realistic body was posed since: its pose() watched while he
// is followed; the procedural one is posed every frame)
function watchPoses(e) {
  const body = e.a.body;
  if (!body) return;
  const pose = Object.getPrototypeOf(body).pose;
  e.posed = true;
  body.pose = function (agent, dt) {
    e.posed = true;
    return pose.call(this, agent, dt);
  };
  e.unwatch = () => delete body.pose;
}

// Every rider who dies in the saddle and every horse killed under a living
// rider (Agent.die and killHorse, watched), forced or not; with `track`,
// each followed frame by frame (frame()) for FALL_WATCH (a fall) or
// THROWN_WATCH (a rider whose horse died), his realistic body posed every
// frame meanwhile (whatever the level of detail of poses would do: the
// time the pelvis comes down and its first speed to a frame): his whole
// body (limbsOf) against the whole horse (horseParts), the one running on or
// the dead one.
function fallWatch(b, track) {
  const proto = Agent.prototype;
  const die = proto.die;
  const killHorse = proto.killHorse;
  const rec = { forced: false, saddle: [], thrown: [], horseFalls: [], frameEnd: b.time };
  // (`every`: the level of detail of poses where he was as he died)
  const ctx = (a, at = a.pos) => ({ t0: b.time, forced: rec.forced, every: b.camera.position.distanceTo(at) < 17 ? 1 : b.camera.position.distanceTo(at) < 45 ? 2 : 4 });
  proto.die = function (killer, dtype) {
    if (!this.alive || this.battle !== b) return die.call(this, killer, dtype);
    // (in the saddle; one killed by the 5 hit points his horse's death took
    // dies thrown off it, Agent.killHorse, not in the saddle)
    const h = this.horse;
    let pre = null;
    if (h) {
      const limbs = track ? limbsOf(this) : null;
      pre = { root: this.rig.root.position.clone(), rootQ: this.rig.root.quaternion.clone(), pelvis: pelvisAt(this, new THREE.Vector3()), at: rec.frameEnd, place: this.pos.clone(), pairs: limbs && pairGaps(limbs, horsePartsPosed(h)) };
    }
    const c = h ? ctx(this, pre.place) : null;
    const saddle = !!this.horse;
    die.call(this, killer, dtype);
    if (h) {
      const e = { a: this, h, pre, speed: h.speed, yaw: h.yaw, ...c, frames: [] };
      if (track) watchPoses(e);
      (saddle ? rec.saddle : rec.horseFalls).push(e);
    }
    for (const e of rec.thrown) if (e.a === this && e.diedAt == null) e.diedAt = b.time - e.t0;
  };
  proto.killHorse = function (attacker) {
    if (this.battle !== b) return killHorse.call(this, attacker);
    const h = this.horse;
    // (stage 4.6 step 5: his root as last shown, at the end of the frame
    // before; blows on him while he is thrown and whether they ended it)
    const e = { a: this, h, speed: h.speed, yaw: h.yaw, at: this.pos.clone(), hAt: h.pos.clone(), ...ctx(this), frames: [], diedAt: null, pre: { root: this.rig.root.position.clone(), rootQ: this.rig.root.quaternion.clone(), at: rec.frameEnd }, blows: 0, blowsEnded: 0, helpless: null, upAt: null, sepMax: 0, sepSteps: 0 };
    rec.thrown.push(e);
    killHorse.call(this, attacker);
    const p = this.throwPlan;
    if (p && p.thrown) e.plan = { kind: p.kind, tries: p.tries, living: p.living, flip: p.flip, slow: p.slow, ts: p.ts, tl: p.tl, te: p.te, lx: p.lx, lz: p.lz, ex: p.ex, ez: p.ez };
    // (the 5 hit points of the fall could kill him at once: before step 5)
    if (!this.alive && e.diedAt == null) e.diedAt = 0;
  };
  const takeDamage = proto.takeDamage;
  proto.takeDamage = function (amount, attacker, dtype, opts) {
    const was = this.alive && this.battle === b && (this.action.s === 'thrown' || this.action.s === 'stun') ? rec.thrown.find((x) => x.a === this && x.diedAt == null && x.helpless == null) : null;
    const r = takeDamage.call(this, amount, attacker, dtype, opts);
    if (was) {
      was.blows++;
      if (this.alive && !this.busy()) was.blowsEnded++;
    }
    return r;
  };
  // (separation's move of a thrown rider in a step once he is up, while it
  // comes back (Agent.sepOn; before step 5, THROWN_SEP s): the most)
  const separate = b.separate;
  b.separate = function () {
    const up = rec.thrown.filter((x) => x.upAt != null && x.a.alive && (x.a.sepOn === undefined ? b.time - x.upAt <= THROWN_SEP : x.a.sepOn));
    const was = up.map((x) => [x.a.pos.x, x.a.pos.z]);
    separate.call(this);
    up.forEach((x, i) => {
      x.sepMax = Math.max(x.sepMax, Math.hypot(x.a.pos.x - was[i][0], x.a.pos.z - was[i][1]));
      x.sepSteps++;
    });
  };
  rec.restore = () => {
    proto.die = die;
    proto.killHorse = killHorse;
    proto.takeDamage = takeDamage;
    delete b.separate;
    for (const e of [...rec.saddle, ...rec.horseFalls]) if (e.unwatch) e.unwatch();
  };
  // after each (simulated) frame: the falls and the thrown riders followed
  // (and posed the next frame: frameNo, SkinnedHuman.update)
  const poseNext = (a) => {
    if (a.body) a.body.frameNo = 0;
  };
  rec.frame = () => {
    rec.frameEnd = b.time;
    if (!track) return;
    for (const e of [...rec.saddle, ...rec.horseFalls]) {
      const t = b.time - e.t0;
      if (t > FALL_WATCH) {
        if (e.unwatch) e.unwatch();
        e.unwatch = null;
        continue;
      }
      const pelvis = pelvisAt(e.a, new THREE.Vector3());
      const posed = !e.a.body || e.posed;
      e.posed = false;
      // (the horse he fell from, running on: the whole of it against the
      // whole of him; and pair by pair against the saddle's, its posed
      // parts: horseRule)
      const limbs = limbsOf(e.a);
      const near = e.h.alive ? closest(limbs, horseParts(e.h)) : null;
      const parts = posed && e.pre.pairs ? horsePartsPosed(e.h) : null;
      const rule = parts ? horseRule(e.pre.pairs, pairGaps(limbs, parts), t) : null;
      if (rule && rule.intoOf) rule.of = `${limbs[rule.intoOf[0]].name}/${parts[rule.intoOf[1]].name}@${t.toFixed(3)}`;
      e.frames.push({ t, fs: e.a.fallS, root: e.a.rig.root.position.clone(), rootQ: e.a.rig.root.quaternion.clone(), pelvis, pos: e.a.pos.clone(), ground: b.terrain.heightAt(pelvis.x, pelvis.z), posed, settled: !!e.a.settled, horseGap: near && near.gap, horseNear: near && `${near.of}/${near.to}`, rule, lines: posed && !e.a.settled ? bodyLines(e.a, pelvis) : null });
      poseNext(e.a);
    }
    for (const e of rec.thrown) {
      const t = b.time - e.t0;
      if (e.a.alive && e.helpless == null && !e.a.busy()) {
        e.helpless = t;
        e.upAt = b.time;
      }
      // (dead in his throw: followed THROWN_DEAD s more, his root, for its
      // jump as he dies)
      const dead = e.diedAt != null && t <= e.diedAt + THROWN_DEAD;
      if (t > THROWN_WATCH + THROWN_DEAD || (!e.a.alive && !dead)) continue;
      // (the horse as drawn: dead, sliding and falling, horsePartsPosed)
      const near = closest(limbsOf(e.a), e.h.rig ? horsePartsPosed(e.h) : horseParts(e.h));
      const pelvis = pelvisAt(e.a, new THREE.Vector3());
      e.frames.push({ t, alive: e.a.alive, pos: e.a.pos.clone(), pelvis, root: e.a.rig.root.position.clone(), rootQ: e.a.rig.root.quaternion.clone(), gap: near.gap, near: `${near.of}/${near.to}`, pelvisH: pelvis.y - b.terrain.heightAt(pelvis.x, pelvis.z) });
      poseNext(e.a);
    }
  };
  return rec;
}

// (stage 4.6 step 5) What a thrown rider's throw came to (`f` his frames
// alive): how long he was helpless (s) and the blows on him then; the plan's
// way; his path (pos, m) and how far to the side of the horse's way he is
// as he lands and as he is up (m); his body's least gap to the dead horse as
// drawn from his landing to 1.3 s (m); his pos off his pelvis from his
// leaving the saddle until he gets up (m); separation's most in a step once
// he is up (cm); the root's jump as he is thrown (his first frame against
// the last shown, carried on at the horse's speed: cm); dead in his throw,
// the root's step as he dies less the larger of those either side (cm).
function thrownMore(e, f) {
  const out = { helpless: e.helpless == null ? null : r3(e.helpless), blows: e.blows, blowsEnded: e.blowsEnded, sepMaxCm: e.upAt == null || !e.sepSteps ? null : cm(e.sepMax) };
  const p = e.plan;
  if (p) Object.assign(out, { kind: p.kind, tries: p.tries, living: p.living, flip: p.flip, slow: p.slow });
  if (!f.length) return out;
  const fx = Math.sin(e.yaw);
  const fz = Math.cos(e.yaw);
  const aside = (q) => Math.abs((q.x - e.hAt.x) * fz - (q.z - e.hAt.z) * fx);
  let path = f[0].pos.distanceTo(e.at);
  for (let i = 1; i < f.length; i++) path += f[i].pos.distanceTo(f[i - 1].pos);
  out.pathM = r3(path);
  const tl = p ? p.tl : 0.5;
  const ts = p ? p.ts : 0.1;
  const te = p ? p.te : 0.9;
  const at = (tt) => f.reduce((x, y) => (Math.abs(y.t - tt) < Math.abs(x.t - tt) ? y : x));
  out.asideLandM = r3(aside(at(tl).pos));
  out.asideUpM = r3(aside(at(1.3).pos));
  const land = f.filter((x) => x.t >= tl - 1e-9 && x.t <= 1.3 + 1e-9);
  out.gapFromLand = land.length ? r3(Math.min(...land.map((x) => x.gap))) : null;
  const mid = f.filter((x) => x.t >= ts - 1e-9 && x.t < te - 1e-9);
  out.posOffPelvis = mid.length ? r3(Math.max(...mid.map((x) => Math.hypot(x.pelvis.x - x.pos.x, x.pelvis.z - x.pos.z)))) : null;
  if (e.pre && f[0].root) {
    const carried = e.pre.root.clone().add(new THREE.Vector3(fx, 0, fz).multiplyScalar(e.speed * (e.t0 - e.pre.at)));
    out.throwRootJumpCm = cm(Math.max(0, f[0].root.distanceTo(carried) - e.speed * Math.max(0, f[0].t)));
  }
  const all = e.frames;
  const d = all.findIndex((x) => x.alive === false);
  if (d >= 2 && d + 1 < all.length) {
    const step = (i) => all[i].root.distanceTo(all[i - 1].root);
    out.deathRootStepCm = cm(Math.max(0, step(d) - Math.max(step(d - 1), step(d + 1))));
  }
  return out;
}

// What the watched falls came to
function fallSummary(rec, until) {
  const falls = rec.saddle.map((e) => {
    const f = e.frames;
    const first = f[0];
    const posed = f.filter((x) => x.posed);
    // (posedShare: of his frames until he lies still, settled, and is posed
    // no more: those posed)
    const moving = f.filter((x) => x.posed || !x.settled);
    const out = { forced: e.forced, speed: r3(e.speed), every: e.every, posedShare: moving.length ? r3(posed.length / moving.length) : null };
    if (first && e.pre) {
      const d = first.root.clone().sub(e.pre.root);
      out.rootJumpCm = cm(d.length());
      out.rootJumpDownCm = cm(-d.y);
      out.rootJumpSideCm = cm(Math.hypot(d.x, d.z));
      // at the moment of his death: the root in the saddle carried on by the
      // horse to then (from the frame before) against the fall's start (the
      // first frame less the fall's own speed, from its first two frames,
      // since then): a jump, whatever speed the fall leaves at
      const second = f[1];
      if (second) {
        const v = second.root.clone().sub(first.root).divideScalar(Math.max(1e-6, second.t - first.t));
        const saddle = e.pre.root.clone().add(new THREE.Vector3(Math.sin(e.yaw), 0, Math.cos(e.yaw)).multiplyScalar(e.speed * (e.t0 - e.pre.at)));
        const start = first.root.clone().addScaledVector(v, -first.t);
        out.rootJumpAtDeathCm = cm(start.distanceTo(saddle));
        // (stage 4.6 step 4: by the fall's own time, Agent.fallS, from the
        // place he died at, his horse's then: a death in a step's actions
        // comes before the step moves the horse, ?falls' battle time after)
        if (first.fs !== undefined && e.pre.place) {
          const w = second.root.clone().sub(first.root).divideScalar(Math.max(1e-6, second.fs - first.fs));
          const at = e.pre.root.clone();
          at.y += e.a.battle.terrain.heightAt(e.pre.place.x, e.pre.place.z) - e.a.battle.terrain.heightAt(at.x, at.z);
          at.x = e.pre.place.x;
          at.z = e.pre.place.z;
          out.rootJumpFallCm = cm(first.root.clone().addScaledVector(w, -first.fs).distanceTo(at));
        }
      }
      out.rootTurnDeg = r3((first.rootQ.angleTo(e.pre.rootQ) * 180) / Math.PI);
    }
    if (posed.length && e.pre) out.pelvisJumpCm = cm(posed[0].pelvis.distanceTo(e.pre.pelvis));
    // (from the first two frames, both posed)
    if (f.length > 1 && f[0].posed && f[1].posed) out.pelvisV0 = r3(Math.hypot(f[1].pelvis.x - f[0].pelvis.x, f[1].pelvis.z - f[0].pelvis.z) / Math.max(1e-3, f[1].t - f[0].t));
    // (where between two posed frames it came lower than PELVIS_DOWN)
    const k = posed.findIndex((x) => x.pelvis.y - x.ground < PELVIS_DOWN);
    if (k > 0) {
      const [p, q] = [posed[k - 1], posed[k]];
      const hp = p.pelvis.y - p.ground;
      const hq = q.pelvis.y - q.ground;
      out.pelvisDownAt = r3(p.t + ((hp - PELVIS_DOWN) / Math.max(1e-6, hp - hq)) * (q.t - p.t));
    } else out.pelvisDownAt = k === 0 ? r3(posed[0].t) : null;
    const hg = f.filter((x) => x.horseGap != null);
    if (hg.length) {
      const m = hg.reduce((x, y) => (y.horseGap < x.horseGap ? y : x));
      out.horseGapMin = r3(m.horseGap);
      out.horseGapMinOf = m.horseNear;
    } else out.horseGapMin = null;
    Object.assign(out, fallMore(e, f, posed));
    return out;
  });
  const horseFalls = rec.horseFalls.map((e) => {
    const f = e.frames;
    const out = { forced: e.forced, speed: r3(e.speed), every: e.every };
    if (f.length > 1) {
      // (by the fall's own time; the horse stopped where he died)
      const v = f[1].root.clone().sub(f[0].root).divideScalar(Math.max(1e-6, f[1].fs - f[0].fs));
      const at = e.pre.root.clone();
      at.y += e.a.battle.terrain.heightAt(e.pre.place.x, e.pre.place.z) - e.a.battle.terrain.heightAt(at.x, at.z);
      at.x = e.pre.place.x;
      at.z = e.pre.place.z;
      out.rootJumpAtDeathCm = cm(f[0].root.clone().addScaledVector(v, -f[0].fs).distanceTo(at));
      out.rootTurnDeg = r3((f[0].rootQ.angleTo(e.pre.rootQ) * 180) / Math.PI);
    }
    Object.assign(out, fallMore(e, f, f.filter((x) => x.posed)));
    return out;
  });
  const thrown = rec.thrown.map((e) => {
    const f = e.frames.filter((x) => x.alive !== false);
    const out = { forced: e.forced, speed: r3(e.speed), every: e.every, diedAt: e.diedAt == null ? null : r3(e.diedAt), watched: r3(until - e.t0) };
    Object.assign(out, thrownMore(e, f));
    // where he lands (the first frame his pelvis is down, thrown: from his
    // plan's landing on; on his feet at once: the first frame) against where
    // the horse was at its death, along its way and across, in its frame then
    if (f.length) {
      const k = e.plan ? f.findIndex((x) => x.t >= e.plan.tl - 1e-9) : f.findIndex((x) => x.pelvisH < PELVIS_DOWN);
      const land = f[Math.max(0, k)];
      const dx = land.pelvis.x - e.hAt.x;
      const dz = land.pelvis.z - e.hAt.z;
      out.landAt = k >= 0 ? r3(land.t) : null;
      out.alongCm = cm(dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw));
      out.acrossCm = cm(dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw));
      out.landGap = r3(land.gap);
      out.gapFirst = r3(f[0].gap);
      const m = f.reduce((x, y) => (y.gap < x.gap ? y : x));
      out.gapMin = r3(m.gap);
      out.gapMinOf = m.near;
      out.pelvisHFirst = r3(f[0].pelvisH);
    }
    return out;
  });
  // of the riders who lost their horse alive, and were watched long enough:
  // how many died within DEATH_WATCH
  const judged = thrown.filter((x) => x.diedAt != null || x.watched >= DEATH_WATCH);
  return {
    saddleDeaths: falls.length,
    horseDeaths: thrown.length,
    diedWithin3s: judged.filter((x) => x.diedAt != null && x.diedAt <= DEATH_WATCH).length,
    judged: judged.length,
    diedWithin3sShare: judged.length ? r3(judged.filter((x) => x.diedAt != null && x.diedAt <= DEATH_WATCH).length / judged.length) : null,
    falls: {
      rootJumpCm: stats(falls.map((x) => x.rootJumpCm)),
      rootJumpDownCm: stats(falls.map((x) => x.rootJumpDownCm)),
      rootJumpSideCm: stats(falls.map((x) => x.rootJumpSideCm)),
      rootJumpAtDeathCm: stats(falls.map((x) => x.rootJumpAtDeathCm)),
      rootJumpFallCm: stats(falls.map((x) => x.rootJumpFallCm)),
      rootTurnDeg: stats(falls.map((x) => x.rootTurnDeg)),
      pelvisV0: stats(falls.map((x) => x.pelvisV0)),
      pelvisDownAt: stats(falls.map((x) => x.pelvisDownAt)),
      horseGapMin: stats(falls.map((x) => x.horseGapMin)),
      horseTouched: falls.filter((x) => x.horseGapMin != null && x.horseGapMin <= 0).length,
      axisMinDeg: stats(falls.map((x) => x.axisMinDeg)),
      legUpDeg: stats(falls.map((x) => x.legUpDeg)),
      headFootDeg: stats(falls.map((x) => x.headFootDeg)),
      tilt1: stats(falls.map((x) => x.tilt1)),
      tilt2: stats(falls.map((x) => x.tilt2)),
      posedShare: stats(falls.map((x) => x.posedShare)),
      speed: stats(falls.map((x) => x.speed)),
    },
    thrown: {
      acrossCm: stats(thrown.map((x) => (x.acrossCm == null ? null : Math.abs(x.acrossCm)))),
      alongCm: stats(thrown.map((x) => x.alongCm)),
      landAt: stats(thrown.map((x) => x.landAt)),
      landGap: stats(thrown.map((x) => x.landGap)),
      landedOver30cm: thrown.filter((x) => x.landGap != null && x.landGap >= 0.3).length,
      gapFirst: stats(thrown.map((x) => x.gapFirst)),
      gapMin: stats(thrown.map((x) => x.gapMin)),
      pelvisHFirst: stats(thrown.map((x) => x.pelvisHFirst)),
      speed: stats(thrown.map((x) => x.speed)),
      // (stage 4.6 step 5: the throw, falls.js planThrow)
      helpless: stats(thrown.map((x) => x.helpless)),
      helpless13: thrown.filter((x) => x.helpless != null && Math.abs(x.helpless - 1.3) <= 0.03).length,
      blows: thrown.reduce((n, x) => n + x.blows, 0),
      blowsEnded: thrown.reduce((n, x) => n + x.blowsEnded, 0),
      pathM: stats(thrown.map((x) => x.pathM)),
      asideLandM: stats(thrown.map((x) => x.asideLandM)),
      asideUpM: stats(thrown.map((x) => x.asideUpM)),
      gapFromLand: stats(thrown.map((x) => x.gapFromLand)),
      gapFromLandUnder30cm: thrown.filter((x) => x.gapFromLand != null && x.gapFromLand < 0.3).length,
      // (the least of each: to the side as he lands, off his dead horse)
      asideLandMin: thrown.reduce((m, x) => (x.asideLandM == null ? m : m == null ? x.asideLandM : Math.min(m, x.asideLandM)), null),
      gapFromLandMin: thrown.reduce((m, x) => (x.gapFromLand == null ? m : m == null ? x.gapFromLand : Math.min(m, x.gapFromLand)), null),
      posOffPelvis: stats(thrown.map((x) => x.posOffPelvis)),
      sepMaxCm: stats(thrown.map((x) => x.sepMaxCm)),
      throwRootJumpCm: stats(thrown.map((x) => x.throwRootJumpCm)),
      deathRootStepCm: stats(thrown.map((x) => x.deathRootStepCm)),
      kinds: thrown.reduce((m, x) => (x.kind != null && (m[x.kind] = (m[x.kind] || 0) + 1), m), {}),
      living0: thrown.filter((x) => x.living === 0).length,
    },
    // (stage 4.6 step 4: the falls from the saddle against their plans,
    // falls.js; those of the 5 hit points a horse's death took apart)
    path: {
      pelvisV0Ratio: stats(falls.map((x) => x.pelvisV0Ratio)),
      pelvisV0Off10pc: falls.filter((x) => x.pelvisV0Ratio != null && Math.abs(x.pelvisV0Ratio - 1) > 0.1).length,
      downSpeed: stats(falls.map((x) => x.downSpeed)),
      settledAt: stats(falls.map((x) => x.settledAt)),
      along: stats(falls.map((x) => x.along)),
      aside: stats(falls.map((x) => x.aside)),
      posOffPelvis: stats(falls.map((x) => x.posOffPelvis)),
      horseInto: stats(falls.map((x) => x.horseInto)),
      horseDeeper: stats(falls.map((x) => x.horseDeeper)),
      horseLate: stats(falls.map((x) => x.horseLate)),
      horseRuleBroken: falls.filter((x) => x.horseInto > 0 || x.horseDeeper > 0 || x.horseLate > 0).length,
      kinds: [1, 2, 3, 4].map((k) => falls.filter((x) => x.kind === k).length),
    },
    horseFalls: {
      n: horseFalls.length,
      rootJumpAtDeathCm: stats(horseFalls.map((x) => x.rootJumpAtDeathCm)),
      rootTurnDeg: stats(horseFalls.map((x) => x.rootTurnDeg)),
      pelvisV0: stats(horseFalls.map((x) => x.pelvisV0)),
      horseDeeper: stats(horseFalls.map((x) => x.horseDeeper)),
      along: stats(horseFalls.map((x) => x.along)),
    },
    each: { falls, thrown, horseFalls },
  };
}

// More of a fall from the saddle (stage 4.6 step 4): the pelvis' first
// speed against its plan's (falls.js; the plan's horizontal speed), how fast
// it comes down to PELVIS_DOWN, when the fall is over, how far the body went
// along the horse's way and to its side (pos at the end, from where he died:
// m), pos off the pelvis (m), the horse's rule pair by pair (gauge.js
// horseRule: m, > 0 broken), the plan's kind.
function fallMore(e, f, posed) {
  const out = {};
  const p = e.a.fallPlan;
  if (posed.length > 1 && f[0].posed && f[1].posed) {
    const v = Math.hypot(f[1].pelvis.x - f[0].pelvis.x, f[1].pelvis.z - f[0].pelvis.z) / Math.max(1e-3, f[1].t - f[0].t);
    out.pelvisV0 = r3(v);
    if (p && p.kind && !p.ease) out.pelvisV0Ratio = r3(v / Math.max(1e-6, Math.hypot(p.vf, p.u)));
  }
  const k = posed.findIndex((x) => x.pelvis.y - x.ground < PELVIS_DOWN);
  if (k > 1) out.downSpeed = r3((posed[k - 2].pelvis.y - posed[k - 1].pelvis.y) / Math.max(1e-3, posed[k - 1].t - posed[k - 2].t));
  const s = f.find((x) => x.settled);
  out.settledAt = s ? r3(s.t) : null;
  const last = f[f.length - 1];
  if (last && e.pre) {
    const dx = last.pos.x - e.pre.place.x;
    const dz = last.pos.z - e.pre.place.z;
    out.along = r3(dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw));
    out.aside = r3(Math.abs(dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)));
  }
  out.posOffPelvis = r3(Math.max(0, ...f.map((x) => Math.hypot(x.pos.x - x.pelvis.x, x.pos.z - x.pelvis.z))));
  const rules = f.filter((x) => x.rule);
  if (rules.length) {
    out.horseInto = r3(Math.max(...rules.map((x) => x.rule.into)));
    const worst = rules.reduce((x, y) => (y.rule.into > x.rule.into ? y : x));
    out.horseIntoOf = worst.rule.of || null;
    out.horseDeeper = r3(Math.max(...rules.map((x) => x.rule.deeper)));
    out.horseLate = r3(Math.max(...rules.map((x) => x.rule.late)));
  }
  // (upright or not, from his posed frames until he lies: the trunk's
  // least over the level, the legs' and the feet over the head most; the
  // trunk from the upright at 0.1 and 0.2 s)
  const lines = f.filter((x) => x.lines);
  if (lines.length) {
    out.axisMinDeg = r3(Math.min(...lines.map((x) => x.lines.axis)));
    out.legUpDeg = r3(Math.max(...lines.map((x) => x.lines.legUp)));
    out.headFootDeg = r3(Math.max(...lines.map((x) => x.lines.headFoot)));
    for (const [k, at] of [['tilt1', 0.1], ['tilt2', 0.2]]) {
      const n = lines.reduce((x, y) => (Math.abs(y.fs - at) < Math.abs(x.fs - at) ? y : x));
      out[k] = Math.abs(n.fs - at) < 0.05 ? r3(90 - n.lines.axis) : null;
    }
  }
  out.kind = p ? p.kind : null;
  return out;
}

// Kills a rider in the saddle and the horse under another, by turns, every
// `every` s of the battle's time (each a living rider not the player, drawn
// from `rng` among the `pick` nearest the camera; the nearest enemy within 4
// m the killer), until `max` of each; the game's own Agent.die and
// killHorse. Called after every step.
function fallForcer(b, rec, rng, every, max, pick = Infinity) {
  let next = b.time + every;
  let turn = 0;
  const done = { saddle: 0, horse: 0 };
  const tick = () => {
    if (b.time < next) return;
    next += every;
    const kind = turn++ % 2 ? 'horse' : 'saddle';
    if (done[kind] >= max) return;
    const cam = b.camera.position;
    const riders = b.agents.filter((a) => a.alive && a.horse && a.horse.alive && !a.isPlayer).sort((x, y) => cam.distanceToSquared(x.pos) - cam.distanceToSquared(y.pos)).slice(0, pick);
    if (!riders.length) return;
    const a = riders[Math.floor(rng() * riders.length)];
    const killer = nearestEnemy(b, a, 4);
    rec.forced = true;
    try {
      if (kind === 'saddle') a.die(killer, 'cut');
      else a.killHorse(killer);
    } finally {
      rec.forced = false;
    }
    done[kind]++;
  };
  // (after each step: the game's frame and the simulated one alike)
  const step = b.step;
  b.step = function (dt) {
    step.call(this, dt);
    if (!this.ended) tick();
  };
  return { done, stop: () => delete b.step };
}

async function fallsMode(game, show, ctx) {
  const { quick } = ctx;
  const seed = ctx.seed ?? SEEDS.falls;
  const warmup = quick ? 1 : WARMUP;
  const span = quick ? 3 : MEASURE;
  const results = [];
  // 1. frame times with riders falling (the page's own frames)
  show('Падіння з коней: військо сходиться…');
  let b = await openBattle(game, ctx, { army: ARMY, armySeed: BATTLE_SEED, realHp: true, seed });
  inStream(b, () => b.debugSimulate(9));
  b.setRenderHeight(900);
  let rec = fallWatch(b, false);
  const timed = {};
  try {
    let forcer = fallForcer(b, rec, mulberry32(seed + 1), 1, quick ? 3 : 10);
    const cam = orbit(b);
    show('Падіння з коней: обліт, 900p…');
    await wait(warmup * 1000);
    results.push(await timedRow(game, ctx, span, { preset: 'medium', height: 900, view: 'orbit' }));
    cam.stop();
    forcer.stop();
    forcer = fallForcer(b, rec, mulberry32(seed + 2), 1, quick ? 3 : 10);
    const unfollow = follow(b);
    show('Падіння з коней: ближній вид, 900p…');
    await wait(warmup * 1000);
    results.push(await timedRow(game, ctx, span, { preset: 'medium', height: 900, view: 'close' }));
    unfollow();
    forcer.stop();
    Object.assign(timed, fallSummary(rec, b.time));
    delete timed.each;
    delete timed.falls;
    delete timed.thrown;
  } finally {
    rec.restore();
  }
  // 2. the falls followed frame by frame, simulated (not drawn), in the
  // same battle anew
  show('Падіння з коней: те саме військо знову…');
  b = await openBattle(game, ctx, { army: ARMY, armySeed: BATTLE_SEED, realHp: true, seed });
  inStream(b, () => b.debugSimulate(9));
  const max = quick ? 4 : 15;
  rec = fallWatch(b, true);
  let traced;
  let camera = null;
  try {
    const forcer = fallForcer(b, rec, mulberry32(seed + 3), 0.5, max, 6);
    const view = orbitView(b);
    // (until each kind is done, then DEATH_WATCH more; at most 40 s)
    let after = null;
    const back = simulateOnly(b);
    try {
      for (let i = 0; i < 1200 && !b.ended; i++) {
        if (!inStream(b, () => simFrame(b, view))) break;
        rec.frame();
        if (after == null && forcer.done.saddle >= max && forcer.done.horse >= max) after = b.time;
        if (after != null && b.time > after + DEATH_WATCH) break;
        if (i % 30 === 29) {
          show(`Падіння з коней: кожне падіння кадр за кадром (${forcer.done.saddle} з сідла, ${forcer.done.horse} коней з ${max})…`);
          await wait(0);
        }
      }
    } finally {
      back();
      forcer.stop();
    }
    traced = fallSummary(rec, b.time);
    // the player's camera when his horse dies under him (if he rides): the
    // point it follows, frame by frame at 60 Hz
    camera = inStream(b, () => playerHorseDeath(b));
  } finally {
    rec.restore();
  }
  const f = traced.falls;
  return {
    army: ARMY,
    seed,
    results,
    timed,
    traced,
    camera,
    summary: [
      `Під час замірів: ${timed.saddleDeaths} смертей у сідлі, ${timed.horseDeaths} коней під живими; помер за 3 с після втрати коня ${timed.diedWithin3s} з ${timed.judged}`,
      `Кадр за кадром: ${traced.saddleDeaths} падінь із сідла, ${traced.horseDeaths} коней; помер за 3 с ${traced.diedWithin3s} з ${traced.judged}`,
      `Стрибок кореня на початку падіння: p50 ${f.rootJumpCm.p50} см (униз ${f.rootJumpDownCm.p50}, убік ${f.rootJumpSideCm.p50}; у мить смерті проти сідла ${f.rootJumpAtDeathCm.p50}), поворот ${num(f.rootTurnDeg.p50)}°`,
      `Таз: швидкість у першому кадрі p50 ${num(f.pelvisV0.p50)} м/с, на землі через ${num(f.pelvisDownAt.p50, 2)} с; тіло торкається коня, що біжить, у ${f.horseTouched} з ${traced.saddleDeaths}`,
      `Скинутий: приземляється поперек коня p50 ${traced.thrown.acrossCm.p50} см, тіло від мертвого коня p50 ${cm(traced.thrown.landGap.p50)} см (щонайменше 30 см — ${traced.thrown.landedOver30cm} з ${traced.horseDeaths})`,
      `Скинутий (крок 5): безпорадний p50 ${traced.thrown.helpless.p50} с (рівно 1,3 — ${traced.thrown.helpless13}), ударів по ньому ${traced.thrown.blows}, обірвали ${traced.thrown.blowsEnded}; шлях макс ${traced.thrown.pathM.max} м, убік мін ${traced.thrown.asideLandMin} м; від мертвого коня мін ${traced.thrown.gapFromLandMin} м (ближче 0,3 — ${traced.thrown.gapFromLandUnder30cm}); розштовхування макс ${traced.thrown.sepMaxCm.max} см за крок`,
      camera ? `Камера гравця, коли гине кінь (60 Гц): точка, за якою вона йде, за кадр — висота до ${cm(camera.maxPivotStep)} см, швидкість до ${num(camera.maxSpeedStep)} м/с, зламів ${camera.kinks}; сама камера до ${num(camera.camSpeedStep)} м/с, зламів ${camera.camKinks}; відстань ${num(camera.distFrom)} → ${num(camera.distTo)} м: 10–90 % за ${num(camera.dist1090S, 2)} с (до 5 см за ${num(camera.distChangeS, 2)} с); тіло в кадрі ${Math.round(camera.inView * 100)} %; убитий пішим — камера на тілі ${num(camera.holdS, 2)} с, ${camera.holdEndsLying ? 'доки не ляже' : 'не дочекавшись'} (лягло за ${num(camera.lieS, 2)} с)` : 'Камера гравця: гравець не верхи',
    ],
  };
}

// The player's horse killed under him (if he rides; kept alive), his camera
// as he plays (not the benchmark's), simulated frames at 60 Hz from 0.2 s
// before, through his throw until he is on foot again and the camera is
// settled (3.5 s); then killed where he stands (on foot: he has no horse
// any more), until the camera leaves his body. Frame by frame: the point it
// follows (Battle.camProbe: as updateCamera puts it) over the ground under
// it and under him, its velocity's change in a frame (its acceleration
// between the frames' middles over 60) and the change of that over a frame
// (more than CAM_KINK m/s^2: a kink, a corner in its velocity; as
// tools/measure/camera.mjs and tests/camera.test.js count them), the
// camera's own, its distance from the point (camProbe's: the filtered
// distance the camera stands at, not the target it goes for), his pelvis on
// the screen; then how long from his death until the camera leaves his
// body, and how long until he lay (Agent.fallT, the simulation's): the same
// when it leaves him in the frame he comes to lie.
const CAM_KINK = 8;
function playerHorseDeath(b) {
  const p = b.player;
  if (!p || !p.alive || !p.horse) return null;
  p.hp = p.maxHp = 1e6;
  const keep = b.debugCam;
  b.debugCam = null;
  const back = simulateOnly(b);
  const dt = 1 / 60;
  let seen = null;
  b.camProbe = (pivot, dist) => (seen = { pivot: pivot.clone(), dist });
  const rows = [];
  const pel = new THREE.Vector3();
  const at = () => {
    const ground = b.terrain.heightAt(p.pos.x, p.pos.z);
    const gp = b.terrain.heightAt(seen.pivot.x, seen.pivot.z);
    b.camera.updateMatrixWorld();
    if (p.body) boneAt(p, 'pelvis', pel);
    else pel.setFromMatrixPosition(p.rig.hips.matrixWorld);
    const n = pel.project(b.camera);
    const on = b.camFocus === p;
    rows.push({ t: b.time, h: seen.pivot.y - gp, hb: seen.pivot.y - ground, pivot: seen.pivot, cam: b.camera.position.clone(), dist: seen.dist, camDist: b.camera.position.distanceTo(seen.pivot), on, alive: p.alive, thrown: p.action.s === 'thrown', fallT: p.fallT, inView: Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1 && n.z < 1, y: n.y });
  };
  let killedAt = 0;
  let diedAt = 0;
  try {
    for (let i = 0; i < 12 && !b.ended; i++) {
      simFrame(b, null, dt);
      at();
    }
    killedAt = rows.length;
    p.killHorse(null);
    for (let i = 0; i < 210 && !b.ended; i++) {
      simFrame(b, null, dt);
      at();
    }
    diedAt = rows.length;
    if (p.alive && !b.ended) {
      p.die(null, 'cut');
      for (let i = 0; i < 120 && !b.ended; i++) {
        simFrame(b, null, dt);
        at();
        if (!rows[rows.length - 1].on) break;
      }
    }
  } finally {
    b.camProbe = null;
    back();
    b.debugCam = keep;
  }
  // (velocities at the frames' middles, accelerations between: m/s a frame)
  const motion = (key, from, to) => {
    let most = 0;
    let kinks = 0;
    let kink = 0;
    let v0 = null;
    let a0 = null;
    for (let i = Math.max(1, from - 1); i < to; i++) {
      if (!rows[i].on || !rows[i - 1].on) {
        v0 = a0 = null;
        continue;
      }
      const v = rows[i][key].clone().sub(rows[i - 1][key]).divideScalar(dt);
      if (v0) {
        const a = v.clone().sub(v0).divideScalar(dt);
        if (i >= from) most = Math.max(most, a.length() / 60);
        if (a0 && i > from) {
          // (the acceleration's change over the frame, a 1/60 s's)
          const k = (a.distanceTo(a0) / dt) * (1 / 60);
          kink = Math.max(kink, k);
          if (k > CAM_KINK) kinks++;
        }
        a0 = a;
      }
      v0 = v;
    }
    return { most, kinks, kink };
  };
  let maxPivot = 0;
  let maxPivotBody = 0;
  for (let i = killedAt; i < rows.length; i++) {
    if (!rows[i].on || !rows[i - 1].on) continue;
    maxPivot = Math.max(maxPivot, Math.abs(rows[i].h - rows[i - 1].h));
    maxPivotBody = Math.max(maxPivotBody, Math.abs(rows[i].hb - rows[i - 1].hb));
  }
  const piv = motion('pivot', killedAt, rows.length);
  const cam = motion('cam', killedAt, rows.length);
  // the distance: from before to where it ends, from 10 to 90 % of the way,
  // and until within 5 cm of where it ends, from the horse's death
  const dists = rows.slice(0, diedAt).map((r) => r.camDist);
  const distFrom = dists[Math.max(0, killedAt - 1)];
  const distTo = dists[dists.length - 1];
  let settled = dists.length - 1;
  while (settled > killedAt && Math.abs(dists[settled - 1] - distTo) <= 0.05) settled--;
  const filt = rows.slice(killedAt - 1, diedAt).map((r) => r.dist);
  const cross = (f) => {
    const x = filt[0] + (filt[filt.length - 1] - filt[0]) * f;
    return filt.findIndex((d) => (filt[filt.length - 1] - filt[0]) * (d - x) >= 0);
  };
  const upAt = rows.findIndex((r, i) => i >= killedAt && !r.thrown && r.alive);
  const thrown = rows.slice(killedAt, diedAt);
  // the hold on his body once he is killed: until the camera follows
  // someone else, his fallT then (row r is (r - diedAt + 1) frames after
  // his death, as his fall's own clock counts: Agent.fallS)
  const off = rows.findIndex((r, i) => i >= diedAt && !r.on);
  const lie = rows.findIndex((r, i) => i >= diedAt && r.fallT >= 1);
  const held = rows.slice(diedAt, off < 0 ? rows.length : off);
  return {
    frames: rows.map((r) => [r3(r.t), r3(r.h), r3(r.hb), r3(r.dist), r3(r.camDist), r.on ? 1 : 0, r3(r.y)]),
    killedAtFrame: killedAt,
    diedAtFrame: diedAt,
    maxPivotStep: r3(maxPivot),
    maxPivotStepBody: r3(maxPivotBody),
    maxSpeedStep: r3(piv.most),
    maxKink: r3(piv.kink),
    kinks: piv.kinks,
    camSpeedStep: r3(cam.most),
    camKinks: cam.kinks,
    distFrom,
    distTo,
    distChangeS: r3((settled - killedAt + 1) * dt),
    dist1090S: r3((cross(0.9) - cross(0.1)) * dt),
    onFootAfterS: upAt < 0 ? null : r3((upAt - killedAt + 1) * dt),
    inView: r3(thrown.filter((r) => r.inView).length / Math.max(1, thrown.length)),
    lowestOnScreen: r3(Math.min(...thrown.map((r) => r.y))),
    holdS: off < 0 ? null : r3((off - diedAt + 1) * dt),
    lieS: lie < 0 ? null : r3((lie - diedAt + 1) * dt),
    holdEndsLying: off < 0 ? null : rows[off].fallT >= 1,
    holdInView: r3(held.filter((r) => r.inView).length / Math.max(1, held.length)),
    note: '[time, the followed point over the ground under it, over the ground under him, the distance updateCamera stands the camera at behind it (filtered), the camera from the point (m), the camera on him (1), his pelvis on the screen (-1 its bottom)], 60 Hz; his horse killed after killedAtFrame frames, he killed on foot after diedAtFrame; holdS from his death to the frame the camera leaves him, lieS to the frame he lies',
  };
}

// ---- ?duel -------------------------------------------------------------------------------

// The AI's distance to his foe on foot (ai.js meleeFoot: 0.7 against a rider)
const wantOf = (a, t) => meleeWant(a.weapon, t.radius, !!t.horse);
// the fractions of it fought at (p10, median, p90 in a battle, and itself)
const DUEL_DIST = [0.57, 0.91, 1, 1.24];
const DUEL_FOOT = [
  ['sword_arming', 'shield_heater'],
  ['spear', null],
  ['greatsword', null],
  ['greataxe', null],
  ['axe_war', 'shield_round'],
  ['mace_iron', 'shield_heater'],
];
const DUEL_HORSE = [['sabre', 'shield_steppe'], ['sword_fine', 'shield_heater'], ['lance', 'shield_heater']];
// samples over the swing (T.hitAt one of them)
const SWING_STEPS = 40;
// the second hand counts as on the handle within this of its axis (m), in
// the frames its pose means it there (not `free`) for SECOND_SETTLE s at
// least (character.js SECOND_EASE: it takes the handle from rest)
const SECOND_ON = 0.03;
const SECOND_SETTLE = 0.25;
// a cut across the line to him (duelSummary, crossGauge): its blade at
// least this far off the level line from his shoulder to where it lands
// (rad: the plan's 45°); and, said apart, its striking part moving at least
// SWEEP_LEAST off it
const CROSS_LEAST = Math.PI / 4;
// a rider's head and helmet at least this far from his horse's neck (m)
const RIDER_NECK = 0.1;
const SWEEP_LEAST = Math.PI / 4;
// the duels' attacks are numbered from here (Agent.action.id)
let duelSeq = 1e6;

function equip(a, weapon, shield) {
  a.weapons = [weapon];
  a.wi = 0;
  a.shield = shield;
  a.setupMeshes();
  if (!shield) a.shieldMesh = null;
}
function place(b, a, x, z, yaw) {
  a.pos.set(x, b.terrain.heightAt(x, z), z);
  a.vel.set(0, 0, 0);
  a.yaw = a.faceYaw = a.aimYaw = a.bodyYaw = yaw;
  a.aimPitch = 0;
  if (a.horse) {
    a.horse.yaw = yaw;
    a.horse.speed = 0;
  }
  a.setAction('idle');
}
// pose as the game does (every frame, whatever the distance) `dt` on
function poseOn(a, dt) {
  if (a.body) a.body.frameNo = 0;
  a.animate(dt);
}

// One blow of `A` at `B` (who stands), A's swing sampled SWING_STEPS + 1
// times (after a windup as the game's), his blade against B's body
// (blowGauge), and the wrist of his weapon hand (handOf) against it: its gap
// to B's body (on a horse his trunk and legs; his horse apart).
// `move(t)`: where A is at the time t of the swing (a rider at a gallop),
// else he stands. As the game's steps would (Battle.step, resolveMelee),
// whom the blow will hit is followed (strike.js trackStrike) and at T.hitAt
// the rule's outcome is given to the pose (strikeHit: whom the blow meets,
// pickMeleeTarget, the rider rather than his horse, no block).
function duelBlow(b, A, B, dir, move = null) {
  const w = A.weapon;
  const speed = w.speed * A.atkSpeed;
  const dur = T.swing / speed;
  const aim = () => {
    if (A.horse) A.aimYaw = Math.atan2(B.pos.x - A.pos.x, B.pos.z - A.pos.z);
  };
  if (b.rebuildGrid) b.rebuildGrid();
  // standing a moment (the horse into its gait)
  if (move) move(-T.windup / speed);
  // (the battle's time goes on with the frames: the stance and the body in
  // a blow follow it, as Agent.footBack does)
  for (let i = 0; i < 30; i++) {
    b.time += 1 / 30;
    aim();
    poseOn(A, 1 / 30);
    poseOn(B, 1 / 30);
  }
  updateWorld(B);
  const windup = T.windup / speed;
  // (each blow an attack of its own, as Agent.beginAttack numbers them)
  const id = ++duelSeq;
  // the second hand on the handle, frame by frame (armsGauge, SECOND_ON),
  // from the windup to the end of the recovery
  const second = { frames: 0, off: 0, worst: 0, settled: 0 };
  // (a rider: his lean, his head off his horse's neck, his feet in the
  // stirrups, frame by frame: riderGauge)
  const ride = { neck: Infinity, stirrup: 0, lean: 0, atHit: null };
  const hold = (dt) => {
    if (A.horse) {
      const rg = riderGauge(A, B);
      ride.neck = Math.min(ride.neck, rg.neck);
      if (rg.stirrups) ride.stirrup = Math.max(ride.stirrup, ...rg.stirrups);
      ride.lean = Math.max(ride.lean, rg.lean);
      ride.last = rg;
    }
    const g = armsGauge(A);
    if (g.second === null) {
      second.settled = 0;
      return g;
    }
    second.settled += dt;
    if (second.settled < SECOND_SETTLE) return g;
    second.frames++;
    if (g.second > SECOND_ON) second.off++;
    second.worst = Math.max(second.worst, g.second);
    return g;
  };
  A.setAction('windup', windup, { dir, release: true, id, holdFor: 0 });
  for (let t = 0; t < windup; t += 1 / 60) {
    if (t > 0) b.time += 1 / 60;
    A.action.t = t;
    if (move) move(t - windup);
    aim();
    trackStrike(b, A, 1 / 60);
    poseOn(A, 1 / 60);
    updateWorld(A);
    hold(1 / 60);
  }
  A.setAction('swing', dur, { dir, id, hitDone: false, holdT: 0 });
  const samples = [];
  let prevBlade = null;
  let hitCross = null;
  for (let k = 0; k <= SWING_STEPS; k++) {
    const p = k / SWING_STEPS;
    if (k > 0) b.time += dur / SWING_STEPS;
    A.action.t = p * dur;
    if (move) move(p * dur);
    aim();
    if (!A.action.hitDone) trackStrike(b, A, dur / SWING_STEPS);
    if (!A.action.hitDone && p >= T.hitAt - 1e-9) {
      A.action.hitDone = true;
      const t = pickMeleeTarget(b, A, w, dir);
      strikeHit(b, A, t ? { target: t, horse: false } : null, false);
    }
    if (k === 0) {
      // (the swing's step, planned as its first pose in a battle plans it:
      // strike.js blowStep, Agent.animate)
      blowStep(b, A);
      poseExact(A);
    } else {
      poseOn(A, dur / SWING_STEPS);
      updateWorld(A);
    }
    const blade = bladeOf(A);
    const g = blowGauge(blade, B, b.terrain);
    // (the blade and its striking part's way as it lands: across the line
    // to him, coming down onto his head; the sample before it kept)
    if (k === Math.round(T.hitAt * SWING_STEPS)) {
      const c = crossGauge(A, blade, B);
      const p0 = prevBlade ? new THREE.Vector3().lerpVectors(prevBlade.grip, prevBlade.tip, c.s) : c.point;
      const vx = c.point.x - p0.x;
      const vz = c.point.z - p0.z;
      const vl = Math.hypot(vx, vz);
      // (how far off the line its striking part moves, seen from above;
      // and down, m/s)
      c.sweep = vl > 1e-4 ? Math.acos(Math.min(1, Math.abs(vx * c.line[0] + vz * c.line[1]) / vl)) : 0;
      c.vy = (c.point.y - p0.y) / (dur / SWING_STEPS);
      hitCross = c;
    }
    prevBlade = { grip: blade.grip.clone(), tip: blade.tip.clone() };
    const hand = handOf(A, new THREE.Vector3());
    const hg = gaps(hand, hand, bodyOf(B));
    const arms = hold(k ? dur / SWING_STEPS : 0);
    if (A.horse && k === Math.round(T.hitAt * SWING_STEPS)) ride.atHit = ride.last;
    // the tip's bearing from A against B's (across the target's line: 0)
    const rel = wrapAngle(Math.atan2(blade.tip.x - A.pos.x, blade.tip.z - A.pos.z) - Math.atan2(B.pos.x - A.pos.x, B.pos.z - A.pos.z));
    samples.push({ p, ...g, rel, len: blade.len, hand: B.horse ? Math.min(hg.trunk, hg.thigh, hg.shin) : hg.body, handHorse: B.horse ? hg.horse : null, ahead: arms.ahead, self: arms.self, descent: arms.descent, second: arms.second });
  }
  // (and the recovery, for the second hand)
  const recover = T.recover / speed;
  A.setAction('recover', recover, { dir });
  for (let t = 1 / 60; t < recover; t += 1 / 60) {
    b.time += 1 / 60;
    A.action.t = t;
    if (move) move(dur + t);
    aim();
    poseOn(A, 1 / 60);
    updateWorld(A);
    hold(1 / 60);
  }
  A.setAction('idle');
  const at = samples[Math.round(T.hitAt * SWING_STEPS)];
  const nearest = samples.reduce((x, s) => (s.gap < x.gap ? s : x));
  let cross = null;
  if (dir === 'left' || dir === 'right') {
    for (let i = 1; i < samples.length; i++) {
      if (Math.sign(samples[i].rel) !== Math.sign(samples[i - 1].rel) && Math.abs(samples[i].rel) < 1.5) {
        cross = samples[i].p;
        break;
      }
    }
  }
  const after = samples.filter((s) => s.p > T.hitAt);
  const out = {
    gapAtHit: r3(at.gap),
    depthAtHit: r3(at.depth),
    nearestGap: r3(nearest.gap),
    nearestP: r3(nearest.p),
    depthAfterMax: r3(Math.max(0, ...after.map((s) => s.depth))),
    tipHAtHit: r3(at.tipH),
    crossP: cross,
    len: r3(at.len),
    handGapAtHit: r3(at.hand),
    handGapMin: r3(Math.min(...samples.map((s) => s.hand))),
    // (armsGauge: the hand ahead of the shoulder, the weapon in his own
    // body, the blade's descent, as it lands; the second hand on the handle,
    // and its gap to the axis as it lands)
    aheadAtHit: r3(at.ahead),
    selfMax: r3(Math.max(...samples.map((s) => s.self))),
    descentAtHit: r3(at.descent),
    second: second.frames ? { frames: second.frames, off: second.off, worst: r3(second.worst), atHit: r3(at.second) } : null,
    // (crossGauge as it lands: the blade off the line from the shoulder to
    // the hit point, in its own way and seen from above, the most it can
    // be, how far off the line and how fast down its striking part moves)
    cross: hitCross ? { psi: r3(hitCross.psi), psiH: r3(hitCross.psiH), cap: r3(hitCross.cap), L: r3(hitCross.L), sweep: r3(hitCross.sweep), vy: r3(hitCross.vy) } : null,
  };
  if (A.horse) out.ride = { leanAtHit: r3(ride.atHit.lean), toward: r3(ride.atHit.toward), leanMax: r3(ride.lean), neckMin: r3(ride.neck), stirrupMax: ride.stirrup ? r3(ride.stirrup) : null };
  if (B.horse) {
    out.legsAtHit = r3(at.legs);
    out.horseAtHit = r3(at.horse);
    out.horseDepthMax = r3(Math.max(...samples.map((s) => s.horseDepth)));
    out.handHorseGapMin = r3(Math.min(...samples.map((s) => s.handHorse)));
  }
  return out;
}

async function duelMode(game, show, ctx) {
  show('Поєдинки: ставимо бійців…');
  const b = await openBattle(game, ctx, { army: { allies: [['velmar_sergeant', 1], ['velmar_knight', 1]], enemies: [['nord_veteran', 1], ['kag_horse_archer', 1]] }, armySeed: BATTLE_SEED });
  b.paused = true;
  const back = simulateOnly(b);
  let cases;
  let stances = [];
  try {
    const cast = {
      foot: b.agents.find((a) => a.team === 0 && !a.isPlayer && !a.horse),
      rider: b.agents.find((a) => a.team === 0 && !a.isPlayer && a.horse),
      foe: b.agents.find((a) => a.team === 1 && !a.horse),
      foeRider: b.agents.find((a) => a.team === 1 && a.horse),
    };
    // the others far away; the camera near (the poses at their full level
    // of detail, though each is posed whatever it is: poseOn)
    for (const a of b.agents) if (!Object.values(cast).includes(a)) place(b, a, 60, 60, 0);
    b.debugCam = { x: 4, y: b.terrain.heightAt(0, 0) + 2, z: 1, tx: 0, ty: b.terrain.heightAt(0, 0) + 1, tz: 1 };
    b.updateCamera(0);
    b.camera.updateMatrixWorld();
    cases = await runDuels(b, cast, async (text) => {
      show(`Поєдинки: ${text}…`);
      await wait(0);
    });
    stances = await runStances(b, cast, async (text) => {
      show(`Поєдинки: ${text}…`);
      await wait(0);
    });
  } finally {
    back();
  }
  const out = duelSummary(cases);
  const body = stanceSummary(stances);
  out.stances = stances;
  out.body = body.sum || null;
  out.summary.push(...body.lines);
  return out;
}

// who strikes whom in a duel (runDuels' `who`), as the page writes it
const DUEL_WHO = { foot: 'піший проти пішого', 'foot>rider': 'піший проти вершника', horse: 'вершник стоїть', 'horse@10': 'вершник на 10 м/с' };

// What the duels came to: the gaps at T.hitAt by who strikes and the
// distance (and of the wrist: the least over the swing), and each case
export function duelSummary(all) {
  const turns = all.filter((c) => c.who === 'turn');
  const cases = all.filter((c) => c.who !== 'turn' && c.who !== 'couch');
  const by = {};
  for (const c of cases) (by[`${c.who} ×${c.f}`] ||= []).push(c);
  const line = (list) => {
    const g = list.map((c) => c.gapAtHit);
    const c0 = list[0];
    const hand = list.map((c) => c.handGapMin);
    return `${DUEL_WHO[c0.who] || c0.who} ×${num(c0.f, 2)}: клинок від тіла в мить перевірки ${cm(Math.min(...g))}…${cm(Math.max(...g))} см; кисть щонайближче ${cm(Math.min(...hand))} см (${list.length})`;
  };
  // (the arms: armsGauge; the cuts from the side on the target's line,
  // crossP: the plan's 0.45 +- 0.03 of the swing)
  const held = cases.filter((c) => c.second);
  const frames = held.reduce((n, c) => n + c.second.frames, 0);
  const off = held.reduce((n, c) => n + c.second.off, 0);
  const tops = cases.filter((c) => c.dir === 'overhead' && c.who !== 'horse' && c.who !== 'horse@10');
  const sides = cases.filter((c) => c.dir === 'left' || c.dir === 'right');
  const arms = {
    secondOnShare: frames ? r3(1 - off / frames) : null,
    secondFrames: frames,
    secondWorst: r3(Math.max(0, ...held.map((c) => c.second.worst))),
    aheadAtHitMin: r3(Math.min(...cases.map((c) => c.aheadAtHit))),
    behindAtHit: cases.filter((c) => c.aheadAtHit < 0).length,
    selfMax: r3(Math.max(...cases.map((c) => c.selfMax))),
    overheadDescent: { ...stats(tops.map((c) => c.descentAtHit)), min: r3(Math.min(...tops.map((c) => c.descentAtHit))) },
    overheadRising: tops.filter((c) => c.descentAtHit < 0).length,
    crossWithin: sides.filter((c) => c.crossP != null && Math.abs(c.crossP - 0.45) <= 0.03).length,
    crossNever: sides.filter((c) => c.crossP == null).length,
    sides: sides.length,
  };
  // (stage 4.6 step 3: the plan's "клинок на лінії цілі" redefined, a cut
  // across the line to him as it lands, crossGauge: its blade at least
  // CROSS_LEAST off the level line from the striking shoulder to where it
  // lands (psi; the plan's 45°: a cut lying along that line looks like a
  // thrust); how far off by distance, in its own way and seen from above
  // (psiH); how many could be so far off with the wrist bent no more than
  // 70° (cap), and whose striking part moves across the line (SWEEP_LEAST))
  const crossed = sides.filter((c) => c.cross);
  const deg = (x) => (x == null ? '–' : Math.round((x * 180) / Math.PI));
  const spread = (l, k) => {
    const v = l.map((c) => deg(c.cross[k])).sort((x, y) => x - y);
    return v.length ? [v[0], v[v.length >> 1], v[v.length - 1]] : null;
  };
  arms.cross = {
    n: crossed.length,
    pass: crossed.filter((c) => c.cross.psi >= CROSS_LEAST).length,
    capAllows: crossed.filter((c) => c.cross.cap >= CROSS_LEAST).length,
    sweep: crossed.filter((c) => c.cross.sweep >= SWEEP_LEAST).length,
    byDistance: Object.fromEntries(DUEL_DIST.map((f) => {
      const l = crossed.filter((c) => c.f === f);
      return [f, { n: l.length, psi: spread(l, 'psi'), psiH: spread(l, 'psiH'), pass: l.filter((c) => c.cross.psi >= CROSS_LEAST).length, capAllows: l.filter((c) => c.cross.cap >= CROSS_LEAST).length }];
    })),
  };
  const turned = turns.filter((c) => c.turnMax != null);
  const starts = turned.filter((c) => c.swingStart);
  arms.transitions = { n: turned.length, over: turned.filter((c) => c.turnMax > TURN_MOST).length, max: r3(Math.max(0, ...turned.map((c) => c.turnMax))), swingStarts: starts.length, swingKinks: starts.filter((c) => c.swingStart.kink).length, swingFirstMax: r3(Math.max(0, ...starts.map((c) => c.swingStart.first))) };
  // (the second hand by who strikes; a rider's lean, head and feet,
  // riderGauge; a couched lance, couchLean)
  const secondOf = (who) => {
    const l = held.filter((c) => c.who === who);
    const n = l.reduce((x, c) => x + c.second.frames, 0);
    return n ? r3(1 - l.reduce((x, c) => x + c.second.off, 0) / n) : null;
  };
  arms.secondByWho = { foot: secondOf('foot'), 'foot>rider': secondOf('foot>rider') };
  const rides = cases.filter((c) => c.ride);
  const rv = (k) => rides.map((c) => c.ride[k]).filter((x) => x != null);
  arms.ride = rides.length ? {
    n: rides.length,
    leanAtHit: [r3(Math.min(...rv('leanAtHit'))), r3(Math.max(...rv('leanAtHit')))],
    leanMax: r3(Math.max(...rv('leanMax'))),
    toward: rides.filter((c) => c.ride.toward != null && c.ride.toward >= 0.5).length,
    neckMin: r3(Math.min(...rv('neckMin'))),
    neckOk: rides.filter((c) => c.ride.neckMin >= RIDER_NECK).length,
    stirrupMax: rv('stirrupMax').length ? r3(Math.max(...rv('stirrupMax'))) : null,
  } : null;
  const couch = all.find((c) => c.who === 'couch');
  arms.couch = couch ? couch.couch : null;
  return {
    cases: all,
    byWhoAndDistance: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { ...stats(v.map((c) => c.gapAtHit)), handGapMin: r3(Math.min(...v.map((c) => c.handGapMin))) }])),
    arms,
    summary: [
      ...Object.values(by).map(line),
      `Друга рука на руків'ї (дворучна зброя й спис, від замаху до кінця відновлення): ${pc(arms.secondOnShare)} кадрів (${frames}), найдалі ${cm(arms.secondWorst)} см від осі`,
      `Кисть перед плечем у мить перевірки: щонайменше ${cm(arms.aheadAtHitMin)} см (позаду плеча — ${arms.behindAtHit} з ${cases.length}); зброя у власному тілі щонайбільше ${cm(arms.selfMax)} см`,
      `Удари зверху (${tops.length}): клинок униз у мить перевірки ${deg(arms.overheadDescent.min)}…${deg(arms.overheadDescent.max)}°, p50 ${deg(arms.overheadDescent.p50)}°; догори — ${arms.overheadRising}`,
      `Удари збоку (${arms.cross.n}): клинок упоперек лінії від плеча до цілі в мить влучання (≥ ${deg(CROSS_LEAST)}°) — ${arms.cross.pass} (×0,57/×0,91/×1/×1,24: ${DUEL_DIST.map((f) => arms.cross.byDistance[f].pass).join('/')}); кут ×0,57/×0,91/×1/×1,24 (мін/мед/макс°) ${DUEL_DIST.map((f) => (arms.cross.byDistance[f].psi || []).join('/')).join('; ')}, згори ${DUEL_DIST.map((f) => (arms.cross.byDistance[f].psiH || []).join('/')).join('; ')}; рука з кистю дозволяє ≥ ${deg(CROSS_LEAST)}° — ${arms.cross.capAllows}; вістря рухається впоперек ≥ ${deg(SWEEP_LEAST)}° — ${arms.cross.sweep}`,
      `Переходи (відскок, оглушення, удар за ударом; ${turned.length}): кістка за кадр 60 Гц щонайбільше ${num(arms.transitions.max, 2)} рад; понад ${num(TURN_MOST, 2)} — ${arms.transitions.over}; удар за ударом, перший кадр удару (${arms.transitions.swingStarts}): до ${num(arms.transitions.swingFirstMax, 2)} рад, зламів — ${arms.transitions.swingKinks}`,
      `Друга рука за тим, хто б'є: піший проти пішого ${pc(arms.secondByWho.foot)}, проти вершника ${pc(arms.secondByWho['foot>rider'])}`,
      ...(arms.ride ? [`Верхи (${arms.ride.n}): нахил у мить влучання ${num(arms.ride.leanAtHit[0], 2)}…${num(arms.ride.leanAtHit[1], 2)} рад, найбільше ${num(arms.ride.leanMax, 2)} (до цілі — ${arms.ride.toward}); голова й шолом від шиї коня ≥ ${cm(RIDER_NECK)} см ${arms.ride.neckOk} (щонайменше ${cm(arms.ride.neckMin)} см); стопи від стремен щонайбільше ${arms.ride.stirrupMax == null ? '– (лише реалістичне тіло на реалістичному коні)' : `${cm(arms.ride.stirrupMax)} см`}`] : []),
      ...(arms.couch ? [`Спис в упорі: груди нахилені вперед на ${num(arms.couch.pitch, 2)} рад, за ${num(arms.couch.rampS, 2)} с; спис ${num(arms.couch.lanceTurn, 3)} рад від того, як без нахилу`] : []),
    ],
  };
}

// The bones a transition turns (the realistic body's arms, spine and head;
// the procedural one's parts), their world turns
const TURN_BONES = ['clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  // (and the body in the blow, stage 4.6 step 3: the pelvis and the legs)
  'pelvis', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
function boneTurns(a) {
  if (!a.body) return [a.rig.armR, a.rig.wristR, a.rig.armL, a.rig.torso, a.rig.neck, a.rig.hips, a.rig.legL, a.rig.legR].map((o) => o.getWorldQuaternion(new THREE.Quaternion()));
  return TURN_BONES.map((n) => a.body.bones[n].getWorldQuaternion(new THREE.Quaternion()));
}
// frames of a transition watched (from the frame after it begins), and the
// most a bone may turn in one of them (rad, 60 Hz: docs/soldiers-plan.md)
const TURN_FRAMES = 25;
const TURN_MOST = 0.25;

// A transition of `A` on foot (the plan's "плавність"), 60 Hz, at `B` who
// stands at the AI's distance: 'bounce' (B holds the block the blow meets:
// the bounce off it), 'stun' (stunned 0.06 s into his swing), 'again' (a
// blow begun in the recovery of one, Agent.beginAttack): the most any bone
// turns in a frame of TURN_FRAMES from the one after it begins (the frame
// of a hit apart).
function duelTransition(b, A, B, dir, kind) {
  const w = A.weapon;
  const speed = w.speed * A.atkSpeed;
  if (b.rebuildGrid) b.rebuildGrid();
  if (kind === 'bounce') {
    B.setAction('block', 0, { blockDir: requiredBlock(dir) });
    B.action.t = 1;
  }
  for (let i = 0; i < 30; i++) {
    b.time += 1 / 30;
    poseOn(A, 1 / 30);
    poseOn(B, 1 / 30);
  }
  updateWorld(A);
  updateWorld(B);
  const id = ++duelSeq;
  A.setAction('windup', T.windup / speed, { dir, release: true, id, holdFor: 0 });
  let prev = boneTurns(A);
  let from = -1;
  let worst = 0;
  let again = false;
  const swingTurns = [];
  let lastWindup = 0;
  // (and a blow after a blow on until its swing's second frame, for the
  // kink at its first)
  for (let k = 0; k < 90 && (from < 0 || k <= from + TURN_FRAMES || (kind === 'again' && swingTurns.length === 1)); k++) {
    const a = A.action;
    b.time += 1 / 60;
    a.t += 1 / 60;
    // (the swing of the blow its windup began: a blow after a blow has its
    // own, Agent.beginAttack, as Agent.toSwing keeps it)
    if (a.s === 'windup' && a.t >= a.dur) A.setAction('swing', T.swing / speed, { dir, id: a.id, hitDone: false, holdT: 0 });
    else if (a.s === 'swing' && a.t >= a.dur) A.setAction('recover', T.recover / speed, { dir });
    else if (a.s !== 'swing' && a.s !== 'windup' && a.t >= a.dur) A.setAction('idle');
    const c = A.action;
    if ((c.s === 'windup' || c.s === 'swing') && !c.hitDone) trackStrike(b, A, 1 / 60);
    if (c.s === 'swing' && !c.hitDone && c.t >= T.hitAt * c.dur) {
      c.hitDone = true;
      const blocked = kind === 'bounce' && isBlocked(A, B, dir);
      strikeHit(b, A, { target: B, horse: false }, blocked);
      if (blocked) A.setAction('bounce', T.bounce);
    }
    if (kind === 'stun' && from < 0 && A.action.s === 'swing' && A.action.t >= 0.06) A.stun(T.stun);
    if (kind === 'again' && !again && A.action.s === 'recover' && A.action.t > A.action.dur * 0.55) {
      again = true;
      A.beginAttack(dir);
    }
    if (from < 0 && (A.action.s === 'bounce' || A.action.s === 'stun' || (again && A.action.s === 'windup'))) from = k;
    const hit = A.hitFrame;
    poseOn(A, 1 / 60);
    updateWorld(A);
    const now = boneTurns(A);
    // (a blow after a blow: its windup is the transition; its swing a blow,
    // under no such limit (the plan's 1000-2000°/s), but with no kink as it
    // begins: its frames apart, swingTurns)
    let most = 0;
    for (let i = 0; i < now.length; i++) most = Math.max(most, prev[i].angleTo(now[i]));
    if (from >= 0 && k > from && !hit) {
      if (kind === 'again' && A.action.s === 'swing') swingTurns.push(most);
      else worst = Math.max(worst, most);
    }
    if (from >= 0 && k > from && kind === 'again' && A.action.s === 'windup') lastWindup = most;
    prev = now;
  }
  A.setAction('idle');
  B.setAction('idle');
  if (kind === 'again' && swingTurns.length > 1) {
    // (its first frame no more than twice (+0.05 rad) the frames on either
    // side of it: the windup's last, the swing's second)
    const kink = swingTurns[0] > 2 * Math.max(lastWindup, swingTurns[1]) + 0.05;
    duelTransition.swingStart = { first: r3(swingTurns[0]), windupLast: r3(lastWindup), next: r3(swingTurns[1]), kink };
  } else duelTransition.swingStart = null;
  return from >= 0 ? r3(worst) : null;
}

// Every duel (who: 'foot' a man on foot at a man on foot, 'foot>rider' at a
// rider, the rider's horse across the line between them, A by its shoulder;
// 'horse' a rider standing at a man 1.4 m to his right and 0.8 m ahead, as
// ai.js cavalryCharge passes him; 'horse@10' the same at 10 m/s, there at
// T.hitAt of the swing), of `cast` ({ foot, rider, foe, foeRider }: the one
// on foot and the rider strike, the foe and the foe's rider are struck at)
// at (0, 0) of the battle `b`, the others out of the way; `progress(text)`
// between weapons
export async function runDuels(b, { foot, rider, foe, foeRider }, progress = async () => {}) {
  const cases = [];
  const away = (a) => place(b, a, -40, -40 - (a.horse ? 6 : 0), 0);
  const run = (who, A, B, weapon, shield, dir, f, setup, move) => {
    equip(A, weapon, shield);
    const d = setup();
    const r = duelBlow(b, A, B, dir, move);
    cases.push({ who, w: weapon, shield: !!shield, dir, f, dist: r3(d), ...r });
  };
  // on foot, at DUEL_DIST of the AI's distance
  for (const vsRider of [false, true]) {
    const B = vsRider ? foeRider : foe;
    away(rider);
    away(vsRider ? foe : foeRider);
    for (const [weapon, shield] of DUEL_FOOT) {
      await progress(`${vsRider ? 'піший проти вершника' : 'піший проти пішого'}, ${weapon}`);
      for (const dir of ITEM_DIRS(foot, weapon)) {
        for (const f of DUEL_DIST) {
          run(vsRider ? 'foot>rider' : 'foot', foot, B, weapon, shield, dir, f, () => {
            place(b, foot, 0, 0, 0);
            const d = f * wantOf(foot, B);
            place(b, B, 0, d, vsRider ? -Math.PI / 2 : Math.PI);
            return d;
          });
        }
      }
    }
  }
  // the transitions on foot (duelTransition: kind 'bounce', 'stun' or
  // 'again', its worst turn of a bone in a frame as `turnMax`)
  away(foeRider);
  for (const [weapon, shield] of DUEL_FOOT) {
    await progress(`переходи, ${weapon}`);
    for (const dir of ITEM_DIRS(foot, weapon)) {
      for (const kind of ['bounce', 'stun', 'again']) {
        equip(foot, weapon, shield);
        place(b, foot, 0, 0, 0);
        const d = wantOf(foot, foe);
        place(b, foe, 0, d, Math.PI);
        cases.push({ who: 'turn', w: weapon, shield: !!shield, dir, f: 1, kind, dist: r3(d), turnMax: duelTransition(b, foot, foe, dir, kind), swingStart: duelTransition.swingStart });
      }
    }
  }
  // a rider, standing and at 10 m/s
  away(foot);
  away(foeRider);
  for (const gallop of [false, true]) {
    for (const [weapon, shield] of DUEL_HORSE) {
      await progress(`вершник ${gallop ? 'на 10 м/с' : 'стоїть'}, ${weapon}`);
      for (const dir of ITEM_DIRS(rider, weapon)) {
        let hitAt = 0;
        run(gallop ? 'horse@10' : 'horse', rider, foe, weapon, shield, dir, 1, () => {
          place(b, rider, 0, 0, 0);
          place(b, foe, -1.4, 0.8, Math.atan2(1.4, -0.8));
          hitAt = (T.hitAt * T.swing) / (rider.weapon.speed * rider.atkSpeed);
          if (gallop) rider.horse.speed = 10;
          return Math.hypot(1.4, 0.8);
        }, gallop ? (t) => {
          rider.pos.z = -10 * (hitAt - t);
          rider.pos.y = b.terrain.heightAt(rider.pos.x, rider.pos.z);
        } : null);
      }
    }
  }
  // a couched lance at 10 m/s (couchLean)
  if (rider) {
    equip(rider, 'lance', 'shield_heater');
    cases.push({ who: 'couch', w: 'lance', dir: 'couch', f: 1, couch: couchLean(b, rider) });
  }
  return cases;
}

// A rider (with a lance) at 10 m/s, his lance couched after 0.2 s and for
// 0.8 s, 60 Hz: how far his chest bends forward against his pose without
// the lean (pitch, rad), over how long it bends from the 0.2 s before
// (rampS: 1 to 99 %, the couched pose's own bend in it too), how far his
// lance turns from where it is without the lean (lanceTurn, rad: the arm
// holds it as it was).
function couchLean(b, A) {
  place(b, A, 0, 0, 0);
  A.horse.speed = 10;
  const dt = 1 / 60;
  // (his torso's bend in his own frame, the horse's back's pitch apart)
  const pitchOf = () => {
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(A.rig.torso.quaternion);
    return -Math.asin(Math.max(-1, Math.min(1, f.y)));
  };
  const lanceOf = () => new THREE.Vector3(0, 0, 1).applyQuaternion(A.weaponMesh.getWorldQuaternion(new THREE.Quaternion()));
  const rows = [];
  for (let i = 0; i < 60; i++) {
    b.time += dt;
    A.pos.z += 10 * dt;
    A.couched = i >= 12;
    poseOn(A, dt);
    updateWorld(A);
    rows.push({ t: i * dt, pitch: pitchOf(), lance: lanceOf() });
  }
  // (the lance without the lean: the same frame posed with it at none)
  const keep = A._couch;
  A._couch = 0;
  poseExact(A);
  const bare = lanceOf();
  const barePitch = pitchOf();
  A._couch = keep;
  poseExact(A);
  A.couched = false;
  A.horse.speed = 0;
  const p0 = rows[11].pitch;
  const p1 = rows[rows.length - 1].pitch;
  const d = p1 - p0;
  const at = (x) => rows.findIndex((r, i) => i > 11 && r.pitch - p0 >= x * d);
  // (the lean alone: against the same pose without it; the bend of the
  // couched lance's pose and the lean together, over how long)
  return { pitch: r3(p1 - barePitch), rampS: r3((at(0.99) - at(0.01) + 1) * dt), lanceTurn: r3(bare.angleTo(rows[rows.length - 1].lance)) };
}
// ---- the body in a blow (stage 4.6, "Тіло в ударі"; the realistic body) ------------------

// A foot planted (bodyWatch, stanceBlow): its sole lower than PLANTED_H
// and moving slower than PLANTED_V the frame before; its slide in the
// frame. A foot after the blow's step: within STEP_MARK of where the stance
// put it.
// One blow of `A` (a realistic body) at `B`, 60 Hz from his rest through
// its windup (a hold of `opts.hold` s), swing and recovery and STANCE_AFTER
// s after it, the battle's time going on, his realistic body posed every
// frame (its world matrices, bodyGauge, each frame). `opts`:
// - f: B at f of the AI's distance (want), straight ahead;
// - circle: B going round him at this speed (m/s), A turning to him as the
//   AI does (7 rad/s);
// - aim: his aim turned this far (rad) over 0.1 s in the middle of the hold
//   (the player's mouse), his body after it as the player's turns (16 rad/s);
// - setOff: at this share of the whole blow (windup to the end of the
//   recovery) he walks off ahead (Agent.integrate's speed and its
//   easing), and on for STANCE_AFTER s;
// - camera: how far the camera is (m; the legs' IK only nearer than
//   stance.js IK_DIST; the low graphics' IK_DIST_LOW).
// Returns the gauges of the plan's "Тіло в ударі" (null where not seen).
const STANCE_AFTER = 0.5;
function stanceBlow(b, A, B, dir, opts = {}) {
  const dt = 1 / 60;
  const w = A.weapon;
  const sp = w.speed * A.atkSpeed;
  const want = wantOf(A, B);
  const f = opts.f || 1;
  place(b, A, 0, 0, 0);
  place(b, B, 0, f * want, Math.PI);
  // (the clips' feet read every frame below: worked out every stance's pose)
  if (A.body) A.body.clipEager = true;
  const cam = b.camera.position.clone();
  if (opts.camera) {
    b.camera.position.set(opts.camera, b.terrain.heightAt(opts.camera, 0) + 2, 0);
    b.camera.updateMatrixWorld();
  }
  if (b.rebuildGrid) b.rebuildGrid();
  // (standing a moment, out of the stance of the blow before)
  for (let i = 0; i < 30 || (legsOf(A) && legsOf(A).on && i < 180); i++) {
    b.time += dt;
    poseOn(A, dt);
    poseOn(B, dt);
  }
  updateWorld(B);
  const sg = blowSide(w, dir);
  const id = ++duelSeq;
  const W = T.windup / sp;
  const H = opts.hold || 0;
  const S = T.swing / sp;
  const R = T.recover / sp;
  const total = W + H + S + R;
  const frames = [];
  let ang = 0;
  let hitF = -1;
  let walking = false;
  let walkFrom = -1;
  let gapAtHit = null;
  // (each bone's turn in the world since the frame before: boneTurns)
  let bones = null;
  const sample = (tag, t) => {
    const g = bodyGauge(A, b.terrain);
    const now = boneTurns(A);
    const turns = bones ? now.map((q, i) => bones[i].angleTo(q)) : null;
    bones = now;
    const L = legsOf(A);
    const on = !!(L && L.on);
    // (the low graphics' rig: its walk's feet worked out in a blow only;
    // else they are where the legs are)
    const clip = A.body ? A.body.clipFeet : A._lowFeet && on ? A._lowFeet : g.feet.map((x) => x.ankle);
    frames.push({ tag, t, g, turns, w: on ? L.w : 0, on, ik: on && L.ik, out: on ? L.out : 0, landed: on && L.landed, aim: A.aimYaw, shown: { ...(A.body ? A.body.bodyShown : A._lowShown) }, clip: clip.map((c) => ({ x: c.x, z: c.z })), marks: on ? L.feet.map((x) => ({ x: x.sx, y: x.sy, z: x.sz })) : [] });
  };
  updateWorld(A);
  sample('rest', 0);
  A.setAction('windup', W, { dir, id, release: !opts.player, holdFor: H });
  let t = 0;
  for (let k = 0; t < total + STANCE_AFTER; k++) {
    t += dt;
    b.time += dt;
    const a = A.action;
    a.t += dt;
    if (a.s === 'windup' && a.t >= a.dur) {
      if (H > 0) A.setAction('hold', 0, { dir, id, holdFor: H });
      else A.setAction('swing', S, { dir, id, hitDone: false, holdT: 0 });
    } else if (a.s === 'hold' && a.t >= H) A.setAction('swing', S, { dir, id, hitDone: false, holdT: H });
    else if (a.s === 'swing' && a.t >= a.dur) A.setAction('recover', R, { dir });
    else if (a.s === 'recover' && a.t >= a.dur) A.setAction('idle');
    const c = A.action;
    // B going round him; his aim (and the AI's way of turning to it)
    if (opts.circle) {
      ang += (opts.circle / (f * want)) * dt;
      B.pos.set(Math.sin(ang) * f * want, b.terrain.heightAt(Math.sin(ang) * f * want, Math.cos(ang) * f * want), Math.cos(ang) * f * want);
      B.vel.set(Math.cos(ang) * opts.circle, 0, -Math.sin(ang) * opts.circle);
      B.yaw = B.faceYaw = ang + Math.PI;
      A.aimYaw = A.faceYaw = Math.atan2(B.pos.x - A.pos.x, B.pos.z - A.pos.z);
    }
    if (opts.aim && c.s === 'hold') {
      const k0 = clampUnit((c.t - H / 2 + 0.05) / 0.1);
      A.aimYaw = A.faceYaw = opts.aim * k0;
    }
    A.yaw = approachAngle(A.yaw, A.faceYaw, (opts.player ? 16 : 7) * dt);
    // walking off: ahead along his aim, as Agent.integrate eases it
    if (opts.setOff != null && !walking && t >= opts.setOff * total) {
      walking = true;
      walkFrom = frames.length;
    }
    if (walking) {
      A.move.x = Math.sin(A.aimYaw);
      A.move.z = Math.cos(A.aimYaw);
      const speed = A.runSpeed * A.moveSpeedFactor();
      const k1 = Math.min(1, dt * 9);
      A.vel.x += (A.move.x * speed - A.vel.x) * k1;
      A.vel.z += (A.move.z * speed - A.vel.z) * k1;
      A.pos.x += A.vel.x * dt;
      A.pos.z += A.vel.z * dt;
      A.pos.y = b.terrain.heightAt(A.pos.x, A.pos.z);
    } else {
      A.move.x = A.move.z = 0;
    }
    if ((c.s === 'windup' || c.s === 'hold' || c.s === 'swing') && !c.hitDone) trackStrike(b, A, dt);
    if (c.s === 'swing' && !c.hitDone && c.t >= T.hitAt * c.dur) {
      c.hitDone = true;
      const tg = pickMeleeTarget(b, A, w, dir);
      strikeHit(b, A, tg ? { target: tg, horse: false } : null, false);
      hitF = frames.length;
    }
    poseOn(A, dt);
    poseOn(B, dt);
    updateWorld(A);
    sample(A.action.s, t);
    // (and the blade against him in the frame of the hit, blowGauge)
    if (hitF === frames.length - 1) {
      updateWorld(B);
      gapAtHit = blowGauge(bladeOf(A), B, b.terrain).gap;
    }
  }
  A.move.x = A.move.z = 0;
  A.setAction('idle');
  if (opts.camera) {
    b.camera.position.copy(cam);
    b.camera.updateMatrixWorld();
  }
  const out = stanceGauges(frames, hitF, sg, walkFrom);
  out.gapAtHit = gapAtHit;
  return out;
}
const clampUnit = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
// (the stance of a man's body: the realistic one's, or the low graphics'
// rig's, Agent.lowBody: null until his first)
const legsOf = (a) => (a.body ? a.body.legs : a._legs);

// The plan's gauges of the body in a blow from stanceBlow's frames (at the
// hit: hitF; σ: the way the blow turns him, strike.js blowSide; walking off
// from frame walkFrom): angles in degrees, lengths in cm.
function stanceGauges(frames, hitF, sg, walkFrom) {
  const deg = (x) => (x * 180) / Math.PI;
  const rest = frames[0].g;
  const at = hitF >= 0 ? frames[hitF] : null;
  const out = { frames: frames.length };
  const windup0 = frames.find((x) => x.tag === 'windup');
  if (at) {
    const g = at.g;
    out.pelvis = sg * deg(wrapAngle(g.pelvisYaw - at.aim));
    out.pelvisTurned = sg * deg(wrapAngle(g.pelvisYaw - windup0.g.pelvisYaw));
    out.chest = sg * deg(wrapAngle(g.chestYaw - g.pelvisYaw));
    out.drop = (rest.pelvis.y - g.pelvis.y) * 100;
    // (ahead along his aim)
    const ax = Math.sin(at.aim);
    const az = Math.cos(at.aim);
    const ahead = (p, q) => ((p.x - q.x) * ax + (p.z - q.z) * az) * 100;
    out.shoulderR = ahead(g.shoulderR, rest.shoulderR);
    out.shoulderL = ahead(g.shoulderL, rest.shoulderL);
    out.shoulderLead = sg > 0 ? out.shoulderR : out.shoulderL;
    out.ik = at.ik;
    out.ikWeight = at.w;
    out.pelvisMoved = Math.hypot(at.shown.fwd, at.shown.side, at.shown.drop) * 100;
    // the pelvis' and the chest's fastest turn up to the hit (ms apart)
    let vp = 0;
    let tp = 0;
    let vc = 0;
    let tc = 0;
    for (let i = frames.indexOf(windup0) + 1; i <= hitF; i++) {
      const p = Math.abs(wrapAngle(frames[i].g.pelvisYaw - frames[i - 1].g.pelvisYaw));
      const c = Math.abs(wrapAngle(frames[i].g.chestYaw - frames[i - 1].g.chestYaw));
      if (frames[i].tag !== 'swing') continue;
      if (p > vp) {
        vp = p;
        tp = frames[i].t;
      }
      if (c > vc) {
        vc = c;
        tc = frames[i].t;
      }
    }
    out.pelvisLeadMs = (tc - tp) * 1000;
    // the step: the foot of the blow's side from the swing's start to just
    // after it landed; how far from where the stance put it, its sole
    const i0 = frames.findIndex((x) => x.tag === 'swing');
    const fi = sg > 0 ? 1 : 0;
    const land = frames[Math.min(frames.length - 1, hitF + 4)];
    if (i0 >= 0) {
      const p0 = frames[i0].g.feet[fi].ankle;
      const p1 = land.g.feet[fi].ankle;
      out.step = Math.hypot(p1.x - p0.x, p1.z - p0.z) * 100;
      const m = land.marks[fi];
      out.markCm = land.ik ? Math.hypot(p1.x - m.x, p1.y - m.y, p1.z - m.z) * 100 : null;
      out.sole = land.g.feet[fi].sole * 100;
      // (and on its way, from the swing's start until it lands (the stance's
      // `landed`): its sole at its lowest over the ground under it, and how
      // far up or down it moves in the frame it lands, cm: on a slope it
      // goes from the ground it leaves to the ground it lands on)
      const lf = frames.findIndex((x, i) => i > i0 && x.out === 1 && x.landed);
      if (lf > i0 && frames[lf].ik) {
        let lowest = Infinity;
        for (let i = i0; i <= lf; i++) lowest = Math.min(lowest, frames[i].g.feet[fi].sole);
        out.flightSole = lowest * 100;
        out.landJumpCm = Math.abs(frames[lf].g.feet[fi].ankle.y - frames[lf - 1].g.feet[fi].ankle.y) * 100;
      }
    }
  }
  // the swing without a kink (the plan's "сам удар без зламів", 60 Hz):
  // no bone's turn in a frame of it (the frame of the hit too) over twice
  // (+0.05 rad) the more of the frames on either side of it, of those
  // turning more than TURN_MOST (one under the transitions' limit is no
  // snap); how many, the most a bone turns in such a frame, and where (the
  // frames from the hit: -1 the one before it)
  const sw = [];
  for (let i = 1; i < frames.length; i++) if (frames[i].tag === 'swing' && frames[i].turns) sw.push(i);
  out.kinks = 0;
  out.kinksAway = 0;
  out.awayMax = 0;
  out.awayAt = null;
  out.kinkMax = 0;
  out.kinkAt = null;
  for (let j = 1; j < sw.length - 1; j++) {
    const t = frames[sw[j]].turns;
    const t0 = frames[sw[j - 1]].turns;
    const t1 = frames[sw[j + 1]].turns;
    for (let n = 0; n < t.length; n++) {
      if (t[n] > TURN_MOST && t[n] > 2 * Math.max(t0[n], t1[n]) + 0.05) {
        out.kinks++;
        // (elsewhere than into the hit: the frame of it or the one before)
        if (hitF < 0 || sw[j] < hitF - 1 || sw[j] > hitF) {
          out.kinksAway++;
          if (t[n] > out.awayMax) {
            out.awayMax = t[n];
            out.awayAt = [hitF >= 0 ? sw[j] - hitF : null, TURN_BONES[n] || n, r3(t0[n]), r3(t[n]), r3(t1[n])];
          }
        }
        if (t[n] > out.kinkMax) {
          out.kinkMax = t[n];
          out.kinkAt = hitF >= 0 ? sw[j] - hitF : null;
        }
      }
    }
  }
  // planted feet, knees, spine; the moving feet near the ground
  let slide = 0;
  let knee = 0;
  let spine = 0;
  let spineOver = 0;
  let spineN = 0;
  for (let i = 1; i < frames.length; i++) {
    const x = frames[i];
    for (let s = 0; s < 2; s++) {
      const p0 = frames[i - 1].g.feet[s];
      const p1 = x.g.feet[s];
      const v0 = i > 1 ? Math.hypot(p0.ankle.x - frames[i - 2].g.feet[s].ankle.x, p0.ankle.z - frames[i - 2].g.feet[s].ankle.z) * 60 : 0;
      if (p0.sole < PLANTED_H && v0 < PLANTED_V) slide = Math.max(slide, Math.hypot(p1.ankle.x - p0.ankle.x, p1.ankle.z - p0.ankle.z));
      // (a planted foot's: one in the air turns as the walk swings it)
      if (x.on && x.w > 0.5 && p1.sole < PLANTED_H) knee = Math.max(knee, p1.knee);
    }
    if (x.tag === 'swing' || x.tag === 'recover') {
      const sp = Math.abs(wrapAngle(x.g.chestYaw - x.g.pelvisYaw));
      spine = Math.max(spine, sp);
      spineN++;
      if (sp > 0.9) spineOver++;
    }
  }
  out.slideCm = slide * 100;
  // (whether he stood for it at all: walking off at once, he never does)
  out.stood = frames.some((x) => x.on && x.ik && x.w > 0.5);
  out.knee = knee;
  out.spine = spine;
  out.spineOver09 = spineN ? spineOver / spineN : 0;
  // the end of the recovery: the feet off the clips' and the pelvis moved
  const end = [...frames].reverse().find((x) => x.tag === 'recover');
  if (end) {
    out.endFeetCm = Math.max(...[0, 1].map((s) => Math.hypot(end.g.feet[s].ankle.x - end.clip[s].x, end.g.feet[s].ankle.z - end.clip[s].z))) * 100;
    out.endPelvisCm = Math.hypot(end.shown.fwd, end.shown.side, end.shown.drop) * 100;
  }
  if (walkFrom >= 0) out.walkFrom = walkFrom;
  return out;
}

// The body in a blow (stanceBlow) of the realistic body `foot` at `foe`
// (both on foot): every weapon and blow of DUEL_FOOT at 0.91, 1 and 1.24 of
// the AI's distance; B going round him at 1.3 m/s; the player's aim turned
// 90 degrees in a hold; walking off at ten moments of the blow; the camera
// beyond the legs' IK (50 m). Each { kind, w, dir, f, ...gauges }.
export async function runStances(b, { foot, foe }, progress = async () => {}) {
  const out = [];
  for (const [weapon, shield] of DUEL_FOOT) {
    await progress(`тіло в ударі, ${weapon}`);
    equip(foot, weapon, shield);
    for (const dir of ITEM_DIRS(foot, weapon)) {
      for (const f of [0.91, 1, 1.24]) out.push({ kind: 'stand', w: weapon, dir, f, ...stanceBlow(b, foot, foe, dir, { f }) });
      out.push({ kind: 'circle', w: weapon, dir, f: 1, ...stanceBlow(b, foot, foe, dir, { f: 1, circle: 1.3 }) });
      out.push({ kind: 'far', w: weapon, dir, f: 1, ...stanceBlow(b, foot, foe, dir, { f: 1, camera: 50 }) });
    }
  }
  equip(foot, 'sword_arming', 'shield_heater');
  for (const dir of ['right', 'left', 'overhead', 'thrust']) out.push({ kind: 'aim90', w: 'sword_arming', dir, f: 1, ...stanceBlow(b, foot, foe, dir, { f: 1, aim: Math.PI / 2, hold: 0.5, player: true }) });
  for (let i = 0; i < 10; i++) out.push({ kind: 'setOff', w: 'sword_arming', dir: 'right', f: 1, phase: i / 10, ...stanceBlow(b, foot, foe, 'right', { f: 1, setOff: i / 10 + 0.05, player: true }) });
  return out;
}

// What runStances came to, by the plan's lines
export function stanceSummary(list) {
  if (!list.length) return { lines: ['Тіло в ударі: лише на реалістичному тілі (середні налаштування)'] };
  const of = (kind) => list.filter((x) => x.kind === kind);
  const st = of('stand');
  const rng = (l, k, d = 0) => {
    const v = l.map((x) => x[k]).filter((x) => x != null && Number.isFinite(x));
    return v.length ? `${num(Math.min(...v), d)}…${num(Math.max(...v), d)}` : '–';
  };
  const n = (l, f) => l.filter(f).length;
  const sum = {
    stand: st.length,
    pelvis15: n(st, (x) => x.pelvis >= 15),
    pelvisTurned15: n(st, (x) => x.pelvisTurned >= 15),
    chest: n(st, (x) => x.chest >= 15 && x.chest <= 40),
    drop: n(st, (x) => x.drop >= 2 && x.drop <= 8),
    shoulderR: n(st, (x) => x.shoulderR >= 10),
    shoulderLead: n(st, (x) => x.shoulderLead >= 10),
    lead30: n(st, (x) => x.pelvisLeadMs >= 30),
    step: n(st, (x) => x.step >= 10 && x.step <= 47),
    mark: n(st, (x) => x.markCm != null && x.markCm <= 3 && x.sole >= -1 && x.sole <= 3),
    slide: n(st, (x) => x.slideCm <= 2),
    end: n(st, (x) => x.endFeetCm <= 3 && x.endPelvisCm <= 2),
    kinked: n(st, (x) => x.kinks > 0),
    kinkMax: Math.max(0, ...st.map((x) => x.kinkMax || 0)),
    kinkAway: n(st, (x) => x.kinksAway > 0),
    flightSole: Math.min(...st.filter((x) => x.flightSole != null).map((x) => x.flightSole)),
    landJump: Math.max(0, ...st.filter((x) => x.landJumpCm != null).map((x) => x.landJumpCm)),
  };
  const c = of('circle');
  const a = of('aim90');
  const s = of('setOff');
  const fr = of('far');
  return {
    sum,
    lines: [
      `Тіло в ударі, стоячи (${st.length}): таз до удару ≥ 15° від прицілу ${sum.pelvis15}, від стійки ${sum.pelvisTurned15} (${rng(st, 'pelvis')}°); груди далі за таз на 15–40° ${sum.chest} (${rng(st, 'chest')}°); таз нижче на 2–8 см ${sum.drop} (${rng(st, 'drop', 1)} см)`,
      `Плече вперед ≥ 10 см: праве ${sum.shoulderR} (${rng(st, 'shoulderR')} см), переднє ${sum.shoulderLead} (${rng(st, 'shoulderLead')} см); таз найшвидший ≥ 30 мс перед грудьми ${sum.lead30} (${rng(st, 'pelvisLeadMs')} мс)`,
      `Крок ${rng(st, 'step')} см; стопа ≤ 3 см від мітки й підошва −1…+3 см ${sum.mark} (${rng(st, 'markCm', 1)} см, підошва ${rng(st, 'sole', 1)} см); стопа, що стоїть, ≤ 2 см ${sum.slide} (${rng(st, 'slideCm', 1)} см)`,
      `Хребет щонайбільше ${rng(st, 'spine', 2)} рад; кінець відновлення: стопи ≤ 3 см і таз ≤ 2 см ${sum.end} з ${st.length} (стопи ${rng(st, 'endFeetCm', 1)}, таз ${rng(st, 'endPelvisCm', 1)} см)`,
      `Стопа, що ступає, у дорозі: підошва щонайнижче ${num(sum.flightSole, 1)} см, у кадрі, коли стає, зсув угору чи вниз до ${num(sum.landJump, 1)} см`,
      `Удар без зламів (60 Гц, кожна кістка, від початку удару до кінця, кадр влучання теж; лише повороти понад ${num(TURN_MOST, 2)} рад за кадр): зі зламами ${sum.kinked} з ${st.length} (деінде, ніж у кадрі влучання й перед ним, — ${sum.kinkAway}), найбільший ${num(sum.kinkMax, 2)} рад`,
      `Захисник кружляє 1,3 м/с (${c.length}): стопа, що стоїть, ${rng(c, 'slideCm', 1)} см; коліно від стопи ${rng(c, 'knee', 2)} рад`,
      `Приціл на 90° у затримці (${a.length}): стопа, що стоїть, ${rng(a, 'slideCm', 1)} см; коліно від стопи ${rng(a, 'knee', 2)} рад`,
      `Рушає в кожній фазі удару (${s.length}; у стійці ${s.filter((x) => x.stood).length}): стопа, що стоїть, ${rng(s.filter((x) => x.stood), 'slideCm', 1)} см (не ставши в стійку ${rng(s.filter((x) => !x.stood), 'slideCm', 1)} см: кліп ходи)`,
      `Далі межі IK (${fr.length}): таз зсунуто ${rng(fr, 'pelvisMoved', 1)} см, стопи від кліпу наприкінці ${rng(fr, 'endFeetCm', 1)} см, IK ${fr.filter((x) => x.ik).length}`,
    ],
  };
}

const ITEM_DIRS = (a, weapon) => {
  const keep = a.weapons;
  const wi = a.wi;
  a.weapons = [weapon];
  a.wi = 0;
  const dirs = a.weapon.dirs || ['right'];
  a.weapons = keep;
  a.wi = wi;
  return dirs;
};

// ---- ?balance ----------------------------------------------------------------------------

const BALANCE_LIMIT = 300;

async function balanceMode(game, show, ctx) {
  const n = ctx.balance;
  const base = ctx.seed ?? SEEDS.balance;
  const battles = [];
  for (let i = 0; i < n; i++) {
    const seed = base + i;
    show(`Баланс: бій ${i + 1} з ${n} (засів ${seed})…`);
    const b = await openBattle(game, ctx, { preset: 'low', army: BALANCE_ARMY, armySeed: seed, realHp: true, seed: Math.imul(seed, 2654435761) >>> 0 });
    const back = simulateOnly(b);
    b.paused = true;
    const probe = blowProbe(b, false);
    // the player out of it: 65 on 65 soldiers
    if (b.player && b.player.alive) b.player.die(null, 'blunt');
    const proto = Agent.prototype;
    const die = proto.die;
    let decidedAt = null;
    let firstKill = null;
    let kills = 0;
    proto.die = function (killer, dtype) {
      const was = this.alive && this.battle === b;
      die.call(this, killer, dtype);
      if (!was) return;
      kills++;
      if (firstKill == null) firstKill = b.time;
      if (decidedAt == null && !b.agents.some((a) => a.alive && a.team === this.team)) decidedAt = b.time;
    };
    try {
      while (decidedAt == null && !b.ended && b.time < BALANCE_LIMIT) {
        inStream(b, () => b.debugSimulate(1));
        if (Math.round(b.time) % 10 === 0) {
          show(`Баланс: бій ${i + 1} з ${n} (засів ${seed}), ${Math.round(b.time)} с…`);
          await wait(0);
        }
      }
    } finally {
      proto.die = die;
      b.probe = null;
      back();
    }
    const alive = [0, 1].map((s) => b.agents.filter((a) => a.alive && a.team === s).length);
    const duration = decidedAt ?? Math.min(b.time, BALANCE_LIMIT);
    const sum = blowSummary(probe);
    battles.push({
      seed,
      duration: r3(duration),
      decided: decidedAt != null,
      kills,
      killsPerMin: r3(kills / (duration / 60)),
      // (from the first death: the fight without the armies' approach)
      firstKill: r3(firstKill),
      killsPerMinFight: firstKill == null ? null : r3(kills / Math.max(1e-3, (duration - firstKill) / 60)),
      winner: decidedAt == null ? null : alive[0] > 0 ? 0 : 1,
      alive,
      horseDeaths: b.deadHorses.length,
      checks: sum.checks,
      ...sum.shares,
      defence: sum.defence,
    });
  }
  if (game.battle) game.battle.finish('retreat');
  const of = (k) => spread(battles.map((x) => x[k]));
  const summary = { killsPerMin: of('killsPerMin'), killsPerMinFight: of('killsPerMinFight'), duration: of('duration'), firstKill: of('firstKill'), hit: of('hit'), horse: of('horse'), block: of('block'), miss: of('miss'), wins: [0, 1].map((s) => battles.filter((x) => x.winner === s).length) };
  return {
    army: BALANCE_ARMY,
    limit: BALANCE_LIMIT,
    battles,
    spread: summary,
    summary: [
      `Убитих за хвилину: ${num(summary.killsPerMin.mean)} ± ${num(summary.killsPerMin.sd)} (від першої смерті ${num(summary.killsPerMinFight.mean)} ± ${num(summary.killsPerMinFight.sd)}); бій триває ${num(summary.duration.mean)} ± ${num(summary.duration.sd)} с, перша смерть на ${num(summary.firstKill.mean)} с`,
      `Влучання ${pc(summary.hit.mean)} ± ${pc(summary.hit.sd)}, блоки ${pc(summary.block.mean)} ± ${pc(summary.block.sd)}, промахи ${pc(summary.miss.mean)} ± ${pc(summary.miss.sd)}`,
      `Перемоги: наші ${summary.wins[0]}, вороги ${summary.wins[1]} з ${battles.length}`,
    ],
  };
}

// ---- the page ----------------------------------------------------------------------------

const TITLES = { melee: 'піша січа', falls: 'падіння з коней', duel: 'поєдинки', balance: 'баланс' };
// minutes it takes on a laptop, with room to spare (in the container: melee
// and falls 50 s, of it 28 s of frame times on the wall clock; 10 battles of
// balance 14 s; the duels 4 s); balance: for 10 battles
const MINUTES = { melee: 1.5, falls: 1.5, duel: 0.5, balance: 1 };
const RUN = { melee: meleeMode, falls: fallsMode, duel: duelMode, balance: balanceMode };

export async function runMode(game, mode, params) {
  const quick = params.has('quick');
  const balance = Math.max(1, Number(params.get('balance')) || 10);
  const seed = params.has('seed') ? Number(params.get('seed')) : null;
  // ?melee&hp: with their real hit points (they die); &frames=N: N simulated
  // frames (30 a second) in each of its passes
  const hp = params.has('hp');
  const frames = Number(params.get('frames')) || null;
  // ?melee&low: the same armies and streams on the lowest preset (its frame
  // times; the feet and spines are the realistic body's: none)
  const low = params.has('low');
  const out = panel();
  const head = `<b>Бенчмарк битви: ${TITLES[mode]}</b><br>`;
  const show = (text) => (out.innerHTML = head + text);
  const minutes = mode === 'balance' ? (balance * MINUTES.balance) / 10 : quick ? MINUTES[mode] * 0.5 : MINUTES[mode];
  show(`Не чіпайте мишу й клавіатуру ${minutes < 1 ? 'до хвилини' : `≈${num(Math.ceil(minutes * 2) / 2)} хв`}. Підключіть зарядку.`);
  while (document.hidden) await wait(250);
  await game.charactersLoading;
  await wait(500);
  const ctx = { quick, balance, seed, hp, frames, low, random: Math.random, device: null, refresh: refreshOf(await frameStamps(90)) };
  const calib = [calibrate()];
  const started = performance.now();
  let result;
  try {
    result = await RUN[mode](game, show, ctx);
  } catch (e) {
    // (on the page and in the report: nothing to wait for)
    const error = String((e && e.stack) || e);
    console.error(e);
    const report = { mode, date: new Date().toISOString(), build: BUILD, quick, device: ctx.device, error };
    resultPanel(out, `${head}<b>Помилка:</b> заміри не вдалися. Скопіюйте JSON нижче й надішліть його.<pre style="white-space:pre-wrap;font:12px monospace;margin:6px 0">${error.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</pre>`, report);
    return report;
  } finally {
    Math.random = ctx.random;
  }
  calib.push(calibrate());
  if (game.battle) game.battle.setRenderHeight(null);
  const report = { mode, date: new Date().toISOString(), build: BUILD, quick, device: ctx.device, calibMs: calib, seconds: Math.round((performance.now() - started) / 1000), ...result };
  const rows = (report.results || [])
    .map((r) => `<tr><td>${r.view === 'close' ? 'ближче' : 'обліт'}</td><td><b>${r.fps}</b></td><td>${r.p50}</td><td>${r.cpuP50}</td><td>${r.animMs ?? '–'}</td><td>${r.stepMs ?? '–'}</td><td>${Math.round(r.attackShare * 100)}</td><td>${r.calls}</td></tr>`)
    .join('');
  resultPanel(out, `${head}<b>Готово.</b> Скопіюйте JSON нижче й надішліть його.<br>
    <small>Версія ${BUILD}; ${ctx.device ? ctx.device.gpu : ''}; тест процесора: ${calib.map((x) => num(x)).join(' / ')} мс; ${report.seconds} с</small>
    ${rows ? `<table style="border-collapse:collapse;margin:8px 0;width:100%" cellpadding="3">
      <tr style="text-align:left;border-bottom:1px solid #8a7"><th>Вид (середня, 900p)</th><th>FPS</th><th>кадр p50, мс</th><th>CPU, мс</th><th>пози, мс</th><th>крок, мс</th><th>в атаці, %</th><th>виклики</th></tr>${rows}</table>` : ''}
    <ul style="margin:6px 0;padding-left:18px">${(report.summary || []).map((s) => `<li>${s}</li>`).join('')}</ul>`, report);
  return report;
}
