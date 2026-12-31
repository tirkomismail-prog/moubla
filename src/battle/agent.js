// A soldier on the battlefield: equipment, stats, action state machine,
// movement physics and procedural animation.
import * as THREE from 'three';
import { ITEMS } from '../data/items.js';
import { TROOPS } from '../data/troops.js';
import { buildHuman, buildHorse, weaponGeo, shieldGeo, nockedGeo, stringGeo, bowNock, armQuat, armQuatOf, pickSkin, pickHair, ARROW_NOCK, ARROW_REST, BOW_CANT, BOW_LOWER, STRING_NOCK, LEG_ANKLE, LEG_KNEE } from './models.js';
import { SkinnedHorse, horseReady } from './horse.js';
import { T, allowedDir } from './combat.js';
import { strikeState, strikePoint, solveStrike, shortOf, weaponSpec, poseTier, blowBody, blowSide, BLOW, TOP_LEAST, SHIFT_TIME, FOOT_BACK } from './strike.js';
import { stanceState, stanceUpdate, stanceKind, groundOf, footShare, footLift, STANCE, IK_DIST_LOW, SPINE_MOST } from './stance.js';
import { SkinnedHuman, DEAD_LEG_UP, DEAD_LEG_ON, fallTurn, freeDrop, charactersReady, itemMaterial, knightArms, LIE, lieHeight, lieTarget, lieTurn, onGround, GROUND_FOLLOW, RIDE_FALL, SHIELD_POSE, liftItem, liftKeep, momentOf, throwFrame, cushion, THROWN_DV, THROWN_DEAD_RATE, POSE_GAP_W } from './character.js';
import { groundFit, fitNormal, layFlat, footprint, lowest, rigidGrip, secondFor, secondRanges, STEEPEST } from './grips.js';
import { stature, scaledY, hitZone, NEUTRAL } from './stature.js';
import { coatFor, ownCoat } from './coats.js';
import { clamp, wrapAngle, approachAngle, smoothstep } from '../core/util.js';
import { fallPlan, planSaddleFall, planThrow, planThrownFall, throwAt, throwY, THROW, groundAt, pathAt, inDeadHorse, overHorse, overLift, headOf, outOfHorse, itemOutOfHorse, horseFrame, legOutOfHorse, legNearHorse, legReach, LEG_PAST, KEEP_OUT, HORSE_BACK, LOW_HORSE_BACK, ITEM_HORSE, LOW_ITEM_HORSE, ITEM_LEGS, LOW_ITEM_LEGS, BALL, FALL, DEAD_REACH } from './falls.js';
import { sideCloth } from '../data/dyes.js';

// colour of the mud and dust on legs and hooves, by the ground fought on
const MUD = { steppe: '#8a7457', desert: '#a08a68', arena: '#a08a68', snow: '#5b5650', forest: '#3e3226', taiga: '#3e3226', hills: '#56473a' };
export const mudOf = (terrain) => MUD[terrain] || '#4b3d2c';

const Q = (arm, hint) => armQuat(arm, hint);
const HALF_PI = Math.PI / 2;
// how far a soldier turns his head to his foe from
const LOOK_DIST = 40;
// a rider's hip joints above the seat of a (realistic) saddle; the pose rig's
// hips above its feet (models.js buildHuman, of the model's size)
const SEAT_PELVIS = 0.1;
const HIPS = 0.92;

// Build a pose from the arm direction and the desired direction of the held
// item (blade). The wrist angle bends the item towards the arm axis.
function P(arm, blade, twist = 0, pitch = 0) {
  const d = new THREE.Vector3(arm[0], arm[1], arm[2]).normalize();
  const b = new THREE.Vector3(blade[0], blade[1], blade[2]).normalize();
  const along = b.dot(d);
  const zp = b.clone().addScaledVector(d, -along);
  let wrist;
  if (zp.lengthSq() < 1e-4) {
    zp.set(0, 1, 0).addScaledVector(d, -d.y);
    wrist = along > 0 ? HALF_PI : -HALF_PI;
  } else {
    wrist = Math.atan2(along, zp.length());
  }
  return { q: armQuat([d.x, d.y, d.z], [zp.x, zp.y, zp.z]), wrist, twist, pitch };
}

// The right arm's poses of the pose rig (the realistic body's right hand
// goes where the rig's does). Each gives
// - `arm`: a straight arm that way; or `hand`: the hand there (m, in the
//   torso's space: x his left, y up from his hips, z forward): the
//   realistic body bends its elbow to put it there, the low graphics'
//   straight arm points at it (or `low`: that way);
// - `blade`: the way the held item points; `twist`, `pitch`: the torso's
//   turn and bend;
// - `ground`: a pole stood on the ground: it slides down in the hand till
//   its butt is there (Agent.slideFor);
// - `free`: the second hand rests (lets go of a two-handed weapon);
// - `floor`: a long weapon held point down: on a man shorter than the model
//   (stature.js) the hand no lower above the ground than the model's, the
//   weapon being as long (its point would go into the ground); and the
//   hands raised (or lowered) as the ground under its point is higher (or
//   lower) than under his feet (Agent.floorLift).
// poseTable builds them for a rig's shoulder and arm.
const ONE = {
  // the blade forward and down, the arm by the side
  idle: { arm: [-0.15, -1, 0.22], blade: [-0.06, -0.6, 1] },
  ready: {
    right: { arm: [-0.9, 0.35, -0.3], blade: [-0.4, 0.5, -0.8], twist: -0.7 },
    left: { arm: [0.7, 0.45, 0.1], blade: [0.5, 0.4, -0.8], twist: 0.6 },
    overhead: { arm: [-0.25, 1, -0.15], blade: [0, 0.2, -1], twist: -0.1, pitch: -0.15 },
    thrust: { arm: [-0.35, -0.9, -0.25], blade: [0, 0.05, 1], twist: -0.35 },
    // (a thrust at a rider, on foot: the point up over his horse)
    high: { arm: [-0.35, -0.9, -0.2], blade: [0, 0.9, 0.4], twist: -0.35 },
  },
  strike: {
    right: { arm: [0.75, -0.05, 0.65], blade: [1, 0.05, 0.35], twist: 0.6, pitch: 0.05 },
    left: { arm: [-0.8, -0.05, 0.55], blade: [-1, 0.05, 0.3], twist: -0.6, pitch: 0.05 },
    overhead: { arm: [-0.1, -0.35, 1], blade: [0, -0.6, 1], pitch: 0.28 },
    thrust: { arm: [-0.1, 0, 1], blade: [0, -0.02, 1], twist: 0.25, pitch: 0.1 },
  },
  block: {
    left: { arm: [0.3, -0.2, 0.8], blade: [0.1, 1, 0.1] },
    right: { arm: [-0.7, -0.2, 0.6], blade: [-0.1, 1, 0.1] },
    up: { arm: [-0.2, 0.5, 0.8], blade: [1, 0.1, 0] },
    down: { arm: [-0.1, -0.5, 0.8], blade: [0.7, 0.6, 0.2] },
  },
};
// A spear or a fork: upright by the right foot at rest (its butt a little
// ahead of the foot and out, clear of a long coat's skirt as he shifts his
// weight); carried upright off the ground, lower in the hand, its point a
// little ahead, on the move (Agent.restShare) or on a horse; the player's
// at the trail, at rest too (by his side at the hip, its point ahead and a
// little down: out of his sight, the camera over his right shoulder); in a
// fight held low at the hip and thrust, or overhand, the second hand ahead
// of the right (grips.js SECOND) where it reaches. (Held at the hip, the
// right hand stays out by his side, its butt end crossing behind it outside
// his hip, not through his belly.)
const POLE = {
  idle: { hand: [-0.36, 0.28, 0.18], blade: [0.017, 1, -0.05], ground: 1, free: 1 },
  carry: { hand: [-0.34, 0.12, 0.16], blade: [0.03, 1, 0.12], free: 1 },
  trail: { arm: [-0.2, -1, 0.15], blade: [0, -0.1, 1], free: 1 },
  ready: {
    thrust: { hand: [-0.27, 0.22, 0.16], blade: [0.3, 0.1, 1], twist: -0.3 },
    overhead: { hand: [-0.24, 0.82, 0], blade: [0.1, -0.22, 1], twist: -0.2 },
    high: { hand: [-0.27, 0.22, 0.16], blade: [0.15, 1, 0.3], twist: -0.3 },
  },
  strike: {
    thrust: { hand: [-0.25, 0.3, 0.36], blade: [0.22, 0.03, 1], twist: -0.2, pitch: 0.12 },
    overhead: { hand: [-0.16, 0.5, 0.36], blade: [0.06, -0.4, 1], twist: 0.25, pitch: 0.15 },
  },
  block: {
    left: { hand: [0, 0.2, 0.36], blade: [0.25, 1, 0.1] },
    right: { hand: [-0.2, 0.18, 0.38], blade: [-0.15, 1, 0.1] },
    up: { hand: [-0.25, 0.78, 0.3], blade: [1, 0.05, 0.1] },
    down: { hand: [-0.12, 0.12, 0.38], blade: [0.55, -0.45, 0.7] },
  },
};
// A two-handed sword or axe, both hands on its grip (grips.js SECOND): at
// rest point down before him, carried on the right shoulder when he moves;
// cocked over a shoulder or overhead, swept across, thrust from the right
// hip (its pommel by the hip, not in his belly).
const TWO = {
  idle: { hand: [-0.08, 0.3, 0.36], blade: [0, -1, 0.45], floor: 1 },
  carry: { hand: [-0.2, 0.26, 0.26], blade: [0.05, 0.78, -0.62], free: 1 },
  ready: {
    right: { hand: [-0.16, 0.6, 0.3], blade: [-0.3, 0.55, -0.78], twist: -0.6 },
    left: { hand: [0.12, 0.58, 0.28], blade: [0.3, 0.55, -0.78], twist: 0.5 },
    overhead: { hand: [-0.04, 0.88, 0.2], blade: [0, 0.6, -0.8], pitch: -0.12 },
    thrust: { hand: [-0.25, 0.24, 0.3], blade: [0.25, 0.35, 1], twist: -0.3 },
    high: { hand: [-0.25, 0.24, 0.3], blade: [0.15, 1, 0.25], twist: -0.3 },
  },
  strike: {
    right: { hand: [0.08, 0.25, 0.42], blade: [0.8, -0.1, 0.6], twist: 0.55 },
    left: { hand: [-0.2, 0.25, 0.4], blade: [-0.8, -0.1, 0.6], twist: -0.5 },
    overhead: { hand: [-0.05, 0.22, 0.45], blade: [0, -0.45, 1], pitch: 0.25 },
    thrust: { hand: [-0.06, 0.36, 0.52], blade: [0.05, 0.02, 1], twist: 0.2, pitch: 0.1 },
  },
  block: {
    left: { hand: [0.1, 0.3, 0.38], blade: [0.15, 1, 0.12] },
    right: { hand: [-0.16, 0.36, 0.4], blade: [-0.15, 1, 0.12] },
    up: { hand: [0.14, 0.82, 0.3], blade: [-1, 0.12, 0.15] },
    down: { hand: [-0.08, 0.2, 0.4], blade: [-0.45, -0.8, 0.4], floor: 1 },
  },
};
const OTHER = {
  // a one-handed weapon on a horse, and javelins or throwing axes at rest:
  // held up, a little forward, clear of the horse's neck and head and of his
  // own legs (ONE.idle's would go down into them)
  upright: { hand: [-0.33, 0.32, 0.16], blade: [0.06, 1, 0.35] },
  // a lance on foot stood on the ground by the right foot, carried upright
  // off it on the move (as a pole: POLE); upright or couched on a horse
  idleLance: { hand: [-0.36, 0.28, 0.18], blade: [0.017, 1, -0.04], ground: 1 },
  carryLance: { hand: [-0.34, 0.12, 0.16], blade: [0.03, 1, 0.1] },
  rideLance: { arm: [-0.2, -1, 0.15], blade: [0, 1, 0.25] },
  couch: { arm: [-0.28, -0.96, -0.1], blade: [0, 0.02, 1] },
  // a crossbow: aimed with its butt at the cheek, the second hand under its
  // stock; spanned bent over it; carried at the hip
  xbow: { hand: [-0.12, 0.55, 0.28], blade: [0, 0, 1], low: [-0.12, -0.2, 1] },
  xbowReload: { hand: [-0.08, 0.27, 0.3], blade: [0, -0.55, 0.83], pitch: 0.3, low: [-0.1, -1, 0.35] },
  xbowRest: { hand: [-0.22, 0.12, 0.2], blade: [0.1, -0.4, 1], free: 1, low: [-0.12, -1, 0.3] },
  // the drawing arm of an archer at rest (Agent.archerRig draws it)
  bowRest: { arm: [-0.12, -1, 0.05], blade: [0, -0.3, 1] },
};

// The moment a blow lands (strike.js: the striking part of his weapon on the
// point it goes to): his torso turned to his left (twist) and bent forward
// (pitch, rad) then, by the weapon's set and the blow (a backhand leads with
// the right shoulder too: his torso still turned to his left as it lands).
// From his guard (ready) to it in T.hitAt of the swing, faster and faster,
// the blade at its fastest as it lands, its last stretch along an arc (ARC)
// or a line (APPROACH); after it, if it missed, on through, slowing (MISS_ARC);
// if it hit, braking in the body (HIT_ON_TURN rad on, in HIT_STOP of what is
// left of the swing) and drawn back out of it the way it came (HIT_BACK of
// its last stretch; a rider's at once and all of it, HIT_BACK_RIDER: from
// and how much).
// (His pelvis turns with it, less and first: strike.js blowBody. A cut from
// the left, a spear's blows and a two-handed thrust turn him to his right:
// strike.js blowSide.)
const HIT_TURN = {
  one: { right: [0.78, 0.06], left: [-0.7, 0.06], overhead: [0.78, 0.1], thrust: [0.78, 0.08] },
  two: { right: [0.78, 0.06], left: [-0.84, 0.06], overhead: [0.78, 0.1], thrust: [-0.84, 0.08] },
  pole: { thrust: [-0.84, 0.08], overhead: [-0.84, 0.1] },
};
// (a rider and the realistic body beyond the legs' IK: as before stage
// 4.6's body in the blow, and its lean)
const HIT_TURN_LOW = {
  one: { right: [0.3, 0.06], left: [0.25, 0.06], overhead: [0.1, 0.1], thrust: [0.3, 0.08] },
  two: { right: [0.3, 0.06], left: [0.1, 0.06], overhead: [0.05, 0.1], thrust: [0.2, 0.08] },
  pole: { thrust: [-0.1, 0.08], overhead: [0.1, 0.1] },
};
// (the low graphics' rig's straight arms, Agent.lowStraight: as before but
// an overhead blow with one hand turned on with his hips)
const HIT_TURN_STRAIGHT = { ...HIT_TURN_LOW, one: { ...HIT_TURN_LOW.one, overhead: [0.3, 0.1] } };
const HIT_ON_TURN = 0.03;
const HIT_STOP = 0.3;
const HIT_BACK = 0.5;
const HIT_BACK_RIDER = [0, 1];
// The blow's last stretch: a cut's arc (rad), a thrust's line (m); a cut
// that missed goes on along its arc this far (rad).
const ARC = 0.9;
const APPROACH = 0.3;
// (a thrust's start, its point APPROACH m back, worked out apart: its hand
// more than APPROACH_OFF times as far from the hit's, or its blade turned
// more than APPROACH_DOT's angle from it, is another way of holding it)
const APPROACH_OFF = 2;
const APPROACH_DOT = Math.cos(0.35);
const MISS_ARC = 1.2;
// (a weapon in both hands of the realistic body, its blade turned with his
// body: not as far, the second hand kept on its handle)
const MISS_ARC_TWO = 0.7;
// a cut that falls this short of the body (m) lands with the end of its
// blade on the near side of it, more and more (hitPose)
const FAR_END = [0.01, 0.08];
// (an overhead blow's blade rising this much more than strike.js TOP_LEAST
// lands with its end, wholly; the end, short by this much more than the
// blade along it (m), not at all)
const TOP_FADE = 0.25;
const END_SHORT = [0.02, 0.08];
// the realistic body's wrist at most this share of its arm's length from
// the shoulder (character.js REACH, its arm's IK)
const WRIST_REACH = 0.985;
// (a blade nearly along the arm bends the wrist up: armTerms)
const TWIST_HOLD = 0.02;
// Farther than he reaches easily (REACH_EASY of his arm and the weapon's
// length to its striking part), he leans into the blow: by [0] m more, as
// far as [1] rad more turned to his left (his right shoulder forward; not
// in a blow that turns him to his right, strike.js blowSide) and [2] more
// bent.
const REACH_EASY = 0.9;
const REACH_LEAN = [0.3, 0.12, 0.12];
const REACH_LEAN_LOW = [0.3, 0.5, 0.2];
// (a blow that turns him to his right: as far as [0] rad less turned, the
// chest still past the pelvis (strike.js BLOW.hit), and [1] more bent: his
// right shoulder, back in such a blow, as far forward again)
const REACH_LEAN_BACK = [0.08, 0.3];
// A new action (a bounce off a block, a stun, a blow after a blow, a block
// raised in a windup...) eases his arm and torso from the pose shown to its
// own: over TURN_TIME[0] s at least, [1] at most, nothing turning faster than
// TURN_RATE rad/s on average (rightPose); into a bounce off a block, whose
// pose moves on meanwhile (from his guard to his rest), over [2] s at most,
// TURN_RATE_BOUNCE.
const TURN_TIME = [0.08, 0.45, 0.55];
const TURN_RATE = 7;
const TURN_RATE_BOUNCE = 5;
// (two arm turns this near (the cosine of half the angle: ~1.1 rad) eased
// between along a straight line: easeFrom)
const NLERP_DOT = Math.cos(0.55);
// (a new action that begins where the last one left him, within this
// (rad), not eased: a swing from its guard, a rest after a recovery; nor
// any, on the low graphics' rig, farther from the camera than character.js
// POSE_DIST[1], as the realistic body is posed only every fourth frame
// there)
const TURN_LEAST = 0.05;
// the pose as the blow lands worked out anew on the way to it (swingPose)
// as the point it goes to moves this far (m, in his frame) or he turns this
// far (rad): within character.js POSE_DIST[0] of the camera not sooner than
// SOLVE_LEAST[0] s after the last, farther not sooner than SOLVE_MOST; at
// once for a new point (a new target, a block, his aim turned with nobody),
// the point looked at every SOLVE_LEAST s (by how far he is from the
// camera: within POSE_DIST[0], within [1], farther, as the realistic body is
// posed less often far off); as it lands, and in its frame (hitShown),
// unless the last is as good: within HIT_SAME near the camera, SOLVE_MOVE
// (and SOLVE_TURN) beyond POSE_DIST[0]
const SOLVE_MOVE = 0.05;
const SOLVE_TURN = 0.05;
// (as it lands, and in its frame: the last worked out kept if its point is
// as good as there, within this (m, rad) and of the same kind, a parry or not)
const HIT_SAME = 0.02;
const SOLVE_LEAST = [0.03, 0.06, 0.12];
const SOLVE_MOST = 0.15;

// The poses of the specs above for a rig whose right shoulder is at
// `shoulder` (torso space) with an arm `len` long, that bends (the realistic
// body) or not, of a man `k` times the model's height (the rig is as much
// larger): {q, wrist, ext (the hand's distance from the shoulder, of len),
// twist, pitch, ground, free, floor}, in the specs' shape. (The model's shoulder,
// `k` to the hundredth and 1 for the taller: a few tables, kept for good.)
const poseTables = new Map();
function poseTable(shoulder, len, bends, k = 1) {
  const key = `${shoulder.x},${shoulder.y},${shoulder.z},${len},${bends},${k}`;
  let table = poseTables.get(key);
  if (table) return table;
  const arm = new THREE.Vector3();
  const build = (spec) => {
    if (!spec.blade) return Object.fromEntries(Object.entries(spec).map(([name, v]) => [name, build(v)]));
    let ext = 1;
    if (spec.low && !bends) arm.fromArray(spec.low);
    else if (spec.hand) {
      arm.fromArray(spec.hand);
      if (spec.floor) arm.y = (HIPS + arm.y) / k - HIPS;
      arm.sub(shoulder);
      if (bends) ext = Math.min(1, arm.length() / len);
    } else arm.fromArray(spec.arm);
    const p = P([arm.x, arm.y, arm.z], spec.blade, spec.twist, spec.pitch);
    // (in the shape of every pose written into: armPose)
    const out = armPose();
    out.q.copy(p.q);
    out.wrist = p.wrist;
    out.twist = p.twist;
    out.pitch = p.pitch;
    out.ext = ext;
    out.ground = spec.ground || 0;
    out.free = spec.free || 0;
    out.floor = spec.floor || 0;
    return out;
  };
  table = { one: build(ONE), pole: build(POLE), two: build(TWO), ...build(OTHER) };
  poseTables.set(key, table);
  return table;
}

// `out` a pose `t` of the way from `p0` to `p1`.
function blendPose(out, p0, p1, t) {
  out.q.copy(p0.q).slerp(p1.q, t);
  out.wrist = p0.wrist + (p1.wrist - p0.wrist) * t;
  out.twist = p0.twist + (p1.twist - p0.twist) * t;
  out.pitch = p0.pitch + (p1.pitch - p0.pitch) * t;
  out.ext = p0.ext + (p1.ext - p0.ext) * t;
  out.ground = p0.ground + (p1.ground - p0.ground) * t;
  out.free = p0.free + (p1.free - p0.free) * t;
  out.floor = p0.floor + (p1.floor - p0.floor) * t;
  out.steady = p0.steady + (p1.steady - p0.steady) * t;
  out.slide = p0.slide + (p1.slide - p0.slide) * t;
}

// `out` the turn `t` of the way from `a` to `b` along the arc between them as
// they are (not the shorter of the two ways round, as slerp: rightPose keeps
// `b` the same way round as it moves).
function slerpOn(out, a, b, t) {
  const cos = clamp(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w, -1, 1);
  const th = Math.acos(cos);
  const sin = Math.sin(th);
  let k0 = 1 - t;
  let k1 = t;
  if (sin > 1e-4) {
    k0 = Math.sin((1 - t) * th) / sin;
    k1 = Math.sin(t * th) / sin;
  }
  out.set(a.x * k0 + b.x * k1, a.y * k0 + b.y * k1, a.z * k0 + b.z * k1, a.w * k0 + b.w * k1).normalize();
  return out;
}

// A pose of the right arm (poseTable's shape) of his own, to be written into.
const armPose = () => ({ q: new THREE.Quaternion(), wrist: 0, twist: 0, pitch: 0, ext: 1, ground: 0, free: 0, floor: 0, steady: 0, slide: 0 });
function copyPose(out, p) {
  out.q.copy(p.q);
  out.wrist = p.wrist;
  out.twist = p.twist;
  out.pitch = p.pitch;
  out.ext = p.ext;
  out.ground = p.ground;
  out.free = p.free;
  out.floor = p.floor;
  out.steady = p.steady;
  out.slide = p.slide;
  return out;
}

// The left arm of the low graphics' rig: hanging free, holding a bow
// lowered (it points forward and down), holding the reins.
const LEFT = {
  free: Q([0.15, -1, 0.1], [0, 0, 1]),
  bowRest: Q([0.3, -1, 0.3], [0, -0.4, 1]),
  lance: Q([0.2, -0.9, 0.3], [0, 0, 1]),
};

// The archer (Agent.drawPose): his chest turns this far from the target,
// to his right (rad; side-on: his bow arm's shoulder towards it), his feet
// this far of it on foot (the rest is his spine's). On a horse his hips
// turn in the saddle this share of it, at most SEAT_TURN, his spine the
// rest, at most SPINE_TURN (a man's spine turns 45-50 degrees): no farther
// from the horse's way (he cannot turn side-on to a target much to his
// right: ai.js keeps it on his left). He leans away from the target (rad,
// of his aim's pitch) to aim up. How fast he raises and lowers the bow and
// draws (1/s), and turns side-on and back (1/s, eased: a turn takes
// 1/SIDE_RATE s); how long he keeps his stance after a shot (s), if he does
// not move off, to draw again.
const SIDE = -1.36;
const FEET_TURN = -0.95;
const SEAT_SHARE = 0.4;
const SEAT_TURN = 0.5;
const SPINE_TURN = 0.8;
const LEAN = 0.6;
const DRAW_EASE = 14;
const SIDE_RATE = 2.5;
const STANCE_HOLD = 1.5;
// He raises the bow over this share of his draw; the arrow is on the string
// once his drawing hand is there (it is this share of the way from hanging),
// and then he draws.
const DRAW_RAISE = 0.35;
const NOCK_AT = 0.99;
// (the low graphics' drawing hand takes the string from this share of the
// way to his jaw: archerRig)
const LOW_TAKE = 0.85;
// The anchor of the low graphics' archer: the drawing hand by the right of
// his jaw (models.js headGeo, in the neck's space).
const JAW_LOW = new THREE.Vector3(-0.105, 0.12, 0.04);
// where a pole's butt stands, above the ground (m); it slides down in the
// hand to stand there as it comes upright, from and to how far it rises a
// metre along it (Agent.slideFor)
const BUTT_CLEAR = 0.03;
const SLIDE_UP = [0.9, 0.97];
// a pole stands on the ground, a two-handed weapon rests point down, while
// he stands: wholly below the first speed, not at all above the second
// (m/s; Agent.restShare)
const REST_SPEED = [0.4, 1.4];
// a weapon held point down (a pose's `floor`): its lowest corner kept from
// FLOOR_CLEAR to FLOOR_HOVER m above the ground under it, the hands raised
// FLOOR_LIFT m at most (and lowered FLOOR_DROP m at most) for it
// (Agent.floorLift)
const FLOOR_CLEAR = 0.02;
const FLOOR_HOVER = 0.1;
const FLOOR_LIFT = 0.3;
const FLOOR_DROP = 0.12;
// the low graphics' straight left arm takes a two-handed weapon this much
// shorter or longer than it is, at most (of its length); onto it and off it
// this much faster than the handle moves, and a leap of the grip along it
// (more than twice the right arm's turn and this, rad) as well; but out of
// a swing no faster than this (rad/s: secondArm; his torso's own turn on
// top of it kept under 0.25 rad in a frame of 60)
const LOW_REACH = [0.6, 1.25];
const SECOND_TURN = 12;
const SECOND_LEAP = 0.15;
const SECOND_EASED = 13;
// (held: within this of the handle (rad); the cosine of half of it)
const SECOND_HELD = 0.02;
const SECOND_HELD_DOT = Math.cos(SECOND_HELD / 2);
// (secondArm: the arm's ways, a turn)
const SA = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion() };
// the way an arm turned `q` points (its y; it reaches down it), into `v`
function armWay(q, v) {
  const x = q.x;
  const y = q.y;
  const z = q.z;
  const w = q.w;
  return v.set(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
}
// the angle between two unit ways
function wayAngle(a, b) {
  return Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
}
// the pose of a blow keeps the second hand's grip within this share of
// its reach (Agent.twoHands: the realistic body's arm), the low graphics'
// straight arm this share within its least and most (LOW_REACH)
const SECOND_REACH = 0.9;
const LOW_MARGIN = 0.02;
// the low graphics' straight right arm made this much shorter at most (of
// its length) for both hands on the weapon in a blow, as the realistic
// body bends its elbow (Agent.hitPose)
const LOW_SHORT = 0.75;

const Z = new THREE.Vector3(0, 0, 1);
// (the low graphics' second hand's place on the weapon: secondRig)
const SECOND_AT = [0, 0, 0];
// an archer's way to his target in his torso's space (animateRig)
const AIM = new THREE.Vector3();
const SG = { b: new THREE.Vector3(), d: new THREE.Vector3() };
// (hitPose; a pose eased between two: rightPose)
const HP = {
  q: new THREE.Quaternion(),
  s: new THREE.Vector3(),
  o: new THREE.Vector3(),
  d: new THREE.Vector3(),
  b: new THREE.Vector3(),
  p: new THREE.Vector3(),
  n: new THREE.Vector3(),
  w: new THREE.Vector3(),
  arcQ: new THREE.Quaternion(),
  reach: { min: 0, max: 0, want: 0, fwd: null },
  f: new THREE.Vector3(),
  m: new THREE.Vector3(),
  sol: { hand: new THREE.Vector3(), blade: new THREE.Vector3(), s: 0, slide: 0, way: 0, near: false },
  sol2: { hand: new THREE.Vector3(), blade: new THREE.Vector3(), s: 0, slide: 0, way: 0, near: false },
  solMix: { hand: new THREE.Vector3(), blade: new THREE.Vector3(), s: 0, slide: 0, way: 0, near: false },
  c2: { kind: 'point', c: new THREE.Vector3(), r: 0, side: 1, descent: 0, thrust: true, dir: null, rider: false, parry: false, body: null },
  // (the shoulders: the right, and the left with both hands on the weapon,
  // twoHands)
  sl: new THREE.Vector3(),
  two: { s: null, min: 0, max: 0, from: 0, to: 0 },
  body: { yaw: 0, fwd: 0, side: 0, drop: 0, lean: 0 },
};
HP.two.s = HP.sl;
// Two of a blow's hands and blades (strike.js solveStrike's) `w` of the way
// from `a` to `b`, into `out`: the hand along the line between, the blade
// turned between (b's if they point apart), where it lands along it and
// slides in the hand between.
function mixStrike(out, a, b, w) {
  out.hand.lerpVectors(a.hand, b.hand, w);
  out.blade.lerpVectors(a.blade, b.blade, w);
  if (out.blade.lengthSq() < 1e-8) out.blade.copy(b.blade);
  out.blade.normalize();
  out.s = a.s + (b.s - a.s) * w;
  out.slide = (a.slide || 0) + ((b.slide || 0) - (a.slide || 0)) * w;
  out.way = a.way + (b.way - a.way) * w;
  out.near = w < 0.5 ? a.near : b.near;
  return out;
}
const TMP_POSE = armPose();
const GUARD = armPose();
// how far apart two poses are (rad): the most the arm, the wrist or the
// torso turns between them
const poseTurn = (p0, p1) => Math.max(p0.q.angleTo(p1.q), Math.abs(p0.wrist - p1.wrist), Math.abs(p0.twist - p1.twist), Math.abs(p0.pitch - p1.pitch));
// (and how far a bone of the arm turns in the world between them, at most:
// the arm's turn on top of the torso's, easeFrom)
const easeTurn = (p0, p1) => Math.max(p0.q.angleTo(p1.q) + Math.abs(p0.twist - p1.twist) + Math.abs(p0.pitch - p1.pitch), Math.abs(p0.wrist - p1.wrist));

// A bowstring's holder (models.js stringGeo) spanning from `a` to `b` (in its
// parent's space).
function span(h, a, b) {
  const d = SG.d.subVectors(b, a);
  const len = d.length();
  h.position.copy(a);
  h.quaternion.setFromUnitVectors(Z, d.divideScalar(len || 1));
  h.scale.set(1, 1, Math.max(len, 1e-3));
}
// Turn a part of a rig (its rotation, or its quaternion to `q`) only if that
// changes it: each turn works out the other of the two (three.js keeps them
// in step), most of the cost of posing a rig, and a man standing or holding
// a guard keeps most of his.
function turnTo(o, x, y, z) {
  const e = o.rotation;
  if (e._x !== x || e._y !== y || e._z !== z) turnNow(o, e, x, y, z);
}
// (as rotation.set does it: whatever it was, but not again for the very
// same angles, signs of 0 and all; and about its x alone, the rest as they
// are, as rotation.x =)
function turnSet(o, x, y, z) {
  const e = o.rotation;
  if (!same(e._x, x) || !same(e._y, y) || !same(e._z, z)) turnNow(o, e, x, y, z);
}
const same = (a, b) => a === b && (a !== 0 || 1 / a === 1 / b);
const turnX = (o, x) => turnSet(o, x, o.rotation._y, o.rotation._z);
// (The rotation `e` of `o` set, and its quaternion worked out as three.js's
// Quaternion.setFromEuler works it out for the orders the rigs use, XYZ and
// YXZ, step by step, the same to the last bit, into three.js's own fields
// `_x`.. as it writes them: not through rotation.set, its callback, the
// switch on the order and the getters, for every part of every soldier
// turned every frame; on the lowest preset that round was some 15 % of the
// time spent posing. An angle of 0 has the cosine 1 and its own sine.)
function turnNow(o, e, x, y, z) {
  const order = e._order;
  if (order !== 'XYZ' && order !== 'YXZ') {
    e.set(x, y, z);
    return;
  }
  e._x = x;
  e._y = y;
  e._z = z;
  const hx = x / 2;
  const hy = y / 2;
  const hz = z / 2;
  const c1 = hx === 0 ? 1 : Math.cos(hx);
  const c2 = hy === 0 ? 1 : Math.cos(hy);
  const c3 = hz === 0 ? 1 : Math.cos(hz);
  const s1 = hx === 0 ? hx : Math.sin(hx);
  const s2 = hy === 0 ? hy : Math.sin(hy);
  const s3 = hz === 0 ? hz : Math.sin(hz);
  const q = o.quaternion;
  if (order === 'XYZ') {
    q._x = s1 * c2 * c3 + c1 * s2 * s3;
    q._y = c1 * s2 * c3 - s1 * c2 * s3;
    q._z = c1 * c2 * s3 + s1 * s2 * c3;
    q._w = c1 * c2 * c3 - s1 * s2 * s3;
  } else {
    q._x = s1 * c2 * c3 + c1 * s2 * s3;
    q._y = c1 * s2 * c3 - s1 * c2 * s3;
    q._z = c1 * c2 * s3 - s1 * s2 * c3;
    q._w = c1 * c2 * c3 + s1 * s2 * s3;
  }
}
// (And the other way: the quaternion copied, its rotation worked out as
// three.js's Euler.setFromQuaternion works it out, Matrix4.compose's terms
// of a scale of 1 and then setFromRotationMatrix, step by step, the same to
// the last bit, not through copy's callback.)
function quatTo(o, q) {
  const p = o.quaternion;
  const x = q._x;
  const y = q._y;
  const z = q._z;
  const w = q._w;
  if (p._x === x && p._y === y && p._z === z && p._w === w) return;
  const e = o.rotation;
  const order = e._order;
  if (order !== 'XYZ' && order !== 'YXZ') {
    p.copy(q);
    return;
  }
  p._x = x;
  p._y = y;
  p._z = z;
  p._w = w;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  const m11 = 1 - (yy + zz);
  const m22 = 1 - (xx + zz);
  const m33 = 1 - (xx + yy);
  const m13 = xz + wy;
  const m23 = yz - wx;
  if (order === 'XYZ') {
    e._y = Math.asin(Math.max(-1, Math.min(1, m13)));
    if (Math.abs(m13) < 0.9999999) {
      e._x = Math.atan2(-m23, m33);
      e._z = Math.atan2(-(xy - wz), m11);
    } else {
      e._x = Math.atan2(yz + wx, m22);
      e._z = 0;
    }
  } else {
    e._x = Math.asin(-Math.max(-1, Math.min(1, m23)));
    if (Math.abs(m23) < 0.9999999) {
      e._y = Math.atan2(m13, m33);
      e._z = Math.atan2(xy + wz, m22);
    } else {
      e._y = Math.atan2(-(xz - wy), m11);
      e._z = 0;
    }
  }
}

const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

// a fall to the ground takes this long (s)
const FALL_TIME = 0.8;
// the ways of lying (character.js LIE) after a fall on the back: on the back
// or on a side; on the face: on the face or on a side. (A long stiff skirt,
// the mail look's surcoat, does not lie on the back with a knee up: its hem
// would stand up off the knee as a sheet. SkinnedHuman.longSkirt)
const BACK_LIES = [0, 1, 3];
const BACK_LIES_SKIRT = [0, 3];
const FACE_LIES = [2, 3];
// how far a falling body turns, at most, to fall straight away from the blow
const FALL_TURN = 0.7;
// A rider's fall (rideRoot): his saddle's pitch and roll gone in RIDE_LEVEL
// s; rolled over RIDE_ROLL rad by the time he touches the ground, by the
// power RIDE_ROLL_POW of the time (his legs, about his pelvis, would swing
// in under the horse running on from under him were he rolled faster at
// first: his trunk leans out from his hips at once instead, RIDE_LEAN,
// rideLean); into the frame he lies in from RIDE_TURN[0] s before he
// touches it to [1] of his time on it
const RIDE_LEVEL = 0.15;
const RIDE_LEAN = [0.35, 0.15];
const RIDE_ROLL = 1.45;
const RIDE_ROLL_POW = 1.4;
const RIDE_TURN = [0.05, 0.6];
const RIDE_DOWN = 0.12;
// (the procedural body lies as it will this long after he touches the
// ground: lowFall)
const RIDE_LOW = 0.15;
// (the procedural rider's legs, lowRideLegs: the far one turned to [0]
// forward and [1] out to its side, up over the horse's back, by [2] s, then
// down to how it lies from [3] s before he touches the ground to [4] s
// after, or from [5] s before as the horse goes out of its reach (falls.js
// legReach, eased: it need not stay up over it, and comes down as he does,
// not after he lies); the near one to [0] forward and [1] out, down off it,
// by [2] s, to how it lies as his frame turns to the one he lies in
// (RIDE_TURN_LOW); his
// feet and hands no lower than LOW_CLEAR m over the ground (lowAbove), the
// leg's sole and the hand this far from their roots, m)
const LOW_FAR = [-0.5, 1.6, 0.26, 0.1, 0.3, 0.5];
const LOW_NEAR = [-0.35, 0.15, 0.25];
const LOW_CLEAR = [0.06, 0.04];
const LOW_SOLE = 0.9;
// (the procedural leg's knee this far down it, the model's m: halfway to its
// sole; lyingPoints, riseKnees)
const LOW_KNEE = 0.45;
// (each procedural leg pointing no higher than LOW_LEG_UP rad over the level
// towards the horse, in the upright plane across its way, as he rolls over
// onto his side while the horse is within its reach, LOW_LEG_LOW once out
// of it: lowLevel; out of the procedural horse that runs on,
// LOW_LEG_HORSE m off its body: lowOut, falls.js legOutOfHorse; and room for
// each leg's pieces against the parts of either horse, legs0)
const LOW_LEG_UP = 0.8;
const LOW_LEG_LOW = 0.55;
const LOW_LEG_HORSE = 0.12;
const LEGS0 = 3 * Math.max(ITEM_HORSE.length, LOW_ITEM_HORSE.length);
const LOW_HAND = 0.6;
// (and his frame turns to the one he lies in from RIDE_TURN_LOW[0] s before
// he touches the ground to [1] of his time on it: the procedural body's
// limbs are stiff)
const RIDE_TURN_LOW = [0.35, 0.25];
// (his head: this high up his body as he stands, and no lower than [1] over
// the ground: m, the model's)
const RIDE_HEAD = [1.6, 0.1];
// The procedural thrown rider (the lowest preset: no knees), his frame's
// keys as the realistic body's (character.js THROWN_FRAME): [pitch forward,
// turn about his length to the side he goes to, lean out to it (rad), the
// moment (1 ts, 2 tl, 3 te, 4 THROW.time), s after it]: thrown, pitched
// forward over the braking horse's neck, into the air head first, his near
// shoulder down by the landing, flat on that side a moment after, rolled
// onto his chest as he slides to rest, up by turning all of him upright
// about his pelvis; slid off, leaning out over its side, down onto his feet
// astride (bent over at the hips: LOW_THROWN_POSE), up. His pelvis' offset
// off his path as last shown in the saddle gone in THROWN_EASE s at least.
const LOW_THROWN_FRAME = [
  [[0.35, 0.1, 0.08, 1, 0.08], [1.6, 1.2, 0, 2, 0], [Math.PI / 2 - 0.25, Math.PI / 2, 0, 2, 0.12], [Math.PI / 2 - 0.2, 0, 0, 3, -0.08], [0, 0, 0, 4, 0]],
  [[0.1, 0, 0.3, 1, 0.08], [0.1, 0, 0.05, 2, 0], [0.05, 0, 0, 3, 0], [0, 0, 0, 4, 0]],
];
// (his pelvis over the ground from his landing on: [m, times his height; -2
// standing, -3 as he lands (the plan's height; slid off, LOW_THROWN_SLOW),
// the moment, s after it]: on his side, on his chest; slid off, astride)
const LOW_THROWN_HIGH = [
  [[-3, 2, 0], [0.22, 2, 0.08], [0.24, 3, -0.08], [-2, 4, 0]],
  [[-3, 2, 0], [-3, 3, 0], [-2, 4, 0]],
];
const LOW_THROWN_SLOW = 0.84;
// (his landing cushioned from LOW_THROWN_LAND[0] s before it to [1] s after:
// from the air's height and speed onto the ground's)
const LOW_THROWN_LAND = [0.08, 0.06];
// The procedural thrown rider's limbs and trunk at the keys of his throw
// (LOW_THROWN_KEYS), for the side he goes to his left (mirrored for his
// right): the torso and the head turned (rad: forward, to his left, leant to
// his left, as turnTo), each arm's way from its shoulder and the way the
// hand's +z (what it holds) leans to [x, y, z, hx, hy, hz] (the torso's
// space), each leg's turn back and out to its side (rad), the near one (on
// the side he goes to) and the far: in the air his arms out ahead of his
// head to the ground, his legs trailing; on his side, the lower arm ahead
// of his head, the upper one braced on the ground before his chest, legs
// together; on his chest pushing up off it, his head up; slid off, the
// near arm down to the ground, astride bent over; then his living pose.
const LOW_THROWN_POSE = {
  air: { torso: [-0.15, 0, 0], neck: [-0.45, 0, 0], arm_n: [0.15, 0.75, 0.65, 0, -0.3, -1], arm_f: [-0.15, 0.75, 0.65, 0, -0.3, -1], leg_n: [0.25, 0.06], leg_f: [0.15, 0.12] },
  side: { torso: [0, 0, 0], neck: [-0.15, 0, 0.25], arm_n: [0.35, 0.8, 0.5, 0, 1, -0.3], arm_f: [0.55, 0, 0.85, 0, 1, -0.3], leg_n: [0.12, 0.02], leg_f: [0.08, -0.02] },
  chest: { torso: [-0.25, 0, 0], neck: [-0.55, 0, 0], arm_n: [0.3, 0.15, 1, 0, 1, 0], arm_f: [-0.3, 0.15, 1, 0, 1, 0], leg_n: [0.1, 0.05], leg_f: [0.1, 0.05] },
  slowOut: { torso: [0.2, 0, 0.25], neck: [0, 0, -0.2], arm_n: [0.6, -0.6, 0.5, 0, 0.3, 1], arm_f: [-0.3, 0.2, 0.9, 0, 0.3, 1], leg_n: [-0.32, 0.28], leg_f: [0.3, 0.3] },
  slowBent: { torso: [0.55, 0, 0], neck: [-0.35, 0, 0], arm_n: [0.35, -0.7, 0.6, 0, 0.3, 1], arm_f: [-0.3, -0.7, 0.6, 0, 0.3, 1], leg_n: [-0.32, 0.28], leg_f: [0.3, 0.3] },
};
// (the keys in turn: which, the moment, s after it; from as he was shown as
// the throw began to the first, the last his living pose)
const LOW_THROWN_KEYS = [
  [['air', 2, -0.1], ['side', 2, 0.1], ['chest', 3, -0.08], ['live', 4, 0]],
  [['slowOut', 2, -0.05], ['slowBent', 3, 0], ['live', 4, 0]],
];
// (his legs kept no lower than LOW_CLEAR[0] over the ground, down to this
// as he stands up: a standing man's soles on a slope, m; how fast they turn
// at most, thrown or dead in a throw, rad/s: 0.28 rad in a 30 Hz frame (his
// arms dead in a throw, LOW_ARM_RATE); his
// shield's grip this far down his left arm from the shoulder, m; what he
// holds kept LOW_ITEM m over the ground; his shoulders' and hips' balls
// (their middles) LOW_JOINT m)
const LOW_STAND_CLEAR = -0.02;
// (dead in his throw, his legs: from as high as they were kept in it to
// LOW_CLEAR[0] over LOW_CLEAR_IN s; kept up to LOW_AHEAD m higher before
// their turn's limit (they rise as it comes nearer, not at once as it is
// there: no higher than they have been since he died), and no lower than
// LOW_SLACK m under that after it)
const LOW_CLEAR_IN = 0.4;
const LOW_AHEAD = 0.25;
// (his arms on their way from as they were in the saddle this long before
// he leaves it, s)
const LOW_ARMS_IN = 0.1;
// (dead in his throw as he lands or after, his root on as it went, slowing
// to rest over this long, s: thrownDeadTime)
const THROWN_ON = 0.12;
// (dead in his throw before te (Agent.thrownFallRoot): his root on at the
// speed and spin it was last shown with (throwStart.shown), and through
// each change of speed of the throw he is dead in after that (as he leaves
// the saddle, ts; as he lands, tl: thrownCarryStart) without a break: the
// change `dv` (m/s; rad/s for the spin) cancelled at once and given back as
// dv u e^(-u/T) after it (u s: carryOf; his body behind its path, then back
// on it), T no shorter than THROWN_CARRY_IN[0] s nor than gives it back at
// no more than [1] m ([2] rad) in a 1/60 s frame (carryTime: the plan's 3
// cm and 3 degrees a frame, with room for the throw's own); a change under
// [3] m/s ([4] rad/s) left as it is; the speed looked at over [5] s; all of
// it gone as he lies, by the end of his fall)
const THROWN_CARRY_IN = [0.06, 0.018, 0.04, 0.15, 0.15, 1e-3];
// (the share of a change given back u s after it, over T: u e^(-u/T))
const carryOf = (u, T) => (u > 0 ? u * Math.exp(-u / T) : 0);
// (how long a change of `dv` is given back over: THROWN_CARRY_IN, at most
// `most` a frame)
const carryTime = (dv, most) => Math.max(THROWN_CARRY_IN[0], (2 * dv) / (most * 3600));
// (Agent.thrownCarryStart's and thrownCarry's scratch: the throw replayed
// into a and b, its speed and spin)
const TC = {
  a: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
  b: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
  v: new THREE.Vector3(),
  e: new THREE.Vector3(),
  p: new THREE.Vector3(),
  w: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pv: new THREE.Vector3(),
  P: new THREE.Vector3(),
};
// (the turn from qa to qb over dt s as a speed of turn about the world's
// axes, rad/s: into out)
function spinOf(qa, qb, dt, out) {
  const dq = TC.q.copy(qa).invert().premultiply(qb);
  if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
  const sn = Math.hypot(dq.x, dq.y, dq.z);
  return sn > 1e-9 ? out.set(dq.x, dq.y, dq.z).multiplyScalar((2 * Math.atan2(sn, dq.w)) / sn / dt) : out.set(0, 0, 0);
}
// (dead on his hands and knees or getting up from his throw (Agent.
// riseRoot): his body carried on from as it was last shown, slowing evenly
// to rest, over no longer than it takes at RISE_COAST[0] m/s/s, nor [1] s,
// and no farther than his head rising RISE_SHOWN[0] m and his trunk
// pitching up [1] rad (a body killed does not get up): a fast one stopped
// within a frame or two, as little of a break as that leaves)
const RISE_COAST = [80, 0.12];
const RISE_SHOWN = [0.025, 0.06];
// (dead on the ground in his throw, his root going on so: his pelvis risen
// over the ground no more than this over the lowest it has been since he
// died, or since he landed if he died before that (m), eased in (softUp):
// the living throw's push up onto his hands and knees not carried on: a
// dead body does not sit up; Agent.thrownReplay)
const THROWN_DEAD_UP = 0.02;
const softUp = (x, c) => (x > 0 ? c * (1 - Math.exp(-x / c)) : x);
const LOW_SLACK = 0.07;
const LOW_LEG_RATE = 8.4;
// (dead in his throw, a leg moved on no farther than keeps it out of the
// dying horse, the share found in this many halvings: lowDeadLegOut)
const LOW_DEAD_HALVES = 6;
// (and only with his poses no farther apart than [1] s as he died (poseGap):
// this body is posed every frame (Battle.frame: 0.05 s at the most), so at 30
// fps and more; the realistic body's, character.js DEAD_NEAR[1]. His limit,
// decided as he died (lieRig): [0] if his poses came no farther apart than
// that (40 fps and more), else [1]. His legs let go for good at the second
// frame in a row longer than his limit (with his limit [1], than
// LOW_DEAD_LONG); a frame late alone held as any, the horse's push out of
// itself in a frame no more than in one [0] s long, whatever his limit. Let
// go at the first frame longer (step 8 part 6 as first made), the dying horse
// rolled onto the leg as it fell from where the horse had held it: one 33 ms
// frame in eight at 60 Hz, 419 of 2916 deaths in the horse, up to 27 cm (70
// over 14 cm; 8567cce, held, 271, 13.8 cm; 568b0b8, never held, 479, 13.9
// cm); one 50 ms frame in eight, up to 31 cm (here 13.9); held through it
// with its whole frame's push, a leg posed every frame until he died and
// every second and fourth frame since was turned up then and dropped the next
// (an ankle up 12 cm and down 13). Held only at 40 fps and more (step 8 part
// 6), at 30 fps his far leg went through the procedural horse's barrel for
// 0.1 to 0.2 s, as on 568b0b8 (210 of 1458 deaths past the horse rule, up to
// 13.9 cm before te; here 139, 9.8 cm; killed in his throw's first step, his
// far leg held up where the horse's neck or barrel came into it, 30 of 54, 12
// over 10 cm, up to 18.4 cm; not held, 36, 24, 12.7 cm; 8567cce, 12, 1, 15.6
// cm). [1] for all, a body posed every frame until he died held on through 33
// ms poses since: posed every step until he died and 2 and 4 steps apart
// since, his legs flicking in 14 of 2916 deaths (here and 568b0b8: 5), and
// after 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2 steps in turn in 24 (5), for 192 and
// 272 past the horse rule (here 328 and 383; 8567cce, 139 and 202); as first
// tried (step 8 part 7: a whole pose's push, no LOW_DEAD_RISE), 47 of 2862
// deaths before te with an ankle up and down over 10 cm in a pose and the
// next, up to 18.6 cm, and 13 legs flicking. At 60 Hz the two limits hold
// alike (LOW_DEAD_LONG, LOW_DEAD_RISE_DT; before them [1] put 30 more of 2916
// deaths past the rule). Pushed at 30 fps a whole pose's turn (LOW_LEG_RATE),
// a leg the horse rolled into was put back as posed, inside its barrel
// (lowDeadLegOut: no push out less deep), up to 18 cm past the rule, and more
// ankles dropped over 15 cm in a 60 Hz frame (15 of 1458 deaths before te, up
// to 17.7 cm; 568b0b8, 12, 16.0))
const LOW_DEAD_NEAR = [0.025, 0.035];
// (held with his limit LOW_DEAD_NEAR[1], a frame counted long for the
// let-go (lieRig) only if longer than this, s: a frame of 25 fps (40 ms)
// and longer, a rate that body is not held at (LOW_DEAD_NEAR[1]). Let go at
// the second frame in a row longer than 35 ms (step 8 part 7 as first made),
// on a 240 Hz screen at about 28 fps (33 and 37.5 ms frames, two of each in
// turn) the dying horse rolled onto his far leg as it fell from where the
// horse had held it: 1672 of 11664 deaths past the horse rule, up to 16.8
// cm before te, 44 there and 243 of 432 killed in his throw's first step
// over 14 cm (bfb06a3, never held: 1677, 14.0 cm, 5 and 4; here 1581, 14.0
// cm, 3 and 30, and one death with his legs flicking). Held on through 40
// and 42 ms frames too (45 ms), his frame rate falling to 25 or 24 fps as he
// died, his legs flicked in 15 to 18 deaths of 5832 to 7290 (let go, none
// or one); falling to 26.7 fps (37.5 ms), as here, in 7 of 11664 (let go,
// none))
const LOW_DEAD_LONG = 0.039;
// (held with his limit LOW_DEAD_NEAR[1], a leg's sole rising over the
// ground no faster than this, m/s: lowLegRise. Pushed up out of the horse as
// his body fell on, or kept as high as his body flew down a slope, an ankle
// went up over 10 cm over the ground in a pose and down over 10 cm the next:
// at 30 fps in 2 of 1458 deaths, every second 60 Hz step in 3 of 2916, at an
// uneven 30 fps in 7 of 5832, up to 11 cm (thrown.mjs; 568b0b8: none).
// Posed every frame at 40 fps and more, as step 8 part 6 left it: a held
// ankle rises up to 12 cm a 60 Hz frame there, its poses too near together
// for that to show as a kick)
const LOW_DEAD_RISE = 2;
// (and that only on a pose longer than this, s: not at 60 Hz. Kept there
// too (step 8 part 7 as first made), a body whose poses came 25 to 35 ms
// apart as he died and every 60 Hz step since (uneven frames: one late now
// and then) had his held leg kept 3.8 cm lower by it, the horse rolled into
// it and the shortest way out of it turned it down: his sole down 9.4 cm
// against his hip in a 60 Hz frame (here 8.7; tests/thrown.test.js, 9.5 at
// the most). Not kept at 25 ms (uneven 30 fps frames), a sole went up 13.5
// cm in such a pose and down 12.0 the next)
const LOW_DEAD_RISE_DT = 0.02;
const LOW_ARM_RATE = 9;
const LOW_ITEM = 0.01;
const LOW_JOINT = 0.12;
const THROWN_EASE = 0.06;
// (his root's speed off his path as he rode, carried on as its offset eases
// out: taken over his last frame in the saddle, all of it if that was no
// longer than THROWN_CARRY[0] s, none from [1] s (over a longer frame his
// speed is too far behind the turn of his bob in the saddle), at most [2]
// m/s; his path's own speed over [3] s)
const THROWN_CARRY = [1 / 60, 1 / 30, 2, 1e-3];
// (the procedural body's lift off the ground (lowThrownLimbs) let down no
// faster than this, m/s: no break in his root's speed as he dies, the lift
// kept then)
const LOW_LIFT_DOWN = 0.6;
// (thrown up over the back of the horse that runs on from under him, as it
// is drawn: his pelvis a ball of this radius, m: falls.js overHorse; the
// realistic body on horse.glb, the procedural one on the procedural horse)
const RIDE_OVER = [0.22, 0.24];
// (and thrown up at least this fast, m/s: the realistic body [0]; the
// procedural one off the horse that runs on [1], his far leg kept out of it
// by its turn as much as by the lift (lowOut, lowLevel: thrown up no more
// than that needs, he topples over off it rather than rising over it); and
// off one killed under him [2], his far thigh off its back as it falls (a
// saddle fall off a dead horse: falls.js planSaddleFall's `dead`, which only
// tests take now))
const RIDE_OVER_LEAST = [0.6, 0.6, 1.5];
// (and his elbows and hands balls of this radius, m; the procedural body's
// far knee as it comes over the croup [out to its side, up, ahead of his
// pelvis, radius, m; the parts of falls.js LOW_HORSE_BACK it keeps out of:
// the hindquarters], as LOW_FAR swings it; the realistic body's far leg
// bends over the back: none)
const RIDE_OVER_ARM = 0.06;
const ALL_PARTS = 0xff;
// (rideBalls' own)
const RB = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), m: new THREE.Matrix4() };
const RIDE_OVER_FAR = [null, [0.3, -0.05, -0.2, 0.05, 1 << 2]];
// a hand or foot the ground under which is this much (m) farther below or
// above the plane he lies on than his hands and feet follow it
// (character.js GROUND_FOLLOW) is over a drop or in a bank (fallHeading)
const LIMB_SLACK = 0.03;
// turned farther round in these steps (rad), if he would lie over a drop,
// up a wall or across a sharp bend of the ground that way (a sample farther
// off the fitted plane than FALL_BEND m: natural ground stays within 7 cm),
// or on ground sloping more than FALL_TILT (rad) from where he stood or
// steeper than any natural ground (grips.js STEEPEST: the banks between the
// plateau and the ramp) (his pelvis landing as far from his feet as the way
// he will lie has it: LIE[].reach)
const FALL_STEP = 0.35;
const FALL_BEND = 0.08;
const FALL_TILT = 0.3;
// with his back to a wall (his feet in it as he lies) he lands this much
// farther from it (m)
const FALL_PUSH = 0.4;
// Dead on his hands and knees or getting up from his throw (from te to its
// end: Agent.riseAt), he falls on his face, forward, the way his body faces
// in it (the throw's heading), whoever struck him; turned off what is
// ahead no farther round than RISE_TURN (rad: past it he would tip over
// backwards; by fallHeading's FALL_STEP steps, 1.4 rad at most), and on his
// face whichever way his body faced as he died; his pelvis lying RISE_REACH[0] of his height ahead of where it
// is on his hands and knees, [1] over his knees as he has kneeled up (by
// te + RISE_REACH[2] s; slid off, on his knee from te), LIE's reach as he
// stands (Agent.lieReach; from the moments of character.js THROWN_FRAME
// and THROWN_HIGH as they are, not following a change of them); where a
// lie that far ahead is over something, where he is (he folds up where he
// kneels); his fall RISE_FALL[0] s long from his hands and knees, [1]
// standing.
const RISE_TURN = Math.PI / 2;
const RISE_REACH = [0.1, 0.35, 0.3];
const RISE_FALL = [0.55, 0.8];
// Where a body will lie, about (Agent.lieSketch): points along his trunk
// (m up the model from its feet), then his wrists and ankles (LIE's). A
// point of his within CORPSE_CLEAR m of one of a body lying there already
// (its feet within CORPSE_NEAR m of his) is over it: he turns to lie over
// fewer of them, no farther round than CORPSE_TURN (rad) from the way he
// falls (Agent.fallHeading).
const SKETCH_TRUNK = [0.35, 0.65, 0.95, 1.2, 1.45, 1.65];
const SKETCH_LIMBS = ['arm_l', 'arm_r', 'leg_l', 'leg_r'];
const SKETCH = new Float64Array(2 * (SKETCH_TRUNK.length + SKETCH_LIMBS.length));
const CORPSE_CLEAR = 0.35;
const CORPSE_NEAR = 4;
const CORPSE_TURN = 1.05;
// (fallHeading: pushed off a wall by none or FALL_PUSH; a rider not; the
// trees and rocks within LIE_LOOK m of where a rider lies, his points
// LIE_CLEAR m off their trunks)
const PUSHES = [0, FALL_PUSH];
// (dead getting up: as far, folded up where he is (null: his reach taken
// back), pushed)
const RISE_PUSHES = [0, null, FALL_PUSH];
const NO_PUSH = [0];
const NONE = [];
const LIE_LOOK = 4;
const LIE_CLEAR = 0.1;
// a thing he drops falls to the ground in this long, at least and at most
// (s); and stays this far above it while it falls (m)
const DROP_TIME = [0.25, 0.6];
const DROP_CLEAR = 0.01;
// (the points of the bodies by him and what they let fall that a thing he
// drops keeps clear of: within this of the middle of his body, m)
const DROP_REACH = 3.2;
// (a rider's: they fall in this long at least, and no later than this long
// after he touches the ground, s; and keep this far off the dead horses
// lying by him, m: falls.js inDeadHorse)
const RIDE_DROP = [0.25, 0.1, 0.05];
// (and their middles this far off the horse he fell from as they fall with
// him, m: its bob and pitch at a gallop, horse.js GAITS; or no deeper in it
// than as he let go: falls.js outOfHorse)
const RIDE_DROP_HORSE = 0.1;
// (and the whole of each kept out of it too, falls.js itemOutOfHorse: a
// long thing's length, one no wider than ITEM_THIN m, a flat one's edges, a
// shield's; out of the horse's body and out of where its legs go,
// LEN_HORSE, off it to the side his path takes him to, ITEM_CLEAR m off it:
// more than its middle, the ends of the horse, its croup, neck and head,
// rising and falling further than its middle with its bob and pitch at a
// gallop, which falls.js horseFrame leaves out; the way it was moved,
// ITEM_SHIFT)
const ITEM_THIN = 0.25;
const ITEM_CLEAR = 0.16;
const LEN_HORSE = [...ITEM_HORSE, ...ITEM_LEGS];
const LOW_LEN_HORSE = [...LOW_ITEM_HORSE, ...LOW_ITEM_LEGS];
// (the procedural dying horse a dead thrown rider's legs keep out of: its
// body and thighs, and its neck and head (LOW_ITEM_LEGS's last three, as
// gauge.js LOW_HORSE_PARTS has them): lowDeadLegOut)
const LOW_DEAD_HORSE = [...LOW_ITEM_HORSE, ...LOW_ITEM_LEGS.slice(1)];
const ITEM_SHIFT = { x: 0, y: 0, z: 0 };
// (and back to its way, once out of it, this fast, m/s; pushed out of it
// no faster than ITEM_SLIDE, about a horse's gallop: rideItems, no thing
// jumping more than a hand's breadth or two in a frame; where it was before
// it was pushed, ITEM_WAS)
const ITEM_BACK = 3;
const ITEM_SLIDE = 14;
const ITEM_WAS = new THREE.Vector3();
const F = {
  q: new THREE.Quaternion(),
  q2: new THREE.Quaternion(),
  e: new THREE.Euler(),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  d: new THREE.Vector3(),
  m: new THREE.Matrix4(),
  m2: new THREE.Matrix4(),
  fit: {},
  at: { x: 0, y: 0, z: 0 },
};

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
// A limb's turn of the procedural rig as its way (where its -y points: d)
// and its twist about it (tw: from the shortest turn there from straight
// down), and back (legTurn); and a way between two, `w` of the way along
// the arc (legBetween, into d). On scratch (LEG).
const LEG = { d: new THREE.Vector3(), a: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Quaternion() };
// (whether the last Agent.lowAbove turned its limb: one that did not need
// not be asked again; how high its end is over the ground then, about (the
// model's m): kept here, not returned, so no number is boxed for it)
let lowTurned = false;
const LOW_HIGH = new Float64Array(1);
const DOWN = new THREE.Vector3(0, -1, 0);
// (lowOut's: a leg's root and sole in the world)
const LOWP = new Float64Array(6);
// (lowDeadLegIn's: a leg's hip, knee and ankle there; lowDeadLegOut's: the
// leg as posed this frame, and its ankle's way from its hip as last looked
// at)
const LOWP3 = new Float64Array(9);
const LOW_DL = { q: new THREE.Quaternion(), a: new THREE.Vector3() };
// (lowSoleOver's: a procedural leg's root in the world, its sole's way from
// there and the hips' turn; its own, as lowDeadLegOut reads its root and
// the hips' turn (F.a, F.q2) again after lowLegRise)
const LOW_SO = { a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion() };
function legWay(q, d) {
  d.copy(DOWN).applyQuaternion(q);
  const r = LEG.s.setFromUnitVectors(DOWN, d).invert().multiply(q);
  return 2 * Math.atan2(r.y, r.w);
}
function legTurn(d, tw, out) {
  return out.setFromUnitVectors(DOWN, d).multiply(LEG.s.set(0, Math.sin(tw / 2), 0, Math.cos(tw / 2)));
}
// (the procedural thrown rider's scratch: Agent.lowThrownLimbs and the rest)
const LT = {
  qa: new THREE.Quaternion(),
  qb: new THREE.Quaternion(),
  liveT: new THREE.Quaternion(),
  liveN: new THREE.Quaternion(),
  liveL: new THREE.Quaternion(),
  liveR: new THREE.Quaternion(),
  r: new THREE.Quaternion(),
  R: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  // (the world's own frame for liftItem: never changed)
  qi: new THREE.Quaternion(),
  zero: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  v4: new THREE.Vector3(),
  g: new THREE.Vector3(),
  e: new THREE.Euler(),
  m: new THREE.Matrix4(),
  pm: new THREE.Matrix4(),
  at: { x: 0, y: 0, z: 0 },
  legs: [null, null],
  // (Agent.thrownPelvisOver, thrownPivotAt: scratch)
  dp: new THREE.Vector3(),
  dv: new THREE.Vector3(),
};
// (Agent.lowArmClear: the shares of the way down along his side its arm is
// tried at; its scratch)
const LOW_ARM_SIDE = [0.25, 0.5, 0.75, 1];
const LAC = { w: new THREE.Vector3(), d0: new THREE.Vector3() };
// (the procedural head as drawn, models.js headGeo: its skull's middle
// LOW_HEAD[0] m up its neck, LOW_HEAD[1] m round with its hair and face,
// times his head's size (stature.js) and his height; dead, no deeper in the
// ground than LOW_HEAD[2] m: his neck turned up about its root for it,
// toward the upright, no more than LOW_HEAD[3] rad; as he will lie, eased
// in as LIE's head turn is, and as he comes down, that turn changing no
// faster than THROWN_DEAD_RATE: lowHead. LIE's head turns are the realistic
// body's, shared by its neck and head (SkinnedHuman.fall); on this body's
// one neck, from the top of its trunk, they swing the skull 0.185 m round:
// on his back up to 13 cm into the ground, on his side 7 (568b0b8). Its
// scratch.)
const LOW_HEAD = [0.185, 0.14, 0.01, 1.2];
const LH = { q: new THREE.Quaternion(), w: new THREE.Quaternion(), r: new THREE.Quaternion(), n: new THREE.Vector3(), d: new THREE.Vector3(), a: new THREE.Vector3(), c: new THREE.Vector3() };
// (riseRoot's scratch; the procedural head this far up its neck, m)
const RS = {
  q: new THREE.Quaternion(),
  q2: new THREE.Quaternion(),
  q3: new THREE.Quaternion(),
  p: new THREE.Vector3(),
  t: new THREE.Vector3(),
  h: new THREE.Vector3(),
  vh: new THREE.Vector3(),
  vp: new THREE.Vector3(),
};
const RISE_SKULL = 0.185;
// (riseStart: the sine of the trunk's lean from the upright no less than
// this, as its pitch's speed is taken from its rise: no blow-up near upright)
const RISE_LEAN = 0.3;
// (dead getting up, riseRoot: turned to the way he lies (fallHeading's) by
// this share of his fall, before he is far over; rolled about his length
// onto the side he lies on between these shares of it: as he comes down,
// not once he is down on his knees)
const RISE_YAW = 0.6;
const RISE_ROLL = [0, 0.7];
// (his pelvis to where it lies from this share of his fall on, times how
// upright he was: on his hands and knees at once)
const RISE_SETTLE = 0.45;
// (his pelvis over his knees as he kneels upright, m times his height (the
// model's: a thigh); up from that, his knees giving by this share of his
// fall; the procedural body's straight legs no knees to give: its pelvis
// let down only RISE_LOW_BUCKLE[0] of as far, by [1] of his fall, its legs
// turning out of the ground as it comes)
const RISE_KNEEL = 0.45;
const RISE_BUCKLE = 0.4;
const RISE_LOW_BUCKLE = [0.52, 1];
// (his pelvis looked at against the ground under it (riseRoot) once it is
// this near the height it lies at, m: the ground between him and where he
// lies is of his level, never so much higher)
const RISE_NEAR = 0.6;
// (his shield's face turned out this way as he holds it standing (x, z of
// the torso's space: SHIELD_POSE.idle's turn))
const LOW_SHIELD_OUT = [Math.sin(1), Math.cos(1)];
// (his shield kept out of the ground until this long before he is up, s:
// then as he holds it standing)
const LOW_SHIELD_LIVE = 0.15;
// (how high a procedural thrown rider's legs are kept over the ground `tt`
// s into his throw, m: LOW_CLEAR[0], coming to LOW_STAND_CLEAR as he stands
// up)
function lowThrowClear(p, tt) {
  return LOW_CLEAR[0] + (LOW_STAND_CLEAR - LOW_CLEAR[0]) * smoothstep(p.te, THROW.time, tt);
}
// (riseRoot's state, a death's: the time since he was last shown (s), how
// long his body is carried on (s; Dv < 0 not yet looked at: riseStart),
// whether it is at rest since (held), his trunk's length as he died (ax, in
// the rig root's own frame), how upright he was, how far and by what share
// of his fall his pelvis is let down (buckle, m; bspan), where it was (y0)
// and how far down it is (down, a share); where his legs are on the ground
// (knees), the rig's root's speed then in its own frame (v, m/s) and its
// turn (about axis, w rad/s), his turn (rad) and roll (rad) as he lies, his
// face down turned and rolled back by as much, his pelvis as he lies and no
// lower over the ground than (floor, m); the rig's root carried on (q0, r0;
// qi its turn undone) and his pelvis in it off where his legs are (pk))
function riseState() {
  return { c: 0, Dv: -1, held: false, ax: new THREE.Vector3(0, 1, 0), up: 0, buckle: 0, bspan: 1, y0: 0, down: 0, floor: 0, knees: new THREE.Vector3(), v: new THREE.Vector3(), axis: new THREE.Vector3(0, 1, 0), w: 0, turn: 0, roll: 0, face: new THREE.Quaternion(), p1: new THREE.Vector3(), q0: new THREE.Quaternion(), r0: new THREE.Vector3(), qi: new THREE.Quaternion(), pk: new THREE.Vector3() };
}
// (a rider dead in his throw `s` s into his fall (falls.js planThrownFall's
// `p`): the moment of the living throw his root is shown as at: on with it
// until he lands (or dies, after that), then slowing evenly to rest over
// THROWN_ON s: Agent.thrownFallRoot)
function thrownDeadTime(p, s) {
  const a = Math.max(p.t0, p.tl);
  if (p.t0 + s <= a) return p.t0 + s;
  const u = Math.min(p.t0 + s - a, THROWN_ON);
  return a + u - (u * u) / (2 * THROWN_ON);
}
function legBetween(d0, d1, w, d) {
  const th = Math.acos(clamp(d0.dot(d1), -1, 1));
  if (th < 1e-6 || w <= 0 || w >= 1) return d.copy(w >= 1 ? d1 : d0);
  const sn = Math.sin(th);
  const a = Math.sin((1 - w) * th) / sn;
  const b = Math.sin(w * th) / sn;
  return d.set(d0.x * a + d1.x * b, d0.y * a + d1.y * b, d0.z * a + d1.z * b).normalize();
}

// How many of the points `pts` (x, z, ...) are within CORPSE_CLEAR of one of
// those of the bodies `near` (each x, z, ...).
function crowding(pts, near) {
  const r2 = CORPSE_CLEAR * CORPSE_CLEAR;
  let n = 0;
  for (let i = 0; i < pts.length; i += 2) {
    let over = false;
    for (let b = 0; b < near.length && !over; b++) {
      const q = near[b];
      for (let j = 0; j < q.length; j += 2) {
        if ((pts[i] - q[j]) ** 2 + (pts[i + 1] - q[j + 1]) ** 2 < r2) {
          over = true;
          break;
        }
      }
    }
    if (over) n++;
  }
  return n;
}

// The body in a blow (strike.js blowBody): his pelvis' turn (rad), its
// move ahead, to his left and down (m).
const bodyPose = () => ({ yaw: 0, fwd: 0, side: 0, drop: 0, lean: 0 });
function copyBody(out, b) {
  out.yaw = b.yaw;
  out.fwd = b.fwd;
  out.side = b.side;
  out.drop = b.drop;
  out.lean = b.lean;
  return out;
}
// (the body the pose of a hit was worked out for, off the one it lands
// with by more than this, rad or m: worked out anew)
const BODY_SAME = 0.01;
// (a rider's lean as his blow lands, off the one its pose was worked out
// for by more than BODY_SAME rad)
const leanOff = (a, b) => Math.abs(a.a - b.a) > BODY_SAME || (a.a > 0 && Math.abs(a.x * b.z - a.z * b.x) * a.a > BODY_SAME);
const bodyOff = (a, b) => Math.abs(a.yaw - b.yaw) > BODY_SAME || Math.abs(a.fwd - b.fwd) > BODY_SAME || Math.abs(a.side - b.side) > BODY_SAME || Math.abs(a.drop - b.drop) > BODY_SAME;
// a new action eases the body in a blow from the one shown (Agent.bodyNow):
// its turn no faster than [0] rad/s, its move than [1] m/s, a rider's lean
// than [2] of it a second on average, over
// BODY_TIME[0] s at least and [1] at most; not if it is within BODY_STILL
const BODY_EASE = [3, 0.6, 3];
const BODY_TIME = [0.08, 0.45];
const BODY_STILL = 1e-3;
// the low graphics' rig in a blow (Agent.lowBody): its leg (no knee) made
// no shorter than [0] of itself and no longer than [1] to reach its foot;
// the leg's length to the ankle (models.js LEG_ANKLE); the torso turned no
// farther than stance.js SPINE_MOST from the hips
const LOW_LEG = [0.9, 1.06];
const LOW_TWO_HIPS = 0.5;
// (the low graphics' right arm turned towards the left shoulder, or away
// from it, for the left hand to reach the handle: Agent.lowPull, rad at
// most; found to within LOW_PULL / 2^PULL_STEPS; not within LOW_PULL_NEAR s
// of a hit (before it, after it), coming in over as long again; into a
// bounce or a stun over LOW_PULL_IN s)
const LOW_PULL = 0.6;
const PULL_STEPS = 6;
// (from the last frame's pull: within this of it, rad, found in so many
// steps to about as near as PULL_STEPS find it)
const PULL_NEAR = 0.04;
const PULL_WARM = 2;
const LOW_PULL_NEAR = [0.05, 0.1];
const LOW_PULL_IN = 0.4;
const LOW_PULL_Q = new THREE.Quaternion();
// (lowPullAt's terms: the grip along the arm, the wrist's turn, the second
// hand's places on the handle (secondFor's, over his height: from, to,
// want; n of them), a point and a way)
const PULL = { hy: 0, ws: 0, wc: 1, n: 0, from: [0, 0, 0, 0], to: [0, 0, 0, 0], want: [0, 0, 0, 0], p: new THREE.Vector3(), d: new THREE.Vector3() };
const LOW_PULL_Q0 = new THREE.Quaternion();
const LOW_PULL_V = new THREE.Vector3();
const LOW_PULL_V2 = new THREE.Vector3();
const LOW_PULL_AXIS = new THREE.Vector3();
const LOW_LEG_LEN = Math.hypot(LEG_ANKLE[1], LEG_ANKLE[2]);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const LOW_Q = new THREE.Quaternion();
// (the hips' rest turn: lieRig)
const IDENTITY_Q = new THREE.Quaternion();
const LEAN_Q = new THREE.Quaternion();
const LEAN_AXIS = new THREE.Vector3();
// A rider's lean in a blow at a man on foot (Agent.riderLean): as far as
// RIDER_LEAN[0] of the angle down from his shoulder to where the blow lands
// on him (RIDER_AIM of his height over his feet), RIDER_LEAN[1] rad at most;
// towards him, his way ahead counted RIDER_AHEAD as much as his way to the
// side (a rider leans out over his horse's flank, not onto its neck). His
// hips turned in the saddle RIDER_SEAT of his torso's turn (SEAT_TURN at
// most). A couched lance: bent forward COUCH_LEAN rad, eased over
// COUCH_TIME s.
const RIDER_LEAN = [0.7, 0.6];
const RIDER_AIM = 1.4;
const RIDER_AHEAD = 0.4;
const RIDER_SEAT = 0.4;
const COUCH_LEAN = 0.25;
const COUCH_TIME = 0.3;
// (the turn of Euler angles in the order YXZ, into `q`, from the half
// angles' cosines and sines: three.js's terms)
function halvesYXZ(q, c1, s1, c2, s2, c3, s3) {
  return q.set(s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3);
}
// (from the angles)
function eulerYXZ(q, x, y, z) {
  return halvesYXZ(q, Math.cos(x / 2), Math.sin(x / 2), Math.cos(y / 2), Math.sin(y / 2), Math.cos(z / 2), Math.sin(z / 2));
}
// (from the angles' cosines and sines (within half a turn), the half
// angles' cosines and sines from them)
const half = (c) => Math.sqrt(Math.max(0, (1 + c) / 2));
const halfSin = (c, s) => (s < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (1 - c) / 2));
function legQuat(q, cx, sx, cy, sy, cz, sz) {
  return halvesYXZ(q, half(cx), halfSin(cx, sx), half(cy), halfSin(cy, sy), half(cz), halfSin(cz, sz));
}

let nextAgentId = 1;

export class Agent {
  constructor(battle, opts) {
    this.battle = battle;
    this.id = nextAgentId++;
    this.team = opts.team;
    this.key = opts.key;
    this.troopId = opts.troopId || null;
    this.isPlayer = !!opts.isPlayer;
    this.isHero = !!opts.hero;
    this.alive = true;
    this.pos = new THREE.Vector3(opts.x, battle.terrain.heightAt(opts.x, opts.z), opts.z);
    this.vel = new THREE.Vector3();
    this.yaw = opts.yaw || 0;
    this.faceYaw = this.yaw;
    this.aimYaw = this.yaw;
    // where he looks, relative to his body (or horse), and the neck's turn
    this.look = 0;
    this.lookYaw = 0;
    this.aimPitch = 0;
    this.move = { x: 0, z: 0, walk: false };
    this.ride = { throttle: 0, turn: 0 };
    this.action = { s: 'idle', t: 0, dur: 0 };
    // the battle's time by which the foot his blow steps with is back
    // (setAction)
    this.footBack = -Infinity;
    this.couched = false;
    this.couchCd = 0;
    this.loaded = true;
    this.fallT = 0;
    // his fall's own length (s; a rider's: his path's, falls.js), the time
    // into it (s), a rider's path (falls.js fallPlan)
    this.fallTime = FALL_TIME;
    this.fallS = 0;
    // (dead on his hands and knees or getting up from his throw: how far
    // into it, s; -1 not: lieReach)
    this.riseAt = -1;
    this.fallPlan = fallPlan();
    // thrown off his horse as it dies under him (killHorse: falls.js
    // planThrow), who killed it (the 5 hit points of his fall are his), and
    // his separation coming back once he is up (Battle.separate: on, for
    // how long, what is left of this step's budget and what it asked for);
    // the pose's start of the throw: his root and pelvis as last shown
    // (throwRoot)
    this.throwPlan = fallPlan();
    this.throwBy = null;
    this.sepOn = false;
    this.sepT = 0;
    this.sepLeft = 0;
    this.sepNeed = 0;
    // (and the procedural body's trunk, arms and legs as last shown then, and
    // its legs' room from the horse as they began to keep out of it: lowOut;
    // the root's offset's speed off the path then (vx, vy, vz), from his
    // root as shown the frame before and that frame's length (prev, prevDt:
    // animateRig as he rides); his root as shown the frame before in his
    // throw and that frame's length (shownR, shownQ, shownDt; 0: none), its
    // speed carried on if he dies getting up (riseRoot); the moment of the
    // throw last shown (shownT: thrownCarryStart))
    this.throwStart = { set: false, tc: 0, dx: 0, dy: 0, dz: 0, vx: 0, vy: 0, vz: 0, prev: new THREE.Vector3(), prevDt: 0, q: new THREE.Quaternion(), r: new THREE.Vector3(), p: new THREE.Vector3(), pivot: new THREE.Vector3(), legs: [0, 0, 0, 0], legQ: [new THREE.Quaternion(), new THREE.Quaternion()], torso: new THREE.Quaternion(), neck: new THREE.Quaternion(), armL: new THREE.Quaternion(), armR: new THREE.Quaternion(), legs0: [new Float64Array(LEGS0), new Float64Array(LEGS0)], arms0: [new Float64Array(LEGS0), new Float64Array(LEGS0)], lift: 0, lift2: [liftKeep(), liftKeep()], shownR: new THREE.Vector3(), shownQ: new THREE.Quaternion(), shownDt: 0, shownT: 0 };
    // an archer's side-on stance as the simulation keeps it (updateAction,
    // as drawPose keeps the drawn one): how much longer he holds it (s), and
    // how far he has turned side-on (0..1, eased as drawPose's turn)
    this.stanceLeft = 0;
    this.sideTurn = 0;
    // how he lies once fallen (lieLayout), what he let fall (dropItems), and
    // whether his fall is over
    this.lie = null;
    this.drops = null;
    this.settled = false;
    this.lastHitBy = null;
    this.kills = 0;
    this.wounded = false;
    this.bumpCd = 0;
    this.ai = { nextThink: Math.random() * 0.4, attackCd: Math.random(), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0 };
    this.group = opts.group || 'inf';
    this.name = opts.name || '';
    // his build by his id (stature.js; a chosen one instead, the model's for
    // the player: his camera, his reach and where he is hit as they were; a
    // companion's by his name, the same in every battle as his horse's coat:
    // makeHorse), and where missiles hit him on foot and on a horse
    this.stature = opts.stature || (this.isPlayer ? NEUTRAL : stature(opts.hero ? opts.hero.key || opts.hero.name : this.id));
    this.zones = [hitZone(this.stature, false), hitZone(this.stature, true)];

    // ---- equipment and stats
    const rnd = Math.random;
    const pick = (list) => (list && list.length ? list[Math.floor(rnd() * list.length)] : null);
    let eq;
    if (opts.loadout) {
      eq = opts.loadout;
    } else if (opts.hero) {
      const e = opts.hero.equipment;
      eq = { weapons: [e.w1, e.w2, e.w3].filter(Boolean), shield: e.shield, armor: e.armor, helmet: e.helmet, horse: e.horse };
    } else {
      const t = TROOPS[this.troopId];
      eq = {
        weapons: [pick(t.eq.melee), pick(t.eq.ranged)].filter(Boolean),
        shield: pick(t.eq.shield),
        armor: pick(t.eq.armor),
        helmet: pick(t.eq.helmet),
        horse: pick(t.eq.horse),
      };
    }
    if (!eq.weapons.length) eq.weapons = ['club'];
    this.weapons = eq.weapons;
    // (the weapon in hand looked up: its id, the item; weapon)
    this._weaponId = null;
    this._weaponItem = null;
    this.shield = eq.shield || null;
    this.armorItem = eq.armor ? ITEMS[eq.armor] : null;
    this.helmItem = eq.helmet ? ITEMS[eq.helmet] : null;
    this.bodyArmor = this.armorItem ? this.armorItem.armor : 0;
    this.headArmor = this.helmItem ? this.helmItem.armor : 0;
    this.ammo = {};
    for (const w of this.weapons) if (ITEMS[w].slot === 'ranged') this.ammo[w] = ITEMS[w].ammo;

    if (opts.hero) {
      const h = opts.hero;
      this.maxHp = h.maxHp;
      this.hp = Math.max(1, h.hp);
      this.atkSpeed = 0.95 + h.attrs.agi * 0.012;
      this.power = 1 + h.skills.power_strike * 0.08 + h.attrs.str * 0.01;
      this.rpower = 1 + h.skills.power_draw * 0.1;
      this.runSpeed = 4.7 * (1 + h.skills.athletics * 0.04);
      this.riding = h.skills.riding;
      this.blockSkill = this.isPlayer ? 0.6 : Math.min(0.85, 0.35 + h.level * 0.05);
      this.aimErr = this.isPlayer ? 0.012 : Math.max(0.015, 0.05 - (h.skills.power_draw || 0) * 0.006);
      this.tier = Math.max(3, Math.round(h.level / 2));
    } else if (this.troopId) {
      const t = TROOPS[this.troopId];
      this.maxHp = t.hp;
      this.hp = t.hp;
      this.atkSpeed = 0.88 + t.ms * 0.02;
      this.power = 1 + t.tier * 0.05;
      this.rpower = 1 + t.rs * 0.03;
      this.runSpeed = 3.95 + t.ms * 0.06;
      this.riding = t.rd;
      this.blockSkill = Math.min(0.88, 0.16 + t.ms * 0.075);
      this.aimErr = Math.max(0.012, 0.062 - t.rs * 0.0048);
      this.tier = t.tier;
    } else {
      this.maxHp = opts.hp || 60;
      this.hp = this.maxHp;
      this.atkSpeed = 1;
      this.power = 1.1;
      this.rpower = 1;
      this.runSpeed = 4.3;
      this.riding = 3;
      this.blockSkill = 0.5 + Math.random() * 0.3;
      this.aimErr = 0.03;
      this.tier = 3;
    }
    this.reaction = 0.28 - Math.min(0.18, this.blockSkill * 0.18);

    // horse
    this.horse = null;
    if (eq.horse && !opts.noHorse) this.mountHorse(this.makeHorse(eq.horse, opts));
    this.radius = this.horse ? 0.85 : 0.36;

    // prefer the ranged weapon for archers, the melee one otherwise
    this.wi = 0;
    const rangedIdx = this.weapons.findIndex((w) => ITEMS[w].slot === 'ranged');
    const meleeIdx = this.weapons.findIndex((w) => ITEMS[w].slot === 'melee');
    if (!this.isPlayer) {
      const t = this.troopId ? TROOPS[this.troopId] : null;
      if (((t && (t.type === 'arch' || t.type === 'harch')) || opts.preferRanged) && rangedIdx >= 0) this.wi = rangedIdx;
      else if (meleeIdx >= 0) this.wi = meleeIdx;
    }

    // visuals
    const colors = opts.colors || { team: '#888888', team2: '#dddddd' };
    const r1 = Math.random;
    // clothes: the side's dyed field colour on the big garment (or each
    // man's own among bandits), the rest from the side's pool, each man's
    // cloth a little faded and lighter or darker
    const cloth = colors.cloth || sideCloth('bandits');
    const troop = this.troopId ? TROOPS[this.troopId] : null;
    const spec = {
      look: this.armorItem ? this.armorItem.look : 'cloth',
      coif: !!(this.armorItem && this.armorItem.coif),
      // the Nords' own clothes (character.js NORSE)
      kit: (opts.hero && opts.hero.kit) || (troop ? troop.kit || (troop.faction === 'nordheim' ? 'norse' : null) : null),
      helmet: this.helmItem ? this.helmItem.look : null,
      team: colors.team,
      team2: colors.team2,
      faction: troop ? troop.faction : 'player',
      sign: cloth.sign || pick(cloth.pool),
      fade: r1() * 0.25,
      shade: 0.94 + r1() * 0.12,
      // a hood: one of the first colours of the pool
      hood: cloth.pool[Math.floor(r1() * Math.min(3, cloth.pool.length))],
      // mud and dust from the ground on the legs: footmen more than riders
      dirt: (0.25 + r1() * 0.45) * (this.horse ? 0.4 : 1) * (this.tier >= 5 ? 0.7 : 1),
      mud: mudOf(battle.terrain && battle.terrain.type),
      skin: pickSkin(r1),
      hair: pickHair(r1),
      beard: r1() < 0.45 ? (r1() < 0.6 ? 'full' : 'moustache') : null,
      stubble: r1() < 0.5,
      pants: pick(cloth.pool),
      // the army's sign (dyes.js sideSign), and a knight's own coat of arms:
      // on his garment when he fights for his faction (else the sign of the
      // side he fights for), on his shield always
      badge: colors.badge || null,
      arms: troop && troop.arms ? knightArms(this.id) : -1,
      armsWorn: !!troop && troop.faction === colors.faction,
      stature: this.stature,
      // a chosen face (skin, hair, beard, stubble) instead of a random one
      ...opts.appearance,
    };
    // (arms are sewn new for the campaign)
    if (spec.arms >= 0) spec.fade = Math.min(spec.fade, 0.1);
    this.arms = spec.arms;
    // (a long stiff skirt, the mail look's surcoat but in the Norse kit:
    // character.js outfitOf, SkinnedHuman.longSkirt; how he may lie, lieOf,
    // the same on every preset)
    this.skirt = spec.look === 'mail' && spec.kit !== 'norse';
    // the worn edges of the clothes (partmat.js PART_MASKS): as worn as faded
    spec.wear = 0.5 + 2 * spec.fade;
    // realistic skinned body (medium/high graphics) or the procedural one
    spec.driverOnly = !!(battle.gfx && battle.gfx.standard && charactersReady());
    this.rig = buildHuman(spec);
    if (spec.driverOnly) {
      this.body = new SkinnedHuman(spec, battle.props);
      this.rig.root.add(this.body.object);
      this.body.fitDriver(this.rig);
    }
    this.rig.root.rotation.order = 'YXZ';
    this.rig.torso.rotation.order = 'YXZ';
    this.rig.neck.rotation.order = 'YXZ';
    battle.scene.add(this.rig.root);
    this.colors = colors;
    // (what setupMeshes and animate set, the same for every soldier from
    // the start: a bow's string and arrow, the way his body faces)
    this.weaponMesh = this.shieldMesh = this.backMesh = null;
    this.strings = this.nocked = this.backStrings = null;
    this.stringStraight = false;
    this.stringAt = new THREE.Vector3();
    this.bodyYaw = this.yaw;
    this.seatTurn = 0;
    this._pose = this._poses = this._draw = this._idle = this._secondArm = this._secondRig = null;
    this.strikeParts();
    this.setupMeshes();
    this.walkPhase = Math.random() * 6;
    this.animate(0);
  }

  // His blow's state (strike.js) and his right arm's poses for it: as it
  // lands and where its last stretch begins (hitPose), as last shown, and the
  // one a new action eases from (rightPose); the turn of his torso to his
  // aim (animateRig).
  strikeParts() {
    this.strike = strikeState();
    this._hit = armPose();
    this._pre = armPose();
    this._arc = 0;
    this._arcAxis = new THREE.Vector3(0, 1, 0);
    this._hitBase = 0;
    this._shown = armPose();
    this._from = armPose();
    this._shownOnce = false;
    this._act = null;
    this._fromDur = 0;
    this._fromQ = new THREE.Quaternion();
    this._twistBase = 0;
    this._solvedId = -1;
    this._solvedAt = 0;
    this._solvedRel = new THREE.Vector3();
    this._solvedYaw = 0;
    this._solvedKind = null;
    this._solvedParry = false;
    this._old = { hit: armPose(), pre: armPose(), arc: 0, axis: new THREE.Vector3(), id: -1, at: 0 };
    // (how many times the blow's pose was worked out: approach keeps its
    // ways by it)
    this._solves = 0;
    this._ways = { hit: null, solve: -1, guard: null, d0: 0, d1: 0 };
    // (the frame his blow lands, or meets a block: strike.js strikeHit)
    this.hitFrame = false;
    // the body in his blow (bodyNow): as shown, as a new action began, for
    // which, eased over how long; as it lands (hitBody), and as the pose of
    // the hit was worked out for it (solvedOff)
    this._body = bodyPose();
    this._bodyFrom = bodyPose();
    this._bodyAct = null;
    this._bodyDur = 0;
    this._bodyHit = bodyPose();
    this._solvedBody = bodyPose();
    // (the low graphics' rig in a blow, lowBody: its stance, made as it is
    // first needed; whether it was nearer the camera than the legs' IK goes
    // as last posed; whether its hips and legs are off the walk's)
    // (all of it made for every soldier at once: soldiers of one shape to
    // the engine, whatever they did)
    this._legs = stanceState();
    this._legsNear = undefined;
    this._lowTouched = false;
    // (the procedural body: the time between its poses, s, the last ones
    // weighed most (NaN before the first): a fall's near or far, as
    // SkinnedHuman.poseGap, animateRig)
    this.poseGap = NaN;
    this._lowShown = bodyPose();
    this._lowFeet = [0, 1].map(() => ({ x: 0, y: 0, z: 0, flat: new THREE.Quaternion() }));
    // (lowFeet as this pose has them, once: whether done)
    this._lowFresh = false;
    this._lowFeetFn = () => {
      if (!this._lowFresh) this.lowFeet(this.bodyYaw, this.rig.root.scale.x, Math.cos(this.bodyYaw), Math.sin(this.bodyYaw));
    };
    this._lowGround = null;
    this._lowDir = 'right';
    // (the low graphics' right arm drawn in for the second hand last frame,
    // rad: lowPull)
    this._pullLast = 0;
    // (a rider's lean as his blow lands, riderLean: its axis in his horse's
    // frame and angle; as the pose of the hit was worked out for it; how far
    // his couched lance has him bent forward, 0..1)
    this._lean = { x: 0, z: 0, a: 0 };
    this._solvedLean = { x: 0, z: 0, a: 0 };
    this._couch = 0;
  }

  // ---- equipment helpers --------------------------------------------------------------

  // The item in hand (ITEMS), kept for the id it was looked up by: asked for
  // many times a frame, and ITEMS is a table of many.
  get weapon() {
    const id = this.weapons[this.wi];
    if (id !== this._weaponId) {
      this._weaponId = id;
      this._weaponItem = ITEMS[id];
    }
    return this._weaponItem;
  }

  isRanged() {
    return this.weapon.slot === 'ranged';
  }

  hasAmmo() {
    const w = this.weapons[this.wi];
    return this.weapon.slot !== 'ranged' || (this.ammo[w] || 0) > 0;
  }

  canUseWeapon(w = this.weapon) {
    if (w.slot === 'ranged' && this.horse && !w.mounted) return false;
    return true;
  }

  // Shield usable with the current weapon?
  activeShield() {
    if (!this.shield) return null;
    const w = this.weapon;
    if (w.twoHanded) return null;
    if (w.cls === 'bow' || w.cls === 'crossbow') return null;
    return this.shield;
  }

  // (opts: the rider's, as the constructor got them)
  makeHorse(itemId, opts) {
    const it = ITEMS[itemId];
    const colors = opts.colors;
    // (the cloth of the side's field colour)
    const team = colors ? (colors.cloth && colors.cloth.sign) || colors.team : '#777';
    // its coat (coats.js): the breed's own under the player (the same horse
    // in every battle), a companion's by his name (the same too), a
    // soldier's by his id; or a chosen one ({key, marks})
    const coat = opts.coat ? ownCoat(it, opts.coat.key, !!opts.coat.marks)
      : this.isPlayer ? ownCoat(it)
        : coatFor(it, opts.hero ? opts.hero.key || opts.hero.name : this.id);
    // the realistic horse with medium/high graphics, else the procedural one
    const realistic = this.battle.gfx && this.battle.gfx.standard && horseReady();
    const rig = realistic
      ? new SkinnedHorse({ coat, team, barding: !!it.barding, dirt: 0.35 + Math.random() * 0.45, mud: mudOf(this.battle.terrain && this.battle.terrain.type) }, this.battle.props)
      : buildHorse(coat, team, !!it.barding);
    rig.root.rotation.order = 'YXZ';
    this.battle.scene.add(rig.root);
    return {
      item: it,
      coat,
      hp: it.hp,
      maxHp: it.hp,
      armor: it.armor,
      maxSpeed: it.speed * (1 + this.riding * 0.03),
      turn: 1.45 * it.maneuver * (1 + this.riding * 0.03),
      speed: 0,
      yaw: this.yaw,
      alive: true,
      rig,
      phase: Math.random() * 6,
      pos: this.pos,
      hoofT: 0,
      // dead (Battle.addCorpseHorse): how far it has fallen over (0..1) and
      // to which side, the time since it died (s), where it died and its
      // speed and way then, its slide on from there (m along its way, s; m
      // of it past where it stops clear of the trunks; its swing round as
      // it falls, rad; the room it lies in short of where it died, m:
      // falls.js planHorseSlide); the procedural one's rig as last shown
      // alive
      fallT: 0,
      fallDir: 1,
      deadT: 0,
      x0: 0,
      z0: 0,
      speed0: 0,
      slideYaw: 0,
      slideD: 0,
      slideT: 0,
      slideCrush: 0,
      slideTurn: 0,
      slideShort: 0,
      from: null,
    };
  }

  mountHorse(h) {
    if (h.pos && h.pos !== this.pos) {
      this.pos.copy(h.pos);
      this.yaw = h.yaw;
    }
    h.pos = this.pos;
    h.yaw = this.yaw;
    h.rider = this;
    this.horse = h;
    this.radius = 0.85;
  }

  setupMeshes() {
    const r = this.rig;
    const props = this.battle.props;
    for (const m of this.carried()) props.remove(m);
    // realistic soldiers carry textured items
    const mat = this.body ? itemMaterial() : null;
    const w = this.weapon;
    this.weaponMesh = props.add(weaponGeo(w.model), mat);
    if (this.body) this.body.attach(this.weaponMesh, w.cls === 'bow' ? 'l' : 'r');
    else if (w.cls === 'bow') r.handL.add(this.weaponMesh);
    else r.wristR.add(this.weaponMesh);
    this.strings = this.nocked = null;
    if (w.cls === 'bow') {
      // its string towards the archer; the string and the arrow on it drawn
      // with the bow (drawString)
      this.weaponMesh.rotation.z = Math.PI;
      this.weaponMesh.updateMatrix();
      this.strings = this.stringBow(this.weaponMesh, mat);
      this.nocked = this.carry(this.weaponMesh, nockedGeo(), mat);
      this.stringStraight = false;
      this.drawString(null, false);
    }
    if (this.shield) {
      const it = ITEMS[this.shield];
      // (a knight's heater painted with his arms: one model for all, the arms
      // of each in its instance, props.js)
      const coat = !!mat && this.arms >= 0 && it.model === 'heater';
      this.shieldMesh = props.add(shieldGeo(it.model, it.color, this.colors.team, this.colors.team2, coat), mat);
      if (coat) this.shieldMesh.userData.coat = this.arms;
      r.shieldMount.add(this.shieldMesh);
    }
    // show an inactive bow / crossbow on the back
    const other = this.weapons.find((id, i) => i !== this.wi && (ITEMS[id].cls === 'bow' || ITEMS[id].cls === 'crossbow'));
    this.backStrings = null;
    if (other) {
      const model = ITEMS[other].model;
      this.backMesh = props.add(weaponGeo(model), mat);
      this.backMesh.rotation.set(0, HALF_PI, 0.6);
      this.backMesh.position.set(0, 0, -0.04);
      r.backMount.add(this.backMesh);
      if (ITEMS[other].cls === 'bow') {
        this.backStrings = this.stringBow(this.backMesh, mat);
        for (const [k, h] of [[1, this.backStrings[0]], [-1, this.backStrings[1]]]) span(h, bowNock(model, k, SG.b), STRING_NOCK);
      }
    } else this.backMesh = null;
  }

  // A carried item of `geo` held by the holder `parent` (in its space).
  carry(parent, geo, mat) {
    const h = this.battle.props.add(geo, mat);
    parent.add(h);
    h.userData.space = parent.userData.space;
    return h;
  }

  // The two stretches of a bow's string (models.js stringGeo), from its
  // nocks to where they meet (drawString).
  stringBow(bow, mat) {
    return [this.carry(bow, stringGeo(), mat), this.carry(bow, stringGeo(), mat)];
  }

  // The holders of what he carries (props.js).
  carried() {
    return [this.weaponMesh, this.shieldMesh, this.backMesh, this.nocked, ...(this.strings || []), ...(this.backStrings || [])].filter(Boolean);
  }

  // ---- actions ----------------------------------------------------------------------------

  busy() {
    const s = this.action.s;
    return s === 'stun' || s === 'bounce' || s === 'switch' || s === 'dead' || s === 'reload' || s === 'thrown';
  }

  // A new action `s`, `dur` s long. And the battle's time by which the
  // foot his blow steps with is back where it stood (footBack, strike.js
  // FOOT_BACK): from his windup on not yet (Infinity), through the hold and
  // the swing; its share of the recovery into it, or a moment after a swing
  // cut short (a bounce off a block, a stun, death); at once if the blow is
  // given up before its swing. Until then the AI does not circle (ai.js
  // meleeFoot), and the pose brings the foot back by then. Only the
  // simulation's time and the action's own length go into it: the same on
  // every preset and at every frame rate.
  setAction(s, dur = 0, extra = {}) {
    const from = this.action ? this.action.s : 'idle';
    this.action = { s, t: 0, dur, ...extra };
    if (s === 'windup') this.footBack = Infinity;
    else if (this.footBack === Infinity && s !== 'hold' && s !== 'swing') {
      const now = this.battle.time || 0;
      this.footBack = now + (s === 'recover' ? FOOT_BACK.recover * dur : from === 'swing' ? FOOT_BACK.after : 0);
    }
  }

  beginAttack(dir) {
    if (!this.alive || this.busy()) return false;
    const w = this.weapon;
    if (w.slot === 'ranged') return this.beginDraw();
    const s = this.action.s;
    if (s === 'idle' || s === 'block' || (s === 'recover' && this.action.t > this.action.dur * 0.5)) {
      const d = this.couched ? 'thrust' : allowedDir(w, dir);
      const speed = w.speed * this.atkSpeed;
      this.setAction('windup', T.windup / speed, { dir: d, release: false, id: ++this.battle.attackSeq, holdFor: 0 });
      this.couched = false;
      return true;
    }
    return false;
  }

  releaseAttack() {
    const a = this.action;
    if (a.s === 'windup') a.release = true;
    else if (a.s === 'hold') this.toSwing();
    else if (a.s === 'draw' || a.s === 'aim') this.releaseDraw();
  }

  toSwing() {
    const w = this.weapon;
    const speed = w.speed * this.atkSpeed;
    const a = this.action;
    const holdT = a.s === 'hold' ? a.t : 0;
    this.setAction('swing', T.swing / speed, { dir: a.dir, id: a.id, hitDone: false, holdT });
    this.battle.sound('swing', this);
  }

  beginBlock(dir) {
    if (!this.alive || this.busy()) return false;
    const s = this.action.s;
    if (s === 'block') {
      this.action.blockDir = dir;
      return true;
    }
    if (this.isRanged()) return false;
    if (s === 'idle' || s === 'windup' || s === 'hold' || (s === 'recover' && this.action.t > this.action.dur * 0.3)) {
      this.setAction('block', 0, { blockDir: dir });
      return true;
    }
    return false;
  }

  endBlock() {
    if (this.action.s === 'block') this.setAction('idle');
  }

  // (thrown off his dying horse he is helpless as long as that lasts, no
  // longer and no shorter: killHorse)
  stun(dur) {
    if (!this.alive || this.action.s === 'thrown') return;
    this.setAction('stun', dur);
    this.couched = false;
  }

  switchWeapon(idx) {
    if (!this.alive || idx === this.wi || idx < 0 || idx >= this.weapons.length) return false;
    if (this.busy()) return false;
    this.setAction('switch', T.switch, { to: idx });
    this.couched = false;
    return true;
  }

  nextWeapon(delta = 1) {
    if (this.weapons.length < 2) return;
    this.switchWeapon((this.wi + delta + this.weapons.length) % this.weapons.length);
  }

  beginDraw() {
    const w = this.weapon;
    const id = this.weapons[this.wi];
    if ((this.ammo[id] || 0) <= 0) return false;
    if (!this.canUseWeapon(w)) return false;
    const s = this.action.s;
    if (s !== 'idle' && s !== 'recover') return false;
    if (w.cls === 'crossbow') {
      if (!this.loaded) return false;
      this.setAction('aim', 0, { ready: 0.25 });
    } else {
      const drawMul = 0.8 + (this.isHero ? this.battle.heroSkill('power_draw') * 0.03 : this.aimErr < 0.03 ? 0.3 : 0.15);
      this.setAction('draw', w.draw / drawMul);
    }
    return true;
  }

  releaseDraw() {
    const a = this.action;
    const w = this.weapon;
    if (a.s === 'draw') {
      if (w.cls === 'throw' && a.t > a.dur * 0.6) this.shoot();
      else this.setAction('idle');
      return;
    }
    if (a.s === 'aim') {
      if (a.ready && a.t < a.ready) {
        a.releaseQueued = true;
        return;
      }
      this.shoot();
    }
  }

  // Accuracy spread (radians) of the current ranged shot.
  spread() {
    const w = this.weapon;
    let s = (1 - (w.acc || 0.8)) * 0.07 + this.aimErr * (this.isPlayer ? 0.3 : 1);
    const a = this.action;
    if (w.cls === 'bow' && a.s === 'aim' && a.t > 1.6) s += Math.min(0.06, (a.t - 1.6) * 0.03);
    const sp = this.horse ? Math.abs(this.horse.speed) : Math.hypot(this.vel.x, this.vel.z);
    s += sp * (this.horse ? 0.0025 : 0.006);
    if (a.s === 'draw') s += 0.05 * (1 - a.t / Math.max(0.01, a.dur));
    return s;
  }

  shoot(dirOverride) {
    const w = this.weapon;
    const id = this.weapons[this.wi];
    if ((this.ammo[id] || 0) <= 0) return;
    this.ammo[id]--;
    this.battle.fireProjectile(this, w, dirOverride);
    // (the arrow flies: off the string at once, not when he is next posed)
    this.drawString(null, false);
    if (w.cls === 'crossbow') this.loaded = false;
    this.setAction('recover', 0.35);
  }

  // ---- damage --------------------------------------------------------------------------------

  takeDamage(amount, attacker, dtype, opts = {}) {
    if (!this.alive) return;
    if (this.isPlayer) amount *= this.battle.settings.playerDamage ?? 1;
    this.hp -= amount;
    this.lastHitBy = attacker;
    if (this.hp <= 0) {
      this.die(attacker, dtype);
      return;
    }
    const heavy = amount > 12;
    if (!opts.noStun && (heavy || this.action.s !== 'swing' || this.action.t < this.action.dur * 0.3)) this.stun(T.stun + (heavy ? 0.12 : 0));
    if (opts.push && !this.horse && this.action.s !== 'thrown') {
      this.vel.x += opts.push[0];
      this.vel.z += opts.push[1];
    }
  }

  damageHorse(amount, attacker) {
    const h = this.horse;
    if (!h || !h.alive) return;
    h.hp -= amount;
    if (h.hp <= 0) this.killHorse(attacker);
  }

  // His horse killed under him: it slides on and falls (Battle.
  // addCorpseHorse), he is thrown off it (falls.js planThrow: over its
  // shoulder at speed, slid off it slower), helpless for THROW.time s at any
  // speed, whatever hits him (stun, takeDamage); his pos goes along his
  // path (integrate), the 5 hit points of his fall taken as he lands. He
  // keeps his weapons (a lance stays usable on foot). From the simulation's
  // state alone, no random number but the side the horse falls to.
  killHorse(attacker) {
    const h = this.horse;
    if (this.isPlayer) this.battle.hud.message(`Ваш кінь загинув!`, '#ff9a8a');
    else if (attacker && attacker.isPlayer) this.battle.hud.message('Ви вбили коня під вершником', '#ffe9b0');
    h.alive = false;
    h.rider = null;
    this.battle.addCorpseHorse(h);
    this.horse = null;
    this.radius = 0.36;
    this.vel.set(0, 0, 0);
    this.couched = false;
    // (the string let go, the arrow on it gone, as he dies)
    this.drawString(null, false);
    this.yaw = h.slideYaw;
    planThrow(this.throwPlan, { x: this.pos.x, z: this.pos.z, yaw: h.slideYaw, speed: h.speed0, id: this.id, horse: h, at: this.battle.time || 0 }, this.battle.terrain, this.battle);
    this.throwBy = attacker || null;
    this.throwStart.set = false;
    this.setAction('thrown', THROW.time);
  }

  die(killer, dtype) {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.setAction('dead');
    this.couched = false;
    // (the string let go, the arrow on it gone)
    this.drawString(null, false);
    // the horse he falls from: his own, living (one killed under him has
    // thrown him off it: killHorse)
    const saddle = this.horse;
    // (thrown off his dying horse, `tt` s into it as his pos was last put:
    // killHorse, integrate)
    const thrown = this.throwPlan.on;
    const tt = this.throwPlan.now;
    this.throwPlan.on = false;
    // (he falls from the way his body faces as the simulation has it: his
    // horse's, or his own, an archer's feet turned side-on as he draws, aims
    // and lets go, and between shots while he stands (sideTurn: updateAction,
    // as drawPose turns the drawn body); the way it was last shown, bodyYaw,
    // is where his fall begins: lieLayout; thrown, the horse's)
    if (saddle) this.yaw = saddle.yaw;
    else if (!thrown && this.sideTurn > 0) this.yaw += FEET_TURN * smoothstep(0, 1, this.sideTurn);
    // He falls away from the blow (or the last one, or one way or the other
    // by his id): on his back when it came from the front, on his face from
    // behind.
    const from = killer && killer.pos ? killer : this.lastHitBy;
    const ax = from && from.pos ? this.pos.x - from.pos.x : 0;
    const az = from && from.pos ? this.pos.z - from.pos.z : 0;
    const away = Math.hypot(ax, az) > 1e-3;
    const hash = Math.imul(this.id, 2654435761) >>> 0;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    let back = away ? ax * fx + az * fz < 0 : (hash & 1) === 0;
    // his head goes away from the blow, the body turning a little to it
    const ahead = this.yaw + (back ? Math.PI : 0);
    let head = away ? ahead + clamp(wrapAngle(Math.atan2(ax, az) - ahead), -FALL_TURN, FALL_TURN) : ahead;
    let plan = null;
    if (saddle) {
      // A rider falls from the saddle where his horse is (falls.js): out of
      // it and to the side, the horse running on from under him (or falling
      // under him), his head going over to that side and on as he slides
      // to where he lies; on his back or his face by his id.
      const h = saddle;
      if (h.alive) {
        h.rider = null;
        this.battle.releaseHorse(h);
      }
      this.horse = null;
      this.pos = this.pos.clone();
      plan = planSaddleFall(this.fallPlan, { x: this.pos.x, z: this.pos.z, yaw: h.yaw, speed: h.speed, id: this.id, fromX: away ? this.pos.x - ax : NaN, fromZ: away ? this.pos.z - az : NaN, dead: !h.alive, fallDir: h.fallDir, horse: h }, this.battle.terrain, this.battle);
      back = !(hash & 0x200);
      plan.back = back ? 1 : 0;
      head = headOf(plan);
      plan.head = head;
      this.fallTime = plan.time;
    } else if (thrown && tt < this.throwPlan.te) {
      // Dead in his throw: on along the rest of its path to where he would
      // have slid to rest, there on his face, his head the way he slid
      // (falls.js planThrownFall).
      plan = planThrownFall(this.fallPlan, this.throwPlan, tt);
      back = false;
      head = plan.head;
      this.fallTime = plan.time;
    } else if (thrown) {
      // Dead on his hands and knees or getting up: from his body as last
      // shown, on his face, forward, the way his body faces in the throw
      // (its frame's keys turn him about the horse's way, the plan's fx,
      // fz: character.js throwFrame), whoever struck him, his pelvis lying
      // as far ahead as he has risen (lieReach); his fall the longer the
      // more upright he is (RISE_FALL).
      const p = this.throwPlan;
      this.riseAt = tt;
      back = false;
      head = Math.atan2(p.fx, p.fz);
      this.fallTime = RISE_FALL[0] + (RISE_FALL[1] - RISE_FALL[0]) * smoothstep(p.te, THROW.time, tt);
    }
    // (or farther round, onto ground of his own level, off the bodies lying
    // there; on his back if his head then goes behind him), the way he lies
    // by his id (lieOf)
    const fall = this.fallHeading(head, plan, thrown);
    head = fall.head;
    this.fallDir = fall.back ? 1 : -1;
    this.lie = this.lieLayout(fall.variant, fall.mirror, Math.sin(head), Math.cos(head), fall.push, plan, thrown);
    // (the procedural legs kept off the ground as high as they were in his
    // throw as he died: lieRig, lowThrowClear)
    if (thrown) {
      this.lie.clear0 = lowThrowClear(this.throwPlan, Math.min(tt, THROW.time));
      if (!plan) this.lie.rise = riseState();
    }
    // (where he will lie, for those who fall by him after: fallHeading)
    this.lieAt = Float64Array.from(fall.at);
    this.battle.onDeath(this, killer, dtype);
  }

  // The way his head goes as he falls (head, rad, a heading): `head`, or as
  // little farther round as lets him lie on ground of the level he stood
  // on, not over a drop, up a wall or across the edge between them (the
  // siege's plateau, its cliff and its ramp: grips.js groundFit leaves the
  // first two out, and fits the third badly, or steeply), his hands and feet
  // as he will lie there (lieOf, lieSketch) on ground they follow too (not
  // over a drop or in a bank: LIMB_SLACK), his feet pushed off a wall behind
  // them if need be (push, m); the way that comes nearest if none. Of the
  // ways no farther round than CORPSE_TURN, the one he lies over fewest of
  // the bodies lying there in (corpsesNear). With the way he lies then
  // (variant, mirror: lieOf), whether on his back (back), and where (at:
  // lieSketch). A rider's (`plan`: falls.js) lies with his pelvis where his
  // path ends, on his back or face as it has him, and not over a tree, a
  // rock or a dead horse (as many of his hands and feet over one as over a
  // drop).
  // (a thrown rider dead on foot, `thrown`: off the trees, rocks and dead
  // horses too, as a rider; dead on his hands and knees or getting up
  // (riseAt), on his face whichever way he goes, no farther round than
  // RISE_TURN, and where a way's lie is over something, folded up where he
  // is (his pelvis lying where it is) before he is turned farther)
  fallHeading(head, plan = null, thrown = false) {
    const terrain = this.battle.terrain;
    const heightAt = (x, z) => terrain.heightAt(x, z);
    const x = plan ? plan.ex : this.pos.x;
    const z = plan ? plan.ez : this.pos.z;
    // (where he stood: a rider, where he lies)
    const floor = plan ? F.d.set(x, heightAt(x, z), z) : this.pos;
    // the ground's slope where he stood (right there: he may stand by an
    // edge; level if no natural ground is so steep)
    const up = F.b.set(heightAt(x - 0.1, z) - heightAt(x + 0.1, z), 0.2, heightAt(x, z - 0.1) - heightAt(x, z + 0.1)).normalize();
    if (up.y < Math.cos(STEEPEST)) up.set(0, 1, 0);
    const best = { head, push: 0, back: false, variant: 0, mirror: 1, at: new Float64Array(SKETCH.length) };
    const tall = this.stature.height;
    const near = this.corpsesNear(x, z);
    const things = plan || thrown;
    const obstacles = things && this.battle.obstaclesNear ? this.battle.obstaclesNear(x, z, LIE_LOOK) : NONE;
    const dead = things ? (this.battle.deadHorses || []).filter((h) => Math.hypot(h.pos.x - x, h.pos.z - z) < LIE_LOOK) : null;
    const pts = SKETCH;
    const limbs = 2 * SKETCH_TRUNK.length;
    // (how far from all right: samples left out count most; any way on
    // ground he may lie on, scored by the bodies he would lie over (below 1),
    // beats any other)
    let worst = Infinity;
    const rise = this.riseAt >= 0;
    const most = rise ? RISE_TURN : Math.PI;
    for (let k = 0; k * FALL_STEP <= most + 1e-6; k++) {
      const crowded = k * FALL_STEP <= CORPSE_TURN + 1e-6;
      if (!crowded && worst < 1) return best;
      for (const s of k ? [1, -1] : [1]) {
        const a = head + s * k * FALL_STEP;
        const dx = Math.sin(a);
        const dz = Math.cos(a);
        const back = plan ? plan.back === 1 : !rise && Math.cos(a - this.yaw) < 0;
        const [variant, m] = this.lieOf(back);
        // (a rider on his side lies on the side he falls to: rideRoot rolls
        // him onto it)
        const mirror = plan && Array.isArray(LIE[variant].rho) ? -plan.side : m;
        const reach = plan ? 0 : this.lieReach(variant);
        const pushes = plan ? NO_PUSH : rise ? RISE_PUSHES : PUSHES;
        let wall = false;
        for (let j = 0; j < pushes.length; j++) {
          // (folded up where he is: his reach taken back)
          const push = pushes[j] ?? -reach;
          const px = x + dx * (reach + push);
          const pz = z + dz * (reach + push);
          const fit = groundFit(heightAt, px, pz, dx, dz, floor, F.fit, tall);
          const n = fitNormal(fit, dx, dz, F.c);
          const tilt = Math.acos(clamp(n.dot(up), -1, 1));
          // (his wrists and ankles where the ground is farther from the
          // plane he lies on than they follow it, half as bad as a sample
          // left out: groundFit's u along him, v to his left)
          this.lieSketch(variant, mirror, back, dx, dz, push, pts, plan);
          let off = 0;
          for (let i = limbs; i < pts.length; i += 2) {
            const u = (pts[i] - px) * dx + (pts[i + 1] - pz) * dz;
            const v = (pts[i] - px) * dz - (pts[i + 1] - pz) * dx;
            const d = heightAt(pts[i], pts[i + 1]) - (fit.y + fit.a * u + fit.b * v);
            if (d > GROUND_FOLLOW[1] + LIMB_SLACK || d < GROUND_FOLLOW[0] - LIMB_SLACK) off++;
          }
          if (things) off += this.overThings(pts, obstacles, dead);
          const bad = fit.off + 0.5 * off + Math.max(0, fit.err - FALL_BEND) + 3 * Math.max(0, tilt - FALL_TILT) + 3 * Math.max(0, Math.acos(n.y) - STEEPEST);
          const score = bad > 0 ? 1 + bad : crowded && near.length ? crowding(pts, near) / (pts.length / 2 + 1) : 0;
          if (score < worst) {
            Object.assign(best, { head: a, push, back, variant, mirror });
            best.at.set(pts);
            worst = score;
          }
          if (!score) return best;
          // (pushed, only if his feet alone were in a wall; dead getting up,
          // folded up where he is first if that way's lie is over something)
          if (!j) wall = fit.off === 1 && fit.feetOff;
          if (rise && !j && score >= 1) continue;
          if (!wall) break;
        }
      }
    }
    return best;
  }

  // How many of the points `pts` (x, z, ...) are within LIE_CLEAR of a tree's
  // or a rock's trunk (`obstacles`) or on a dead horse lying (`dead`:
  // falls.js inDeadHorse).
  overThings(pts, obstacles, dead) {
    let n = 0;
    for (let i = 0; i < pts.length; i += 2) {
      let over = false;
      for (let j = 0; j < obstacles.length && !over; j++) {
        const o = obstacles[j];
        over = Math.hypot(pts[i] - o.x, pts[i + 1] - o.z) < o.r + LIE_CLEAR;
      }
      for (let j = 0; j < dead.length && !over; j++) over = inDeadHorse(dead[j], pts[i], pts[i + 1], 0);
      if (over) n++;
    }
    return n;
  }

  // How far from his feet his pelvis lands lying as LIE[variant] (m): LIE's
  // reach, times his height. Dead on his hands and knees or getting up from
  // his throw (riseAt s into it), from his pelvis (his pos there): a little
  // on his hands and knees, over his knees as he has kneeled up, LIE's as he
  // stands (RISE_REACH).
  lieReach(variant) {
    const L = LIE[variant];
    const k = this.stature.height;
    const t = this.riseAt;
    if (!(t >= 0)) return L.reach * k;
    const p = this.throwPlan;
    const knees = p.slow ? 1 : smoothstep(p.te, p.te + RISE_REACH[2], t);
    const up = smoothstep(p.te + RISE_REACH[2], THROW.time, t);
    return k * (RISE_REACH[0] + (RISE_REACH[1] - RISE_REACH[0]) * knees + (L.reach - RISE_REACH[1]) * up);
  }

  // The way he lies (character.js LIE) after a fall on his back or on his
  // face, by his id: [variant, mirror]. (A long skirt: skirt.)
  lieOf(back) {
    const hash = Math.imul(this.id, 2654435761) >>> 0;
    const lies = !back ? FACE_LIES : this.skirt ? BACK_LIES_SKIRT : BACK_LIES;
    return [lies[Math.floor((hash / 4294967296) * lies.length)], hash & 0x100 ? -1 : 1];
  }

  // Where he would lie as LIE[variant] (mirrored by `mirror`; `back`: after
  // a fall on his back), his head along (dx, dz), his pelvis LIE's reach
  // (and `push`) m from his feet (a rider's where his path ends: `plan`,
  // falls.js): x, z of points along his trunk and of his wrists and ankles
  // (SKETCH_TRUNK, SKETCH_LIMBS), into `out` (about: the ground taken as
  // level under him; his pelvis HIPS up the model, on every preset).
  lieSketch(variant, mirror, back, dx, dz, push, out, plan = null) {
    const L = LIE[variant];
    const k = this.stature.height;
    const rho = (Array.isArray(L.rho) ? L.rho[back ? 0 : 1] : L.rho) * mirror;
    const c = Math.cos(rho);
    const sn = Math.sin(rho);
    const pelvis = HIPS * k;
    const reach = plan ? 0 : this.lieReach(variant) + push;
    const px = plan ? plan.ex : this.pos.x + dx * reach;
    const pz = plan ? plan.ez : this.pos.z + dz * reach;
    let i = 0;
    // (a point of his own space: up his length from the pelvis, and to his
    // left as he lies, along (-dz, dx): his own x and z rolled by rho)
    const add = (ox, oy, oz) => {
      const a = oy * k - pelvis;
      const w = (ox * c - oz * sn) * k;
      out[i++] = px + dx * a - dz * w;
      out[i++] = pz + dz * a + dx * w;
    };
    for (const y of SKETCH_TRUNK) add(0, y, 0);
    for (const limb of SKETCH_LIMBS) add(L[limb].at[0] * mirror, L[limb].at[1], L[limb].at[2]);
    return out;
  }

  // Where he lies, about, as those who fall by him ask (corpsesNear,
  // dropItems): his feet; a rider's pelvis where his path ends (falls.js).
  lieX() {
    const p = this.fallPlan;
    return p && p.kind ? p.ex : this.pos.x;
  }
  lieZ() {
    const p = this.fallPlan;
    return p && p.kind ? p.ez : this.pos.z;
  }

  // The bodies lying near (x, z) (where they lie within CORPSE_NEAR m of it:
  // lieX, lieZ): the points of each as it will lie (lieSketch, as it was
  // worked out as he died: the same on every preset and whatever was posed).
  corpsesNear(x, z) {
    const out = [];
    for (const c of this.battle.corpses || []) {
      if (c === this || c.disposed || !c.lieAt) continue;
      if (Math.hypot(c.lieX() - x, c.lieZ() - z) > CORPSE_NEAR) continue;
      out.push(c.lieAt);
    }
    return out;
  }

  // Where and how he will lie (LIE[variant], mirrored by -1): his own space
  // laid on the ground, its up (his length) along (dx, dz), the side LIE
  // names facing the sky, fitted to the ground's slope under him (grips.js
  // groundFit). The root's rotation and place at the start of the fall and
  // at its end, and his own space's ground (sky . p = c, `sky` the side up).
  // `push`: he lands that much farther than LIE's reach. (LIE is the
  // model's: all of it k times as far for a man k times as tall.) A rider
  // (`plan`, falls.js) lies with his pelvis where his path ends; his fall
  // begins where his root was in the saddle as last shown, carried on to
  // where his horse was as he died (ride: its pelvis off his path's start,
  // the way he rolls over: fallRoot).
  // A thrown rider's (`shown`, dead in his throw: Agent.killHorse) begins
  // from his root as last shown; with a plan (falls.js planThrownFall), on
  // along his throw's path (thrownFallRoot).
  lieLayout(variant, mirror, dx, dz, push = 0, plan = null, shown = false) {
    const L = LIE[variant];
    const terrain = this.battle.terrain;
    const k = this.stature.height;
    const rho = (Array.isArray(L.rho) ? L.rho[this.fallDir > 0 ? 0 : 1] : L.rho) * mirror;
    const sky = new THREE.Vector3(Math.sin(rho), 0, Math.cos(rho));
    // his pelvis lands `reach` m from his feet (a rider's at his path's
    // end); the ground under the body
    const reach = plan ? 0 : this.lieReach(variant) + push;
    const x = plan ? plan.ex : this.pos.x + dx * reach;
    const z = plan ? plan.ez : this.pos.z + dz * reach;
    const floor = plan ? new THREE.Vector3(x, terrain.heightAt(x, z), z) : this.pos;
    const fit = groundFit((px, pz) => terrain.heightAt(px, pz), x, z, dx, dz, floor, undefined, k);
    const n = fitNormal(fit, dx, dz);
    const along = new THREE.Vector3(dx, fit.a, dz).normalize();
    // own (up, sky, up x sky) to the world's (along, n, along x n)
    F.m.makeBasis(along, n, F.a.crossVectors(along, n));
    F.m2.makeBasis(tmpV.set(0, 1, 0), sky, F.b.crossVectors(tmpV, sky)).transpose();
    const q1 = new THREE.Quaternion().setFromRotationMatrix(F.m.multiply(F.m2));
    // the pelvis lieHeight above the ground under it, `g` (his hips as broad
    // as his waist)
    const pelvis = new THREE.Vector3(0, (this.body ? this.body.t.pelvisY : this.rig.hips.position.y) * k, 0);
    const hp = lieHeight(rho, k * this.stature.waist);
    const g = new THREE.Vector3(x, fit.y, z);
    const r1 = F.c.copy(pelvis).addScaledVector(sky, -hp).applyQuaternion(q1).negate().add(g).clone();
    const lie = {
      variant, mirror, push, rho, sky, dx, dz, n, g, pelvis, q1, r1, k,
      c: sky.dot(pelvis) - hp,
      q0: new THREE.Quaternion().setFromAxisAngle(tmpV.set(0, 1, 0), this.bodyYaw),
      r0: this.pos.clone(),
      ride: null,
      thrown: null,
      shown,
      // (dead on his hands and knees or getting up from his throw: riseRoot's
      // state; null not)
      rise: null,
      // (dead on the ground in his throw: his pelvis over the ground as he
      // died (m; NaN until his fall's first frame): thrownFallRoot)
      hd: NaN,
    };
    if (shown) {
      lie.q0.copy(this.rig.root.quaternion);
      lie.r0.copy(this.rig.root.position);
    }
    if (plan && plan.thrown) {
      // (and his root carried on from as last shown (pose alone:
      // Agent.thrownCarryStart, at his fall's first frame, `set`): each change
      // of speed (n of them), when (at, s into his fall), how much (dv, m/s,
      // world), given back over T s (or its down slowing evenly over Td s
      // from `from`, Td not 0); his spin as he died (dw, rad/s) over Tw s,
      // from s1 (the moment last shown); his pelvis over the ground, the
      // lowest since he was on it (low) and as he lies (end); the realistic
      // pelvis in his own space as he died (pv0))
      lie.thrown = { p1: F.b.copy(pelvis).applyQuaternion(q1).add(r1).clone(), set: false, n: 0, at: [0, 0, 0], dv: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], T: [0, 0, 0], Td: [0, 0, 0], from: [0, 0, 0], dw: new THREE.Vector3(), Tw: 0, s1: 0, low: NaN, end: 0, pv0: new THREE.Vector3() };
    } else if (plan) {
      // (the root in the saddle as last shown: its height over the ground,
      // its pitch, yaw and roll)
      const root = this.rig.root;
      lie.q0.copy(root.quaternion);
      lie.r0.y += root.position.y - terrain.heightAt(root.position.x, root.position.z);
      // (the realistic body's pelvis where the saddle has it in his own
      // space: he turns about it, rideRoot)
      const pivot = pelvis.clone();
      if (this.body) {
        const o = this.body.object;
        o.updateMatrix();
        pivot.setFromMatrixPosition(this.body.bones.pelvis.matrixWorld).applyMatrix4(o.matrix);
      }
      const off = F.a.copy(pivot).applyQuaternion(lie.q0).add(lie.r0);
      off.x -= plan.x0;
      off.y -= plan.y0;
      off.z -= plan.z0;
      lie.ride = {
        pivot,
        air: new THREE.Quaternion(),
        // (how far each leg's pieces were in the horse he fell from as it
        // was first looked at: falls.js legOutOfHorse)
        legs0: [new Float64Array(LEGS0).fill(NaN), new Float64Array(LEGS0).fill(NaN)],
        lift: this.body ? Math.max(RIDE_OVER_LEAST[0], overHorse(plan, terrain, HORSE_BACK, this.rideBalls(plan), off.x, off.y, off.z)) : Math.max(RIDE_OVER_LEAST[plan.dead ? 2 : 1], overHorse(plan, terrain, LOW_HORSE_BACK, this.rideBalls(plan), off.x, off.y, off.z)),
        off: off.clone(),
        axis: new THREE.Vector3(plan.fx, 0, plan.fz),
        level: new THREE.Quaternion().setFromAxisAngle(tmpV.set(0, 1, 0), Math.atan2(plan.fx, plan.fz)),
        p1: F.b.copy(pelvis).applyQuaternion(q1).add(r1).clone(),
      };
    }
    return lie;
  }

  // The balls of him kept out of the back of the horse that runs on from
  // under him as he falls from its saddle (falls.js overHorse): his pelvis
  // (RIDE_OVER), his elbows and hands as they were last shown (RIDE_OVER_ARM:
  // off his pelvis in the horse's frame), the procedural body's far knee as
  // it comes over its croup (RIDE_OVER_FAR, to the side away from the one he
  // falls to: the stiff leg goes over it as the croup comes up a slope).
  rideBalls(plan) {
    const low = this.body ? 0 : 1;
    const out = new Float64Array(BALL * 6);
    out[3] = RIDE_OVER[low];
    out[4] = ALL_PARTS;
    const far = RIDE_OVER_FAR[low];
    if (far) {
      out[5] = -plan.side * far[0];
      out[6] = far[1];
      out[7] = far[2];
      out[8] = far[3];
      out[9] = far[4];
    }
    // (the realistic body's bones are in its own space: only its object's
    // world matrix is needed; the procedural rig's getWorldPosition brings
    // each piece's ancestors up to date itself)
    if (this.body) this.body.object.updateWorldMatrix(true, false);
    const at = (o, v) => (this.body ? v.setFromMatrixPosition(RB.m.multiplyMatrices(this.body.object.matrixWorld, o.matrixWorld)) : o.getWorldPosition(v));
    const r = this.rig;
    const B = this.body && this.body.bones;
    const pelvis = at(this.body ? B.pelvis : r.hips, RB.a);
    const pts = this.body ? [B.lowerarm_l, B.hand_l, B.lowerarm_r, B.hand_r] : [r.armL, r.handL, r.armR, r.handR];
    for (let k = 0; k < 4; k++) {
      const v = at(pts[k], RB.b);
      // (the procedural arm from its shoulder: its elbow half way to the hand)
      if (!this.body && k % 2 === 0) v.lerp(at(pts[k + 1], RB.c), 0.5);
      v.sub(pelvis);
      const i = BALL * (2 + k);
      out[i] = v.x * plan.fz - v.z * plan.fx;
      out[i + 1] = v.y;
      out[i + 2] = v.x * plan.fx + v.z * plan.fz;
      out[i + 3] = RIDE_OVER_ARM;
      out[i + 4] = ALL_PARTS;
    }
    return out;
  }

  // ---- per-frame update ------------------------------------------------------------------------

  updateAction(dt) {
    const a = this.action;
    a.t += dt;
    if (this.couchCd > 0) this.couchCd -= dt;
    if (this.bumpCd > 0) this.bumpCd -= dt;
    if (this.sepOn) this.sepT += dt;
    switch (a.s) {
      case 'windup':
        if (a.t >= a.dur) {
          if (a.release) this.toSwing();
          else this.setAction('hold', 0, { dir: a.dir, id: a.id, holdFor: a.holdFor });
        }
        break;
      case 'hold':
        if (!this.isPlayer && a.t >= (a.holdFor || 0)) this.toSwing();
        break;
      case 'swing':
        if (!a.hitDone && a.t >= a.dur * T.hitAt) {
          a.hitDone = true;
          this.battle.resolveMelee(this);
        }
        if (this.action === a && a.t >= a.dur) this.setAction('recover', T.recover / (this.weapon.speed * this.atkSpeed), { dir: a.dir });
        break;
      case 'recover':
      case 'bounce':
      case 'stun':
        if (a.t >= a.dur) this.setAction('idle');
        break;
      case 'switch':
        if (a.t >= a.dur) {
          this.wi = a.to;
          this.setupMeshes();
          this.setAction('idle');
          if (this.weapon.cls === 'crossbow' && !this.loaded) this.startReload();
        }
        break;
      case 'draw':
        if (a.t >= a.dur) this.setAction('aim', 0);
        break;
      case 'aim':
        if (a.releaseQueued && a.t >= (a.ready || 0)) this.shoot();
        break;
      case 'reload':
        if (a.t >= a.dur) {
          this.loaded = true;
          this.setAction('idle');
        }
        break;
      default:
    }
    // crossbows reload automatically
    if (this.action.s === 'idle' && this.weapon.cls === 'crossbow' && !this.loaded && (this.ammo[this.weapons[this.wi]] || 0) > 0) this.startReload();
    // an archer's side-on stance, held between shots while he stands, as
    // drawPose has the drawn body (for where he falls: die)
    if (this.weapon.cls === 'bow') {
      const s = this.action.s;
      if (s === 'draw' || s === 'aim' || s === 'recover') this.stanceLeft = STANCE_HOLD;
      else this.stanceLeft = this.horse || this.vel.lengthSq() < 1 ? Math.max(0, this.stanceLeft - dt) : 0;
      this.sideTurn = clamp(this.sideTurn + (this.stanceLeft > 0 ? dt : -dt) * SIDE_RATE, 0, 1);
    } else if (this.sideTurn > 0) {
      this.stanceLeft = 0;
      this.sideTurn = Math.max(0, this.sideTurn - dt * SIDE_RATE);
    }
    // couched lance
    const w = this.weapon;
    if (this.horse && w.lance && this.action.s === 'idle' && this.horse.speed > 7 && this.couchCd <= 0) this.couched = true;
    else if (!this.horse || !w.lance || this.horse.speed < 5.5 || this.action.s !== 'idle') this.couched = false;
    if (this.couched) this.battle.resolveCouch(this);
  }

  startReload() {
    if (this.horse && !this.weapon.mounted) return;
    const w = this.weapon;
    this.setAction('reload', w.reload * (this.isHero ? 1 : 1.1));
  }

  moveSpeedFactor() {
    const s = this.action.s;
    if (s === 'windup' || s === 'hold' || s === 'swing') return 0.62;
    if (s === 'block') return this.activeShield() ? 0.55 : 0.65;
    if (s === 'draw' || s === 'aim') return this.weapon.cls === 'throw' ? 0.7 : 0.4;
    if (s === 'reload') return 0.35;
    if (s === 'stun' || s === 'bounce') return 0.25;
    return 1;
  }

  integrate(dt) {
    const terrain = this.battle.terrain;
    // thrown off his dying horse (killHorse): his pos on his path (falls.js
    // throwAt), by the time he has been on it (the steps since: now, the
    // dead horse's deadT alike); still. The 5 hit points of his fall as he
    // lands (killed by them: he dies in the throw, die); up at its end, his
    // separation coming back (Battle.separate)
    if (this.alive && this.action.s === 'thrown') {
      const p = this.throwPlan;
      const t = p.now + dt;
      throwAt(p, Math.min(t, THROW.time), this.pos);
      p.now = t;
      this.pos.y = terrain.heightAt(this.pos.x, this.pos.z);
      this.vel.set(0, 0, 0);
      if (!p.hit && t >= p.tl - 1e-9) {
        p.hit = 1;
        this.hp -= 5;
        if (this.hp <= 0) {
          this.die(this.throwBy, 'blunt');
          return;
        }
      }
      if (t >= THROW.time - 1e-9) {
        p.on = false;
        this.setAction('idle');
        this.sepOn = true;
        this.sepT = 0;
        this.battle.risen.push(this);
      }
      return;
    }
    if (!this.alive) {
      this.fallS += dt;
      const p = this.fallPlan;
      if (!p.on) {
        this.fallT = Math.min(1, this.fallT + dt / this.fallTime);
        return;
      }
      // a rider's pos on the ground under his pelvis as it goes (falls.js),
      // where he lies once his fall is over
      if (this.fallS >= p.time) {
        p.on = false;
        this.fallT = 1;
        this.pos.x = p.ex;
        this.pos.z = p.ez;
      } else {
        this.fallT = this.fallS / p.time;
        groundAt(p, this.fallS, this.pos);
      }
      this.pos.y = terrain.heightAt(this.pos.x, this.pos.z);
      return;
    }
    if (this.horse) {
      const h = this.horse;
      const turnRate = h.turn * (Math.abs(h.speed) < 3 ? 1.6 : 1.15);
      h.yaw += clamp(this.ride.turn, -1, 1) * turnRate * dt;
      const th = this.ride.throttle;
      const max = h.maxSpeed * (this.move.walk ? 0.45 : 1);
      const target = th > 0.05 ? max * th : th < -0.05 ? -2 : 0;
      if (h.speed < target) h.speed = Math.min(target, h.speed + 5.5 * dt);
      else h.speed = Math.max(target, h.speed - (th < -0.05 ? 9 : th > 0.05 ? 4 : 2.5) * dt);
      // slope slows the horse
      const ahead = terrain.heightAt(this.pos.x + Math.sin(h.yaw) * 1.5, this.pos.z + Math.cos(h.yaw) * 1.5) - this.pos.y;
      if (ahead > 0.3) h.speed *= 1 - Math.min(0.5, ahead * 0.5) * dt * 3;
      this.yaw = h.yaw;
      this.vel.x = Math.sin(h.yaw) * h.speed;
      this.vel.z = Math.cos(h.yaw) * h.speed;
    } else {
      const f = this.moveSpeedFactor();
      let mx = this.move.x;
      let mz = this.move.z;
      const len = Math.hypot(mx, mz);
      if (len > 1) {
        mx /= len;
        mz /= len;
      }
      let speed = this.runSpeed * f * (this.move.walk ? 0.4 : 1);
      // moving backwards is slower
      if (len > 0.01) {
        const dirYaw = Math.atan2(mx, mz);
        const back = Math.abs(wrapAngle(dirYaw - this.yaw));
        if (back > 2) speed *= 0.62;
        else if (back > 1.2) speed *= 0.82;
      }
      const tx = mx * speed;
      const tz = mz * speed;
      const acc = Math.min(1, dt * 9);
      this.vel.x += (tx - this.vel.x) * acc;
      this.vel.z += (tz - this.vel.z) * acc;
      const turnSpeed = this.isPlayer ? 16 : 7;
      this.yaw = approachAngle(this.yaw, this.faceYaw, turnSpeed * dt);
    }
    // (past the map's walkable limit, only a step that brings him back in:
    // terrain.js walkable's `back`)
    let nx = this.pos.x + this.vel.x * dt;
    let nz = this.pos.z + this.vel.z * dt;
    if (!terrain.walkable(this.pos.x, this.pos.z, nx, nz, true)) {
      if (terrain.walkable(this.pos.x, this.pos.z, nx, this.pos.z, true)) {
        nz = this.pos.z;
        this.vel.z = 0;
      } else if (terrain.walkable(this.pos.x, this.pos.z, this.pos.x, nz, true)) {
        nx = this.pos.x;
        this.vel.x = 0;
      } else {
        nx = this.pos.x;
        nz = this.pos.z;
        this.vel.set(0, 0, 0);
        if (this.horse) this.horse.speed *= 0.2;
      }
    }
    this.pos.x = nx;
    this.pos.z = nz;
    this.battle.collideObstacles(this);
    this.pos.y = terrain.heightAt(this.pos.x, this.pos.z);
    if (this.horse) {
      this.horse.hoofT -= dt * Math.abs(this.horse.speed);
      if (this.horse.hoofT < 0 && Math.abs(this.horse.speed) > 2) {
        this.horse.hoofT = 2.2;
        this.battle.sound('hoof', this);
      }
    }
  }

  // ---- animation ---------------------------------------------------------------------------------

  // The pose table of this soldier's rig (poseTable): the model's right
  // shoulder (his own is out or in by a few mm: models.js buildHuman) and
  // its arm, bending if he has a realistic body; his height.
  poses() {
    if (this._poses) return this._poses;
    const r = this.rig;
    this._poses = poseTable(r.shoulder, r.armLen, !!this.body, Math.min(1, Math.round(this.stature.height * 100) / 100));
    return this._poses;
  }

  rightPose(out) {
    const a = this.action;
    const w = this.weapon;
    const tab = this.poses();
    const set = w.cls === 'spear' ? tab.pole : w.twoHanded ? tab.two : tab.one;
    let idle = set.idle;
    // (at rest and on the move: restShare, between `still` and `moving`)
    let still = null;
    let moving = null;
    if (w.lance) {
      if (this.couched) idle = tab.couch;
      else if (this.horse) idle = tab.rideLance;
      else if (this.isPlayer) idle = tab.pole.trail;
      else {
        still = tab.idleLance;
        moving = tab.carryLance;
      }
    } else if (set === tab.one && (this.horse || w.cls === 'throw')) idle = tab.upright;
    // (a pole stood on the ground at rest, carried upright on the move or
    // on a horse; the player's at the trail)
    else if (set === tab.pole) {
      if (this.isPlayer) idle = set.trail;
      else {
        still = set.idle;
        moving = set.carry;
      }
    }
    // (point down at rest, on the shoulder on the move or on a horse)
    else if (w.twoHanded) {
      still = set.idle;
      moving = set.carry;
    }
    if (still) {
      idle = this._idle || (this._idle = armPose());
      blendPose(idle, moving, still, this.restShare());
    }
    if (w.cls === 'bow') {
      blendPose(out, tab.bowRest, tab.bowRest, 0);
      this._shownOnce = false;
      return;
    }
    if (w.cls === 'crossbow') {
      if (a.s === 'reload') blendPose(out, tab.xbowReload, tab.xbowReload, 0);
      else if (a.s === 'aim' || a.s === 'recover') blendPose(out, tab.xbow, tab.xbow, 0);
      else blendPose(out, tab.xbowRest, tab.xbowRest, 0);
      this._shownOnce = false;
      return;
    }
    if (w.cls === 'throw') {
      if (a.s === 'draw') blendPose(out, idle, set.ready.overhead, ease(Math.min(1, a.t / Math.max(0.01, a.dur))));
      else if (a.s === 'aim') blendPose(out, set.ready.overhead, set.ready.overhead, 0);
      else if (a.s === 'recover') blendPose(out, set.strike.overhead, idle, Math.min(1, a.t / 0.35));
      else blendPose(out, idle, idle, 0);
      this._shownOnce = false;
      return;
    }
    // (at rest as he has been, eased to it: his rest pose, as it is)
    if (a.s === 'idle' && a === this._act && !this.hitFrame && !(a.t < this._fromDur)) {
      blendPose(out, idle, idle, 0);
      return;
    }
    const dir = set.ready[a.dir] ? a.dir : w.cls === 'spear' ? 'thrust' : 'right';
    const p = Math.min(1, a.t / Math.max(0.01, a.dur));
    // (a soldier made without the constructor, as the tests make some: his
    // blow's state now)
    if (!this._shown) this.strikeParts();
    // the frame his blow lands (or meets a block) shows it there, whatever
    // he does now (a bounce off the block begins from there: the action that
    // follows eases from the pose shown)
    if (this.hitFrame) {
      this.hitShown(out, set, dir);
      return;
    }
    // a new action: from the pose shown (as he began it)
    if (a !== this._act) {
      this._act = a;
      copyPose(this._from, this._shown);
      this._fromQ.copy(this._from.q);
      this._fromDur = -1;
    }
    switch (a.s) {
      case 'windup':
      case 'hold':
      case 'swing':
        this.blowPose(out, set, dir, p, idle);
        break;
      case 'recover':
        // (a pole drawn back to its guard first, then brought upright and
        // only then slid down to stand on the ground: its butt end not swept
        // through him or the skirt of his coat)
        if (w.cls !== 'spear') blendPose(out, set.strike[dir], idle, ease(p));
        else if (p < 0.5) blendPose(out, set.strike[dir], set.ready[dir], ease(2 * p));
        else blendPose(out, set.ready[dir], idle, ease(2 * p - 1));
        out.ground = idle.ground * smoothstep(0.85, 1, p);
        break;
      case 'bounce':
        blendPose(out, set.ready[dir], idle, p);
        out.pitch -= 0.15 * (1 - a.t / a.dur);
        break;
      case 'block':
        if (this.activeShield()) blendPose(out, idle, idle, 0);
        else blendPose(out, idle, set.block[a.blockDir || 'up'], Math.min(1, a.t / T.blockRaise));
        break;
      case 'stun':
        blendPose(out, idle, idle, 0);
        out.pitch = -0.2 * (1 - a.t / Math.max(0.01, a.dur));
        break;
      default:
        blendPose(out, idle, idle, 0);
    }
    // a new action (but a windup, from it already) eases from the pose shown
    if (this._fromDur < 0 || a.t < this._fromDur) this.easeFrom(out, a);
    // (the pose shown: the one written into, as it stays till the next frame)
    if (this._shown !== out) this._shown = out;
    if (!this._shownOnce) this._shownOnce = true;
  }

  // The kind of the weapon's set of poses (HIT_TURN).
  poseKind(set) {
    const tab = this.poses();
    return set === tab.pole ? 'pole' : set === tab.two ? 'two' : 'one';
  }

  // The frame his blow lands (or meets a block, strike.js strikeHit): the
  // pose of it (hitPose, exactly where it is), into `out` and kept for the
  // rest of the swing (swingPose).
  hitShown(out, set, dir) {
    const st = this.strike;
    const a = this.action;
    // (as the swing worked it out last, if that was for where it lands:
    // within HIT_SAME near the camera, SOLVE_MOVE beyond POSE_DIST[0],
    // solvedOff)
    const d = set.ready[st.dir] ? st.dir : dir;
    const c = this.strikeContact(true);
    const rel = HP.m.subVectors(c.c, this.pos);
    const yaw = this.bodyYaw + this._twistBase;
    const same = this.poseTier() ? SOLVE_MOVE : HIT_SAME;
    if (this._solvedId !== a.id || d !== dir || a.s !== 'swing' || this.solvedOff(c, rel, yaw, same, same)) this.solveHit(this._hit, set, this.poseKind(set), d, true, c, rel, yaw);
    st.frozenId = st.outcomeId;
    this._hitBase = this._twistBase;
    // (a block raised as the blow came, up only in the last SHIFT_TIME
    // before it: met as far as the blade has gone over to it, keepOld; a
    // blow that lands lands where it lands)
    const old = this._old;
    if (old.id === st.outcomeId && st.outcome === 'block') {
      const k = smoothstep(0, SHIFT_TIME, this.battle.time - old.at);
      if (k < 1) blendPose(this._hit, old.hit, this._hit, k);
    }
    copyPose(out, this._hit);
    this._shown = out;
    this._shownOnce = true;
  }

  // His right arm in a blow (the action's windup, hold or swing, `p` of the
  // way through it), into `out`: steady (the realistic body's hand not swayed
  // by the clips: SkinnedHuman.arms).
  blowPose(out, set, dir, p, idle) {
    const a = this.action;
    if (a.s === 'windup') {
      // (from the pose shown as he began it: at rest, or in the middle of
      // the recovery from a blow)
      // (along a smoothstep: its fastest 1.5 times its mean, not ease's 2,
      // the way from a recovery to an overhead guard long)
      const from = this._shownOnce ? this._from : idle;
      blendPose(out, from, this.guard(set, dir), smoothstep(0, 1, p));
      // (a pole stood on the ground lifted off it first)
      out.ground = from.ground * (1 - smoothstep(0, 0.25, p));
    } else if (a.s === 'hold') {
      copyPose(out, this.guard(set, dir));
      out.twist += Math.sin(a.t * 30) * 0.01;
    } else this.swingPose(out, set, this.poseKind(set), dir, p, idle);
    out.steady = 1;
  }

  // The pose `out` of a new action `a` eased from the pose shown as it began
  // (_from; but a windup's, which begins from it already, and one that
  // begins where it is, TURN_LEAST): over TURN_TIME[0] s at least, [1] at
  // most, nothing turning faster than TURN_RATE rad/s on average. The new pose's arm kept the same way round from frame to frame,
  // and eased to that way round, not the nearer: as it moves, it can come to
  // be half a turn from the old one, and the nearer way would flip.
  easeFrom(out, a) {
    if (this._fromDur < 0) {
      const far = !this.body && this.poseTier() === 2;
      const turn = this._shownOnce && a.s !== 'windup' && !far ? easeTurn(this._from, out) : 0;
      const bounce = a.s === 'bounce';
      this._fromDur = turn > TURN_LEAST ? clamp(turn / (bounce ? TURN_RATE_BOUNCE : TURN_RATE), TURN_TIME[0], bounce ? TURN_TIME[2] : TURN_TIME[1]) : 0;
    }
    if (!(a.t < this._fromDur)) return;
    if (out.q.dot(this._fromQ) < 0) out.q.set(-out.q.x, -out.q.y, -out.q.z, -out.q.w);
    this._fromQ.copy(out.q);
    const k = smoothstep(0, this._fromDur, a.t);
    // (the arm along the arc, the rest of the terms straight, in place)
    const from = this._from;
    const q = out.q;
    if (q.dot(from.q) > NLERP_DOT) {
      // (near enough: a normalised straight line between the two, as good
      // and quicker)
      const j = 1 - k;
      q.set(from.q.x * j + q.x * k, from.q.y * j + q.y * k, from.q.z * j + q.z * k, from.q.w * j + q.w * k).normalize();
    } else slerpOn(q, from.q, TMP_POSE.q.copy(q), k);
    out.wrist = from.wrist + (out.wrist - from.wrist) * k;
    out.twist = from.twist + (out.twist - from.twist) * k;
    out.pitch = from.pitch + (out.pitch - from.pitch) * k;
    out.ext = from.ext + (out.ext - from.ext) * k;
    out.ground = from.ground + (out.ground - from.ground) * k;
    out.free = from.free + (out.free - from.free) * k;
    out.floor = from.floor + (out.floor - from.floor) * k;
    out.steady = from.steady + (out.steady - from.steady) * k;
    out.slide = from.slide + (out.slide - from.slide) * k;
  }

  // His guard for a blow `dir` (the set's `ready`): a thrust at a rider, on
  // foot, with its point up over his horse (`high`, as far as strike.js
  // trackStrike has eased him to it).
  guard(set, dir) {
    const h = this.strike.high;
    if (!(h > 0) || !set.ready.high || (dir !== 'thrust' && set !== this.poses().pole)) return set.ready[dir];
    blendPose(GUARD, set.ready[dir], set.ready.high, h);
    return GUARD;
  }

  // His right arm in a swing (`p` of the way through it), into `out`: from his
  // guard to the pose as his blow lands (hitPose) at T.hitAt of it, faster
  // and faster (approach); then, if it missed, on through (a cut on along
  // its arc, MISS_ARC; a thrust to the end of the swing, strike), slowing;
  // if it hit, braking in the body and drawn back out of it the way it came
  // (HIT_ON_TURN, HIT_STOP, HIT_BACK). The pose as it lands is kept from then
  // on.
  swingPose(out, set, kind, dir, p, idle) {
    const a = this.action;
    const st = this.strike;
    const hit = this._hit;
    const h = T.hitAt;
    const frozen = st.frozenId === a.id;
    if (!frozen) {
      // (worked out anew as the point it goes to moves on (SOLVE_MOVE, in
      // his frame: him turned SOLVE_TURN) or to a new one (a new target, a
      // block, his aim turned with nobody: as the old pose was, eased from,
      // keepOld), SOLVE_LEAST after the last at the soonest (the point not
      // looked at sooner), SOLVE_MOST s at most after it; and as it lands)
      const fresh = this._solvedId !== a.id;
      const last = p >= h;
      const since = a.t - this._solvedAt;
      const tier = this.poseTier();
      if (fresh || last || since >= SOLVE_LEAST[tier]) {
        const shift = st.shiftAt;
        const c = this.strikeContact(false);
        const shifted = st.shiftAt !== shift && !fresh;
        if (shifted) this.keepOld(st.shiftAt);
        const rel = HP.m.subVectors(c.c, this.pos);
        const yaw = this.bodyYaw + this._twistBase;
        // (beyond POSE_DIST[0] on the way SOLVE_MOST after the last at the
        // soonest, and as it lands kept within SOLVE_MOVE: hitShown)
        const same = last && !tier ? HIT_SAME : SOLVE_MOVE;
        const off = (last || !tier || since >= SOLVE_MOST) && this.solvedOff(c, rel, yaw, same, last && !tier ? HIT_SAME : SOLVE_TURN);
        if (fresh || shifted || off) this.solveHit(hit, set, kind, dir, false, c, rel, yaw);
      }
      if (last) {
        st.frozenId = a.id;
        this._hitBase = this._twistBase;
      }
    }
    if (p < h && !frozen) {
      const u = p / h;
      const guard = this.guard(set, dir);
      this.approach(out, guard, u * u);
      // (from the pose of the point before a new one, more and more)
      const old = this._old;
      if (old.id === a.id) {
        const k = smoothstep(0, SHIFT_TIME, this.battle.time - old.at);
        if (k < 1) {
          this.swapOld();
          this.approach(TMP_POSE, guard, u * u);
          this.swapOld();
          blendPose(out, TMP_POSE, out, k);
        }
      }
      return;
    }
    this.afterHit(out, set, dir, clamp((p - h) / (1 - h), 0, 1), idle);
    // (his torso kept turned as it was as the blow landed, not after his aim
    // at the man the blow pushed back; a rider's cut follows the man he
    // passes, its blade drawn back off him, his thrust's point raised off)
    if (!this.horse || dir === 'thrust') out.twist += clamp(this._hitBase - this._twistBase, -1, 1);
  }

  // How far he is from the camera: within character.js POSE_DIST[0] (0),
  // within [1] (1), farther (2).
  poseTier() {
    return poseTier(this.battle, this);
  }

  // Whether the point his blow goes to now (the contact `c`, `rel` from him,
  // his torso turned `yaw`) is off the one its pose was last worked out for
  // by more than `move` m or `turn` rad, or of another kind (swingPose).
  solvedOff(c, rel, yaw, move, turn) {
    return c.kind !== this._solvedKind || c.parry !== this._solvedParry || rel.distanceToSquared(this._solvedRel) > move * move || Math.abs(wrapAngle(yaw - this._solvedYaw)) > turn || bodyOff(this.hitBody(), this._solvedBody) || (!!this.horse && leanOff(this.riderLean(), this._solvedLean));
  }
  // The pose as his blow lands worked out (hitPose) for the contact `c`, and
  // what it was worked out for kept (solvedOff).
  solveHit(out, set, kind, dir, exact, c, rel, yaw) {
    this.hitPose(out, set, kind, dir, exact, c);
    this._solvedId = this.action.id;
    this._solvedAt = this.action.t;
    this._solvedRel.copy(rel);
    this._solvedYaw = yaw;
    this._solvedKind = c.kind;
    this._solvedParry = c.parry;
    copyBody(this._solvedBody, this._bodyHit);
    const L = this._lean;
    const S = this._solvedLean;
    S.x = L.x;
    S.z = L.z;
    S.a = L.a;
  }

  // The pose of the blow as it lands and how it comes in, as they are now
  // (hitPose: _hit, _pre, _arc, _arcAxis), kept as a new point to go to
  // begins (`at`, the battle's time: swingPose eases from them to the new
  // ones over SHIFT_TIME, the blade not leaping to another way of coming
  // in); swapOld swaps them with the ones in use.
  keepOld(at) {
    const old = this._old;
    copyPose(old.hit, this._hit);
    copyPose(old.pre, this._pre);
    old.arc = this._arc;
    old.axis.copy(this._arcAxis);
    old.id = this.action.id;
    old.at = at;
  }
  swapOld() {
    const old = this._old;
    const hit = this._hit;
    this._hit = old.hit;
    old.hit = hit;
    const pre = this._pre;
    this._pre = old.pre;
    old.pre = pre;
    const arc = this._arc;
    this._arc = old.arc;
    old.arc = arc;
    const axis = this._arcAxis;
    this._arcAxis = old.axis;
    old.axis = axis;
  }

  // His right arm after the blow landed (or not), `r` of the rest of the
  // swing, into `out` (swingPose).
  afterHit(out, set, dir, r, idle) {
    const a = this.action;
    const st = this.strike;
    const hit = this._hit;
    const landed = st.outcomeId === a.id && (st.outcome === 'hit' || st.outcome === 'horse');
    if (!landed) {
      // (a cut on along its arc, slowing; a thrust to the end of the swing)
      const arc = this.body && set !== this.poses().one ? MISS_ARC_TWO : MISS_ARC;
      if (this._arc > 0) this.along(out, 1 + (arc / this._arc) * (1 - (1 - r) ** 3));
      else blendPose(out, hit, set.strike[dir], 1 - (1 - r) ** 3);
      return;
    }
    // (a rider's drawn back at once, fastest first, his horse carrying him
    // past; a thrust of his back along its line, then raised to its rest)
    const from = this.horse ? HIT_BACK_RIDER[0] : HIT_STOP;
    const back = this.horse ? HIT_BACK_RIDER[1] : HIT_BACK;
    const x = clamp((r - from) / (1 - from), 0, 1);
    const off = back * (this.horse ? 1 - (1 - x) ** 2 : x * x * (3 - 2 * x));
    if (this.horse && dir === 'thrust') {
      this.along(out, 1 - Math.min(1, 2.5 * off));
      blendPose(TMP_POSE, out, idle, off * smoothstep(0.2, 1, r));
      copyPose(out, TMP_POSE);
      return;
    }
    if (this._arc > 0) {
      const on = this.horse ? 0 : (HIT_ON_TURN / this._arc) * (1 - (1 - Math.min(1, r / HIT_STOP)) ** 3);
      this.along(out, 1 + on * (1 - smoothstep(from, 1, r)) - off);
    } else this.along(out, 1 - off);
  }

  // His right arm on the way to the hit, `u` of it (0: his guard, 1: as it
  // lands), into `out`: to where the blow's last stretch begins (_pre), then
  // along it (along), at the same rate all the way; his torso turned and bent
  // on to the hit's all the while.
  approach(out, guard, u) {
    const hit = this._hit;
    const pre = this._pre;
    // (how far from his guard to where the last stretch begins, and along
    // it: kept from the solve for his guard as it is, GUARD aside, which a
    // thrust at a rider eases)
    const ways = this._ways;
    if (ways.hit !== hit || ways.solve !== this._solves || ways.guard !== guard || guard === GUARD) {
      ways.d0 = poseTurn(guard, pre);
      ways.d1 = this._arc > 0 ? this._arc : poseTurn(pre, hit);
      ways.hit = hit;
      ways.solve = this._solves;
      ways.guard = guard;
    }
    const d0 = ways.d0;
    const d1 = ways.d1;
    const u1 = d0 / Math.max(1e-6, d0 + d1);
    if (u < u1) blendPose(out, guard, pre, u / u1);
    else this.along(out, (u - u1) / Math.max(1e-6, 1 - u1));
    out.twist = guard.twist + (hit.twist - guard.twist) * u;
    out.pitch = guard.pitch + (hit.pitch - guard.pitch) * u;
  }

  // His right arm on the blow's last stretch, `k` of it (0: its start, _pre;
  // 1: as it lands; past 1, on through), into `out`: a cut's arm and blade
  // turned about the axis of its arc through his shoulder (_arcAxis, in the
  // torso's space: the blade comes onto the body along its surface and goes
  // back off it the way it came); a thrust's along its line.
  along(out, k) {
    const hit = this._hit;
    if (this._arc > 0) {
      copyPose(out, hit);
      out.q.premultiply(HP.arcQ.setFromAxisAngle(this._arcAxis, -this._arc * (1 - k)));
    } else blendPose(out, this._pre, hit, clamp(k, 0, 1));
  }

  // The pose of his right arm as his blow lands, into `out` (poseTable's
  // shape): the striking part of his weapon on the point the blow goes to
  // now (strike.js strikePoint: on whom the rule would hit, or did at
  // `exact`, as he will be then; solveStrike), from his shoulder as his torso
  // will be turned (HIT_TURN, REACH_LEAN: hitShoulder). And how it comes in
  // (approach): a cut along an arc of ARC rad about the axis through his
  // shoulder square to his arm and blade (_arc, _arcAxis), from where it
  // begins (_pre); a thrust along its line, from APPROACH m back (_pre).
  hitPose(out, set, kind, dir, exact, c = null) {
    const r = this.rig;
    this._solves++;
    // (the body in the blow within the legs' IK; beyond it his spine alone
    // turns, as far as before it: stance.js IK_DIST, IK_DIST_LOW)
    // (at a rider, by his horse's shoulder, a blow that turns him to his
    // left turns his chest no farther than before the body in the blow:
    // his right shoulder forward as far again takes the blade into the
    // horse)
    const spec = weaponSpec(this);
    if (!spec) {
      copyPose(out, set.strike[dir]);
      out.steady = 1;
      copyPose(this._pre, out);
      this._arc = 0;
      return;
    }
    if (!c) c = this.strikeContact(exact);
    const bodied = !this.horse && this.stanceAt() !== 'far';
    const table = !bodied || (c.rider && blowSide(this.weapon, dir) > 0) ? HIT_TURN_LOW : this.lowStraight(kind, dir) ? HIT_TURN_STRAIGHT : HIT_TURN;
    const turn = (table[kind] && table[kind][dir]) || table.one[dir] || [0, 0];
    out.twist = turn[0];
    out.pitch = turn[1];
    out.ground = out.free = out.floor = out.slide = 0;
    out.steady = 1;
    // (the low graphics' arm is straight; the realistic body's bends its
    // elbow, its grip as far as its wrist reaches and the hand beyond it:
    // fitStrike)
    const k = r.root.scale.x;
    const len = r.armLen * k;
    const reach = HP.reach;
    const two = this.twoHands(kind);
    if (this.body) {
      const arm = this.body.limbs.arm_r;
      reach.max = (arm.a + arm.b) * WRIST_REACH + this.body.hand.r.grip.length();
      reach.want = 0.99 * reach.max;
      reach.min = 0.5 * reach.max;
    } else {
      // (the low graphics' straight arm made shorter with both hands on the
      // weapon, as the realistic body's bends: animateRig)
      reach.max = reach.want = len;
      reach.min = two ? len * LOW_SHORT : len;
    }
    // his torso then, in the world, and his shoulder (and the other, with
    // both hands on the weapon: twoHands); turned and bent on as far as the
    // point is beyond what he reaches easily (REACH_LEAN)
    let tq = this.hitShoulder(turn[0], turn[1], two);
    const far = HP.s.distanceTo(c.c) - c.r * 0.5 - REACH_EASY * (len + spec.len * (c.kind === 'point' && c.thrust ? 1 : spec.to));
    const leans = bodied ? REACH_LEAN : REACH_LEAN_LOW;
    const lean = clamp(far / leans[0], 0, 1);
    if (lean > 0) {
      // (a blow that turns him to his right leans on, the chest no less
      // turned past the pelvis)
      const back = bodied && this.strike.step.side < 0;
      out.twist += (back ? REACH_LEAN_BACK[0] : leans[1]) * lean;
      out.pitch += (back ? REACH_LEAN_BACK[1] : leans[2]) * lean;
      tq = this.hitShoulder(out.twist, out.pitch, two);
    }
    const S = HP.s;
    const low = kind !== 'one';
    // (his torso's forward then: the hand of a thrust kept ahead of his
    // shoulder along it, strike.js pointStrike)
    reach.fwd = HP.f.set(0, 0, 1).applyQuaternion(tq);
    let sol = this.fitStrike(S, c, spec, reach, low, HP.sol, false, two);
    tq.invert();
    this.armTerms(out, S, sol, tq, len);
    if (c.kind !== 'point') {
      // too far for a cut along the body (by FAR_END[0] m to [1]), or an
      // overhead blow that reaches the head only with its blade rising (a
      // poke over it: strike.js TOP_LEAST, by TOP_FADE more and more): the
      // end of the blade on the near side of it instead, more and more (as
      // far as that reaches: END_SHORT)
      const short = shortOf(c, sol);
      let w = far > -FAR_END[1] ? smoothstep(FAR_END[0], FAR_END[1], short) * smoothstep(-FAR_END[1], 0, far) : 0;
      if (c.kind === 'top' && !sol.near) w = Math.max(w, 1 - smoothstep(TOP_LEAST - TOP_FADE, TOP_LEAST, sol.way));
      if (w > 0) {
        const end = this.fitStrike(S, c, spec, reach, low, HP.sol2, true, two);
        w *= 1 - smoothstep(END_SHORT[0], END_SHORT[1], shortOf(c, end) - short);
        if (w > 0 && this.body) {
          // (the realistic body: the hand and the blade between the two,
          // its pose worked out from there, the arc of the cut too. Its arm
          // pose blended instead swings the blade off both: the two can lie
          // far apart, a cut from the left uphill with both hands, and
          // halfway between them the blade went 30 cm wide)
          sol = mixStrike(HP.solMix, sol, end, w);
          this.armTerms(out, S, sol, tq, len);
        } else if (w > 0) {
          this.armTerms(copyPose(TMP_POSE, out), S, end, tq, len);
          blendPose(out, out, TMP_POSE, w);
        }
      }
    }
    const pre = this._pre;
    copyPose(pre, out);
    if (c.kind === 'point') {
      // (a thrust: its point APPROACH m back towards him first)
      const P = HP.p.copy(sol.blade).multiplyScalar(sol.s).add(sol.hand);
      const back = HP.c2;
      back.kind = c.kind;
      back.thrust = c.thrust;
      back.dir = c.dir;
      back.rider = c.rider;
      back.side = c.side;
      back.parry = c.parry;
      back.r = c.r;
      back.c.copy(c.c).add(HP.d.subVectors(S, P).setY(0).setLength(APPROACH));
      const from = this.fitStrike(S, back, spec, reach, low, HP.sol2, false, two);
      // (worked out apart it can come out another way of holding it (a
      // two-handed thrust from the hip, from over the left shoulder back
      // there): then, on the realistic body, from where it lands back along
      // its own line, as one; else its arms snapped over 2 rad in a frame)
      if (this.body && (from.hand.distanceToSquared(sol.hand) > (APPROACH_OFF * APPROACH) ** 2 || from.blade.dot(sol.blade) < APPROACH_DOT)) {
        from.blade.copy(sol.blade);
        from.hand.copy(sol.hand).addScaledVector(sol.blade, -APPROACH);
        from.s = sol.s;
        from.slide = sol.slide;
      }
      this.armTerms(pre, S, from, tq, len);
      this._arc = 0;
      return;
    }
    // (a cut: the axis of its arc, the way that brings the blade into the
    // body where it lands)
    const P = HP.p.copy(sol.blade).multiplyScalar(sol.s).add(sol.hand);
    const n = HP.n.subVectors(sol.hand, S).cross(sol.blade);
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0).cross(sol.blade);
    n.normalize();
    const v = HP.d.subVectors(P, S);
    const inward = HP.b.subVectors(c.c, P);
    if (c.kind === 'cut') inward.y = 0;
    if (HP.o.crossVectors(n, v).dot(inward) < 0) n.negate();
    this._arcAxis.copy(n).applyQuaternion(tq);
    this._arc = ARC;
    pre.q.premultiply(HP.arcQ.setFromAxisAngle(this._arcAxis, -ARC));
  }

  // The contact his blow goes to now (strike.js strikePoint): on whom the
  // rule would hit (or did: `exact`, the frame of the hit), as he will be
  // when it lands; at his shield or blade if he will be blocking then.
  strikeContact(exact) {
    const a = this.action;
    const st = this.strike;
    const known = exact || st.outcomeId === a.id;
    let target = known ? st.hitTarget : st.id === a.id ? st.target : null;
    if (target && !known && !target.alive) target = null;
    const ahead = !exact && a.s === 'swing' ? Math.max(0, T.hitAt * a.dur - a.t) : 0;
    return strikePoint(this.battle, this, target, ahead, known ? st.outcome === 'block' : null, exact);
  }

  // The hand and blade of a blow from S onto the contact `c` (strike.js
  // solveStrike, into `out`); the realistic body's wrist (behind the grip
  // along the hand) within its arm's reach, the grip brought in so far if
  // not.
  fitStrike(S, c, spec, reach, low, out, end = false, two = null) {
    // (the realistic body steps into a cut: across the line to him,
    // strike.js solveStrike's `cross`)
    const cross = !!this.body;
    solveStrike(S, c, spec, reach, low, out, end, two, cross);
    if (!this.body) return out;
    const arm = this.body.limbs.arm_r;
    const most = (arm.a + arm.b) * WRIST_REACH;
    const g = this.body.hand.r.grip.length();
    const want = reach.want;
    for (let i = 0; i < 2; i++) {
      const d = HP.w.subVectors(out.hand, S).normalize();
      const e = d.addScaledVector(out.blade, -d.dot(out.blade));
      if (e.lengthSq() < 1e-6) break;
      const wrist = e.normalize().multiplyScalar(-g).add(out.hand);
      const over = wrist.distanceTo(S) - most;
      if (over <= 0.005) break;
      // (drawn in as far as it goes already: as it was)
      const next = Math.max(reach.min, reach.want - over - 0.01);
      if (next === reach.want) break;
      reach.want = next;
      solveStrike(S, c, spec, reach, low, out, end, two, cross);
    }
    reach.want = want;
    return out;
  }

  // A blow's hand and blade (solveStrike's `sol`, in the world, from the
  // shoulder S) in the terms of the pose tables, into `out`: the arm's
  // quaternion and the wrist's angle in the torso's space (`toTorso`: the
  // world's into it), the hand's distance of the arm's length `len`, how far
  // the weapon slid back in the hand.
  // (In plain numbers, step by step as the vectors' own methods go:
  // subVectors, length, divideScalar, applyQuaternion, dot, addScaledVector,
  // normalize; the same to the last bit, and a few of them in every blow
  // worked out.)
  armTerms(out, S, sol, toTorso, len) {
    const qx = toTorso.x;
    const qy = toTorso.y;
    const qz = toTorso.z;
    const qw = toTorso.w;
    // the arm's way, the hand from the shoulder, in the torso's space (d)
    let x = sol.hand.x - S.x;
    let y = sol.hand.y - S.y;
    let z = sol.hand.z - S.z;
    const rho = Math.sqrt(x * x + y * y + z * z) || 1;
    const inv = 1 / rho;
    x *= inv;
    y *= inv;
    z *= inv;
    let tx = 2 * (qy * z - qz * y);
    let ty = 2 * (qz * x - qx * z);
    let tz = 2 * (qx * y - qy * x);
    const dx = x + qw * tx + qy * tz - qz * ty;
    const dy = y + qw * ty + qz * tx - qx * tz;
    const dz = z + qw * tz + qx * ty - qy * tx;
    // the blade's (b), less its share along the arm: the wrist's bend
    x = sol.blade.x;
    y = sol.blade.y;
    z = sol.blade.z;
    tx = 2 * (qy * z - qz * y);
    ty = 2 * (qz * x - qx * z);
    tz = 2 * (qx * y - qy * x);
    let bx = x + qw * tx + qy * tz - qz * ty;
    let by = y + qw * ty + qz * tx - qx * tz;
    let bz = z + qw * tz + qx * ty - qy * tx;
    const along = bx * dx + by * dy + bz * dz;
    bx += dx * -along;
    by += dy * -along;
    bz += dz * -along;
    out.wrist = Math.atan2(along, Math.sqrt(bx * bx + by * by + bz * bz));
    // (the way the wrist bends, square to the arm: the blade's; the blade
    // nearly along the arm, up (or ahead) more and more, TWIST_HOLD: else
    // the arm turns about itself at random as the blade passes its line)
    let ux = 0 + dx * -dy;
    let uy = 1 + dy * -dy;
    let uz = 0 + dz * -dy;
    if (ux * ux + uy * uy + uz * uz < 1e-4) {
      ux = 0 + dx * -dz;
      uy = 0 + dy * -dz;
      uz = 1 + dz * -dz;
    }
    const ui = 1 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
    bx += ux * ui * TWIST_HOLD;
    by += uy * ui * TWIST_HOLD;
    bz += uz * ui * TWIST_HOLD;
    armQuatOf(dx, dy, dz, bx, by, bz, out.q);
    out.ext = Math.min(1, rho / len);
    out.slide = sol.slide || 0;
  }

  // His torso's turn in the world (into HP.q, returned) and his shoulder
  // (HP.s) with the torso turned `twist` to his left of his aim and bent
  // `pitch` forward (as animateRig turns it): the rig's, or the realistic
  // body's as its spine turns (SkinnedHuman.shoulderAt).
  hitShoulder(twist, pitch, two = null) {
    const r = this.rig;
    const k = r.root.scale.x;
    // (turned about y, then bent about x: the torso's rotation, order YXZ)
    const x = (pitch - this.aimPitch * 0.3) / 2;
    const y = (this._twistBase + twist) / 2;
    const cx = Math.cos(x);
    const sx = Math.sin(x);
    const cy = Math.cos(y);
    const sy = Math.sin(y);
    const tq = HP.q.set(sx * cy, cx * sy, -sx * sy, cx * cy);
    // (a rider leaning as his blow lands: riderLean)
    if (this.horse) {
      const L = this.riderLean();
      if (L.a > 0) tq.premultiply(LEAN_Q.setFromAxisAngle(LEAN_AXIS.set(L.z, 0, -L.x), L.a));
    }
    const held = this.body && this.body.held;
    // (his body as it will be then: hitBody; his pelvis no farther than
    // SPINE_MOST from his torso, as the realistic body's legsAndHips keeps it)
    let body = this.hitBody();
    if (held && !this.horse) {
      const over = wrapAngle(this._twistBase + twist - (this.body.hipYaw + (this.seatTurn || 0) + body.yaw));
      if (Math.abs(over) > SPINE_MOST) {
        body = copyBody(HP.body, body);
        body.yaw += over - Math.sign(over) * SPINE_MOST;
      }
    }
    for (let i = two ? 1 : 0; i >= 0; i--) {
      const S = i ? HP.sl : HP.s;
      if (held) this.body.shoulderAt(this, tq, S, i === 1, body);
      // (the low graphics' hips as the walk has them, moved as the blow
      // will have moved them then: lowBody)
      else S.copy((i ? r.armL : r.armR).position).multiplyScalar(k).applyQuaternion(tq).add(HP.o.set(body.side, r.hips.position.y * k + body.drop, body.fwd));
      S.applyQuaternion(r.root.quaternion).add(r.root.position);
    }
    tq.premultiply(r.root.quaternion);
    return tq;
  }

  // Both his hands on his weapon in the blow (its set `kind`, HIT_TURN; no
  // shield on his arm, no lance on a horse): where his second hand takes it
  // and how far it reaches (strike.js solveStrike's `two`, its shoulder
  // set by hitShoulder), or null.
  twoHands(kind) {
    const w = this.weapon;
    const ranges = kind !== 'one' && secondRanges(w);
    if (!ranges || this.activeShield() || (w.lance && this.horse)) return null;
    const two = HP.two;
    const r = this.rig;
    if (this.body) {
      // (its wrist within the reach of its arm's IK, character.js REACH: the
      // grip as far again as the hand's back)
      const arm = this.body.limbs.arm_l;
      two.min = 0;
      two.max = (arm.a + arm.b) * SECOND_REACH + this.body.hand.l.back;
    } else {
      // (the low graphics' straight arm a little shorter or longer:
      // secondRig)
      const len = r.armLen * r.root.scale.x;
      two.min = len * LOW_REACH[0] * (1 + LOW_MARGIN);
      two.max = len * LOW_REACH[1] * (1 - LOW_MARGIN);
    }
    const range = secondFor(ranges[0], this.body ? this.body.k : this.stature.height, SECOND_AT);
    two.from = range[1];
    two.to = range[2];
    return two;
  }

  // The body in his blow now (strike.js blowBody, into _body, returned): a
  // new action (a bounce off a block, a stun, a blow after a blow) eased
  // from the body shown as it began, nothing moving faster than BODY_EASE
  // (rad/s, m/s) on average, over BODY_TIME[0] s at least and [1] at most;
  // a blow's own actions (its windup, hold, swing and recovery) go on from
  // one another as they are.
  bodyNow() {
    const out = this._body;
    const a = this.action;
    if (a !== this._bodyAct) {
      this._bodyAct = a;
      copyBody(this._bodyFrom, out);
      blowBody(this, out);
      const d = Math.max(Math.abs(out.yaw - this._bodyFrom.yaw) / BODY_EASE[0], Math.hypot(out.fwd - this._bodyFrom.fwd, out.side - this._bodyFrom.side, out.drop - this._bodyFrom.drop) / BODY_EASE[1], Math.abs(out.lean - this._bodyFrom.lean) / BODY_EASE[2]);
      this._bodyDur = d > BODY_STILL ? clamp(d, BODY_TIME[0], BODY_TIME[1]) : 0;
    } else blowBody(this, out);
    if (a.t < this._bodyDur) {
      const k = smoothstep(0, this._bodyDur, a.t);
      const f = this._bodyFrom;
      out.yaw = f.yaw + (out.yaw - f.yaw) * k;
      out.fwd = f.fwd + (out.fwd - f.fwd) * k;
      out.side = f.side + (out.side - f.side) * k;
      out.drop = f.drop + (out.drop - f.drop) * k;
      out.lean = f.lean + (out.lean - f.lean) * k;
    }
    return out;
  }

  // The body in his blow as it lands (strike.js blowBody at its hit), as
  // his stance will hold it then (stanceAt: whole, as far as its weight;
  // its turn alone on the move; none beyond the legs' IK). Into _bodyHit,
  // returned.
  hitBody() {
    const out = this._bodyHit;
    blowBody(this, out, true);
    const k = this.stanceAt();
    if (k === 'stand') {
      // (moved as far as the stance's weight on the legs is now, as the pose
      // shows it: its frame of the hit, worked out then, the same)
      const w = this.body ? this.body.legs.w : this._legs.w;
      if (w < 1) {
        out.fwd *= w;
        out.side *= w;
        out.drop *= w;
      }
      return out;
    }
    if (k === 'far') out.yaw = 0;
    out.fwd = out.side = out.drop = 0;
    return out;
  }

  // How far along his weapon from the grip (at `grip`, its axis `axis`) its
  // blow is nearest where the pose of the hit was worked out to land (the
  // contact, solveHit; within strike.js weaponSpec's blade), or 0.
  strikeLength(dir, grip, axis) {
    const spec = weaponSpec(this);
    if (!spec) return 0;
    const r = this._solvedRel;
    const along = (this.pos.x + r.x - grip.x) * axis.x + (this.pos.y + r.y - grip.y) * axis.y + (this.pos.z + r.z - grip.z) * axis.z;
    return clamp(along, spec.len * (dir === 'thrust' ? 1 : spec.from), spec.len);
  }

  // How his stance holds his body in a blow as it lands (stance.js
  // stanceKind): the realistic body's (SkinnedHuman.stanceAt) or the low
  // graphics' rig's (lowBody).
  stanceAt() {
    return this.body ? this.body.stanceAt() : stanceKind(this._legs, this._legsNear);
  }

  // A rider's lean in his blow (stage 4.6, "Тіло в ударі"), as it lands:
  // towards the man on foot it is meant for (strike.js trackStrike: whom it
  // will hit), into _lean (its axis in his horse's frame, level, and its
  // angle); kept as it was once the blow is past (its share then going:
  // blowBody), none at a rider. RIDER_LEAN.
  riderLean() {
    const L = this._lean;
    const st = this.strike;
    const a = this.action;
    if (st.id !== a.id) return L;
    const t = st.outcomeId === a.id ? st.hitTarget : st.target;
    if (!t || t.horse || !t.alive) {
      L.a = 0;
      return L;
    }
    const k = this.rig.root.scale.x;
    const yaw = this.horse.yaw;
    const dx = t.pos.x - this.pos.x;
    const dz = t.pos.z - this.pos.z;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const lx = dx * c - dz * sn;
    const lz = (dx * sn + dz * c) * RIDER_AHEAD;
    const l = Math.sqrt(lx * lx + lz * lz) || 1;
    const down = this.rig.root.position.y + (HIPS + this.rig.shoulder.y) * k - t.pos.y - RIDER_AIM * t.stature.height;
    L.x = lx / l;
    L.z = lz / l;
    L.a = clamp(RIDER_LEAN[0] * Math.atan2(down, Math.sqrt(dx * dx + dz * dz)), 0, RIDER_LEAN[1]);
    return L;
  }

  // Whether the low graphics' rig's blow of the set `kind` (HIT_TURN) and
  // way `dir` turns his chest about as before the body in the blow
  // (HIT_TURN_STRAIGHT; his hips half as far, LOW_TWO_HIPS): but a cut from the side with one
  // hand, its straight arm, with the chest turned as far as the realistic
  // body's, takes the blade too deep at close quarters (into a horse).
  lowStraight(kind, dir) {
    return !this.body && (kind !== 'one' || dir === 'thrust' || dir === 'overhead');
  }

  // The low graphics' rig in a blow (stage 4.6, "Тіло в ударі"; the
  // realistic body's: SkinnedHuman.legsAndHips): standing, his feet planted
  // (stance.js, as the walk's legs have them, the blow's foot stepping), his
  // hips turned, moved and lowered with the blow (bodyNow) as far as the
  // stance's weight, each leg pointed at its foot and made as much longer
  // or shorter as it needs within LOW_LEG (the leg has no knee); on the
  // move or beyond IK_DIST_LOW of the camera his torso alone turns (as the
  // rig's turn already has it), his legs the walk's. Keeps his torso
  // within SPINE_MOST of his hips (turn: the torso's turn on his body).
  // Returns the hips' turn (the torso is turned as much less). `dt` 0:
  // nothing moves on (stance.js).
  lowBody(dt, bodyYaw, turn) {
    const r = this.rig;
    const a = this.action;
    const s = a.s;
    const now = this.battle.time || 0;
    const S = this._legs;
    const blowing = !this.horse && this.alive && (s === 'windup' || s === 'hold' || s === 'swing' || s === 'recover' || now < this.footBack || S.on || (a === this._bodyAct && a.t < this._bodyDur));
    let near = false;
    if (blowing) {
      const cam = this.battle.camera;
      near = !cam || cam.position.distanceToSquared(this.pos) < IK_DIST_LOW * IK_DIST_LOW;
      this._legsNear = near;
    }
    const k = r.root.scale.x;
    if (blowing && (S.on || (near && (s === 'windup' || s === 'hold') && this.vel.x * this.vel.x + this.vel.z * this.vel.z < STANCE.start * STANCE.start))) {
      if (!this._lowGround) this._lowGround = groundOf(this.battle.terrain);
      S.ankle = (HIPS + LEG_ANKLE[1]) * k;
      // (the walk's feet worked out only if the stance needs them: lowFeet)
      this._lowFresh = false;
      stanceUpdate(S, this, this._lowFeet, now, dt, near, this._lowGround, this._lowFeetFn);
      if (S.setOff) {
        // (walked off: the walk's legs with the foot that stepped ahead)
        this.walkPhase = S.setOff === 2 ? HALF_PI : 3 * HALF_PI;
        S.setOff = 0;
      }
    }
    // (no stance, on the move or beyond the legs' IK: the torso alone turns,
    // as the rig's turn has it; the hips and legs the walk's)
    if (!blowing || !S.on || !S.ik) {
      if (this._lowTouched) {
        this._lowTouched = false;
        r.hips.position.x = r.hips.position.z = 0;
        turnTo(r.hips, 0, 0, 0);
        r.legL.scale.y = r.legR.scale.y = 1;
      }
      if (!blowing && S.on) S.on = false;
      const shown = this._lowShown;
      shown.yaw = shown.fwd = shown.side = shown.drop = 0;
      return 0;
    }
    const prof = this.bodyNow();
    const w = S.w;
    const wf = footShare(S);
    // (the walk's feet, as the legs and hips are before they are moved
    // here: what the feet are shown from as the weight comes and goes)
    if (wf < 1) this._lowFeetFn();
    // (his straight arms in most blows: his chest turned about as before
    // the body in the blow, his hips half as far that way: lowStraight)
    const wp = this.weapon;
    const kind = wp.cls === 'spear' ? 'pole' : wp.twoHanded ? 'two' : 'one';
    if (a.dir) this._lowDir = a.dir;
    let gain = 1;
    if (this.lowStraight(kind, this._lowDir)) {
      const t = HIT_TURN_STRAIGHT[kind][this._lowDir] || HIT_TURN_STRAIGHT.one[this._lowDir];
      gain = t ? (LOW_TWO_HIPS * t[0] * this.strike.step.side) / BLOW.hit : 0;
    }
    let yaw = prof.yaw * w * gain;
    // (his torso turned no farther than SPINE_MOST from his hips)
    const over = wrapAngle(turn - yaw);
    if (Math.abs(over) > SPINE_MOST) yaw += over - Math.sign(over) * SPINE_MOST;
    const shown = this._lowShown;
    shown.yaw = yaw;
    shown.fwd = prof.fwd * w;
    shown.side = prof.side * w;
    shown.drop = prof.drop * w;
    this._lowTouched = true;
    const hx = shown.side / k;
    const hy = r.hips.position.y + shown.drop / k;
    const hz = shown.fwd / k;
    r.hips.position.set(hx, hy, hz);
    turnTo(r.hips, 0, yaw, 0);
    if (!w) {
      r.legL.scale.y = r.legR.scale.y = 1;
      return yaw;
    }
    // each leg at its foot: where the walk has it, to where the stance
    // shows it as far as its weight (the world), from its hip; its turn
    // about the upright that of the foot's
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cb = Math.cos(bodyYaw);
    const sb = Math.sin(bodyYaw);
    const p = this.pos;
    const lift = footLift(S) * k;
    for (let i = 0; i < 2; i++) {
      const f = S.feet[i];
      const c = this._lowFeet[i];
      const leg = i ? r.legR : r.legL;
      const lx = leg.position.x;
      // (the target in his own space, the model's size)
      // (as he walks off, lifted on its way back to the walk's: a step)
      const wx = (c.x + (f.sx - c.x) * wf - p.x) / k;
      const wy = (c.y + (f.sy - c.y) * wf + lift - p.y) / k;
      const wz = (c.z + (f.sz - c.z) * wf - p.z) / k;
      const dx = wx * cb - wz * sb - (hx + lx * cy);
      const dy = wy - hy;
      const dz = wx * sb + wz * cb - (hz - lx * sy);
      // (the foot's own way: the stance's turned from the walk's, fy, as
      // its cosine and sine: its forward, seen from above, against his
      // body's way; as far as the weight, an angle)
      const q = f.sq;
      const qx = 2 * (q._x * q._z + q._w * q._y);
      const qz = 1 - 2 * (q._x * q._x + q._y * q._y);
      const ql = Math.sqrt(qx * qx + qz * qz) || 1;
      let c2 = (qz * cb + qx * sb) / ql;
      let s2 = (qx * cb - qz * sb) / ql;
      if (wf < 1) {
        const fy = Math.atan2(s2, c2) * wf;
        c2 = Math.cos(fy);
        s2 = Math.sin(fy);
      }
      const ex = dx * c2 - dz * s2;
      const ez = dx * s2 + dz * c2;
      const d = Math.sqrt(ex * ex + dy * dy + ez * ez);
      // the leg's turn, YXZ: about y the foot's way less the hips' (ly),
      // about x and z to its foot (rx, rz), from their cosines and sines
      const sz = clamp((ex * LOW_LEG_LEN) / (-LEG_ANKLE[1] * d), -1, 1);
      const cz = Math.sqrt(1 - sz * sz);
      const ta = Math.sqrt(ez * ez + dy * dy) || 1;
      const ca = -dy / ta;
      const sa = -ez / ta;
      const by = -LEG_ANKLE[1] * cz;
      const tb = Math.sqrt(by * by + LEG_ANKLE[2] * LEG_ANKLE[2]);
      const cbx = by / tb;
      const sbx = -LEG_ANKLE[2] / tb;
      legQuat(LOW_Q, ca * cbx + sa * sbx, sa * cbx - ca * sbx, c2 * cy + s2 * sy, s2 * cy - c2 * sy, cz, sz);
      quatTo(leg, LOW_Q);
      leg.scale.y = clamp(d / LOW_LEG_LEN, LOW_LEG[0], LOW_LEG[1]);
    }
    return yaw;
  }

  // The walk's feet of the low graphics' rig (its ankles in the world, and
  // their way flat on the ground: the body's), into _lowFeet, as its legs
  // are turned now (in the root's frame: XYZ, about x and z) and its hips
  // stand before the blow moves them (cb, sb: the cosine and sine of
  // bodyYaw).
  lowFeet(bodyYaw, k, cb, sb) {
    this._lowFresh = true;
    const r = this.rig;
    const hy = r.hips.position.y;
    for (let i = 0; i < 2; i++) {
      const leg = i ? r.legR : r.legL;
      const e = leg.rotation;
      const cx = Math.cos(e._x);
      const sx = Math.sin(e._x);
      const cz = Math.cos(e._z);
      const sz = Math.sin(e._z);
      // (the ankle turned about z, then x)
      const ax = -LEG_ANKLE[1] * sz;
      const ay0 = LEG_ANKLE[1] * cz;
      const ay = ay0 * cx - LEG_ANKLE[2] * sx;
      const az = ay0 * sx + LEG_ANKLE[2] * cx;
      const x = (leg.position.x + ax) * k;
      const z = az * k;
      const c = this._lowFeet[i];
      c.x = this.pos.x + x * cb + z * sb;
      c.y = this.pos.y + (hy + ay) * k;
      c.z = this.pos.z - x * sb + z * cb;
      c.flat.setFromAxisAngle(Y_AXIS, bodyYaw);
    }
  }

  // How much he stands at rest (1) or moves (0), for a pole stood on the
  // ground or a two-handed weapon point down (REST_SPEED); never on a horse.
  restShare() {
    return this.horse ? 0 : 1 - smoothstep(REST_SPEED[0], REST_SPEED[1], Math.hypot(this.vel.x, this.vel.z));
  }

  animate(dt) {
    // (the frame his blow lands shows it, whatever the level of detail of
    // poses would do: SkinnedHuman.poseNow)
    const frame = this.hitFrame;
    // (his realistic body posed this frame, or not, by its level of detail of
    // poses: his right arm's pose is worked out only for a frame that shows
    // it, Agent.animateRig)
    const due = !this.body || this.body.due(this, dt);
    this.animateRig(dt, due || frame);
    if (this.body) {
      if (due) this.body.posePending(this);
      else if (frame && this.alive) this.body.poseNow(this);
    }
    if (frame) this.hitFrame = false;
    if (this.alive) return;
    // a fall: his things let go of as it begins (once his body has worked out
    // how it will lie), falling to the ground by him; its end, posed as he
    // lies (once)
    if (!this.drops && (!this.body || this.body.fallen)) this.dropItems();
    if (this.drops) this.fallItems();
    if (this.fallT >= 1) this.settled = true;
  }

  // The root at the time g (0..1) of his fall: his body tips over to the
  // frame it lies in faster and faster, as a falling thing does; his pelvis
  // comes down, on his back first to the ground (he sits down), on his face
  // first to his knees, and along the ground to where it lies.
  fallRoot(root, g, dt = 0) {
    const lie = this.lie;
    if (lie.ride) {
      this.rideRoot(root);
      return;
    }
    if (lie.thrown) {
      this.thrownFallRoot(root);
      return;
    }
    if (lie.rise) {
      this.riseRoot(root, g, dt);
      return;
    }
    const back = this.fallDir > 0;
    const tip = back ? Math.pow(g, 2.2) : g * g;
    const drop = back ? Math.min(1, (g / 0.6) ** 2) : 0.45 * Math.min(1, (g / 0.4) ** 2) + 0.55 * smoothstep(0.4, 1, g);
    root.quaternion.slerpQuaternions(lie.q0, lie.q1, tip);
    const p0 = F.a.copy(lie.pelvis).applyQuaternion(lie.q0).add(lie.r0);
    const p1 = F.b.copy(lie.pelvis).applyQuaternion(lie.q1).add(lie.r1);
    const p = F.c.lerpVectors(p0, p1, smoothstep(0, 0.8, g));
    p.y = p0.y + (p1.y - p0.y) * drop;
    root.position.copy(lie.pelvis).applyQuaternion(root.quaternion).negate().add(p);
  }

  // A rider's root as he falls from the saddle (falls.js; fallS s in): his
  // pelvis on his path, off it as it was in the saddle (lieLayout: ride.off)
  // up and down until he touches the ground and to the side until he has
  // slid half way, then down to where it lies; his frame from the saddle's
  // (its pitch and roll gone by RIDE_LEVEL s) rolled over to the side he
  // falls to, RIDE_ROLL rad as he touches the ground (faster and faster, by
  // the power RIDE_ROLL_POW of the time), then turning to the frame he lies
  // in as he slides. At once as he dies, the root in the saddle.
  rideRoot(root) {
    const lie = this.lie;
    const R = lie.ride;
    const p = this.fallPlan;
    const t = Math.min(this.fallS, p.time);
    const air = p.air;
    const q = root.quaternion.slerpQuaternions(lie.q0, R.level, smoothstep(0, RIDE_LEVEL, t));
    const roll = RIDE_ROLL * Math.pow(Math.min(1, t / air), RIDE_ROLL_POW);
    q.premultiply(F.q.setFromAxisAngle(R.axis, -p.side * roll));
    const ground = p.time - air;
    const turn = this.body ? RIDE_TURN : RIDE_TURN_LOW;
    // (the frame he falls in before he turns to lie: the procedural body's
    // far leg is held in it, lowRideLegs)
    R.air.copy(q);
    q.slerp(lie.q1, smoothstep(air - turn[0], air + turn[1] * ground, t));
    const terrain = this.battle.terrain;
    const at = pathAt(p, t, terrain, F.at);
    const off = R.off;
    const keep = 1 - smoothstep(air, air + 0.5 * ground, t);
    const down = 1 - smoothstep(0, air, t);
    // (on the ground: down to as high over it as it lies by RIDE_DOWN s, and
    // over by as much as where it lies is off his path's end)
    const lying = smoothstep(air, p.time, t);
    const P = F.c.set(at.x + off.x * keep + (R.p1.x - p.ex) * lying, at.y + off.y * down + overLift(p, R.lift, t), at.z + off.z * keep + (R.p1.z - p.ez) * lying);
    if (t > air) P.y += (R.p1.y - terrain.heightAt(p.ex, p.ez) - FALL.touch) * smoothstep(air, air + RIDE_DOWN, t);
    // (about his pelvis as it goes from the saddle's to its rest: the
    // realistic body's, SkinnedHuman.fall)
    const pivot = F.d.lerpVectors(R.pivot, lie.pelvis, this.body ? smoothstep(0, air + RIDE_FALL.trunk, t) : 1);
    // (his head no lower than RIDE_HEAD over the ground: the body up by as
    // much as it would be in it, as he lands on his shoulder)
    const head = F.a.set(0, RIDE_HEAD[0] * lie.k, 0).sub(pivot).applyQuaternion(q).add(P);
    const low = terrain.heightAt(head.x, head.z) + RIDE_HEAD[1] * lie.k - head.y;
    if (low > 0) P.y += low;
    root.position.copy(pivot).applyQuaternion(q).negate().add(P);
  }

  // A thrown rider's root `tt` s into his throw (`p`: falls.js planThrow;
  // the pose alone, nothing of it read back): his pelvis on its path
  // (throwAt) as high as its phase has it (throwY: in the saddle, in the
  // air, on the ground; up as he gets up), his frame turning through the
  // throw's keys (THROWN) in the horse's way: over its shoulder into the air
  // leaning out to his side, onto that side as he lands, upright as he gets
  // up; slid off it, leaning out, upright on his knee, up. From his root as
  // last shown as it began (throwStart: taken then), its pelvis' offset off
  // the path (where he sits in the saddle) gone by the time he leaves it
  // (in THROWN_EASE s at least: he slides in the saddle as the horse
  // brakes); about his pelvis as it was then, to as it stands as he gets
  // up. His head kept off the ground (RIDE_HEAD). (The realistic body's
  // frame and pelvis: SkinnedHuman.thrownRoot, from the start taken here.)
  throwRoot(root, tt, p, dt = 0) {
    const S = this.throwStart;
    const terrain = this.battle.terrain;
    const k = this.stature.height;
    const stand = (this.body ? this.body.t.pelvisY : HIPS) * k;
    if (!S.set) {
      // (as last shown, `dt` s ago: his root, his pelvis in his own space
      // and in the world, and how far that is off his path then (before the
      // horse died: on with it as it ran))
      S.set = true;
      S.tc = tt - dt;
      S.q.copy(root.quaternion);
      S.r.copy(root.position);
      if (this.body) {
        const o = this.body.object;
        o.updateMatrix();
        S.pivot.setFromMatrixPosition(this.body.bones.pelvis.matrixWorld).applyMatrix4(o.matrix).multiplyScalar(k);
      } else S.pivot.set(0, this.rig.hips.position.y * k, 0);
      S.p.copy(S.pivot).applyQuaternion(S.q).add(S.r);
      const before = Math.min(0, S.tc) * p.hv0;
      const at = throwAt(p, Math.max(0, S.tc), F.at);
      at.x += p.fx * before;
      at.z += p.fz * before;
      S.dx = S.p.x - at.x;
      S.dz = S.p.z - at.z;
      S.dy = S.p.y - throwY(p, Math.max(0, S.tc), terrain, at.x, at.z);
      // (and how fast it was changing: his root's speed over the frame
      // before as he rode, less his path's then; carried on as the offset
      // eases out: no break of speed as he is thrown)
      S.vx = 0;
      S.vy = 0;
      S.vz = 0;
      if (S.prevDt > 0 && S.prevDt < THROWN_CARRY[1]) {
        const x0 = at.x;
        const z0 = at.z;
        const y0 = S.p.y - S.dy;
        const h = THROWN_CARRY[3];
        const t1 = S.tc + h;
        const b1 = Math.min(0, t1) * p.hv0;
        const a1 = throwAt(p, Math.max(0, t1), F.at);
        const x1 = a1.x + p.fx * b1;
        const z1 = a1.z + p.fz * b1;
        const y1 = throwY(p, Math.max(0, t1), terrain, x1, z1);
        const vx = (S.r.x - S.prev.x) / S.prevDt - (x1 - x0) / h;
        const vy = (S.r.y - S.prev.y) / S.prevDt - (y1 - y0) / h;
        const vz = (S.r.z - S.prev.z) / S.prevDt - (z1 - z0) / h;
        const v = Math.hypot(vx, vy, vz);
        const f = (v > THROWN_CARRY[2] ? THROWN_CARRY[2] / v : 1) * (1 - smoothstep(THROWN_CARRY[0], THROWN_CARRY[1], S.prevDt));
        S.vx = vx * f;
        S.vy = vy * f;
        S.vz = vz * f;
      }
      const r = this.rig;
      S.legQ[0].copy(r.legL.quaternion);
      S.legQ[1].copy(r.legR.quaternion);
      S.legs[0] = r.legL.rotation.x;
      S.legs[1] = r.legL.rotation.z;
      S.legs[2] = r.legR.rotation.x;
      S.legs[3] = r.legR.rotation.z;
      S.torso.copy(r.torso.quaternion);
      S.neck.copy(r.neck.quaternion);
      S.armL.copy(r.armL.quaternion);
      S.armR.copy(r.armR.quaternion);
      S.legs0[0].fill(NaN);
      S.legs0[1].fill(NaN);
      S.arms0[0].fill(NaN);
      S.arms0[1].fill(NaN);
      S.lift = 0;
      for (let i = 0; i < 2; i++) S.lift2[i].q.identity();
    }
    // (the realistic body's frame and pelvis through the throw are its own:
    // SkinnedHuman.thrownRoot, the same keys as its pose)
    if (this.body) {
      this.body.thrownRoot(this, root, tt, p);
      return;
    }
    // the procedural body's: his pelvis on his path, as high as lowThrownY
    // has it, his frame through LOW_THROWN_FRAME's keys about it
    const at = throwAt(p, tt, F.at);
    const e = 1 - smoothstep(S.tc, Math.max(p.ts, S.tc + THROWN_EASE), tt);
    const x = at.x + (S.dx + S.vx * (tt - S.tc)) * e;
    const z = at.z + (S.dz + S.vz * (tt - S.tc)) * e;
    const P = F.c.set(x, this.lowThrownY(p, tt), z);
    const q = this.lowThrownFrame(p, tt, root.quaternion, x, z);
    const pivot = F.d.copy(S.pivot);
    const head = F.a.set(0, RIDE_HEAD[0] * k, 0).sub(pivot).applyQuaternion(q).add(P);
    const under = terrain.heightAt(head.x, head.z) + RIDE_HEAD[1] * k - head.y;
    root.position.copy(pivot).applyQuaternion(q).negate().add(P);
    if (under > 0) root.position.y += under;
  }

  // The procedural thrown rider's frame `tt` s into his throw (into `out`):
  // LOW_THROWN_FRAME's keys about his horse's way, on the ground (on his
  // side and chest) tilted as the ground is at (x, z) (character.js
  // throwFrame).
  lowThrownFrame(p, tt, out, x, z) {
    return throwFrame(LOW_THROWN_FRAME[p.slow ? 1 : 0], p, tt, this.throwStart, out, this.battle.terrain, x, z);
  }

  // (the procedural thrown rider's pelvis' height `tt` s into his throw: in
  // the saddle and in the air as the plan has it (slid off, down onto his
  // feet), its landing cushioned from LOW_THROWN_LAND[0] s before it to [1]
  // s after (from the air's height and speed onto the ground's), then over
  // the ground as LOW_THROWN_HIGH has it)
  lowThrownY(p, tt) {
    if (!p.slow && tt > p.tl - LOW_THROWN_LAND[0] && tt < p.tl + LOW_THROWN_LAND[1]) {
      const a = p.tl - LOW_THROWN_LAND[0];
      const d = LOW_THROWN_LAND[0] + LOW_THROWN_LAND[1];
      const y0 = this.lowAirY(p, a);
      const v0 = (y0 - this.lowAirY(p, a - THROWN_DV)) / THROWN_DV;
      return cushion(y0, v0, this.lowGroundY(p, p.tl + LOW_THROWN_LAND[1]), d, (tt - a) / d);
    }
    return tt > p.tl ? this.lowGroundY(p, tt) : this.lowAirY(p, tt);
  }

  // (in the saddle and in the air: the plan's (throwY), off it as he sat
  // until he leaves the saddle; slid off, down onto his feet)
  lowAirY(p, tt) {
    const S = this.throwStart;
    const at = throwAt(p, tt, LT.at);
    const e = 1 - smoothstep(S.tc, Math.max(p.ts, S.tc + THROWN_EASE), tt);
    let y = throwY(p, tt, this.battle.terrain, at.x, at.z) + (S.dy + S.vy * (tt - S.tc)) * e;
    if (p.slow) y += (LOW_THROWN_SLOW * this.stature.height - THROW.kneel) * smoothstep(p.ts, p.tl, tt);
    return y;
  }

  // (on the ground: over it as LOW_THROWN_HIGH's keys have it)
  lowGroundY(p, tt) {
    const at = throwAt(p, tt, LT.at);
    const k = this.stature.height;
    const K = LOW_THROWN_HIGH[p.slow ? 1 : 0];
    let a = momentOf(p, K[0]);
    let va = this.lowHighOf(K[0], k, p);
    let h = va;
    for (let i = 1; i < K.length; i++) {
      const b = momentOf(p, K[i]);
      const vb = this.lowHighOf(K[i], k, p);
      if (tt < b) {
        h = va + (vb - va) * smoothstep(a, b, tt);
        break;
      }
      a = b;
      va = vb;
      h = vb;
    }
    return this.battle.terrain.heightAt(at.x, at.z) + h;
  }

  // (a LOW_THROWN_HIGH key's height, m)
  lowHighOf(key, k, p) {
    const h = key[0];
    return h === -2 ? HIPS * k : h === -3 ? (p.slow ? LOW_THROWN_SLOW * k : FALL.touch) : h * k;
  }

  // The procedural thrown rider's trunk and limbs (the end of animateRig,
  // over his living pose of this frame, `live`): from as they were shown as
  // the throw began (throwStart) through LOW_THROWN_KEYS (LOW_THROWN_POSE)
  // to his living pose by its end; his legs out of the horse he is thrown
  // off (lowOut), no lower over the ground than LOW_CLEAR[0], less as he
  // stands up (to LOW_STAND_CLEAR: lowAbove), turning no faster than
  // LOW_LEG_RATE; his hands off the ground (lowAbove), his shield on his left
  // arm, what he holds turned about its grip as far as keeps it LOW_ITEM m
  // over the ground (lowLift).
  lowThrownLimbs(p, dt) {
    const r = this.rig;
    const S = this.throwStart;
    const tt = Math.min(THROW.time, p.now);
    const n = p.side;
    const K = LOW_THROWN_KEYS[p.slow ? 1 : 0];
    // (his living pose this frame: the torso, the head, the arms; the left
    // arm to his shield as it is held standing)
    const sh = this.shieldMesh && this.activeShield();
    LT.liveT.copy(r.torso.quaternion);
    LT.liveN.copy(r.neck.quaternion);
    LT.liveR.copy(r.armR.quaternion);
    if (sh) {
      LT.v1.copy(SHIELD_POSE.idle.pos).sub(r.armL.position);
      armQuatOf(LT.v1.x, LT.v1.y, LT.v1.z, 0, 0, 1, LT.liveL);
    } else LT.liveL.copy(r.armL.quaternion);
    // (the keys either side of now, and how far between)
    let i = -1;
    while (i < K.length - 1 && tt >= momentOf(p, K[i + 1])) i++;
    const A = i < 0 ? 'shown' : K[i][0];
    const B = i < K.length - 1 ? K[i + 1][0] : A;
    const w = i < 0 ? smoothstep(S.tc, momentOf(p, K[0]), tt) : i < K.length - 1 ? smoothstep(momentOf(p, K[i]), momentOf(p, K[i + 1]), tt) : 0;
    r.torso.quaternion.slerpQuaternions(this.lowKeyQ(A, 'torso', n, LT.qa), this.lowKeyQ(B, 'torso', n, LT.qb), w);
    r.neck.quaternion.slerpQuaternions(this.lowKeyQ(A, 'neck', n, LT.qa), this.lowKeyQ(B, 'neck', n, LT.qb), w);
    // (his legs as they were in the saddle until he leaves it, his arms
    // from LOW_ARMS_IN s before it)
    const wl = i < 0 ? smoothstep(p.ts, momentOf(p, K[0]), tt) : w;
    const wa = i < 0 ? smoothstep(Math.max(S.tc, p.ts - LOW_ARMS_IN), momentOf(p, K[0]), tt) : w;
    const nearL = n > 0;
    r.armL.quaternion.slerpQuaternions(this.lowKeyQ(A, nearL ? 'arm_n' : 'arm_f', n, LT.qa, 0), this.lowKeyQ(B, nearL ? 'arm_n' : 'arm_f', n, LT.qb, 0), wa);
    r.armR.quaternion.slerpQuaternions(this.lowKeyQ(A, nearL ? 'arm_f' : 'arm_n', n, LT.qa, 1), this.lowKeyQ(B, nearL ? 'arm_f' : 'arm_n', n, LT.qb, 1), wa);
    // the legs
    const terrain = this.battle.terrain;
    const clear = lowThrowClear(p, tt);
    const legs = LT.legs;
    legs[0] = r.legL;
    legs[1] = r.legR;
    // (out of the horse he is thrown off as it slides and falls from as he
    // leaves the saddle until he is on the ground, no deeper in it than
    // then: lowOut, its clock from then)
    const near = tt >= p.ts - 1e-9 && tt < p.te;
    if (near) horseFrame(p, tt, terrain, true);
    for (let j = 0; j < 2; j++) {
      const o = legs[j];
      const si = j ? -1 : 1;
      const part = si === n ? 'leg_n' : 'leg_f';
      const ax = this.lowLegKey(A, part, j, 0);
      const az = this.lowLegKey(A, part, j, 1) * (A === 'shown' || A === 'live' ? 1 : si);
      const bx = this.lowLegKey(B, part, j, 0);
      const bz = this.lowLegKey(B, part, j, 1) * (B === 'shown' || B === 'live' ? 1 : si);
      turnTo(o, ax + (bx - ax) * wl, 0, az + (bz - az) * wl);
      if (near) this.lowOut(o, p, tt - p.ts, S.legs0[j], true);
      // (twice: on a slope the ground where it is turned to is higher)
      this.lowAbove(o, r.hips, LOW_SOLE, clear);
      this.lowAbove(o, r.hips, LOW_SOLE, clear);
      o.quaternion.copy(S.legQ[j].rotateTowards(o.quaternion, LOW_LEG_RATE * dt));
    }
    // his arms out of the horse too, as his legs
    if (near) {
      this.lowOut(r.armL, p, tt - p.ts, S.arms0[0], true, r.torso, LOW_HAND * r.armL.scale.y);
      this.lowOut(r.armR, p, tt - p.ts, S.arms0[1], true, r.torso, LOW_HAND * r.armR.scale.y);
    }
    // the hands off the ground
    this.lowAbove(r.armL, r.torso, LOW_HAND * r.armL.scale.y, LOW_CLEAR[1]);
    this.lowAbove(r.armR, r.torso, LOW_HAND * r.armR.scale.y, LOW_CLEAR[1]);
    // his shield on his left arm (the way it points, as far down it as it
    // is held standing: SHIELD_POSE.idle), facing out as it is held
    // standing; as held standing as he is up
    if (sh) {
      const m = r.shieldMount;
      const live = A === 'live' ? 1 : B === 'live' ? w : 0;
      const d = LT.v1.set(0, -1, 0).applyQuaternion(r.armL.quaternion);
      const reach = LT.v2.copy(SHIELD_POSE.idle.pos).sub(r.armL.position).length();
      m.position.copy(r.armL.position).addScaledVector(d, reach);
      const yv = LT.v2.copy(d).negate();
      const zv = LT.v3.set(LOW_SHIELD_OUT[0], 0, LOW_SHIELD_OUT[1]);
      zv.addScaledVector(yv, -zv.dot(yv));
      if (zv.lengthSq() < 1e-6) zv.set(0, 0, 1).addScaledVector(yv, -yv.z);
      zv.normalize();
      LT.m.makeBasis(LT.v4.crossVectors(yv, zv), yv, zv);
      m.quaternion.setFromRotationMatrix(LT.m).slerp(LT.qa.setFromEuler(LT.e.set(SHIELD_POSE.idle.rotX, SHIELD_POSE.idle.rotY, 0)), live);
      m.position.lerp(SHIELD_POSE.idle.pos, live);
      r.torso.updateWorldMatrix(true, false);
      this.lowLift(m, this.shieldMesh, S.lift2[1], dt, tt, smoothstep(THROW.time - LOW_SHIELD_LIVE, THROW.time, tt), d.transformDirection(r.torso.matrixWorld));
    }
    const wm = this.weaponMesh;
    if (wm && wm.parent) this.lowLift(wm.parent, wm, S.lift2[0], dt, tt, 0);
    // (all of him up by as much as keeps his shoulders and hips, their balls,
    // LOW_JOINT m over the ground: he lies on them)
    r.torso.updateWorldMatrix(true, false);
    const clearJ = LOW_JOINT * r.root.scale.x;
    let up = 0;
    for (let j = 0; j < 4; j++) {
      const o = j === 0 ? r.armL : j === 1 ? r.armR : j === 2 ? r.legL : r.legR;
      const v = LT.v1.copy(o.position).applyMatrix4(j < 2 ? r.torso.matrixWorld : r.hips.matrixWorld);
      up = Math.max(up, terrain.heightAt(v.x, v.z) + clearJ - v.y);
    }
    // (let down no faster than LOW_LIFT_DOWN m/s: kept as he dies,
    // thrownFallRoot)
    const lift = Math.max(up > 0 ? up : 0, dt > 0 ? S.lift - LOW_LIFT_DOWN * dt : 0);
    if (lift > 0) r.root.position.y += lift;
    S.lift = lift;
  }

  // (a key of the procedural thrown rider's trunk or arms (`part`: torso,
  // neck, arm_n, arm_f) at the key `name` (LOW_THROWN_POSE; 'shown': as the
  // throw began, 'live': his living pose this frame), for the side `n` he
  // goes to: into `out`; `arm` 0 the left, 1 the right)
  lowKeyQ(name, part, n, out, arm = -1) {
    const S = this.throwStart;
    if (name === 'shown') {
      if (part === 'torso') return out.copy(S.torso);
      if (part === 'neck') return out.copy(S.neck);
      return out.copy(arm ? S.armR : S.armL);
    }
    if (name === 'live') {
      if (part === 'torso') return out.copy(LT.liveT);
      if (part === 'neck') return out.copy(LT.liveN);
      return out.copy(arm ? LT.liveR : LT.liveL);
    }
    const v = LOW_THROWN_POSE[name][part];
    if (arm < 0) return out.setFromEuler(LT.e.set(v[0], v[1] * n, v[2] * n));
    return armQuatOf(v[0] * n, v[1], v[2], v[3] * n, v[4], v[5], out);
  }

  // (a procedural thrown rider's leg `j` (0 the left) at a key: its turn
  // back ([c] 0) or out to its side ([c] 1: LOW_THROWN_POSE's, to be signed
  // by the leg's side; 'shown' and 'live' as they are))
  lowLegKey(name, part, j, c) {
    if (name === 'live') return 0;
    if (name === 'shown') return this.throwStart.legs[2 * j + c];
    return LOW_THROWN_POSE[name][part][c];
  }

  // (what hangs on `o` (the procedural rig's: his wrist, his shield's mount),
  // `mesh` (a prop: its geometry's box), turned about o's origin (and about
  // `axis`, the world's, where given: his shield about his arm) towards
  // lying with a face on the ground as far as keeps the box LOW_ITEM m over
  // it (character.js liftItem: its turn kept in `keep`, eased over `dt` s,
  // `fade` of it gone, none `tt` s into the throw at its end))
  lowLift(o, mesh, keep, dt, tt, fade, axis = null) {
    const geo = mesh.userData.prop && mesh.userData.prop.geo;
    if (!geo) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    o.updateWorldMatrix(true, false);
    mesh.updateMatrix();
    const M = LT.m.multiplyMatrices(o.matrixWorld, mesh.matrix);
    const g = LT.g.setFromMatrixPosition(o.matrixWorld);
    if (!liftItem(M, geo.boundingBox, g, this.battle.terrain, LOW_ITEM, LT.qi, LT.zero, axis, keep, dt, LT.R, fade, THROW.time - tt)) return;
    // (the turn in the world, about o's origin: on o's own, in its parent's
    // frame)
    const pq = LT.pq.setFromRotationMatrix(LT.pm.extractRotation(o.parent.matrixWorld));
    o.quaternion.premultiply(LT.r.copy(pq).invert().multiply(LT.R).multiply(pq));
  }

  // Dead on his hands and knees or getting up from his throw (Agent.riseAt;
  // `g` of his fall, `dt` s since his last frame): he goes limp from his
  // body as last shown and falls on his face, forward. The rig's root (his
  // body as drawn): on as it moved no farther than RISE_SHOWN has it (he
  // does not get up: riseStart), then turned to the way he lies
  // (fallHeading's: RISE_YAW), pitched over forward onto his front faster
  // and faster as a falling thing tips over (g * g) and rolled about his
  // length onto the side he lies on as he comes down (RISE_ROLL); his pelvis
  // turned with him about where his legs are on the ground (his knees: he
  // goes down over them; his feet as he stands, his knees giving first:
  // RISE_BUCKLE), then to where it lies (on his hands and knees at once),
  // never lower over the ground than it lies (or was). All of it the pose's
  // alone.
  riseRoot(root, g, dt) {
    const lie = this.lie;
    const R = lie.rise;
    if (R.Dv < 0) this.riseStart(lie, R);
    // (his body on as it moved, until it is at rest: then as it is)
    if (!R.held) {
      R.c += dt;
      const c = R.c;
      const fv = c < R.Dv ? c - (c * c) / (2 * R.Dv) : R.Dv / 2;
      R.q0.setFromAxisAngle(R.axis, R.w * fv).premultiply(lie.q0);
      R.r0.copy(R.v).multiplyScalar(fv).applyQuaternion(lie.q0).add(lie.r0);
      R.qi.copy(R.q0).invert();
      R.pk.copy(lie.pelvis).applyQuaternion(R.q0).add(R.r0).sub(R.knees);
      R.held = c >= R.Dv;
    }
    const tip = g * g;
    // (rolled about his trunk's length: as it was as he died, as it lies by
    // the time it does (SkinnedHuman.fall's wt, lieRig's ease))
    const ax = RS.t.copy(R.ax).lerp(Y_AXIS, smoothstep(0, 0.9, g)).normalize();
    // (on scratch: the root's own turn set once, its Euler with it)
    const q = RS.q3.slerpQuaternions(R.q0, R.face, tip).multiply(RS.q.setFromAxisAngle(ax, R.roll * smoothstep(RISE_ROLL[0], RISE_ROLL[1], g))).premultiply(RS.q2.setFromAxisAngle(Y_AXIS, R.turn * smoothstep(0, RISE_YAW, g)));
    // (his pelvis turned with him about where his legs are on the ground,
    // his knees or feet, then down to where it lies: the sooner the less
    // upright he was)
    const P = RS.p.copy(R.pk).applyQuaternion(RS.q2.copy(R.qi).premultiply(q)).add(R.knees);
    // (and from as high as he kneels, down to it at once: his knees give)
    P.y -= R.buckle * Math.min(1, (g / R.bspan) ** 2);
    P.lerp(R.p1, smoothstep(RISE_SETTLE * R.up, 1, g));
    // (not down through where it lies and back up out of it: looked at once
    // it is within RISE_NEAR m of the height it lies at)
    if (P.y < R.p1.y + RISE_NEAR) P.y = Math.max(P.y, this.battle.terrain.heightAt(P.x, P.z) + R.floor);
    // (how far down it is: his legs out to how they lie as far, SkinnedHuman.
    // fall; a share of the way his pelvis has to go, that way taken as no
    // less than a millimetre: no division by nothing)
    R.down = g >= 1 ? 1 : clamp((R.y0 - P.y) / Math.max(1e-3, R.y0 - R.p1.y), 0, 1);
    root.position.copy(lie.pelvis).applyQuaternion(q).negate().add(P);
    root.quaternion.copy(q);
  }

  // (riseRoot's start, once: the speed of the rig's root as last shown, its
  // origin's and its turn's (over its last frame: throwStart.shown), in its
  // own frame then (lie.q0); how long his body is carried on that way (Dv:
  // its head rising no more than RISE_SHOWN[0], its trunk pitching up no
  // more than [1], as they went then; not longer than it takes to slow at
  // RISE_COAST); the turn of the way he lies off the throw's heading, his
  // roll about his length as he lies, his face down along the throw's
  // heading turned and rolled back by as much; his pelvis as he lies, and
  // no lower over the ground on his way there than that (or than it was))
  riseStart(lie, R) {
    const S = this.throwStart;
    const vw = RS.p.set(0, 0, 0);
    const ow = RS.t.set(0, 0, 0);
    if (S.shownDt > 0) {
      vw.subVectors(lie.r0, S.shownR).divideScalar(S.shownDt);
      spinOf(S.shownQ, lie.q0, S.shownDt, ow);
    }
    // (his head's and his trunk's way up then: the realistic body's bones as
    // last posed, the procedural rig's; in the root's own frame, m)
    const k = this.stature.height;
    const head = RS.h;
    const neck = RS.vh;
    const hips = RS.vp;
    if (this.body) {
      const b = this.body.bones;
      head.setFromMatrixPosition(b.head.matrixWorld);
      neck.setFromMatrixPosition(b.neck_01.matrixWorld);
      hips.setFromMatrixPosition(b.pelvis.matrixWorld);
    } else {
      const r = this.rig;
      hips.copy(r.hips.position);
      neck.copy(r.neck.position).applyQuaternion(r.torso.quaternion).add(r.torso.position).applyQuaternion(r.hips.quaternion).add(r.hips.position);
      head.set(0, RISE_SKULL, 0).applyQuaternion(r.neck.quaternion).add(r.neck.position).applyQuaternion(r.torso.quaternion).add(r.torso.position).applyQuaternion(r.hips.quaternion).add(r.hips.position);
      head.multiplyScalar(k);
      neck.multiplyScalar(k);
      hips.multiplyScalar(k);
    }
    // (the head's speed up; the trunk's pitching up: the rise of its way up
    // over the sine of its lean from the upright, that taken as no less than
    // RISE_LEAN near upright, where a little rise is a big pitch)
    const up = head.applyQuaternion(lie.q0).cross(ow).negate().add(vw).y;
    R.ax.subVectors(neck, hips).normalize();
    const u = neck.copy(R.ax).applyQuaternion(lie.q0);
    const lift = RS.h.crossVectors(ow, u).y / Math.max(RISE_LEAN, Math.sqrt(Math.max(0, 1 - u.y * u.y)));
    R.Dv = Math.min(RISE_COAST[1], vw.length() / RISE_COAST[0]);
    if (up > 0) R.Dv = Math.min(R.Dv, (2 * RISE_SHOWN[0]) / up);
    if (lift > 0) R.Dv = Math.min(R.Dv, (2 * RISE_SHOWN[1]) / lift);
    // (in the root's own frame)
    const qi = RS.q.copy(lie.q0).invert();
    R.v.copy(vw).applyQuaternion(qi);
    ow.applyQuaternion(qi);
    R.w = ow.length();
    if (R.w > 1e-9) R.axis.copy(ow).divideScalar(R.w);
    else R.axis.set(0, 1, 0);
    const p = this.throwPlan;
    R.turn = wrapAngle(Math.atan2(lie.dx, lie.dz) - Math.atan2(p.fx, p.fz));
    R.roll = wrapAngle(Math.PI - lie.rho);
    R.face.copy(lie.q1).multiply(RS.q.setFromAxisAngle(Y_AXIS, -R.roll)).premultiply(RS.q2.setFromAxisAngle(Y_AXIS, -R.turn));
    R.p1.copy(lie.pelvis).applyQuaternion(lie.q1).add(lie.r1);
    // (how upright his trunk was; where his legs were on the ground: each
    // leg's knee or foot, the lower, between the two)
    R.up = Math.max(0, RS.p.set(0, 1, 0).applyQuaternion(lie.q0).y);
    const knees = this.riseKnees(RS.p);
    R.knees.copy(knees).applyQuaternion(lie.q0).add(lie.r0);
    // (how far his pelvis is over where it is as he kneels upright, m)
    const pv = RS.p.copy(lie.pelvis).applyQuaternion(lie.q0).add(lie.r0);
    R.y0 = pv.y;
    // (the procedural body more as a plank: RISE_LOW_BUCKLE)
    R.buckle = Math.max(0, pv.y - R.knees.y - RISE_KNEEL * k) * (this.body ? 1 : RISE_LOW_BUCKLE[0]);
    R.bspan = this.body ? RISE_BUCKLE : RISE_LOW_BUCKLE[1];
    const terrain = this.battle.terrain;
    R.floor = Math.min(R.p1.y - terrain.heightAt(R.p1.x, R.p1.z), pv.y - terrain.heightAt(pv.x, pv.z));
  }

  // (dead getting up: where his legs were on the ground as last shown, in
  // the rig root's own frame (m): each leg's knee or foot (the realistic
  // body's calf and foot bones, the procedural leg's knee and sole),
  // whichever is lower in the world then, the two's middle)
  riseKnees(out) {
    const lie = this.lie;
    const k = this.stature.height;
    out.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      let knee;
      let ankle;
      if (this.body) {
        const b = this.body.bones;
        knee = RS.vh.setFromMatrixPosition(b[i ? 'calf_r' : 'calf_l'].matrixWorld);
        ankle = RS.vp.setFromMatrixPosition(b[i ? 'foot_r' : 'foot_l'].matrixWorld);
      } else {
        const r = this.rig;
        const leg = i ? r.legR : r.legL;
        knee = RS.vh.set(0, -LOW_KNEE, 0).applyQuaternion(leg.quaternion).add(leg.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(k);
        ankle = RS.vp.set(0, -LOW_SOLE, 0).applyQuaternion(leg.quaternion).add(leg.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(k);
      }
      const kw = RS.t.copy(knee).applyQuaternion(lie.q0).y;
      const aw = RS.t.copy(ankle).applyQuaternion(lie.q0).y;
      out.addScaledVector(kw < aw ? knee : ankle, 0.5);
    }
    return out;
  }

  // (the point of his own space a thrown rider's root turns about `tt` s
  // into his throw (`p` its plan): his pelvis, SkinnedHuman.thrownPivot; the
  // procedural body's as the throw began)
  thrownPivotAt(tt, p) {
    return this.body ? this.body.thrownPivot(p, tt, this.throwStart, LT.dv) : this.throwStart.pivot;
  }

  // (his pelvis' height over the ground with his root (q, r), `tt` s into
  // his throw (`p` its plan), m)
  thrownPelvisOver(q, r, tt, p) {
    const P = LT.dp.copy(this.thrownPivotAt(tt, p)).applyQuaternion(q).add(r);
    return P.y - this.battle.terrain.heightAt(P.x, P.z);
  }

  // A rider dead in his throw (falls.js planThrownFall): his root as the
  // living throw would have it (throwRoot) until he lands, its turn and its
  // height over the ground slowing to rest over THROWN_ON s from then (or
  // from his death, after it: thrownDeadTime): dead, he does not roll onto
  // his front nor rise onto his knees as the living throw goes on to; his
  // pelvis on along its path all the while (throwAt, as his pos goes), as
  // high over the ground there; carried on from as he was last shown, and
  // through the throw's changes of speed after that, without a break
  // (thrownCarry); dead on the ground, no higher than he has been since;
  // to the root he lies in by the end of his fall (thrownReplay).
  thrownFallRoot(root) {
    const p = this.fallPlan;
    const lie = this.lie;
    const s = Math.min(this.fallS, p.time);
    if (lie.hd !== lie.hd) lie.hd = this.thrownPelvisOver(lie.q0, lie.r0, p.t0, p);
    // (his carry worked out at his fall's first frame, from the throw
    // replayed, once that replay has begun as ever: throwRoot's start, from
    // the root as last shown)
    if (!lie.thrown.set) {
      this.thrownReplay(root, s, false);
      this.thrownCarryStart();
    }
    this.thrownReplay(root, s, true);
  }

  // (thrownFallRoot's throw replayed: his root `s` s into his fall, into
  // `root` (its position and quaternion): as the living throw would have it
  // (throwRoot) until he lands, its turn and its height over the ground
  // slowing to rest over THROWN_ON s from then (or from his death, after
  // it: thrownDeadTime), his pelvis on along its path (throwAt). `lying`:
  // carried on from as he was last shown (thrownCarry), the realistic body
  // turned about his pelvis as his dead pose moves it, to the root he lies
  // in by the end of his fall, and dead on the ground no higher than he has
  // been since (lie.thrown.low); not: the throw alone)
  thrownReplay(root, s, lying) {
    const p = this.fallPlan;
    const lie = this.lie;
    const t = Math.min(p.t0 + s, p.te);
    const tau = thrownDeadTime(p, s);
    this.throwRoot(root, tau, p);
    // (the procedural body up as it was last shown: lowThrownLimbs)
    if (!this.body) root.position.y += this.throwStart.lift;
    if (tau < t) {
      const terrain = this.battle.terrain;
      const a = throwAt(p, tau, F.at);
      const ax = a.x;
      const az = a.z;
      const b = throwAt(p, t, F.at);
      root.position.x += b.x - ax;
      root.position.z += b.z - az;
      root.position.y += terrain.heightAt(b.x, b.z) - terrain.heightAt(ax, az);
    }
    if (!lying) return;
    const C = lie.thrown;
    this.thrownCarry(root, s, tau);
    // (the realistic body turned about his pelvis as his dead pose has it,
    // not as the living throw goes on to: from as it was as he died to as it
    // rests, as SkinnedHuman.fall lets it (its wt); his pelvis as drawn on
    // the replay's path)
    if (this.body) {
      const pv = TC.pv.copy(this.thrownPivotAt(tau, p)).sub(TC.P.lerpVectors(C.pv0, this.body.restOwn().pelvis, smoothstep(0, 0.9, this.fallT)));
      root.position.add(pv.applyQuaternion(root.quaternion));
    }
    const w = smoothstep(0, p.time, s);
    root.quaternion.slerp(lie.q1, w);
    root.position.lerp(lie.r1, w);
    // (dead on the ground, his pelvis not pushed up after (a dead body does
    // not sit up as the living throw goes on to): no higher than the lowest
    // it has been since he died, as he died if he was on the ground then
    // (lie.hd), or since he landed if he died before that (lie.thrown.low),
    // but for THROWN_DEAD_UP m, eased in (softUp); nor held lower than as he
    // lies (lie.thrown.end): his lie as it is)
    if (s > 0 && tau > p.tl) {
      const over = this.thrownPelvisOver(root.quaternion, root.position, tau, p);
      if (!(C.low <= over)) C.low = over;
      else {
        const up = over - Math.max(C.low, C.end);
        if (up > 0) root.position.y -= up - softUp(up, THROWN_DEAD_UP);
      }
    }
  }

  // (the replayed throw `s` s into his fall (`tau` its own time: root)
  // carried on from as he was last shown (thrownCarryStart): his spin's
  // difference as he died, about his pelvis, and each change of speed,
  // given back as carryOf has it (his body behind its path, then back on
  // it); falling and stopped, its down not given back: he goes on down,
  // slowing evenly from lie.thrown.from over Td s, as far as that takes (a
  // dead body does not catch itself))
  thrownCarry(root, s, tau) {
    const C = this.lie.thrown;
    if (C.Tw > 0) {
      const w = TC.w.copy(C.dw).multiplyScalar(carryOf(s - C.s1, C.Tw));
      const a = w.length();
      if (a > 1e-9) {
        const P = TC.p.copy(this.thrownPivotAt(tau, this.fallPlan)).applyQuaternion(root.quaternion).add(root.position);
        const q = TC.q.setFromAxisAngle(w.divideScalar(a), a);
        root.position.sub(P).applyQuaternion(q).add(P);
        root.quaternion.premultiply(q);
      }
    }
    for (let i = 0; i < C.n; i++) {
      const u = s - C.at[i];
      const dv = C.dv[i];
      const Td = C.Td[i];
      if (Td > 0) {
        const f = s - C.from[i];
        if (f > 0) root.position.y += dv.y * (Math.max(0, u) - (f < Td ? (f * f) / (2 * Td) : f - Td / 2));
      }
      if (u <= 0) continue;
      const k = carryOf(u, C.T[i]);
      root.position.x += dv.x * k;
      root.position.z += dv.z * k;
      if (!(Td > 0)) root.position.y += dv.y * k;
    }
  }

  // (thrownFallRoot's carry, once, at his fall's first frame (thrownCarryAdd):
  // the speed of his root over its last frame shown alive (throwStart.shown,
  // to lie.r0) less the replayed throw's over the same frame (the same root
  // as shown then: apart, what the living pose went on to that the replay
  // keeps as it was as he died, his lift off the ground) and his spin then
  // less the replay's just after it, from that moment (s1: before his death
  // if it came as the step moved him on, the 5 hit points as he lands); the
  // replayed throw's own change of speed as he leaves the saddle (ts) and as
  // he lands (tl), if they come from that moment on. Also his pelvis over
  // the ground as he lies (end) and as he died if he was on the ground then
  // (low), and the realistic one in his own space as he died (pv0))
  thrownCarryStart() {
    const p = this.fallPlan;
    const lie = this.lie;
    const C = lie.thrown;
    const S = this.throwStart;
    const h = THROWN_CARRY_IN[5];
    C.set = true;
    C.n = 0;
    C.Tw = 0;
    C.low = p.t0 >= p.tl ? lie.hd : NaN;
    C.end = this.thrownPelvisOver(lie.q1, lie.r1, thrownDeadTime(p, p.time), p);
    if (this.body) C.pv0.copy(this.thrownPivotAt(p.t0, p));
    const s1 = Math.min(0, S.shownT - p.t0);
    C.s1 = s1;
    if (S.shownDt > 0) {
      // (the replay over THROWN_CARRY_IN[5] s from s1, into TC.a and TC.b:
      // its spin just after)
      this.thrownReplay(TC.a, s1, false);
      this.thrownReplay(TC.b, s1 + h, false);
      const ws = spinOf(S.shownQ, lie.q0, S.shownDt, C.dw);
      ws.sub(spinOf(TC.a.quaternion, TC.b.quaternion, h, TC.w));
      const m = ws.length();
      if (m > THROWN_CARRY_IN[4]) C.Tw = carryTime(m, THROWN_CARRY_IN[2]);
      this.thrownReplay(TC.a, s1 - S.shownDt, false);
      this.thrownReplay(TC.b, s1, false);
      const v = TC.v.subVectors(TC.b.position, TC.a.position).divideScalar(S.shownDt);
      const shown = TC.e.subVectors(lie.r0, S.shownR).divideScalar(S.shownDt);
      const before = TC.p.copy(shown);
      const dv = shown.sub(v);
      // (not carried up: a dead body does not go on rising as the living one
      // was pushed up, by his legs or off the ground)
      if (dv.y > 0) dv.y = 0;
      this.thrownCarryAdd(s1, before, dv, true);
    }
    for (let j = 0; j < 2; j++) {
      const s0 = (j ? p.tl : p.ts) - p.t0;
      if (!(s0 > s1 - 2 * h) || s0 >= p.time) continue;
      const vb = this.thrownSpeed(s0, false, TC.v);
      const before = TC.p.copy(vb);
      const va = this.thrownSpeed(s0, true, TC.e);
      this.thrownCarryAdd(Math.max(s0, s1), before, vb.sub(va), j === 1);
    }
  }

  // (the replayed throw's root speed `s0` s into his fall (thrownCarryStart),
  // just after it (`after`) or just before, over THROWN_CARRY_IN[5] s: into
  // v; the replay at the two ends left in TC.a, TC.b)
  thrownSpeed(s0, after, v) {
    const h = THROWN_CARRY_IN[5];
    this.thrownReplay(TC.a, after ? s0 : s0 - h, false);
    this.thrownReplay(TC.b, after ? s0 + h : s0, false);
    return v.subVectors(TC.b.position, TC.a.position).divideScalar(h);
  }

  // (a change of speed his root is carried through (thrownCarry), `s0` s
  // into his fall: `dv` the speed kept less the replay's (m/s, world), none
  // under THROWN_CARRY_IN[3]; given back over carryTime. Going down then
  // (`before`, m/s) and stopped (`down`: as he lands, or dead as he does),
  // its down not given back: slowing evenly over Td s, from half of that
  // before a landing still to come where his death leaves time (down no
  // farther than the throw lands him))
  thrownCarryAdd(s0, before, dv, down) {
    const C = this.lie.thrown;
    const n = dv.length();
    if (n <= THROWN_CARRY_IN[3]) return;
    const i = C.n++;
    C.at[i] = s0;
    C.dv[i].copy(dv);
    C.T[i] = carryTime(n, THROWN_CARRY_IN[1]);
    C.Td[i] = down && before.y < 0 && dv.y < 0 ? Math.max(THROWN_CARRY_IN[0], -dv.y / (THROWN_CARRY_IN[1] * 3600)) : 0;
    C.from[i] = s0 > 0 ? Math.max(0, s0 - C.Td[i] / 2) : s0;
  }

  // How far (rad) a rider falling from the saddle leans out from his hips
  // to the side he falls to, `t` s into his fall (SkinnedHuman.fall, lieRig):
  // RIDE_LEAN[0] by RIDE_LEAN[1] s, as fast as the horse running on from
  // under him throws his trunk off it (his root rolls over slowly at first,
  // his legs about his pelvis with it: rideRoot), gone again as he touches
  // the ground.
  rideLean(t) {
    const p = this.fallPlan;
    if (t >= p.air) return 0;
    return RIDE_LEAN[0] * smoothstep(0, RIDE_LEAN[1], t) * (1 - smoothstep(RIDE_LEAN[1], p.air, t));
  }

  // How far the procedural body is on its way to lying (lieRig): eased by the
  // share of his fall; a rider's by the time he touches the ground and a
  // moment more (RIDE_LOW s: falls.js).
  lowFall() {
    const p = this.fallPlan;
    if (this.lie && this.lie.ride) return smoothstep(0, p.air + RIDE_LOW, Math.min(this.fallS, p.time));
    if (this.lie && this.lie.thrown) return smoothstep(0, p.time, Math.min(this.fallS, p.time));
    return ease(this.fallT);
  }

  // The procedural body lying (the low graphics), `w` of the way there from
  // how he stood as he died: its torso and head turned as LIE's spine and
  // head, its straight limbs pointed at where LIE puts the wrists and
  // ankles, their ends on the ground (an arm drawn shorter or longer, to a
  // bowstring or a haft, back to its length). (`s`: the time into his fall;
  // `dt`: the time since he was last posed, a pose of his fall as shown:
  // animateRig.)
  lieRig(w, s = Infinity, dt = Infinity) {
    const r = this.rig;
    const lie = this.lie;
    const L = LIE[lie.variant];
    if (!lie.rig) {
      // (once: the limbs' rotations lying)
      const terrain = this.battle.terrain;
      const torso = F.q.setFromEuler(lieTurn(L.spine, lie.mirror, F.e));
      // (the torso, neck and arms from where they were as he died)
      lie.rig = {
        // (a rider's legs from the saddle's turn of them; a man's on foot
        // from straight down)
        legs: lie.ride || lie.shown ? [r.legL.rotation.x, r.legL.rotation.z, r.legR.rotation.x, r.legR.rotation.z] : [0, 0, 0, 0],
        from_t: r.torso.quaternion.clone(),
        from_n: r.neck.quaternion.clone(),
        from_l: r.armL.quaternion.clone(),
        from_r: r.armR.quaternion.clone(),
        scale_l: r.armL.scale.y,
        scale_r: r.armR.scale.y,
        scale_h: r.handR.scale.y,
        // (a thrown rider's legs as last shown: their turn limited from there,
        // from his death on)
        // (and his feet no higher over the ground than this since: lieRig;
        // dead in his throw, each leg's room in the dying horse as he died
        // (legOutOfHorse's at0, NaN until first looked at): lowDeadLegOut;
        // how far apart his poses may come for it, decided at his fall's
        // first pose as shown (null till then; 0: not held), and 0 for good
        // as they come farther apart (whether the last frame was long):
        // LOW_DEAD_NEAR; each sole's height over the ground as last posed
        // with his limit LOW_DEAD_NEAR[1] (NaN till then): lowLegRise; the
        // time into his fall the horse last held each leg where it was or
        // pushed it out (NaN: never), each sole's height over its hip and
        // the hip in the world as last posed, its pose's sole over its hip
        // then, and the sole's height when its fall began: its fall,
        // lowLegFall)
        prev: lie.shown && !lie.ride ? { s: 0, q: [r.legL.quaternion.clone(), r.legR.quaternion.clone()], arms: [r.armL.quaternion.clone(), r.armR.quaternion.clone()], as: 0, fy: [Infinity, Infinity], legs0: lie.thrown ? [new Float64Array(2 * LOW_DEAD_HORSE.length).fill(NaN), new Float64Array(2 * LOW_DEAD_HORSE.length).fill(NaN)] : null, near: null, longFrame: false, soleG: [NaN, NaN], heldS: [NaN, NaN], legY: [NaN, NaN], hipY: [NaN, NaN], poseY: [NaN, NaN], fallY: [NaN, NaN] } : null,
        // (killed in a blow, his hips moved and turned and his legs held
        // by the stance as he died (lowBody, _lowTouched): eased back from
        // there as he falls, as lowBody's own reset would put them, his
        // legs from as they were shown, twist and all)
        stance: this._lowTouched ? { hx: r.hips.position.x, hz: r.hips.position.z, hq: r.hips.quaternion.clone(), sl: r.legL.scale.y, sr: r.legR.scale.y, legs: [r.legL.quaternion.clone(), r.legR.quaternion.clone()] } : null,
        // (his head turned up out of the ground as he will lie (headUp, in
        // his torso's frame), worked out once (headPlanned), and whether it
        // is (headOn); as he comes down, the turn up then (headTh, rad) and
        // his fall's time then (headS, s; -1: none yet): lowHead)
        headUp: new THREE.Quaternion(),
        headPlanned: false,
        headOn: false,
        headTh: 0,
        headS: -1,
      };
      // (the limbs lying are worked out from his hips where they rest)
      if (lie.rig.stance) r.hips.position.x = r.hips.position.z = 0;
      // (how high its feet were over the ground as last shown)
      if (lie.rig.prev) {
        for (let i = 0; i < 2; i++) {
          this.lowAbove(i ? r.legR : r.legL, r.hips, LOW_SOLE, -Infinity);
          lie.rig.prev.fy[i] = LOW_HIGH[0];
        }
      }
      for (const [limb, from, len, clear] of [['arm_l', r.armL, LOW_HAND, LOW_CLEAR[1]], ['arm_r', r.armR, LOW_HAND, LOW_CLEAR[1]], ['leg_l', r.legL, LOW_SOLE, LOW_CLEAR[0]], ['leg_r', r.legR, LOW_SOLE, LOW_CLEAR[0]]]) {
        const leg = limb[0] === 'l';
        // its root in his own space (the rig's, his height times larger)
        const root = F.a.copy(from.position);
        if (!leg) root.applyQuaternion(torso);
        root.add(r.hips.position).multiplyScalar(lie.k);
        const spec = lieTarget(lie, limb, terrain, F.b);
        const end = F.c.subVectors(F.b, root).setLength(len * lie.k).add(root);
        if (spec.ground !== undefined) onGround(end, clear, lie, terrain);
        if (!leg && lie.rise) this.lowArmClear(root, end, len * lie.k, clear, spec, terrain);
        const d = end.sub(root).normalize();
        if (leg) lie.rig[limb] = [Math.atan2(-d.z, -d.y), Math.asin(clamp(d.x, -1, 1))];
        else lie.rig[limb] = armQuat([d.x, d.y, d.z], [0, 0, 1], new THREE.Quaternion()).premultiply(F.q2.copy(torso).invert());
      }
      // (a rider's legs: their turns in the saddle, at their keys and lying,
      // each as its way and its twist about it: lowRideLegs)
      if (lie.ride) {
        const p = this.fallPlan;
        const g = lie.rig.legs;
        const turn = (x, z) => {
          const d = new THREE.Vector3();
          return { d, tw: legWay(F.q.setFromEuler(F.e.set(x, 0, z)), d), q: F.q.clone() };
        };
        lie.rig.turns = [0, 1].map((i) => {
          const side = i ? -1 : 1;
          const key = side === p.side ? LOW_NEAR : LOW_FAR;
          const lying = i ? lie.rig.leg_r : lie.rig.leg_l;
          const t = [turn(g[2 * i], g[2 * i + 1]), turn(key[0], side * key[1]), turn(lying[0], lying[1])];
          // (the twists the nearer way round from the one before: kept so)
          t[1].tw = t[0].tw + wrapAngle(t[1].tw - t[0].tw);
          t[2].tw = t[1].tw + wrapAngle(t[2].tw - t[1].tw);
          return t;
        });
      }
    }
    const k = lie.rig;
    r.torso.quaternion.slerpQuaternions(k.from_t, F.q.setFromEuler(lieTurn(L.spine, lie.mirror * w, F.e)), w);
    // (a rider's leaning out from his hips to the side he falls to, in the
    // air: rideLean)
    if (lie.ride && s < this.fallPlan.air) r.torso.quaternion.premultiply(F.q.setFromAxisAngle(Z_AXIS, -this.fallPlan.side * this.rideLean(s)));
    r.neck.quaternion.slerpQuaternions(k.from_n, F.q.setFromEuler(lieTurn(L.head, lie.mirror * w, F.e)), w);
    const g = k.legs;
    if (lie.ride) this.lowRideLegs(k, s);
    else {
      r.legL.rotation.set(g[0] + (k.leg_l[0] - g[0]) * w, 0, g[1] + (k.leg_l[1] - g[1]) * w);
      r.legR.rotation.set(g[2] + (k.leg_r[0] - g[2]) * w, 0, g[3] + (k.leg_r[1] - g[3]) * w);
    }
    if (k.stance) {
      const u = k.stance;
      r.hips.position.x = u.hx * (1 - w);
      r.hips.position.z = u.hz * (1 - w);
      r.hips.quaternion.slerpQuaternions(u.hq, IDENTITY_Q, w);
      r.legL.scale.y = u.sl + (1 - u.sl) * w;
      r.legR.scale.y = u.sr + (1 - u.sr) * w;
      if (!lie.ride) {
        r.legL.quaternion.slerpQuaternions(u.legs[0], F.q.copy(r.legL.quaternion), w);
        r.legR.quaternion.slerpQuaternions(u.legs[1], F.q.copy(r.legR.quaternion), w);
      }
    }
    r.armL.quaternion.slerpQuaternions(k.from_l, k.arm_l, w);
    r.armR.quaternion.slerpQuaternions(k.from_r, k.arm_r, w);
    r.armL.scale.y = k.scale_l + (1 - k.scale_l) * w;
    r.armR.scale.y = k.scale_r + (1 - k.scale_r) * w;
    r.handR.scale.y = k.scale_h + (1 - k.scale_h) * w;
    // (a rider's hands kept out of the ground: each arm turned up about its
    // shoulder as far as that takes)
    if (lie.ride || lie.shown) {
      this.lowAbove(r.armL, r.torso, LOW_HAND * r.armL.scale.y, LOW_CLEAR[1]);
      this.lowAbove(r.armR, r.torso, LOW_HAND * r.armR.scale.y, LOW_CLEAR[1]);
    }
    // (a thrown rider's arms turning no faster than LOW_ARM_RATE: kept off
    // the ground, one swung down through the ground would come round it at
    // once, lowAbove)
    if (lie.shown && !lie.ride && s !== Infinity && k.prev) {
      const most = LOW_ARM_RATE * Math.max(0, s - k.prev.as);
      k.prev.as = s;
      for (let i = 0; i < 2; i++) {
        const arm = i ? r.armR : r.armL;
        arm.quaternion.copy(k.prev.arms[i].rotateTowards(arm.quaternion, most));
        this.lowAbove(arm, r.torso, LOW_HAND * arm.scale.y, LOW_CLEAR[1]);
        k.prev.arms[i].copy(arm.quaternion);
      }
    }
    // (and a thrown rider's legs, from as they were in his throw)
    // (no faster than LOW_LEG_RATE, a frame's time from his fall's time, s)
    // (kept off the ground as high as in his throw as he died, coming to
    // LOW_CLEAR[0] over LOW_CLEAR_IN s, up to LOW_AHEAD m higher before the
    // turn's limit, then no lower than LOW_SLACK under that after it: the
    // ground first; and no foot higher over the ground than it has been
    // since he died, let down as far as the turn's limit leaves room for: a
    // dead leg falls)
    if (lie.shown && !lie.ride) {
      const c0 = lie.clear0 ?? LOW_CLEAR[0];
      const clear = s === Infinity ? LOW_CLEAR[0] : c0 + (LOW_CLEAR[0] - c0) * smoothstep(0, LOW_CLEAR_IN, s);
      const most = k.prev ? LOW_LEG_RATE * Math.max(0, s - k.prev.s) : 0;
      // (ahead only while he comes down: none as he lies)
      const ahead = s === Infinity ? 0 : LOW_AHEAD * (1 - smoothstep(0.5 * this.fallTime, this.fallTime, s));
      // (until he is on his hands and knees, as the living throw's legs
      // (lowThrownLimbs): the dying horse as horseFrame has it at its own
      // time, t0 + s; each leg's room in it as he died, no more of it once
      // out: lowDeadLegOut; in a pose as shown (`dt` the time since the
      // last: animateRig, not lyingPoints'), and his poses as he died no
      // farther apart than LOW_DEAD_NEAR[1] s, decided once for his fall, as
      // the realistic body's: held then with poses up to [0] s apart if they
      // came no farther apart than that as he died, else up to [1]. This
      // body is posed every frame (Battle.frame: 0.05 s at the most), so at
      // 30 fps and more; at 20 fps, 50 ms apart, his legs flicked to and fro
      // and kicked up and down as much as 22 cm (of 2754 deaths before te, 3
      // and more big turns back 1 to 29, kicks 0 to 72); at 25 and 30 fps, a
      // held leg turned up out of the horse a whole pose's turn
      // (LOW_LEG_RATE) and let down the next kicked (8567cce; 25 fps: an
      // ankle up and down over 10 cm in 14 of 1188 deaths before te, up to
      // 18 cm; 30 fps: in one of 2808, 10.1 cm, and two of 1404 flicked;
      // 568b0b8: none): so pushed no more than [0] s's turn a pose, and with
      // his limit [1] its sole rising over the ground no faster than
      // LOW_DEAD_RISE. And let go for good at the second frame in a row
      // longer than his limit (`dt`; one late frame alone held as any): kept
      // on as his poses came farther apart (uneven frames, the frame rate
      // falling), a leg was turned up a long pose's turn and let down the
      // next (frames 2 to 4 steps apart: 7 ankles up and down over 10 cm, up
      // to 18 cm, and 10 legs flicking, of 2808 deaths before te; posed every
      // step until he died and every 3rd since: 72, up to 22 cm; 568b0b8:
      // none); with his limit [1], longer than LOW_DEAD_LONG. Let go, it
      // falls from where the horse last held it (lowLegFall).)
      const p = this.fallPlan;
      const tt = lie.thrown && s !== Infinity ? p.t0 + Math.min(s, p.time) : Infinity;
      if (k.prev && k.prev.near === null && dt !== Infinity) k.prev.near = this.poseGap > LOW_DEAD_NEAR[1] ? 0 : this.poseGap > LOW_DEAD_NEAR[0] ? LOW_DEAD_NEAR[1] : LOW_DEAD_NEAR[0];
      if (k.prev && k.prev.near && dt !== Infinity) {
        const long = dt > (k.prev.near > LOW_DEAD_NEAR[0] ? LOW_DEAD_LONG : k.prev.near);
        if (long && k.prev.longFrame) k.prev.near = 0;
        k.prev.longFrame = long;
      }
      const near = k.prev && tt !== Infinity && tt < p.te && dt !== Infinity && k.prev.near > 0;
      if (near) horseFrame(p, Math.min(s, p.time), this.battle.terrain, true);
      for (let i = 0; i < 2; i++) {
        const leg = i ? r.legR : r.legL;
        const limit = s !== Infinity && k.prev;
        const up = clear + (limit ? Math.min(ahead, Math.max(0, k.prev.fy[i] - clear)) : 0);
        this.lowAbove(leg, r.hips, LOW_SOLE, up);
        if (lowTurned || (limit && LOW_HIGH[0] > k.prev.fy[i])) this.lowAbove(leg, r.hips, LOW_SOLE, up, limit ? k.prev.fy[i] : Infinity);
        if (limit) {
          // (its pose's own sole over its hip, before its rate's limit: a leg
          // held as posed falls as posed)
          const u = k.prev.heldS[i];
          const poseY = u === u || near ? this.lowSoleY(leg.quaternion) : NaN;
          const pose = poseY === poseY && k.prev.poseY[i] === k.prev.poseY[i] ? Math.max(0, k.prev.poseY[i] - poseY) : 0;
          k.prev.poseY[i] = poseY;
          leg.quaternion.copy(LEG.q.copy(k.prev.q[i]).rotateTowards(leg.quaternion, most));
          // (once held, falling from where the horse last held it in place
          // or pushed it out no faster than under its own weight: its sole
          // down against its hip in the world no faster than a limp leg's
          // from rest (character.js DEAD_LEG_FALL, fallTurn), nor farther past
          // the hip's own drop than a free fall from where it was let go
          // (freeDrop), nor slower than its pose's own (lowLegFall; 8567cce:
          // at LOW_LEG_RATE at once as the horse let it go; step 8 part 6 as
          // first made, its turn on the hips so bounded, it rode up with his
          // body as he dived and rolled); its foot let down after no faster
          // than its rate's limit leaves room for, the horse then keeping it
          // out of itself as before)
          if (u === u && k.prev.legY[i] === k.prev.legY[i]) {
            const hip = this.lowHipY(leg);
            const free = Math.max(0, freeDrop(k.prev.fallY[i] - k.prev.hipY[i] - k.prev.legY[i], s - k.prev.s) - (k.prev.hipY[i] - hip));
            this.lowLegFall(leg, k.prev.q[i], k.prev.legY[i] - Math.max(pose, Math.min(free, LOW_SOLE * this.rig.root.scale.x * fallTurn(k.prev.s - u, s - u))));
          }
          // (moved on no farther than keeps it out of the dying horse, or
          // turned up out of it as the horse comes into it (no more in a
          // frame than in one LOW_DEAD_NEAR[0] long; held with poses up to
          // [1] apart, its sole rising over the ground no faster than
          // LOW_DEAD_RISE since it was last posed, in a pose longer than
          // LOW_DEAD_RISE_DT), and its foot let down
          // after no lower than the horse has lifted it: a limp leg carried
          // over the horse's back, not let fall through it (568b0b8: his far
          // leg through its barrel))
          const top = near && k.prev.near > LOW_DEAD_NEAR[0] && dt > LOW_DEAD_RISE_DT && k.prev.soleG[i] === k.prev.soleG[i] ? k.prev.soleG[i] + LOW_DEAD_RISE * dt : Infinity;
          const held = near ? this.lowDeadLegOut(leg, k.prev.q[i], p, tt - p.ts, k.prev.legs0[i], Math.min(most, LOW_LEG_RATE * LOW_DEAD_NEAR[0]), top) : 0;
          if (held) {
            this.lowAbove(leg, r.hips, LOW_SOLE, -Infinity);
            k.prev.fy[i] = Math.max(k.prev.fy[i], LOW_HIGH[0]);
            if (held === DEAD_LEG_UP || u !== u) {
              k.prev.heldS[i] = s;
              k.prev.fallY[i] = NaN;
            }
          }
          this.lowAbove(leg, r.hips, LOW_SOLE, clear - LOW_SLACK);
          if (lowTurned || LOW_HIGH[0] > k.prev.fy[i]) this.lowAbove(leg, r.hips, LOW_SOLE, clear - LOW_SLACK, k.prev.fy[i], most - leg.quaternion.angleTo(k.prev.q[i]));
          k.prev.fy[i] = Math.max(clear, Math.min(k.prev.fy[i], LOW_HIGH[0]));
          // (a falling leg's sole over its hip and the hip in the world as
          // posed now, and the sole's height when its fall began)
          if (k.prev.heldS[i] === k.prev.heldS[i]) {
            k.prev.legY[i] = this.lowSoleY(leg.quaternion);
            k.prev.hipY[i] = this.lowHipY(leg);
            if (!(k.prev.fallY[i] === k.prev.fallY[i])) k.prev.fallY[i] = k.prev.hipY[i] + k.prev.legY[i];
          } else k.prev.legY[i] = NaN;
          k.prev.q[i].copy(leg.quaternion);
          // (held with poses up to LOW_DEAD_NEAR[1] apart, its sole's height
          // over the ground as posed now: lowLegRise)
          if (near && k.prev.near > LOW_DEAD_NEAR[0]) k.prev.soleG[i] = this.lowSoleOver(leg, leg.quaternion);
        }
      }
      if (s !== Infinity && k.prev) k.prev.s = s;
    }
    // (his head as drawn kept out of the ground, lowHead, his hips and torso
    // as they are now: turned up as he will lie, worked out once he is laid
    // so (lyingPoints), eased in as LIE's head turn is; then as far as it
    // takes as he comes down)
    if (s === Infinity && w === 1 && !k.headPlanned) {
      k.headPlanned = true;
      k.headOn = this.lowHead(Infinity, k.headUp) !== null;
    }
    if (k.headOn) r.neck.quaternion.premultiply(F.q.slerpQuaternions(IDENTITY_Q, k.headUp, w));
    if (s !== Infinity) this.lowHead(s);
  }

  // The procedural head as drawn kept out of the ground (LOW_HEAD; lieRig:
  // the rig posed but for its world matrices): its skull's middle at least
  // LOW_HEAD[1] - LOW_HEAD[2] m over the ground under it, his neck turned up
  // about its root in the world, toward the upright (about the level line
  // across the way his head is: it stays in the upright plane through it),
  // as far as that takes (worked out twice: on a slope the ground under the
  // head moves with it), no farther than LOW_HEAD[3] rad nor past the
  // upright. `s`: his fall's time, the turn (lie.rig.headTh) changing no
  // faster than THROWN_DEAD_RATE from as it was then; Infinity: as he will
  // lie, the turn into `out` (in his torso's frame; null if none), his neck
  // left as it is.
  lowHead(s, out = null) {
    const r = this.rig;
    const k = this.lie.rig;
    const terrain = this.battle.terrain;
    const tall = r.root.scale.x;
    const size = this.stature.head * tall;
    // (the neck's root in the world, and its parent's turn there: the
    // root's, the hips' and the torso's)
    const pq = LH.q.copy(r.root.quaternion).multiply(r.hips.quaternion).multiply(r.torso.quaternion);
    const n = LH.n.copy(r.neck.position).applyQuaternion(r.torso.quaternion).add(r.torso.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(tall).applyQuaternion(r.root.quaternion).add(r.root.position);
    const wq = LH.w.copy(pq).multiply(r.neck.quaternion);
    const len = LOW_HEAD[0] * size;
    const d = LH.d.set(0, 1, 0).applyQuaternion(wq);
    const m = Math.hypot(d.x, d.z);
    let turned = 0;
    if (m > 1e-6) {
      LH.a.set(-d.z / m, 0, d.x / m);
      for (let i = 0; i < 2; i++) {
        const c = LH.c.copy(d).multiplyScalar(len).add(n);
        const need = (terrain.heightAt(c.x, c.z) + LOW_HEAD[1] * size - LOW_HEAD[2] - n.y) / len;
        if (d.y >= need - 1e-6) break;
        const up = Math.asin(clamp(d.y, -1, 1));
        const th = Math.min(Math.asin(clamp(need, -1, 1)) - up, Math.PI / 2 - up, LOW_HEAD[3] - turned);
        if (th <= 1e-6) break;
        d.applyAxisAngle(LH.a, th);
        turned += th;
      }
    }
    if (out) {
      if (turned <= 0) return null;
      // (pq^-1 R pq: R in his torso's frame)
      return out.copy(pq).invert().multiply(LH.r.setFromAxisAngle(LH.a, turned)).multiply(pq);
    }
    const most = k.headS < 0 ? 0 : THROWN_DEAD_RATE * Math.max(0, s - k.headS);
    const th = Math.max(0, clamp(turned, k.headTh - most, k.headTh + most));
    k.headTh = th;
    k.headS = s;
    if (th <= 0 || m <= 1e-6) return null;
    wq.premultiply(LH.r.setFromAxisAngle(LH.a, th));
    r.neck.quaternion.copy(pq.invert()).multiply(wq);
    return null;
  }

  // (dead getting up, a procedural arm lying from `root` to `end` (his own
  // space as he lies; `len` long, its hand `clear` over the ground as LIE's
  // `spec` has it): turned down along his side, by LOW_ARM_SIDE's shares of
  // the way, as far as keeps its hand LIE_CLEAR m off a tree's or a rock's
  // trunk and off a dead horse, as his lie's own points are kept from the
  // trunks (overThings: the straight arm reaches past where the realistic
  // one's hand lies))
  lowArmClear(root, end, len, clear, spec, terrain) {
    const lie = this.lie;
    const obstacles = this.battle.obstaclesNear ? this.battle.obstaclesNear(lie.g.x, lie.g.z, LIE_LOOK) : NONE;
    const dead = this.battle.deadHorses || NONE;
    const over = (e) => {
      const w = LAC.w.copy(e).applyQuaternion(lie.q1).add(lie.r1);
      for (let j = 0; j < obstacles.length; j++) if (Math.hypot(w.x - obstacles[j].x, w.z - obstacles[j].z) < obstacles[j].r + LIE_CLEAR) return true;
      for (let j = 0; j < dead.length; j++) if (inDeadHorse(dead[j], w.x, w.z, LIE_CLEAR)) return true;
      return false;
    };
    if (!over(end)) return;
    const d0 = LAC.d0.subVectors(end, root).normalize();
    for (const t of LOW_ARM_SIDE) {
      // (not through no way at all: an arm over his head turned down)
      end.copy(d0).lerp(DOWN, t);
      if (end.lengthSq() < 0.09) continue;
      end.setLength(len).add(root);
      if (spec.ground !== undefined) onGround(end, clear, lie, terrain);
      if (!over(end)) return;
    }
  }

  // The procedural rider's legs `s` s into his fall from the saddle (lieRig;
  // Infinity: as he lies), each as its way and its twist (legBetween,
  // legTurn: no flip as they swing round): from the saddle's turn of them,
  // the near one (on the side he falls to) down and out, the far one out and
  // up over the horse's back (LOW_NEAR, LOW_FAR); then to how they lie, the
  // near one as his frame turns to the one he lies in, the far one, held up
  // meanwhile, as he comes to the ground, sooner as the horse goes out of
  // its reach; never into it (lowAbove).
  lowRideLegs(k, s) {
    const r = this.rig;
    const p = this.fallPlan;
    const t = Math.min(s, p.time);
    const air = t < p.air;
    // (each leg kept down and out of the horse, lowLevel and lowOut, until
    // both lie as they will: the far one's down, the near one's as his frame
    // turns)
    const level = t < Math.max(Math.min(p.time, p.air + LOW_FAR[4]), p.air + RIDE_TURN_LOW[1] * (p.time - p.air));
    if (level) horseFrame(p, t, this.battle.terrain, true);
    for (let i = 0; i < 2; i++) {
      const leg = i ? r.legR : r.legL;
      const turns = k.turns[i];
      const saddle = turns[0];
      const key = turns[1];
      const lying = turns[2];
      const d = LEG.d;
      let e;
      let down;
      if ((i ? -1 : 1) === p.side) {
        // the near one to how it lies as his frame turns to the one he lies
        // in (rideRoot)
        e = smoothstep(0, LOW_NEAR[2], t);
        legBetween(saddle.d, key.d, e, d);
        down = smoothstep(p.air - RIDE_TURN_LOW[0], p.air + RIDE_TURN_LOW[1] * (p.time - p.air), t);
      } else {
        // the far one at once as fast as his body leaves it (it is on the
        // horse's far side), held up as it is in the frame he falls in
        // (rideRoot: ride.air) while he turns to lie, down to how it lies
        // as he comes to the ground, from LOW_FAR[5] s before it as the
        // horse goes out of its reach (and no higher than LOW_LEG_UP over
        // the level as he rolls over onto his side: lowLevel)
        e = Math.sin(HALF_PI * Math.min(1, t / LOW_FAR[2]));
        legBetween(saddle.d, key.d, e, d);
        d.applyQuaternion(r.hips.quaternion).applyQuaternion(this.lie.ride.air).applyQuaternion(F.q.copy(r.root.quaternion).invert()).applyQuaternion(F.q2.copy(r.hips.quaternion).invert());
        const end = Math.min(p.time, p.air + LOW_FAR[4]);
        down = smoothstep(p.air - LOW_FAR[3], end, t);
        if (level) {
          // (sooner as the horse goes out of its reach: its root in the world)
          const at = F.a.copy(leg.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(r.root.scale.x).applyQuaternion(r.root.quaternion).add(r.root.position);
          down = Math.max(down, smoothstep(p.air - LOW_FAR[5], end, t) * Math.sqrt(1 - legReach(p, at.x, at.y, at.z)));
        }
      }
      legBetween(d, lying.d, down, d);
      const tw = saddle.tw + (key.tw - saddle.tw) * e;
      legTurn(d, tw + (lying.tw - tw) * down, leg.quaternion);
      if (level) this.lowLevel(leg, LOW_SOLE, LOW_LEG_UP, -p.sx, -p.sz);
      if (air) this.lowOut(leg, p, t, this.lie.ride.legs0[i]);
      this.lowAbove(leg, r.hips, LOW_SOLE, LOW_CLEAR[0]);
    }
  }

  // (dead in his throw, the dying procedural horse he is thrown off as
  // horseFrame (low) has it: his leg `o` (on the hips) moved on from as it
  // was last posed (`prev`) towards as it is posed now no farther than
  // keeps its hip, knee and ankle (models.js LEG_KNEE, LEG_ANKLE: as the
  // gauge's) out of the horse's body, neck and head (LOW_DEAD_HORSE) as the
  // living throw keeps his (LOW_LEG_HORSE off, no deeper than `at0` has
  // it, `t` s after he left the saddle: legOutOfHorse), the share found in
  // LOW_DEAD_HALVES halvings; with none at all out of it (the horse came
  // into it), turned up out of it about its root from as it was, its
  // ankle's way from the hip to where legOutOfHorse moved it, no more than
  // `most` rad, or, if that leaves it deeper in it than as it is posed now,
  // as it is posed now. Held, its sole then no higher over the ground than
  // `top` m (lowLegRise). Its room in the horse (`at0`) then no more than it
  // has as it is left. Whether it was held so (not as posed now): 0 not,
  // character.js DEAD_LEG_UP held where it was or pushed out (it falls from
  // there: lieRig, fallTurn), DEAD_LEG_ON moved on.)
  lowDeadLegOut(o, prev, p, t, at0, most, top = Infinity) {
    const r = this.rig;
    const root = r.root;
    const k = root.scale.x;
    const pq = F.q2.copy(root.quaternion).multiply(r.hips.quaternion);
    const at = F.a.copy(o.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(k).applyQuaternion(root.quaternion).add(root.position);
    if (!legNearHorse(p, at.x, at.y, at.z, true)) return 0;
    if (!this.lowDeadLegIn(o, pq, at, p, t, at0, KEEP_OUT)) return 0;
    const past = LEG_PAST[0];
    const now = LOW_DL.q.copy(o.quaternion);
    let lo = 0;
    let hi = 1;
    for (let n = 0; n < LOW_DEAD_HALVES; n++) {
      const m = 0.5 * (lo + hi);
      o.quaternion.slerpQuaternions(prev, now, m);
      if (this.lowDeadLegIn(o, pq, at, p, t, at0)) hi = m;
      else lo = m;
    }
    o.quaternion.slerpQuaternions(prev, now, lo);
    let held = true;
    if (lo === 0 && this.lowDeadLegIn(o, pq, at, p, t, at0, false, false)) {
      // (out of it as legOutOfHorse moved it: its ankle's way from the hip
      // turned to where it put it, in the hips' frame)
      const P = LOWP3;
      const v = F.b.set(P[6] - at.x, P[7] - at.y, P[8] - at.z).normalize();
      const w = F.c.copy(LOW_DL.a).normalize();
      o.quaternion.premultiply(F.q.setFromUnitVectors(w, v).premultiply(LEG.q.copy(pq).invert()).multiply(pq));
      o.quaternion.copy(LEG.q.copy(prev).rotateTowards(o.quaternion, most));
    }
    if (lo === 0 && this.lowDeadLegIn(o, pq, at, p, t, at0) && LEG_PAST[0] > past) {
      o.quaternion.copy(now);
      held = false;
    }
    if (held && top < Infinity) this.lowLegRise(o, prev, top);
    this.lowDeadLegIn(o, pq, at, p, t, at0, true);
    return !held ? 0 : lo === 0 ? DEAD_LEG_UP : DEAD_LEG_ON;
  }

  // (the procedural leg `o`'s sole (LOW_SOLE down it) over its root, his
  // hip, in the world, turned `q` on the hips, m; its way from the hip into
  // F.b, the hips' turn in the world into F.q2: lowLegFall)
  lowSoleY(q) {
    const r = this.rig;
    const pq = F.q2.copy(r.root.quaternion).multiply(r.hips.quaternion);
    return F.b.set(0, -LOW_SOLE * r.root.scale.x, 0).applyQuaternion(q).applyQuaternion(pq).y;
  }

  // (the procedural leg `o`'s root, his hip, its height in the world, m)
  lowHipY(o) {
    const r = this.rig;
    return F.a.copy(o.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(r.root.scale.x).applyQuaternion(r.root.quaternion).y + r.root.position.y;
  }

  // (the procedural leg `o`'s sole (LOW_SOLE down it) over the ground under
  // it, turned `q` on the hips, m: lowLegRise)
  lowSoleOver(o, q) {
    const r = this.rig;
    const k = r.root.scale.x;
    const at = LOW_SO.a.copy(o.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(k).applyQuaternion(r.root.quaternion).add(r.root.position);
    const v = LOW_SO.b.set(0, -LOW_SOLE * k, 0).applyQuaternion(q).applyQuaternion(LOW_SO.q.copy(r.root.quaternion).multiply(r.hips.quaternion));
    return at.y + v.y - this.battle.terrain.heightAt(at.x + v.x, at.z + v.z);
  }

  // (dead in his throw, his leg `o` the dying horse holds with his poses up
  // to LOW_DEAD_NEAR[1] apart: moved on from as it was (`prev`) towards as
  // it is now no farther than keeps its sole no higher than `top` m over the
  // ground, the share found in LOW_DEAD_HALVES halvings; as it was, if that
  // was higher (lowDeadLegOut). Pushed up out of the horse as his body fell
  // on, or kept as high as his body flew down a slope, it went up over 10 cm
  // in a 33 ms pose and down over 10 cm the next: LOW_DEAD_RISE)
  lowLegRise(o, prev, top) {
    if (this.lowSoleOver(o, o.quaternion) <= top) return;
    const now = LEG.s.copy(o.quaternion);
    if (this.lowSoleOver(o, prev) > top) {
      o.quaternion.copy(prev);
      return;
    }
    let lo = 0;
    let hi = 1;
    for (let n = 0; n < LOW_DEAD_HALVES; n++) {
      const m = 0.5 * (lo + hi);
      o.quaternion.slerpQuaternions(prev, now, m);
      if (this.lowSoleOver(o, o.quaternion) <= top) lo = m;
      else hi = m;
    }
    o.quaternion.slerpQuaternions(prev, now, lo);
  }

  // (dead in his throw, his leg `o` the dying horse has held: moved on from
  // as it was (`prev`) towards as it is posed now no farther than keeps its
  // sole at least `low` m over its hip in the world, the share found in
  // LOW_DEAD_HALVES halvings; as it was still lower (his body turned, or
  // falling faster than the leg may), turned up about its root in the world
  // as far as that takes, about the level line across its way (lowAbove's):
  // a limp leg is not swung round by his body: lieRig)
  lowLegFall(o, prev, low) {
    if (this.lowSoleY(o.quaternion) >= low) return;
    const now = LEG.s.copy(o.quaternion);
    const y0 = this.lowSoleY(prev);
    if (y0 < low) {
      o.quaternion.copy(prev);
      const v = F.b;
      const l = v.length();
      const turn = Math.asin(clamp((v.y + low - y0) / l, -1, 1)) - Math.asin(clamp(v.y / l, -1, 1));
      const axis = F.c.set(-v.z, 0, v.x);
      if (turn > 0 && axis.lengthSq() > 1e-10) o.quaternion.premultiply(F.q.setFromAxisAngle(axis.normalize().applyQuaternion(F.q.copy(F.q2).invert()), turn));
      return;
    }
    let lo = 0;
    let hi = 1;
    for (let n = 0; n < LOW_DEAD_HALVES; n++) {
      const m = 0.5 * (lo + hi);
      o.quaternion.slerpQuaternions(prev, now, m);
      if (this.lowSoleY(o.quaternion) >= low) lo = m;
      else hi = m;
    }
    o.quaternion.slerpQuaternions(prev, now, lo);
  }

  // (lowDeadLegOut: whether the procedural leg `o` as posed (`pq` its
  // parent's turn in the world, `at` its root there) is in the horse as
  // horseFrame left it more than its rule lets it, and how far
  // (legOutOfHorse's look: LEG_PAST); `keep`, its room in it (`at0`) kept
  // to as it is (KEEP_OUT: if it is out of it, in the same look); `look`
  // false, whether legOutOfHorse moved it out (its moves in LOWP3; the
  // ankle's way from the hip before, LOW_DL.a))
  lowDeadLegIn(o, pq, at, p, t, at0, keep = false, look = true) {
    const k = this.rig.root.scale.x;
    const P = LOWP3;
    P[0] = at.x;
    P[1] = at.y;
    P[2] = at.z;
    for (let n = 0; n < 2; n++) {
      const v = F.b.fromArray(n ? LEG_ANKLE : LEG_KNEE);
      v.y *= o.scale.y;
      v.multiplyScalar(k).applyQuaternion(o.quaternion).applyQuaternion(pq);
      if (n) LOW_DL.a.copy(v);
      P[3 + 3 * n] = at.x + v.x;
      P[4 + 3 * n] = at.y + v.y;
      P[5 + 3 * n] = at.z + v.z;
    }
    return legOutOfHorse(p, t, LOW_DEAD_HORSE, LOW_LEG_HORSE, P, 3, at0, keep, look);
  }

  // A leg of the procedural rider (`o`, on the hips) out of the procedural
  // horse he fell from (`t` s into his fall: falls.js horseFrame worked out
  // for it), LOW_LEG_HORSE m off its body or no deeper than as it first was
  // (at0): turned up about its root (legOutOfHorse).
  lowOut(o, p, t, at0, thrown = false, parent = null, len = LOW_SOLE) {
    const r = this.rig;
    const root = r.root;
    const k = root.scale.x;
    // (a limb on the hips, or on `parent` on them: an arm on the torso)
    const at = F.a.copy(o.position);
    const pq = F.q2.copy(root.quaternion).multiply(r.hips.quaternion);
    if (parent) {
      at.applyQuaternion(parent.quaternion).add(parent.position);
      pq.multiply(parent.quaternion);
    }
    at.applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(k).applyQuaternion(root.quaternion).add(root.position);
    // (none if the horse is out of the leg's reach; `thrown` off it as it
    // dies, from the throw's start, lowThrownLimbs)
    if (!legNearHorse(p, at.x, at.y, at.z, thrown)) return;
    const v = F.b.set(0, -len * k, 0).applyQuaternion(o.quaternion).applyQuaternion(pq);
    const P = LOWP;
    P[0] = at.x;
    P[1] = at.y;
    P[2] = at.z;
    P[3] = at.x + v.x;
    P[4] = at.y + v.y;
    P[5] = at.z + v.z;
    if (!legOutOfHorse(p, t, LOW_ITEM_HORSE, LOW_LEG_HORSE, P, 2, at0)) return;
    const to = F.c.set(P[3] - at.x, P[4] - at.y, P[5] - at.z);
    // (the turn in the world, in the hips' frame)
    const R = F.q.setFromUnitVectors(v.normalize(), to.normalize());
    o.quaternion.premultiply(R.premultiply(LEG.q.copy(pq).invert()).multiply(pq));
  }

  // A leg of the procedural rider (`o`, on the hips; its sole `len` m down
  // its y, the model's) turned down about its root, in the upright plane
  // across his horse's way, as far as keeps it no higher in that plane than
  // `most` (rad) over the level line towards the horse (`ix`, `iz`: the way
  // from the side he falls to back to it) while the horse is within its
  // reach, LOW_LEG_LOW once out of it (falls.js legReach): SkinnedHuman's
  // keepDown. (In the world: in the frame he falls in, ride.air, his turn
  // to the one he lies in would lift it up again.)
  lowLevel(o, len, most, ix, iz) {
    const r = this.rig;
    const root = r.root;
    // (its root in the world; the horse's frame worked out: lowRideLegs)
    const at = F.a.copy(o.position).applyQuaternion(r.hips.quaternion).add(r.hips.position).multiplyScalar(root.scale.x).applyQuaternion(root.quaternion).add(root.position);
    const top = LOW_LEG_LOW + (most - LOW_LEG_LOW) * legReach(this.fallPlan, at.x, at.y, at.z);
    const pq = F.q2.copy(root.quaternion).multiply(r.hips.quaternion);
    const v = F.b.set(0, -len, 0).applyQuaternion(o.quaternion).applyQuaternion(pq);
    const turn = Math.atan2(v.y, v.x * ix + v.z * iz) - top;
    if (!(turn > 0)) return;
    // (from up towards the horse: about up x in, in the hips' frame)
    const axis = F.c.set(iz, 0, -ix).applyQuaternion(F.q.copy(pq).invert());
    o.quaternion.premultiply(F.q.setFromAxisAngle(axis, turn));
  }

  // A limb of the procedural rig (`o`, on `parent`: the hips or the torso;
  // its end `len` m down its y, the model's) with its end no lower than
  // `clear` m (the model's) over the ground: turned up about its root as far
  // as that takes (in the world, about the level line across its way); or
  // no higher than `top` m: turned down so, no more than `most` rad. How high
  // its end is over the ground then, about (the model's m), into
  // LOW_HIGH[0].
  lowAbove(o, parent, len, clear, top = Infinity, most = Infinity) {
    const r = this.rig;
    const root = r.root;
    const k = root.scale.x;
    lowTurned = false;
    // (its parent's turn in the world, and its root's place: on the hips or
    // on the torso on them)
    const pq = F.q2.copy(root.quaternion).multiply(r.hips.quaternion);
    const at = F.a.copy(o.position);
    if (parent !== r.hips) {
      at.applyQuaternion(parent.quaternion).add(parent.position).applyQuaternion(r.hips.quaternion);
      pq.multiply(parent.quaternion);
    } else at.applyQuaternion(r.hips.quaternion);
    at.add(r.hips.position).multiplyScalar(k).applyQuaternion(root.quaternion).add(root.position);
    // (its end)
    const v = F.b.set(0, -len * k, 0).applyQuaternion(o.quaternion).applyQuaternion(pq);
    const ex = at.x + v.x;
    const ez = at.z + v.z;
    const over = at.y + v.y - this.battle.terrain.heightAt(ex, ez);
    const low = clear * k - over;
    const high = over - top * k;
    LOW_HIGH[0] = over / k;
    if (!(low > 0) && !(high > 0)) return;
    const l = v.length();
    const up = Math.asin(clamp(v.y / l, -1, 1));
    const turn = low > 0 ? Math.asin(clamp((v.y + low) / l, -1, 1)) - up : Math.max(-most, Math.asin(clamp((v.y - high) / l, -1, 1)) - up);
    const axis = F.c.set(-v.z, 0, v.x);
    if (!(low > 0 ? turn > 0 : turn < 0) || axis.lengthSq() < 1e-10) return;
    // (the turn in its parent's frame)
    axis.normalize().applyQuaternion(F.q.copy(pq).invert());
    o.quaternion.premultiply(F.q.setFromAxisAngle(axis, turn));
    lowTurned = true;
    LOW_HIGH[0] = (over + l * Math.sin(up + turn) - v.y) / k;
  }

  // As his fall begins, the weapon he held and his shield (and what he
  // carried on his back) are let go of: out of his hands and his rig into
  // the world, to fall to where they will lie, flat on the ground by him
  // (grips.js layFlat), clear of his body as it will lie and of each other,
  // and of the bodies lying by him and what they let fall where they can be.
  // (Where his body lies and what he let fall, kept for those who fall by him
  // after: lying, dropFoot, dropAt.)
  dropItems() {
    const terrain = this.battle.terrain;
    const heightAt = (x, z) => terrain.heightAt(x, z);
    // where they are now
    this.rig.root.updateMatrixWorld(true);
    const held = [];
    for (const h of [this.weaponMesh, this.shieldMesh, this.backMesh]) {
      const model = h && h.userData.prop;
      if (!model) continue;
      if (!model.geo.boundingBox) model.geo.computeBoundingBox();
      const m = h.matrixWorld.clone();
      if (h.userData.space) m.premultiply(h.userData.space.matrixWorld);
      held.push([h, model.geo.boundingBox, m]);
    }
    const body = this.lyingPoints();
    const items = [];
    // (theirs near enough to matter: within reach of where his may lie)
    const others = { body: [], items: [] };
    const mid = F.c.set((body[0] + body[2]) / 2, 0, (body[1] + body[3]) / 2);
    const keep = (list, pts) => {
      for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - mid.x, pts[i + 1] - mid.z) < DROP_REACH) list.push(pts[i], pts[i + 1]);
    };
    for (const c of this.battle.corpses || []) {
      if (c === this || c.disposed || !c.lieAt || Math.hypot(c.lieX() - this.lieX(), c.lieZ() - this.lieZ()) > CORPSE_NEAR) continue;
      keep(others.body, c.lying || c.lieAt);
      if (c.dropFoot) keep(others.items, c.dropFoot);
    }
    // (a rider's off the dead horses lying by him: falls.js inDeadHorse)
    const ride = this.lie.ride || this.lie.thrown ? this.fallPlan : null;
    if (ride) {
      const dead = (this.battle.deadHorses || []).filter((h) => Math.hypot(h.pos.x - mid.x, h.pos.z - mid.z) < DROP_REACH + DEAD_REACH);
      if (dead.length) others.off = (x, z, r) => dead.some((h) => inDeadHorse(h, x, z, r + RIDE_DROP[2]));
    }
    // (a rider's laid as if carried along his path to its end: as near his
    // body as they were as he let go)
    if (ride) groundAt(ride, Math.min(this.fallS, ride.time), F.at);
    const list = held.map(([h, box, from]) => {
      const to = new THREE.Matrix4();
      const carried = ride ? F.m.copy(from).premultiply(F.m2.makeTranslation(ride.ex - F.at.x, 0, ride.ez - F.at.z)) : from;
      const clear = layFlat(heightAt, box, carried, body, to, h === this.shieldMesh, this.lie, items, others);
      footprint(box, to, items);
      this.battle.props.toWorld(h, from);
      // its box's centre and its turn, where it was let go and where it lies
      const centre = box.getCenter(new THREE.Vector3());
      const d = { h, box, centre, clear, t: 0, g0: this.fallT };
      d.c0 = centre.clone().applyMatrix4(from);
      d.c1 = centre.clone().applyMatrix4(to);
      d.q0 = h.quaternion.clone();
      d.q1 = new THREE.Quaternion().setFromRotationMatrix(to);
      // (as long as it takes to fall that far, over before his fall is; a
      // rider's by a moment after he touches the ground, and carried along
      // his path: from where his pelvis was as he let go, s0, x0, z0;
      // high over the ground as it will lie, up)
      d.time = clamp(Math.sqrt((2 * Math.max(0, d.c0.y - d.c1.y)) / 9.8), DROP_TIME[0], Math.min(DROP_TIME[1], (1 - d.g0) * this.fallTime));
      if (ride) {
        d.s0 = this.fallS;
        d.x0 = F.at.x;
        d.z0 = F.at.z;
        d.up = d.c1.y - terrain.heightAt(d.c1.x, d.c1.z);
        d.time = clamp(Math.sqrt((2 * Math.max(0, d.c0.y - d.c1.y)) / 9.8), RIDE_DROP[0], Math.max(RIDE_DROP[0], ride.air + RIDE_DROP[1] - d.s0));
        // (how near the horse's body it is as he lets go)
        d.horse = this.body ? ITEM_HORSE : LOW_ITEM_HORSE;
        d.near = new Float64Array(d.horse.length);
        outOfHorse(ride, d.s0, terrain, d.horse, RIDE_DROP_HORSE, F.b.copy(d.c0), d.near, true, !this.body);
        // (how far off its way it is kept, and when it was last: rideItems)
        d.off = new THREE.Vector3();
        d.offAt = d.s0;
        // (its whole shape too: its box's sides, longest first, k1 to k3; a
        // long one's half length along its longest, e1; a flat one's half
        // sides along its two longest, e1 and e2, the edges round them;
        // their segments in the world, pts; how near each is as he lets go,
        // nearShape)
        const size = box.getSize(F.d);
        const k1 = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
        const k3 = k1 === 0 ? (size.y <= size.z ? 1 : 2) : k1 === 1 ? (size.x <= size.z ? 0 : 2) : size.x <= size.y ? 0 : 1;
        const k2 = 3 - k1 - k3;
        d.thin = size.getComponent(k2) <= ITEM_THIN;
        d.e1 = new THREE.Vector3().setComponent(k1, size.getComponent(k1) / 2);
        d.e2 = d.thin ? null : new THREE.Vector3().setComponent(k2, size.getComponent(k2) / 2);
        d.segs = d.thin ? 1 : 4;
        d.pts = new Float64Array(6 * d.segs);
        d.shapeHorse = this.body ? LEN_HORSE : LOW_LEN_HORSE;
        d.nearShape = new Float64Array(d.segs * d.shapeHorse.length);
        this.itemShape(d, d.q0, d.c0);
        itemOutOfHorse(ride, d.s0, terrain, d.shapeHorse, ITEM_CLEAR, d.pts, d.segs, d.nearShape, ITEM_SHIFT, true, !this.body);
      }
      return d;
    });
    this.drops = { list, heightAt };
    this.lying = body;
    this.dropFoot = items;
    // (fewer of them, for those who fall by him: fallHeading)
    this.dropAt = items.filter((v, i) => i % 6 < 2);
  }

  // Where his body will lie on the ground: x, z of his feet (between them)
  // and his head (his length), then of the rest of him (his bones, or the
  // parts of the low graphics' rig, posed so a moment).
  lyingPoints() {
    const lie = this.lie;
    const pts = [];
    if (this.body) {
      const o = this.body.object;
      F.m.compose(lie.r1, lie.q1, this.rig.root.scale).multiply(F.m2.compose(o.position, o.quaternion, o.scale));
      return this.body.lyingPoints(F.m, pts);
    }
    const r = this.rig;
    r.root.position.copy(lie.r1);
    r.root.quaternion.copy(lie.q1);
    this.lieRig(1);
    r.root.updateMatrixWorld(true);
    const add = (v) => pts.push(v.x, v.z);
    add(r.legL.localToWorld(tmpV.set(0, -LOW_SOLE, 0)).add(r.legR.localToWorld(tmpV2.set(0, -LOW_SOLE, 0))).multiplyScalar(0.5));
    for (const o of [r.neck, r.hips, r.torso, r.armL, r.armR, r.handL, r.handR]) add(o.getWorldPosition(tmpV));
    for (const leg of [r.legL, r.legR]) for (const y of [-LOW_KNEE, -LOW_SOLE]) add(leg.localToWorld(tmpV.set(0, y, 0)));
    this.fallRoot(r.root, this.fallT);
    this.lieRig(this.lowFall(), this.fallS);
    return pts;
  }

  // The things he let go of, falling: down faster and faster from where he
  // let go of them to where they lie (dropItems), turning over as they go,
  // never into the ground; by the time into his fall (paused, they stay).
  fallItems() {
    const { list, heightAt } = this.drops;
    if (this.lie.ride || this.lie.thrown) {
      this.rideItems(list, heightAt);
      return;
    }
    for (const d of list) {
      if (d.t >= 1) continue;
      const t = clamp(((this.fallT - d.g0) * this.fallTime) / d.time, 0, 1);
      d.t = t;
      const h = d.h;
      h.quaternion.slerpQuaternions(d.q0, d.q1, t);
      const c = F.a.lerpVectors(d.c0, d.c1, t);
      c.y = d.c0.y + (d.c1.y - d.c0.y) * t * t;
      h.position.copy(d.centre).applyQuaternion(h.quaternion).negate().add(c);
      if (t < 1) {
        h.updateMatrix();
        h.position.y += Math.max(0, DROP_CLEAR - lowest(heightAt, d.box, h.matrix));
      }
    }
  }

  // A thing he let fall (d: Agent.dropItems), turned `q` with its box's
  // middle at `c` (the world's): its shape's segments into d.pts (a long
  // one's length; a flat one's four edges round its two longest sides).
  itemShape(d, q, c) {
    const P = d.pts;
    const e1 = F.b.copy(d.e1).applyQuaternion(q);
    if (d.thin) {
      P[0] = c.x - e1.x;
      P[1] = c.y - e1.y;
      P[2] = c.z - e1.z;
      P[3] = c.x + e1.x;
      P[4] = c.y + e1.y;
      P[5] = c.z + e1.z;
      return;
    }
    const e2 = F.c.copy(d.e2).applyQuaternion(q);
    // (its corners round it, each edge from one to the next)
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        const k = (i + j) % 4;
        const u = k === 0 || k === 3 ? 1 : -1;
        const v = k < 2 ? 1 : -1;
        const o = 6 * i + 3 * j;
        P[o] = c.x + u * e1.x + v * e2.x;
        P[o + 1] = c.y + u * e1.y + v * e2.y;
        P[o + 2] = c.z + u * e1.z + v * e2.z;
      }
    }
  }

  // A rider's things falling with him (falls.js: his path): carried along
  // with his pelvis from where he let go of them (until he touches the
  // ground, eased), and along his slide to where they lie by him; down
  // faster and faster to as high over the ground as they will lie, turning
  // over as they go, never into the ground nor into the horse he fell from
  // (falls.js outOfHorse: its middle; itemOutOfHorse: the whole of it); by
  // the time into his fall.
  rideItems(list, heightAt) {
    const p = this.fallPlan;
    const s = Math.min(this.fallS, p.time);
    const at = groundAt(p, s, F.at);
    const w = smoothstep(0, p.air, s);
    for (const d of list) {
      if (d.end) continue;
      const t = clamp((s - d.s0) / d.time, 0, 1);
      d.t = t;
      d.end = s >= p.time;
      const h = d.h;
      h.quaternion.slerpQuaternions(d.q0, d.q1, t);
      const c = F.a.set(d.c0.x + (at.x - d.x0) + (d.c1.x - p.ex - d.c0.x + d.x0) * w, 0, d.c0.z + (at.z - d.z0) + (d.c1.z - p.ez - d.c0.z + d.z0) * w);
      const y1 = heightAt(c.x, c.z) + d.up;
      c.y = d.c0.y + (y1 - d.c0.y) * t * t;
      if (!d.end) {
        // (where it would be, itemShape's scratch apart; kept off it as it
        // was the frame before, less ITEM_BACK m/s back to it: a thing whose
        // way goes through the horse slides round it as it is pushed out,
        // not out of the far side of a part at once as it passes its axis)
        const way = F.d.copy(c);
        const dt = Math.max(0, s - d.offAt);
        d.offAt = s;
        const l = d.off.length();
        if (l > ITEM_BACK * dt) c.addScaledVector(d.off, 1 - (ITEM_BACK * dt) / l);
        const was = ITEM_WAS.copy(c);
        outOfHorse(p, s, this.battle.terrain, d.horse, RIDE_DROP_HORSE, c, d.near, false, !this.body);
        // (its whole shape out of it as it turns: a lance's ends, a shield's
        // edges)
        this.itemShape(d, h.quaternion, c);
        if (itemOutOfHorse(p, s, this.battle.terrain, d.shapeHorse, ITEM_CLEAR, d.pts, d.segs, d.nearShape, ITEM_SHIFT, false, !this.body)) c.set(c.x + ITEM_SHIFT.x, c.y + ITEM_SHIFT.y, c.z + ITEM_SHIFT.z);
        // (pushed no faster than ITEM_SLIDE m/s: where the way out turns
        // over all the same, it slides there)
        const k = c.sub(was).length();
        if (k > ITEM_SLIDE * dt) c.multiplyScalar((ITEM_SLIDE * dt) / k);
        c.add(was);
        d.off.copy(c).sub(way);
      }
      h.position.copy(d.centre).applyQuaternion(h.quaternion).negate().add(c);
      if (!d.end) {
        h.updateMatrix();
        h.position.y += Math.max(0, DROP_CLEAR - lowest(heightAt, d.box, h.matrix));
      }
    }
  }

  // Pose the (procedural) rig; a skinned body then follows it.
  animateRig(dt, arm = true) {
    const r = this.rig;
    const root = r.root;
    // (the procedural body posed every frame, the time between: its fall's
    // near or far, lieRig)
    if (!this.body && dt > 0) this.poseGap = Number.isNaN(this.poseGap) ? dt : this.poseGap + POSE_GAP_W * (dt - this.poseGap);
    if (!this.alive) {
      this.fallRoot(root, this.fallT, dt);
      // (the realistic body bends itself: SkinnedHuman.fall)
      if (!this.body) this.lieRig(this.lowFall(), this.fallS, dt);
      return;
    }
    const w = this.weapon;
    const bow = w.cls === 'bow';
    const draw = this.drawPose(dt);
    let bob = 0;
    let twistBase;
    // the way his body faces (on foot an archer turns his feet as he raises
    // the bow)
    let bodyYaw;
    if (this.horse) {
      const h = this.horse;
      const hr = h.rig;
      // (his hips on the saddle, however tall he is; his root as shown the
      // frame before and that frame's length kept: its speed carried on if
      // he is thrown, throwRoot)
      const k = this.stature.height;
      this.throwStart.prev.copy(root.position);
      this.throwStart.prevDt = dt;
      if (hr.skinned) {
        // sit on the saddle: it moves and tilts with the horse's back
        hr.update(h, dt, this.battle);
        const pelvis = (this.body ? this.body.t.pelvisY : HIPS) * k;
        root.position.set(this.pos.x, this.pos.y + hr.seatY + hr.seatDY + SEAT_PELVIS - pelvis, this.pos.z);
        turnSet(root, hr.pitch, h.yaw, hr.roll);
      } else {
        const sp = Math.abs(h.speed);
        h.phase += sp * dt * 1.25;
        const amp = Math.min(0.75, sp * 0.085);
        const ph = h.phase;
        turnX(hr.legs[0], Math.sin(ph) * amp);
        turnX(hr.legs[1], Math.sin(ph + 0.5) * amp);
        turnX(hr.legs[2], Math.sin(ph + Math.PI) * amp);
        turnX(hr.legs[3], Math.sin(ph + Math.PI + 0.5) * amp);
        bob = Math.abs(Math.sin(ph)) * 0.08 * Math.min(1, sp / 6);
        hr.body.position.y = bob;
        turnX(hr.body, Math.sin(ph * 2) * 0.025 * Math.min(1, sp / 6));
        hr.root.position.copy(this.pos);
        turnSet(hr.root, hr.root.rotation._x, h.yaw, hr.root.rotation._z);
        root.position.set(this.pos.x, this.pos.y + 0.8 + HIPS * (1 - k) + bob, this.pos.z);
        turnSet(root, 0, h.yaw, 0);
      }
      r.hips.position.y = HIPS;
      turnTo(r.legL, -1.15, 0, 0.42);
      turnTo(r.legR, -1.15, 0, -0.42);
      bodyYaw = h.yaw;
      twistBase = clamp(wrapAngle(this.aimYaw - h.yaw), -1.5, 1.5);
    } else if (this.action.s === 'thrown') {
      // thrown off his dying horse (killHorse): his root along his throw
      // (throwRoot), the procedural legs as they were in the saddle until he
      // gets up (the realistic body's: SkinnedHuman.thrown)
      bodyYaw = this.yaw;
      const p = this.throwPlan;
      r.hips.position.y = HIPS;
      // (his root as shown the frame before, since the throw's first frame)
      const S = this.throwStart;
      S.shownDt = S.set ? dt : 0;
      if (S.set) {
        S.shownR.copy(root.position);
        S.shownQ.copy(root.quaternion);
      }
      S.shownT = Math.min(THROW.time, p.now);
      this.throwRoot(root, S.shownT, p, dt);
      twistBase = clamp(wrapAngle(this.aimYaw - bodyYaw), -1.2, 1.2);
    } else {
      bodyYaw = this.yaw + FEET_TURN * draw.side;
      root.position.copy(this.pos);
      turnTo(root, 0, bodyYaw, 0);
      const sp = Math.hypot(this.vel.x, this.vel.z);
      // (a taller man's strides are longer)
      this.walkPhase += (sp * dt * 2.4) / this.stature.height;
      const amp = Math.min(0.75, sp * 0.18);
      // walking backwards / sideways: swing legs relative to motion
      const moveYaw = Math.atan2(this.vel.x, this.vel.z);
      const rel = wrapAngle(moveYaw - bodyYaw);
      const fwd = Math.cos(rel);
      const side = Math.sin(rel);
      const s = Math.sin(this.walkPhase);
      turnTo(r.legL, s * amp * fwd, 0, s * amp * side * 0.5);
      turnTo(r.legR, -s * amp * fwd, 0, -s * amp * side * 0.5);
      r.hips.position.y = HIPS - Math.abs(Math.cos(this.walkPhase)) * 0.035 * amp;
      twistBase = clamp(wrapAngle(this.aimYaw - bodyYaw), -1.2, 1.2);
    }
    this.bodyYaw = bodyYaw;
    this._twistBase = twistBase;

    // (his right arm's pose kept as it was in a frame that will not show it:
    // `arm` false, Agent.animate)
    const fresh = !this._pose;
    const pose = this._pose || (this._pose = armPose());
    if (arm || fresh) this.rightPose(pose);
    const ranged = this.isRanged();
    let turn = twistBase + pose.twist;
    // an archer turns side-on to the target (on a horse as far as his hips
    // in the saddle and his spine let him: the hips their share, and what the
    // spine cannot take)
    if (bow) {
      const aim = this.horse ? wrapAngle(this.aimYaw - bodyYaw) : twistBase;
      const most = this.horse ? SEAT_TURN + SPINE_TURN : Infinity;
      turn += (clamp(aim + SIDE, -most, most) - turn) * draw.side;
    }
    const seat = Math.min(SEAT_TURN, Math.max(Math.abs(turn) * SEAT_SHARE, Math.abs(turn) - SPINE_TURN));
    this.seatTurn = this.horse && bow ? Math.sign(turn) * seat * draw.side : 0;
    // (the low graphics' hips in a blow, turned that much of it: lowBody)
    const hipYaw = this.body ? 0 : this.lowBody(dt, bodyYaw, turn);
    // a rider in a blow at a man on foot leans towards him (riderLean, as
    // much of it as his blow has come to: blowBody's lean), his hips turned
    // in the saddle (seatTurn, the realistic body's: RIDER_SEAT of his
    // torso's turn); with a couched lance he leans forward (COUCH_LEAN,
    // eased in and out over COUCH_TIME s, the arm and the lance as they
    // were)
    let lean = 0;
    if (this.horse && !bow) {
      const a = this.action;
      const s = a.s;
      if (s === 'windup' || s === 'hold' || s === 'swing' || s === 'recover' || (this._bodyAct === a ? a.t < this._bodyDur : this._body.lean > 0)) {
        lean = this.bodyNow().lean;
        if (lean > 0) {
          this.riderLean();
          lean *= this._lean.a;
          this.seatTurn = Math.sign(turn) * Math.min(SEAT_TURN, Math.abs(turn) * RIDER_SEAT) * this._body.lean;
        }
      }
      if (dt > 0 && (this.couched || this._couch > 0)) this._couch = clamp(this._couch + (this.couched ? dt : -dt) / COUCH_TIME, 0, 1);
    } else this._couch = 0;
    const couch = this._couch > 0 ? COUCH_LEAN * smoothstep(0, 1, this._couch) : 0;
    // (and leans away from it to aim up)
    let pitch = pose.pitch - this.aimPitch * (ranged ? 0.75 : 0.3) * (1 - draw.side);
    if (couch) pitch += couch;
    if (lean > 0) {
      eulerYXZ(LOW_Q, pitch, turn - hipYaw, this.aimPitch * LEAN * draw.side);
      quatTo(r.torso, LOW_Q.premultiply(LEAN_Q.setFromAxisAngle(LEAN_AXIS.set(this._lean.z, 0, -this._lean.x), lean)));
    } else turnTo(r.torso, pitch, turn - hipYaw, this.aimPitch * LEAN * draw.side);
    // the head turns to the foe he means to fight (while fighting the torso
    // already turns that way), not further than over a shoulder. Where he
    // looks is eased relative to the body, which turns smoothly, not to the
    // torso, which turns at once to a new aim.
    let look = turn;
    const foe = !this.isPlayer && this.ai.target;
    if (foe && foe.alive && foe.pos.distanceToSquared(this.pos) < LOOK_DIST * LOOK_DIST) {
      look = wrapAngle(Math.atan2(foe.pos.x - this.pos.x, foe.pos.z - this.pos.z) - bodyYaw);
    }
    this.look += wrapAngle(look - this.look) * Math.min(1, dt * 3);
    this.lookYaw = clamp(wrapAngle(this.look - turn), -1.1, 1.1);
    // (an archer looks along his arrow, archerRig)
    let nx = -this.aimPitch * 0.35;
    let ny = this.lookYaw;
    const toAim = bow && draw.raise >= 1e-3 && this.aimInTorso(AIM);
    if (toAim && draw.side > 0) {
      nx += (-Math.asin(clamp(toAim.y, -1, 1)) - nx) * draw.side;
      ny += (Math.atan2(toAim.x, toAim.z) - ny) * draw.side;
    }
    turnTo(r.neck, nx, ny, 0);
    if (couch) quatTo(r.armR, LEAN_Q.setFromAxisAngle(X_AXIS, -couch).multiply(pose.q));
    else quatTo(r.armR, pose.q);
    // (the realistic body's hand nearer the shoulder: its elbow bends; the
    // low graphics' straight arm made as much shorter, not what it holds:
    // a blow with both hands on the weapon, Agent.twoHands)
    const ext = this.body ? 1 : pose.ext;
    r.armR.scale.y = ext;
    r.handR.scale.y = 1 / ext;
    r.armL.scale.y = 1;
    turnTo(r.wristR, pose.wrist, 0, 0);
    r.handR.position.y = -r.armLen * (this.body ? pose.ext : 1);
    // a pole stood on the ground slides down in the hand; a weapon held
    // point down up in it, clear of the ground (the realistic body's as it
    // poses its hand: SkinnedHuman.arms)
    if (!bow && !this.body) {
      const m = this.weaponMesh;
      // (and a long weapon slid back in the hand to thrust at one too near:
      // the pose's `slide`, strike.js)
      m.position.z = (pose.ground && !this.horse ? -pose.ground * this.groundSlide() : 0) - (pose.slide || 0);
      if (pose.floor && !this.horse) {
        m.updateWorldMatrix(true, false);
        const lift = Math.max(0, this.floorLift(m.matrixWorld));
        // (along its axis, as far as raises it so)
        const fall = -tmpV.setFromMatrixColumn(m.matrixWorld, 2).normalize().y;
        if (lift > 0 && fall > 0.2) m.position.z -= (pose.floor * lift) / fall;
      }
    }

    // left arm / shield
    const sh = this.activeShield();
    // (thrown off his dying horse, the realistic body's left forearm leads
    // the shield on it: SkinnedHuman.thrownItems)
    if (this.shieldMesh && !(sh && this.body && this.action.s === 'thrown')) {
      let sp;
      if (!sh) sp = SHIELD_POSE.back;
      else if (this.action.s === 'block') sp = SHIELD_POSE.block;
      else sp = this.horse ? SHIELD_POSE.ride : SHIELD_POSE.idle;
      const m = r.shieldMount;
      const k = Math.min(1, dt * 14);
      m.position.lerp(sp.pos, k);
      const e = m.rotation;
      turnSet(m, e._x + (sp.rotX - e._x) * k, e._y + (sp.rotY - e._y) * k, e._z);
    }
    if (bow) {
      this.archerRig(draw);
    } else if (sh) {
      // point the left arm at the shield grip
      tmpV.copy(r.shieldMount.position).sub(r.armL.position);
      armQuatOf(tmpV.x, tmpV.y, tmpV.z, 0, 0, 1, tmpQ);
      quatTo(r.armL, tmpQ);
    } else if (w.lance && this.horse) {
      quatTo(r.armL, LEFT.lance);
    } else if (this.body || !secondRanges(w)) {
      // (the realistic body places its second hand itself)
      quatTo(r.armL, LEFT.free);
    } else {
      // (a melee weapon's handle drawn in, lowPull, for a man nearer the
      // camera than the legs' IK goes (stance.js IK_DIST_LOW: farther its
      // cost showed on the weakest machines, the hand small); not a
      // crossbow, held as it was)
      if (pose.free <= 0.5 && w.slot === 'melee') {
        const cam = this.battle.camera;
        if (!cam || cam.position.distanceToSquared(this.pos) < IK_DIST_LOW * IK_DIST_LOW) this.lowPull();
        else this._pullLast = 0;
      }
      this.secondArm(dt, pose.free <= 0.5 ? this.secondRig() : null);
    }
    // (thrown off his dying horse, the procedural trunk and limbs through
    // the throw: lowThrownLimbs)
    if (!this.body && this.action.s === 'thrown') this.lowThrownLimbs(this.throwPlan, dt);
  }

  // The low graphics' right arm turned about its shoulder towards the left
  // one (or away from it, the handle too near it), the least that brings
  // the handle of his two-handed weapon within the left arm's reach
  // (secondRig; LOW_PULL rad at most), but within LOW_PULL_NEAR s of his
  // blow's hit (its pose keeps both hands on it where it can: twoHands):
  // the straight arms' way of drawing it in (character.js pullSecond).
  lowPull() {
    const a = this.action;
    // (none at the hit, more and more over as long again on either side of
    // it; and coming in over LOW_PULL_IN s into a bounce or a stun)
    let w = 1;
    if (a.s === 'swing') {
      const near = LOW_PULL_NEAR[a.t < T.hitAt * a.dur ? 0 : 1];
      w = smoothstep(near, 2 * near, Math.abs(a.t - T.hitAt * a.dur));
    } else if (a.s === 'bounce' || a.s === 'stun') w = smoothstep(0, LOW_PULL_IN, a.t);
    if (w <= 0) return;
    const sr = this.secondRig();
    if (sr.ok) {
      this._pullLast = 0;
      return;
    }
    const r = this.rig;
    const aq = r.armR.quaternion;
    // (the grip in the torso's space, and the way from the right shoulder
    // to the left)
    const g = LOW_PULL_V.set(0, r.handR.position.y * r.armR.scale.y, 0).applyQuaternion(aq);
    const axis = LOW_PULL_AXIS.crossVectors(g, LOW_PULL_V2.subVectors(r.armL.position, r.armR.position));
    if (axis.lengthSq() < 1e-10) return;
    axis.normalize();
    const q0 = LOW_PULL_Q0.copy(aq);
    this.lowPullTerms();
    // (from the last frame's pull, if it still reaches and a little less
    // does not: the least within PULL_NEAR of it, found to as near)
    let lo = 0;
    let hi = 0;
    const last = this._pullLast;
    if (last !== 0 && this.lowPullAt(last, axis, q0)) {
      const less = last - Math.sign(last) * PULL_NEAR;
      if (Math.sign(less) === Math.sign(last) && !this.lowPullAt(less, axis, q0)) {
        lo = less;
        hi = last;
      } else hi = last;
    }
    let steps = PULL_STEPS;
    if (lo !== 0) steps = PULL_WARM;
    else if (hi === 0) {
      // (towards the left shoulder; or, the handle too near it for the arm
      // made as short as it goes, away from it)
      hi = LOW_PULL;
      if (!this.lowPullAt(hi, axis, q0)) {
        hi = -LOW_PULL;
        if (!this.lowPullAt(hi, axis, q0)) {
          this._pullLast = 0;
          return;
        }
      }
    }
    for (let i = 0; i < steps; i++) {
      const m = (lo + hi) / 2;
      if (this.lowPullAt(m, axis, q0)) hi = m;
      else lo = m;
    }
    this._pullLast = hi;
    quatTo(r.armR, LOW_PULL_Q.setFromAxisAngle(axis, hi * w).multiply(q0));
  }
  // (what the reach of the left hand is worked out of, as secondRig works
  // it out, but for the right arm's turn: lowPullAt's, the rig untouched)
  lowPullTerms() {
    const r = this.rig;
    const P = PULL;
    P.hy = r.handR.position.y * r.armR.scale.y;
    P.ws = -Math.sin(r.wristR.rotation.x);
    P.wc = Math.cos(r.wristR.rotation.x);
    const ranges = secondRanges(this.weapon);
    const k = this.stature.height;
    P.n = Math.min(ranges.length, P.from.length);
    for (let i = 0; i < P.n; i++) {
      const at = secondFor(ranges[i], k, SECOND_AT);
      P.from[i] = at[1] / k;
      P.to[i] = at[2] / k;
      P.want[i] = at[0] / k;
    }
  }
  // (the right arm `q0` turned `th` about `axis`: whether the left hand
  // would reach the handle so, as secondRig finds it; lowPullTerms first)
  lowPullAt(th, axis, q0) {
    const r = this.rig;
    const P = PULL;
    const q = LOW_PULL_Q.setFromAxisAngle(axis, th).multiply(q0);
    const p = P.p.set(0, P.hy, 0).applyQuaternion(q).add(r.armR.position);
    const dir = P.d.set(0, P.ws, P.wc).applyQuaternion(q);
    const min = r.armLen * LOW_REACH[0];
    const max = r.armLen * LOW_REACH[1];
    for (let i = 0; i < P.n; i++) {
      if (!Number.isNaN(rigidGrip(r.armL.position, p, dir, P.from[i], P.to[i], P.want[i], min, max))) return true;
    }
    return false;
  }

  // How far the archer has raised his bow (raise), drawn its string (pull:
  // 0 at the bow, 1 at his jaw) and turned side-on (side), eased towards
  // where his action puts them; whether an arrow is on the string (nocked:
  // drawing and aiming, from when his drawing hand has the string until he
  // shoots). He stays side-on between shots while he stands (STANCE_HOLD).
  drawPose(dt) {
    const d = this._draw || (this._draw = { raise: 0, pull: 0, side: 0, turn: 0, stance: 0, nocked: false });
    const a = this.action;
    const bow = this.weapon.cls === 'bow';
    const drawing = bow && (a.s === 'draw' || a.s === 'aim');
    const k = Math.min(1, dt * DRAW_EASE);
    let raise = 0;
    let pull = 0;
    if (bow) {
      if (a.s === 'draw') {
        const p = a.t / Math.max(0.01, a.dur);
        raise = smoothstep(0, DRAW_RAISE, p);
        pull = smoothstep(0.3, 1, p);
      } else if (a.s === 'aim') {
        raise = 1;
        pull = 1;
      } else if (a.s === 'recover') {
        // (the string let go, the hand stays back as the bow comes down)
        raise = 1 - smoothstep(0.3, 1, a.t / Math.max(0.01, a.dur));
        pull = 1;
      }
    }
    d.raise += (raise - d.raise) * k;
    d.nocked = drawing && d.raise >= NOCK_AT;
    // (he draws once the arrow is on the string)
    if (a.s === 'draw' && !d.nocked) pull = 0;
    d.pull += (pull - d.pull) * k;
    if (drawing || (bow && a.s === 'recover')) d.stance = STANCE_HOLD;
    else d.stance = bow && (this.horse || this.vel.lengthSq() < 1) ? Math.max(0, d.stance - dt) : 0;
    // (turning at a steady rate, smoothly started and ended)
    d.turn = clamp(d.turn + (d.stance > 0 ? dt : -dt) * SIDE_RATE, 0, 1);
    d.side = smoothstep(0, 1, d.turn);
    return d;
  }

  // The unit way to his target (aimYaw, aimPitch) in the torso's space.
  aimInTorso(out) {
    const r = this.rig;
    out.set(Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), Math.cos(this.aimYaw) * Math.cos(this.aimPitch));
    return out.applyQuaternion(tmpQ.copy(r.root.quaternion).multiply(r.torso.quaternion).invert());
  }

  // The archer's arms on the pose rig (drawPose): he looks along the arrow,
  // his bow arm from hanging to straight at the target, the bow upright
  // (canted); his drawing arm (the low graphics' straight one, made shorter
  // or longer) from hanging to the string at its nocking point, drawing it
  // to the anchor by his jaw, and the string to his hand. (The realistic
  // body places its hands itself: SkinnedHuman.archer.)
  archerRig(d) {
    const r = this.rig;
    if (d.raise < 1e-3) {
      // (at rest: the bow lowered)
      quatTo(r.armL, LEFT.bowRest);
      if (this.body) return;
      turnTo(this.weaponMesh, BOW_LOWER, 0, Math.PI);
      this.drawString(null, false);
      return;
    }
    // (the way to the target in the torso's space: animateRig)
    const T = AIM;
    // the bow upright, its top canted to his right
    const up = F.b.set(0, 1, 0).addScaledVector(T, -T.y).normalize();
    const right = F.c.crossVectors(T, up);
    up.multiplyScalar(Math.cos(BOW_CANT)).addScaledVector(right, Math.sin(BOW_CANT));
    armQuatOf(T.x, T.y, T.z, up.x, up.y, up.z, F.q);
    quatTo(r.armL, F.q2.copy(LEFT.bowRest).slerp(F.q, d.raise));
    if (this.body) return;
    // (lowered, the bow points down ahead)
    const bow = this.weaponMesh;
    turnTo(bow, BOW_LOWER * (1 - d.raise), 0, Math.PI);
    // the anchor by his jaw (once the neck's turn is in its quaternion): the
    // drawing hand goes there (the straight arm, made shorter, cannot reach
    // the string by the bow first)
    const jaw = F.c.copy(JAW_LOW).applyQuaternion(r.neck.quaternion).add(r.neck.position).sub(r.armR.position);
    const len = jaw.length();
    armQuatOf(jaw.x, jaw.y, jaw.z, 0, 0, 1, F.q);
    quatTo(r.armR, F.q2.copy(r.armR.quaternion).slerp(F.q, d.raise));
    r.armR.scale.y = 1 + (len / r.armLen - 1) * d.raise;
    // the string to the hand, in the bow's space: taken as the hand comes,
    // the arrow on it once the hand is there (nocked)
    const take = d.nocked ? 1 : smoothstep(LOW_TAKE, NOCK_AT, d.raise);
    if (!(take > 0) || !(this.action.s === 'draw' || this.action.s === 'aim')) {
      this.drawString(null, false);
      return;
    }
    // (the bow hand's space is the size of what it holds: stature.js)
    const hand = F.b.set(0, -r.armLen * r.armR.scale.y, 0).applyQuaternion(r.armR.quaternion).add(r.armR.position);
    hand.sub(r.armL.position).applyQuaternion(F.q.copy(r.armL.quaternion).invert()).sub(r.handL.position).multiplyScalar(this.stature.height).sub(bow.position);
    this.drawString(hand.applyQuaternion(F.q.copy(bow.quaternion).invert()).lerp(STRING_NOCK, 1 - take), d.nocked);
  }

  // The held bow's string drawn to `meet` (in the bow's own space; null:
  // straight between its nocks) and the nocked arrow on it there, through
  // its rest on the bow hand (shown only while `nocked`).
  drawString(meet, nocked) {
    if (!this.strings) return;
    // (as it is: straight, or drawn to where it is with the arrow as it is)
    const at = this.stringAt;
    if (meet ? !this.stringStraight && this.nocked.visible === nocked && meet.distanceToSquared(at) < 1e-8 : this.stringStraight && !nocked) return;
    this.stringStraight = !meet;
    at.copy(meet || STRING_NOCK);
    const model = this.weapon.model;
    span(this.strings[0], bowNock(model, 1, SG.b), at);
    span(this.strings[1], bowNock(model, -1, SG.b), at);
    const arrow = this.nocked;
    arrow.visible = nocked;
    if (nocked) {
      const dir = SG.b.subVectors(ARROW_REST, at).normalize();
      arrow.quaternion.setFromUnitVectors(Z, dir);
      arrow.position.copy(at).addScaledVector(dir, ARROW_NOCK.arrow);
    }
  }

  // The low graphics' second hand on a two-handed weapon (grips.js SECOND):
  // the straight left arm at a point of its axis about its length away
  // (LOW_REACH: the arm made that much shorter or longer), or as near it as
  // it reaches: the arm's turn and length ({ q, scale }, his own, kept),
  // worked out anew only when the right arm, the wrist or the weapon moved
  // since (most frames of a man at rest, or on the move with his weapon at
  // the carry, it is where it was; the rig's shoulders do not move).
  secondRig() {
    const r = this.rig;
    const aq = r.armR.quaternion;
    const hy = r.handR.position.y;
    const sy = r.armR.scale.y;
    const wx = r.wristR.rotation.x;
    const w = this.weapon;
    const sr = this._secondRig || (this._secondRig = { q: new THREE.Quaternion(), scale: 1, ok: false, w: null, x: NaN, y: 0, z: 0, qw: 0, hy: 0, sy: 0, wx: 0 });
    if (sr.w === w && sr.x === aq.x && sr.y === aq.y && sr.z === aq.z && sr.qw === aq.w && sr.hy === hy && sr.sy === sy && sr.wx === wx) return sr;
    sr.w = w;
    sr.x = aq.x;
    sr.y = aq.y;
    sr.z = aq.z;
    sr.qw = aq.w;
    sr.hy = hy;
    sr.sy = sy;
    sr.wx = wx;
    // the weapon's axis in the torso's space: from the wrist along the held item
    const p = F.a.set(0, hy * sy, 0).applyQuaternion(aq).add(r.armR.position);
    const dir = F.b.set(0, -Math.sin(wx), Math.cos(wx)).applyQuaternion(aq);
    // (his, in the rig's space: his height times larger)
    const k = this.stature.height;
    const ranges = secondRanges(w);
    let s = NaN;
    for (let i = 0; i < ranges.length && Number.isNaN(s); i++) {
      const at = secondFor(ranges[i], k, SECOND_AT);
      s = rigidGrip(r.armL.position, p, dir, at[1] / k, at[2] / k, at[0] / k, r.armLen * LOW_REACH[0], r.armLen * LOW_REACH[1]);
    }
    // (out of reach: towards the place of the handle nearest the shoulder,
    // the arm as long or as short as it goes, to take it as soon as a blow
    // brings it back within reach)
    sr.ok = !Number.isNaN(s);
    if (!sr.ok) {
      const at = secondFor(ranges[0], k, SECOND_AT);
      s = clamp(F.c.subVectors(r.armL.position, p).dot(dir), at[1] / k, at[2] / k);
    }
    p.addScaledVector(dir, s).sub(r.armL.position);
    armQuatOf(p.x, p.y, p.z, dir.x, dir.y, dir.z, sr.q);
    sr.scale = clamp(p.length() / r.armLen, LOW_REACH[0], LOW_REACH[1]);
    return sr;
  }

  // The low graphics' left arm on a two-handed weapon (`sr`: secondRig's
  // place on it; null: off it), or hanging free if it does not reach the
  // handle. On the handle it goes with it, however fast the blow moves it;
  // where the grip leaps to another place on the handle (more than twice as
  // far as the right arm turned, and SECOND_LEAP more), and onto the handle
  // and off it, it moves at SECOND_TURN rad/s on top of the handle's own
  // motion (a blow can take the handle out of reach for a frame or two, and
  // the arm would flip).
  secondArm(dt, sr) {
    const r = this.rig;
    const on = sr !== null;
    const s = this._secondArm || (this._secondArm = { q: r.armL.quaternion.clone(), scale: r.armL.scale.y, held: false, hangs: false, on: false, to: r.armL.quaternion.clone(), armR: r.armR.quaternion.clone() });
    // (hanging free already: as it is)
    if (!on && s.hangs) {
      quatTo(r.armL, s.q);
      s.on = false;
      return;
    }
    const to = on ? sr.q : LEFT.free;
    const scale = on ? sr.scale : 1;
    // (on it, and the handle moved no farther than it follows at once, the
    // way below: with it, at once, as that would; a cosine of half the
    // angle, not the angle)
    const most = Math.min(SECOND_LEAP, this.action.s === 'swing' ? Infinity : SECOND_EASED * dt) - SECOND_HELD;
    // (and as it was shown, turned about itself too: as the handle was)
    const still = on && s.held && s.on && most > 0 && Math.abs(s.to.dot(to)) > Math.cos(most / 2) && Math.abs(s.q.dot(s.to)) > SECOND_HELD_DOT;
    let held = still;
    if (still) {
      s.q.copy(to);
      s.scale = scale;
    } else if (on) {
      // on the handle: the arm's way (where the hand is) and its turn about
      // itself (only how the hand is turned) apart. Where the handle passes
      // along the arm, its turn about itself is all but undefined and leaps
      // (models.js armQuatOf's hint): the hand stays on the handle, turned
      // as fast as it may (SECOND_EASED)
      const ys = armWay(s.q, SA.a);
      const yt = armWay(to, SA.b);
      // (how far the handle's place moved since the last frame, as far as
      // the right arm's turn lets it: more is a leap)
      const moved = s.on ? wayAngle(armWay(s.to, SA.c), yt) : 0;
      const leap = 2 * s.armR.angleTo(r.armR.quaternion) + SECOND_LEAP;
      const follow = s.held && moved <= leap;
      const left = wayAngle(ys, yt);
      let step = follow ? left : Math.min(moved, leap) + SECOND_TURN * dt;
      // (out of a swing, no faster than SECOND_EASED, its way and its turn
      // about itself together: the right arm eased into a new action or a
      // blow, rightPose, can still swing the handle fast round the left
      // shoulder)
      const eased = this.action.s !== 'swing' ? SECOND_EASED * dt : Infinity;
      step = Math.min(step, eased);
      const k = left > step ? step / left : 1;
      if (left > 1e-9) {
        // (the arm swung towards its way by `step`, its turn about itself
        // carried along; then that turn towards the handle's)
        SA.c.crossVectors(ys, yt);
        if (SA.c.lengthSq() < 1e-12) SA.c.set(1, 0, 0).cross(ys);
        s.q.premultiply(SA.q.setFromAxisAngle(SA.c.normalize(), left * k));
      }
      s.q.rotateTowards(to, Math.min(SECOND_EASED * dt, eased - left * k));
      s.scale += (scale - s.scale) * k;
      s.hangs = false;
      held = k >= 1;
    } else {
      const left = s.q.angleTo(to);
      let step = SECOND_TURN * dt;
      if (this.action.s !== 'swing') step = Math.min(step, SECOND_EASED * dt);
      s.q.rotateTowards(to, step);
      s.scale += (scale - s.scale) * (left > step ? step / left : 1);
      s.hangs = left <= step;
    }
    s.held = on && held;
    s.on = on;
    s.to.copy(to);
    s.armR.copy(r.armR.quaternion);
    quatTo(r.armL, s.q);
    r.armL.scale.y = s.scale;
  }

  // How far a held pole slides down in the hand (up if less than 0) for its
  // butt to stand on the ground (m): the low graphics' rig as it is posed.
  groundSlide() {
    const r = this.rig;
    // (in his own space: slideFor)
    const hand = tmpV.set(0, r.handR.position.y * r.armR.scale.y, 0).applyQuaternion(r.armR.quaternion).add(r.armR.position).applyQuaternion(r.torso.quaternion).add(r.hips.position).multiplyScalar(this.stature.height);
    const q = tmpQ.copy(r.torso.quaternion).multiply(r.armR.quaternion);
    const dir = tmpV2.set(0, -Math.sin(r.wristR.rotation.x), Math.cos(r.wristR.rotation.x)).applyQuaternion(q);
    return this.slideFor(hand, dir);
  }

  // As groundSlide, the hand at `p` and the pole along the unit `dir`, in his
  // own space (his feet at the origin, turned as his body: bodyYaw; the
  // realistic body's hand is where the clips sway it to: SkinnedHuman.arms):
  // its butt on the ground where it stands, not the level of his feet (on a
  // slope). (It slides down only as it comes upright, SLIDE_UP: not swept
  // along through him, its butt far behind the hand, as he raises it or
  // levels it.)
  slideFor(p, dir) {
    const geo = this.weaponMesh.userData.prop && this.weaponMesh.userData.prop.geo;
    const k = this.planted(dir.y);
    if (!geo || k <= 0) return 0;
    if (!geo.boundingBox) geo.computeBoundingBox();
    // (the ground where the pole meets the level of his feet: about under
    // its butt, the pole about upright)
    const t = p.y / dir.y;
    const g = this.groundAt(p.x - dir.x * t, p.z - dir.z * t);
    return k * ((p.y - g - BUTT_CLEAR) / dir.y + geo.boundingBox.min.z);
  }

  // The height of the ground above his feet at (x, z) of his own space.
  groundAt(x, z) {
    const c = Math.cos(this.bodyYaw);
    const s = Math.sin(this.bodyYaw);
    return this.battle.terrain.heightAt(this.pos.x + x * c + z * s, this.pos.z - x * s + z * c) - this.pos.y;
  }

  // How far a weapon held point down (a pose's `floor`) is to be raised (m;
  // lowered if less than 0) for its lowest corner to be FLOOR_CLEAR to
  // FLOOR_HOVER m above the ground under it, the weapon placed by `matrix`
  // in the world: at most FLOOR_LIFT (FLOOR_DROP lower).
  floorLift(matrix) {
    const geo = this.weaponMesh.userData.prop && this.weaponMesh.userData.prop.geo;
    if (!geo) return 0;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const terrain = this.battle.terrain;
    const low = lowest((x, z) => terrain.heightAt(x, z), geo.boundingBox, matrix);
    if (low < FLOOR_CLEAR) return Math.min(FLOOR_CLEAR - low, FLOOR_LIFT);
    if (low > FLOOR_HOVER) return -Math.min(low - FLOOR_HOVER, FLOOR_DROP);
    return 0;
  }

  // How much a pole rising `up` m a metre along it stands on the ground (0..1,
  // SLIDE_UP), if its pose stands it there.
  planted(up) {
    return smoothstep(SLIDE_UP[0], SLIDE_UP[1], up);
  }

  // How high above his feet (or the ground under his horse) the point of the
  // model at `y` is on him (stature.js scaledY).
  bodyY(y) {
    return scaledY(this.stature, y, !!this.horse);
  }

  // Where missiles hit him (stature.js hitZone): on foot or on his horse.
  hitZone() {
    return this.zones[this.horse ? 1 : 0];
  }

  dispose() {
    this.disposed = true;
    const scene = this.battle.scene;
    for (const m of [...this.carried(), this.body && this.body.helmet]) if (m) this.battle.props.remove(m);
    for (const root of [this.rig.root, this.horse && this.horse.rig.root]) {
      if (!root) continue;
      scene.remove(root);
      // free the bone textures of the skinned meshes
      root.traverse((o) => {
        if (o.isSkinnedMesh) o.skeleton.dispose();
      });
    }
  }
}
