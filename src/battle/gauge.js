// Gauges of a blow (stage 4.6, its measurements: bench.js ?melee and
// ?duel, tools/measure/lowrig.mjs): where the blade of a held weapon is and
// how far it is from the body of the one it is meant for. Nothing in the
// game uses them (but BODY: strike.js keeps an overhead blow's blade past
// the head out of it).
//
// - the blade: the weapon's axis (its model runs along +z from the grip:
//   models.js weaponGeo) from BLADE[0] to BLADE[1] of its length (the
//   model's farthest point along it), in the world;
// - a man on foot: a upright capsule of radius BODY.r from BODY.from to
//   BODY.to above his feet (pos), those heights times his height (stature);
// - a rider: his trunk (an upright capsule of BODY.r from his pelvis to
//   BODY.to times his height above where his feet would be standing: the
//   pose rig's root), his thighs (hip to knee) and shins (knee to ankle) as
//   capsules of LEG_R round his bones (the realistic body's, or the
//   procedural one's legs), and his horse's barrel: a capsule along it
//   (HORSE, in the horse's frame);
// - a horse whole (horseParts): its barrel, croup, neck and head, and hind
//   thighs (HORSE_PARTS, in its frame, from horse.glb's bones);
// - a man's whole body as it is posed (limbsOf: a fall, a rider thrown):
//   capsules round his bones, the trunk, head, arms and legs;
// - the hand that holds the weapon (handOf);
// - gap: the distance from the blade to a capsule's surface (<= 0: they
//   touch); depth: how far the blade is inside it (0 if not).
import * as THREE from 'three';
import { LEG_ANKLE, LEG_KNEE } from './models.js';

export const BLADE = [0.35, 1];
export const BODY = { r: 0.2, from: 0.25, to: 1.65 };
export const LEG_R = 0.08;
// the barrel: from its back to its chest, at the height of its middle, in
// the horse's frame (horse.glb: the seat 1.56 m up, the root bone's tail
// 1.01 m back, the head's 1.05 m ahead)
export const HORSE = { a: [0, 1.2, -0.75], b: [0, 1.2, 0.7], r: 0.33 };
// The rest of the horse, in its frame as HORSE (horse.glb, the rest pose:
// the root and hind thighs' heads 1.31 m up and 1.01 m back, the hocks'
// 0.51 m up; the neck's root 1.2 m up over the forelegs, the poll 1.61 m up
// and 0.84 m ahead, the muzzle 1.14 m up and 1.05 m ahead)
export const HORSE_PARTS = [
  { name: 'barrel', ...HORSE },
  { name: 'croup', a: [0, 1.3, -0.75], b: [0, 1.3, -1.2], r: 0.28 },
  { name: 'neck', a: [0, 1.3, 0.55], b: [0, 1.6, 0.85], r: 0.17 },
  { name: 'head', a: [0, 1.6, 0.85], b: [0, 1.15, 1.05], r: 0.12 },
  { name: 'thigh', a: [0.17, 1.2, -1.0], b: [0.18, 0.6, -1.02], r: 0.14 },
  { name: 'thigh', a: [-0.19, 1.2, -1.0], b: [-0.2, 0.6, -1.02], r: 0.14 },
];
// a man's limbs (limbsOf): [from, to, radius] between the realistic body's
// bones (the head from its bone 0.12 m on along the neck: the skull)
const LIMBS = [
  ['pelvis', 'spine_03', 0.16], ['spine_03', 'neck_01', 0.15], ['neck_01', 'head', 0.07], ['head', 'head', 0.12],
  ['upperarm_l', 'lowerarm_l', 0.06], ['lowerarm_l', 'hand_l', 0.05], ['upperarm_r', 'lowerarm_r', 0.06], ['lowerarm_r', 'hand_r', 0.05],
  ['thigh_l', 'calf_l', 0.08], ['calf_l', 'foot_l', 0.06], ['foot_l', 'ball_l', 0.04], ['thigh_r', 'calf_r', 0.08], ['calf_r', 'foot_r', 0.06], ['foot_r', 'ball_r', 0.04],
];
// the procedural body's knee and ankle in its leg's frame (models.js legGeo)
const LOW_KNEE = LEG_KNEE;
const LOW_ANKLE = LEG_ANKLE;

const V = Array.from({ length: 8 }, () => new THREE.Vector3());
const M = new THREE.Matrix4();

// the closest distance between the segments p0-p1 and q0-q1, and where on
// each (s, t: 0..1)
export function segSeg(p0, p1, q0, q1, out = { d: 0, s: 0, t: 0 }) {
  const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
  const vx = q1.x - q0.x, vy = q1.y - q0.y, vz = q1.z - q0.z;
  const wx = p0.x - q0.x, wy = p0.y - q0.y, wz = p0.z - q0.z;
  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  let sN, sD = D, tN, tD = D;
  if (D < 1e-9) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }
  const s = Math.abs(sN) < 1e-9 ? 0 : sN / sD;
  const t = Math.abs(tN) < 1e-9 || tD < 1e-12 ? 0 : tN / tD;
  out.d = Math.hypot(wx + s * ux - t * vx, wy + s * uy - t * vy, wz + s * uz - t * vz);
  out.s = s;
  out.t = t;
  return out;
}

// the length of a carried item's model along its axis (+z from the grip)
export function itemLength(holder) {
  const geo = holder.userData.prop && holder.userData.prop.geo;
  if (!geo) return 0;
  if (!geo.boundingBox) geo.computeBoundingBox();
  return geo.boundingBox.max.z;
}

// A holder's world matrix (an item a realistic body holds is in the body's
// own space: props.js), its world matrices brought up to date first
function holderWorld(holder, out) {
  out.copy(holder.matrixWorld);
  const space = holder.userData.space;
  if (space) out.premultiply(space.matrixWorld);
  return out;
}

// Bring a soldier's world matrices up to date after posing him (the rig,
// the realistic body's place in the world and its bones in its own space)
export function updateWorld(a) {
  a.rig.root.updateMatrixWorld(true);
  if (a.body) a.body.space.updateMatrixWorld(true);
}

// The blade of the weapon `a` holds: { grip, tip, a, b (its ends), len }
// in the world
export function bladeOf(a, out = { grip: new THREE.Vector3(), tip: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), len: 0 }) {
  const m = holderWorld(a.weaponMesh, M);
  const len = itemLength(a.weaponMesh);
  out.len = len;
  out.grip.set(0, 0, 0).applyMatrix4(m);
  out.tip.set(0, 0, len).applyMatrix4(m);
  out.a.lerpVectors(out.grip, out.tip, BLADE[0]);
  out.b.lerpVectors(out.grip, out.tip, BLADE[1]);
  return out;
}

// a bone's (or rig object's) point `p` (its own frame) in the world
function boneWorld(a, bone, p, out) {
  out.fromArray(p);
  if (a.body && bone.isBone) {
    out.applyMatrix4(bone.matrixWorld).applyMatrix4(a.body.object.matrixWorld);
  } else out.applyMatrix4(bone.matrixWorld);
  return out;
}

const ZERO = [0, 0, 0];

// The capsules of `t`'s body: [{ name, a, b, r }] in the world. A rider's
// legs from his last pose, moved with him to where he is now (the pose rig's
// root follows his pos: Agent.animateRig).
export function bodyOf(t) {
  const k = t.stature ? t.stature.height : 1;
  const x = t.pos.x;
  const z = t.pos.z;
  if (!t.horse) return [{ name: 'body', a: new THREE.Vector3(x, t.pos.y + BODY.from * k, z), b: new THREE.Vector3(x, t.pos.y + BODY.to * k, z), r: BODY.r }];
  const root = t.rig.root;
  const rp = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  const dx = x - rp.x;
  const dz = z - rp.z;
  const pelvisY = (t.body ? t.body.t.pelvisY : 0.92) * k;
  const out = [{ name: 'trunk', a: new THREE.Vector3(x, rp.y + pelvisY, z), b: new THREE.Vector3(x, rp.y + BODY.to * k, z), r: BODY.r }];
  for (const s of ['l', 'r']) {
    let hip, knee, ankle;
    if (t.body) {
      const b = t.body.bones;
      hip = boneWorld(t, b[`thigh_${s}`], ZERO, new THREE.Vector3());
      knee = boneWorld(t, b[`calf_${s}`], ZERO, new THREE.Vector3());
      ankle = boneWorld(t, b[`foot_${s}`], ZERO, new THREE.Vector3());
    } else {
      const leg = s === 'l' ? t.rig.legL : t.rig.legR;
      hip = boneWorld(t, leg, ZERO, new THREE.Vector3());
      knee = boneWorld(t, leg, LOW_KNEE, new THREE.Vector3());
      ankle = boneWorld(t, leg, LOW_ANKLE, new THREE.Vector3());
    }
    for (const p of [hip, knee, ankle]) {
      p.x += dx;
      p.z += dz;
    }
    out.push({ name: 'thigh', a: hip, b: knee, r: LEG_R }, { name: 'shin', a: knee, b: ankle, r: LEG_R });
  }
  out.push(horseBody(t.horse));
  return out;
}

// A capsule `c` of a horse's frame in the world: a living horse's where
// it is (pos, yaw), a dead one's as its rig lies (its root's world matrix)
function horseCapsule(h, c, name) {
  const a = new THREE.Vector3().fromArray(c.a);
  const b = new THREE.Vector3().fromArray(c.b);
  if (h.alive) {
    const cos = Math.cos(h.yaw);
    const sin = Math.sin(h.yaw);
    for (const p of [a, b]) p.set(h.pos.x + p.x * cos + p.z * sin, h.pos.y + p.y, h.pos.z - p.x * sin + p.z * cos);
  } else {
    h.rig.root.updateMatrixWorld(true);
    a.applyMatrix4(h.rig.root.matrixWorld);
    b.applyMatrix4(h.rig.root.matrixWorld);
  }
  return { name, a, b, r: c.r };
}

// A horse's barrel as a capsule (horseCapsule)
export function horseBody(h) {
  return horseCapsule(h, HORSE, 'horse');
}

// The whole horse: its barrel, croup, neck, head and hind thighs
// (HORSE_PARTS, horseCapsule)
export function horseParts(h) {
  return HORSE_PARTS.map((c) => horseCapsule(h, c, c.name));
}

// The procedural horse (the lowest preset's: models.js horseBodyGeo, its
// shapes as capsules, each as wide as the shape is across): in its body's
// frame (the barrel, the chest and hindquarters, the withers, the neck in
// two, the head), and the hind and fore thighs in their legs' (`leg`:
// models.js buildHorse's legs, hind 2 and 3). (The first four are
// falls.js LOW_HORSE_BACK, kept here on their own: the instrument measures
// the pose that uses those; change them together.)
export const LOW_HORSE_PARTS = [
  { name: 'barrel', a: [0, 1.3, -0.5], b: [0, 1.3, 0.46], r: 0.29 },
  { name: 'barrel', a: [0, 1.32, 0.56], b: [0, 1.32, 0.64], r: 0.3 },
  { name: 'croup', a: [0, 1.38, -0.54], b: [0, 1.38, -0.58], r: 0.33 },
  { name: 'barrel', a: [0, 1.5, 0.44], b: [0, 1.5, 0.56], r: 0.18 },
  { name: 'neck', a: [0, 1.42, 0.68], b: [0, 1.72, 0.9], r: 0.17 },
  { name: 'neck', a: [0, 1.72, 0.9], b: [0, 2.02, 1.12], r: 0.12 },
  { name: 'head', a: [0, 2.07, 1.16], b: [0, 1.9, 1.58], r: 0.09 },
  { name: 'thigh', a: [0, 0.1, -0.02], b: [0, -0.48, -0.1], r: 0.11, leg: 2 },
  { name: 'thigh', a: [0, 0.1, -0.02], b: [0, -0.48, -0.1], r: 0.11, leg: 3 },
  { name: 'thigh', a: [0, 0.1, 0.03], b: [0, -0.5, 0], r: 0.09, leg: 0 },
  { name: 'thigh', a: [0, 0.1, 0.03], b: [0, -0.5, 0], r: 0.09, leg: 1 },
];

// The whole horse as it is posed now (a fall's measure, stage 4.6 step 4):
// the realistic horse's parts moved and turned with its back (its bob, its
// pitch and roll: SkinnedHorse.bodyPoint) on its root (where it is and its
// heading, a dead one's as it lies); the procedural one's on its body and
// legs as they are posed (LOW_HORSE_PARTS).
export function horsePartsPosed(h) {
  const rig = h.rig;
  if (!rig) return horseParts(h);
  if (!rig.skinned) {
    rig.root.updateMatrixWorld(true);
    return LOW_HORSE_PARTS.map((c) => {
      const m = c.leg === undefined ? rig.body.matrixWorld : rig.legs[c.leg].matrixWorld;
      return { name: c.name, a: new THREE.Vector3().fromArray(c.a).applyMatrix4(m), b: new THREE.Vector3().fromArray(c.b).applyMatrix4(m), r: c.r };
    });
  }
  rig.root.updateMatrixWorld(true);
  const m = rig.root.matrixWorld;
  return HORSE_PARTS.map((c) => ({
    name: c.name,
    a: rig.bodyPoint(new THREE.Vector3().fromArray(c.a), new THREE.Vector3()).applyMatrix4(m),
    b: rig.bodyPoint(new THREE.Vector3().fromArray(c.b), new THREE.Vector3()).applyMatrix4(m),
    r: c.r,
  }));
}

// The gap (m; <= 0: in each other) of every capsule of `x` against every one
// of `y`: [i][j]
export function pairGaps(x, y) {
  return x.map((c) => y.map((d) => segSeg(c.a, c.b, d.a, d.b, SS).d - c.r - d.r));
}

// How far a fallen rider's body broke the rule against the horse he fell
// from (m; > 0: broken), pair by pair (a capsule of his against a part of
// the horse) against the pairs' gaps in the saddle (`saddle`, pairGaps):
// apart then, closer than -HORSE_TOUCH; in each other then, deeper than
// then (+HORSE_DEEPER), or after HORSE_OUT s still in each other. `gapsNow`
// the pairs' gaps `t` s into the fall. Returns the worst of the three
// { into, deeper, late }, and which pair broke `into` most (intoOf: [his,
// the horse's]).
// (the plan's numbers, kept here apart from falls.js' own: the instrument
// stands on its own)
export const HORSE_TOUCH = 0.01;
export const HORSE_DEEPER = 0.005;
export const HORSE_OUT = 0.15;
export function horseRule(saddle, gapsNow, t, out = { into: -Infinity, deeper: -Infinity, late: -Infinity }) {
  for (let i = 0; i < saddle.length; i++) {
    for (let j = 0; j < saddle[i].length; j++) {
      const g0 = saddle[i][j];
      const g = gapsNow[i][j];
      if (g0 >= 0) {
        if (-HORSE_TOUCH - g > out.into) {
          out.into = -HORSE_TOUCH - g;
          out.intoOf = [i, j];
        }
      } else {
        out.deeper = Math.max(out.deeper, g0 - HORSE_DEEPER - g);
        if (t >= HORSE_OUT) out.late = Math.max(out.late, -g);
      }
    }
  }
  return out;
}

// The capsules of `a`'s whole body as he is posed now, { name, a, b, r } in
// the world: the realistic body's bones (LIMBS; its world matrices as its
// last pose left them), or the procedural one's: the trunk from the hips to
// the neck, the head, the arms from the shoulder to the hand, the legs (hip,
// knee, ankle)
export function limbsOf(a) {
  const out = [];
  if (a.body) {
    const b = a.body.bones;
    const at = (name) => boneWorld(a, b[name], ZERO, new THREE.Vector3());
    for (const [from, to, r] of LIMBS) {
      const p = at(from);
      // (the skull: from the head's bone on along the neck)
      const q = from === to ? p.clone().sub(at('neck_01')).setLength(0.12).add(p) : at(to);
      out.push({ name: from === to ? 'head' : from, a: p, b: q, r });
    }
    return out;
  }
  const r = a.rig;
  r.root.updateMatrixWorld(true);
  const w = (o, p = ZERO) => boneWorld(a, o, p, new THREE.Vector3());
  const neck = w(r.neck);
  out.push({ name: 'trunk', a: w(r.hips), b: neck, r: 0.16 }, { name: 'head', a: neck, b: neck.clone().setY(neck.y + 0.2), r: 0.12 });
  for (const [arm, hand] of [[r.armL, r.handL], [r.armR, r.handR]]) out.push({ name: 'arm', a: w(arm), b: w(hand), r: 0.06 });
  for (const leg of [r.legL, r.legR]) {
    const knee = w(leg, LOW_KNEE);
    out.push({ name: 'thigh', a: w(leg), b: knee, r: 0.08 }, { name: 'shin', a: knee, b: w(leg, LOW_ANKLE), r: 0.06 });
  }
  return out;
}

// The least gap (m; <= 0: they touch) between any of the capsules `x` and
// any of `y`, and which ones
export function closest(x, y) {
  let best = { gap: Infinity, of: null, to: null };
  for (const c of x) {
    for (const d of y) {
      const g = segSeg(c.a, c.b, d.a, d.b, SS).d - c.r - d.r;
      if (g < best.gap) best = { gap: g, of: c.name, to: d.name };
    }
  }
  return best;
}

// The wrist of the hand that holds the weapon in the world (the realistic
// body's hand_r bone, the procedural one's wristR), its world matrices as
// the last pose left them
export function handOf(a, out = new THREE.Vector3()) {
  if (a.body) return boneWorld(a, a.body.bones.hand_r, ZERO, out);
  return out.setFromMatrixPosition(a.rig.wristR.matrixWorld);
}

const SS = { d: 0, s: 0, t: 0 };

// The gap (m; <= 0: touching) from the segment p-q to each of `caps`, the
// nearest of each kind: { body | trunk, thigh, shin, horse }, and the
// depth the segment goes into it
export function gaps(p, q, caps) {
  const out = {};
  for (const c of caps) {
    const g = segSeg(p, q, c.a, c.b, SS).d - c.r;
    if (!(c.name in out) || g < out[c.name]) out[c.name] = g;
  }
  return out;
}

// What a blow at this moment comes to against `t`: the gaps of the blade
// (bladeOf `blade`) to his body (gap: on foot his body, on a horse the
// nearest of his trunk and legs; legs: his thighs and shins; horse: his
// horse), the depth in each, and the tip's height over the ground (m)
export function blowGauge(blade, t, terrain) {
  const g = gaps(blade.a, blade.b, bodyOf(t));
  const out = {};
  if (t.horse) {
    out.gap = Math.min(g.trunk, g.thigh, g.shin);
    out.legs = Math.min(g.thigh, g.shin);
    out.horse = g.horse;
    out.horseDepth = Math.max(0, -g.horse);
  } else out.gap = g.body;
  out.depth = Math.max(0, -out.gap);
  out.tipH = terrain ? blade.tip.y - terrain.heightAt(blade.tip.x, blade.tip.z) : null;
  return out;
}

// The arms in a blow (stage 4.6: the plan's second hand on the handle, and
// what the reviews of its step 2 asked to watch): { ahead, second, self,
// descent }
// - ahead: how far his weapon hand (handOf) is ahead of his right shoulder
//   (the realistic body's upperarm_r, the procedural one's armR) along his
//   torso's forward (the pose rig's torso), m: behind it below 0;
// - second: the gap from his second hand (the realistic body's left hand
//   round its grip, the procedural one's handL) to his weapon's axis (m),
//   or null where he does not hold it in both hands (one-handed, a shield
//   on his arm, a lance on a horse, or the pose rests it: `free`);
// - self: how far his weapon (from its end in his hand, slid back or not,
//   to its point) goes into his own trunk, head and upper arms (SELF_PARTS;
//   the procedural body's arms to SELF_ARM of their length), m, 0 if not;
// - descent: how far down from level the blade points (rad).
const SELF_PARTS = new Set(['pelvis', 'spine_03', 'neck_01', 'head', 'upperarm_l', 'upperarm_r', 'trunk']);
const SELF_ARM = 0.5;
export function armsGauge(a, blade = bladeOf(a)) {
  const r = a.rig;
  const hand = handOf(a, new THREE.Vector3());
  const shoulder = a.body ? boneWorld(a, a.body.bones.upperarm_r, ZERO, new THREE.Vector3()) : new THREE.Vector3().setFromMatrixPosition(r.armR.matrixWorld);
  const fwd = new THREE.Vector3().setFromMatrixColumn(r.torso.matrixWorld, 2).normalize();
  const ahead = hand.sub(shoulder).dot(fwd);
  const w = a.weapon;
  const two = (w.twoHanded || w.cls === 'spear') && !a.activeShield() && !(w.lance && a.horse) && !(a._pose && a._pose.free > 0.5);
  let second = null;
  if (two) {
    const p = a.body ? boneWorld(a, a.body.bones.hand_l, a.body.t.hands.l.grip.toArray(), new THREE.Vector3()) : new THREE.Vector3().setFromMatrixPosition(r.handL.matrixWorld);
    const axis = new THREE.Line3(blade.grip, blade.tip);
    second = axis.closestPointToPoint(p, false, new THREE.Vector3()).distanceTo(p);
  }
  let self = 0;
  for (const c of limbsOf(a)) {
    if (!SELF_PARTS.has(c.name) && c.name !== 'arm') continue;
    // (the procedural body's arms but where they hold it)
    if (c.name === 'arm') c.b.lerp(c.a, 1 - SELF_ARM);
    self = Math.max(self, c.r - segSeg(blade.grip, blade.tip, c.a, c.b, SS).d);
  }
  const d = new THREE.Vector3().subVectors(blade.tip, blade.grip).normalize();
  return { ahead, second, self, descent: -Math.asin(Math.max(-1, Math.min(1, d.y))) };
}

// ---- the body in a blow (stage 4.6, "Тіло в ударі") ------------------------------------------

// The realistic body's rest pose, from its template (the soles on the
// ground): the heights of the ankle and the ball of the foot over the
// soles, the pelvis' and the chest's (spine_03) turns in the world.
let restOfBody = null;
export function bodyRest(body) {
  if (restOfBody) return restOfBody;
  const scene = body.t.scene;
  scene.updateMatrixWorld(true);
  const y = (name) => scene.getObjectByName(name).getWorldPosition(new THREE.Vector3()).y;
  const q = (name) => scene.getObjectByName(name).getWorldQuaternion(new THREE.Quaternion());
  restOfBody = { ankle: y('foot_l'), ball: y('ball_l'), pelvisQ: q('pelvis'), chestQ: q('spine_03') };
  return restOfBody;
}
const BG = { m: new THREE.Matrix4(), s: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), f: new THREE.Vector3(), v: new THREE.Vector3() };
// a bone of the realistic body in the world (its bones are in its own space)
export function boneAt(a, name, out = new THREE.Vector3()) {
  return out.setFromMatrixPosition(BG.m.multiplyMatrices(a.body.object.matrixWorld, a.body.bones[name].matrixWorld));
}
// the way a bone of the realistic body faces in the world (its rest pose's
// forward, +z, turned as it is turned from its rest), as a heading (rad)
export function boneHeading(a, name, restQ) {
  BG.m.multiplyMatrices(a.body.object.matrixWorld, a.body.bones[name].matrixWorld).decompose(BG.s, BG.q, BG.f);
  BG.q.multiply(BG.q2.copy(restQ).invert());
  BG.v.set(0, 0, 1).applyQuaternion(BG.q);
  return Math.atan2(BG.v.x, BG.v.z);
}

// The trunk and legs of `a`'s realistic body as posed now (its world
// matrices up to date), in the world: { pelvisYaw, chestYaw (headings:
// boneHeading), pelvis, shoulderR, shoulderL (places), feet: [left, right]
// { ankle, ball (places), sole (the lower of the ankle's and the ball's
// heights over the ground less their rest heights: 0 standing on it),
// knee (rad: the knee's level way from the middle of the leg against the
// foot's level way) } }.
// (a knee this little (m) off the line from the hip to the ankle, seen from
// above: a straight leg, no way it points)
const KNEE_SEEN = 0.04;
// (the procedural body's: its hips and torso, the ball of its foot in its
// leg's frame (models.js legGeo: under the toes' end of the sole), and the
// heights of the ankle and the ball over its soles standing, the model's)
const LOW_BALL = [0, -0.9, 0.15];
const LOW_SOLE = 0.9205;
const LG = { q: new THREE.Quaternion(), v: new THREE.Vector3() };
const headingIn = (o) => {
  o.getWorldQuaternion(LG.q);
  LG.v.set(0, 0, 1).applyQuaternion(LG.q);
  return Math.atan2(LG.v.x, LG.v.z);
};
export function bodyGauge(a, terrain) {
  if (!a.body) return bodyGaugeLow(a, terrain);
  const rest = bodyRest(a.body);
  const k = a.body.k;
  const out = {
    pelvisYaw: boneHeading(a, 'pelvis', rest.pelvisQ),
    chestYaw: boneHeading(a, 'spine_03', rest.chestQ),
    pelvis: boneAt(a, 'pelvis'),
    shoulderR: boneAt(a, 'upperarm_r'),
    shoulderL: boneAt(a, 'upperarm_l'),
    feet: [],
  };
  for (const s of ['l', 'r']) {
    const ankle = boneAt(a, `foot_${s}`);
    const ball = boneAt(a, `ball_${s}`);
    const hip = boneAt(a, `thigh_${s}`);
    const knee = boneAt(a, `calf_${s}`);
    const g = (p) => (terrain ? terrain.heightAt(p.x, p.z) : 0);
    const sole = Math.min(ankle.y - g(ankle) - rest.ankle * k, ball.y - g(ball) - rest.ball * k);
    const kx = knee.x - (hip.x + ankle.x) / 2;
    const kz = knee.z - (hip.z + ankle.z) / 2;
    const fx = ball.x - ankle.x;
    const fz = ball.z - ankle.z;
    const kl = Math.hypot(kx, kz);
    const fl = Math.hypot(fx, fz);
    const kneeOff = kl > KNEE_SEEN && fl > 1e-3 ? Math.acos(Math.max(-1, Math.min(1, (kx * fx + kz * fz) / (kl * fl)))) : 0;
    out.feet.push({ ankle, ball, sole, knee: kneeOff });
  }
  return out;
}

// (bodyGauge of the procedural body: its hips for the pelvis, its torso for
// the chest; no knee)
function bodyGaugeLow(a, terrain) {
  const r = a.rig;
  const k = r.root.scale.x;
  r.root.updateMatrixWorld(true);
  const out = {
    pelvisYaw: headingIn(r.hips),
    chestYaw: headingIn(r.torso),
    pelvis: new THREE.Vector3().setFromMatrixPosition(r.hips.matrixWorld),
    shoulderR: new THREE.Vector3().setFromMatrixPosition(r.armR.matrixWorld),
    shoulderL: new THREE.Vector3().setFromMatrixPosition(r.armL.matrixWorld),
    feet: [],
  };
  const g = (p) => (terrain ? terrain.heightAt(p.x, p.z) : 0);
  for (const leg of [r.legL, r.legR]) {
    const ankle = boneWorld(a, leg, LOW_ANKLE, new THREE.Vector3());
    const ball = boneWorld(a, leg, LOW_BALL, new THREE.Vector3());
    const sole = Math.min(ankle.y - g(ankle) - (LOW_SOLE + LOW_ANKLE[1]) * k, ball.y - g(ball) - (LOW_SOLE + LOW_BALL[1]) * k);
    out.feet.push({ ankle, ball, sole, knee: 0 });
  }
  return out;
}

// A cut across the line to `t` (stage 4.6: the plan's "клинок на лінії
// цілі", redefined), the blade `blade` (bladeOf) as it lands: where along it
// it is nearest his body's axis (BODY: the hit point, `point`), the level
// line from the striking shoulder (the realistic body's upperarm_r, the
// procedural one's armR) to there, and how far off it the blade is: psi
// (rad, the blade's own way), psiH (seen from above); L the shoulder's
// distance to the hit point, R to the grip, and the most the blade can be
// off that line with the wrist bent no more than 70 degrees (cap: asin(R sin
// 110° / L)).
export function crossGauge(a, blade, t) {
  const k = t.stature ? t.stature.height : 1;
  const a0 = V[0].set(t.pos.x, t.pos.y + BODY.from * k, t.pos.z);
  const a1 = V[1].set(t.pos.x, t.pos.y + BODY.to * k, t.pos.z);
  const s = segSeg(blade.grip, blade.tip, a0, a1, SS).s;
  const point = new THREE.Vector3().lerpVectors(blade.grip, blade.tip, s);
  const S = a.body ? boneAt(a, 'upperarm_r') : new THREE.Vector3().setFromMatrixPosition(a.rig.armR.matrixWorld);
  const lx = point.x - S.x;
  const lz = point.z - S.z;
  const ll = Math.hypot(lx, lz) || 1;
  const b = V[2].subVectors(blade.tip, blade.grip).normalize();
  const bh = Math.hypot(b.x, b.z) || 1;
  const along = Math.abs(lx * b.x + lz * b.z) / ll;
  const L = point.distanceTo(S);
  const R = blade.grip.distanceTo(S);
  return {
    s,
    point,
    psi: Math.acos(Math.min(1, along)),
    psiH: Math.acos(Math.min(1, along / bh)),
    L,
    R,
    cap: Math.asin(Math.min(1, (R * Math.sin((110 * Math.PI) / 180)) / L)),
    line: [lx / ll, lz / ll],
  };
}


// ---- a rider in a blow (stage 4.6, "Тіло в ударі", верхи) -----------------------------------

// The head and helmet (the realistic body's skull: limbsOf's, its radius
// this much more for the helmet), the horse's neck: a capsule from its neck
// bone to its head bone (the realistic horse, horse.glb), or HORSE_PARTS'
// neck (the procedural one); a foot in its stirrup (the realistic body's
// ankle against where SkinnedHuman.ride puts it).
const HELMET = 0.02;
const NECK_R = 0.17;
const STIRRUP_UP = [0, 0.07, -0.06];
const RG = { q: new THREE.Quaternion(), r: new THREE.Quaternion(), u: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), m: new THREE.Matrix4() };
// `a` on a horse as posed now (world matrices up to date), `t` whom his
// blow is meant for (or null): his lean (rad: his torso's up off his
// horse's), how much of it is towards `t` (the cosine, seen from above,
// of its way against the way to him), the gap from his head and helmet to
// his horse's neck (m), his feet's distances from their stirrups (m; the
// realistic body on the realistic horse, else null).
export function riderGauge(a, t = null) {
  const r = a.rig;
  const h = a.horse;
  const hr = h.rig;
  const up = r.torso.getWorldQuaternion(RG.q);
  const tu = RG.u.set(0, 1, 0).applyQuaternion(up);
  const hu = RG.v.set(0, 1, 0).applyQuaternion(r.root.getWorldQuaternion(RG.r));
  const lean = Math.acos(Math.max(-1, Math.min(1, tu.dot(hu))));
  let toward = null;
  if (t) {
    const dx = t.pos.x - a.pos.x;
    const dz = t.pos.z - a.pos.z;
    const lx = tu.x - hu.x;
    const lz = tu.z - hu.z;
    const l = Math.hypot(lx, lz);
    toward = l > 1e-4 ? (lx * dx + lz * dz) / (l * Math.hypot(dx, dz)) : 0;
  }
  // the neck
  let n0;
  let n1;
  if (hr.skinned && hr.bones && hr.bones.neck && hr.bones.head) {
    hr.root.updateMatrixWorld(true);
    n0 = new THREE.Vector3().setFromMatrixPosition(hr.bones.neck.matrixWorld).applyMatrix4(hr.root.matrixWorld);
    n1 = new THREE.Vector3().setFromMatrixPosition(hr.bones.head.matrixWorld).applyMatrix4(hr.root.matrixWorld);
  } else {
    const c = horseCapsule(h, HORSE_PARTS[2], 'neck');
    n0 = c.a;
    n1 = c.b;
  }
  const head = limbsOf(a).find((c) => c.name === 'head');
  const neck = segSeg(head.a, head.b, n0, n1).d - head.r - HELMET - (hr.skinned ? NECK_R : HORSE_PARTS[2].r);
  let stirrups = null;
  if (a.body && hr.skinned && hr.stirrup) {
    const k = a.body.k;
    const rq = r.root.getWorldQuaternion(RG.r);
    stirrups = ['l', 'r'].map((s) => {
      const at = hr.stirrup(s, new THREE.Vector3()).add(RG.w.fromArray(STIRRUP_UP).multiplyScalar(k).applyQuaternion(rq));
      return boneAt(a, `foot_${s}`).distanceTo(at);
    });
  }
  return { lean, toward, neck, stirrups };
}
