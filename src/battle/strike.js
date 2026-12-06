// The blade on the one it is meant for (stage 4.6, docs/soldiers-plan.md
// "Клинок на цілі"): whom a blow will hit before it lands, the point on his
// body it lands on, and the hand and the blade that put the striking part
// of the weapon there. Only the pose reads any of it: the rule of the hit
// (combat.js findMeleeTarget, Battle.resolveMelee) is as it was, and nothing
// here draws a random number or makes a three.js object (that would draw one
// for its id: a seeded battle would replay differently).
//
// - who: the same rule as the hit's (pickMeleeTarget), every PICK_EVERY s in
//   the windup and the hold, every step of the simulation in the swing
//   near the camera (farther, as often as the pose looks: SWING_PICK)
//   (trackStrike); at the hit, whom the rule hit (strikeHit);
// - where (contactOf): from the last pose of his skeleton (the realistic
//   body's bones, the procedural rig's parts: anatomy), moved with him to
//   where he is now and on to where he will be when the blow lands:
//   - a cut from the side: the top of his shoulder by the neck, on the side
//     the blade comes from; overhead: the crown of his head; a thrust: his
//     chest;
//   - a man on foot at a rider: the outside of the rider's thigh by the
//     horse's shoulder (a blow there is good for the rider and his horse
//     alike, the roll between them made at the hit; an overhead blow, which
//     always hits the rider, higher up it); a polearm, which always does
//     too: his hip and side;
//   - his shield or his blade if he will be blocking when it lands
//     (combat.js blockAhead);
//   - nobody: on the line of his aim, as far as the AI keeps from a man on
//     foot (ai.js meleeFoot's want), a man's shoulder, skull or chest there;
//   a new target, or a turn of the aim with nobody, moves the point there
//   over SHIFT_TIME s (strikePoint);
// - how (solveStrike): the arm from the shoulder towards the point, the
//   blade in the plane of the blow: a cut's blade along the surface of the
//   body there (touching it, not in it), at its striking part (STRIKE: 0.65
//   of a sword's length from the grip, the head of an axe or a mace), slid
//   towards the hilt when he is close or the point when he is far; a
//   thrust's point on it; the end of the blade on a rider's thigh, on a
//   shield or a blade that blocks, and (Agent.hitPose) on the near side of
//   one too far for a cut along him.
import * as THREE from 'three';
import { T, MAN_RADIUS, HORSE_REACH, pickMeleeTarget, blockAhead } from './combat.js';
import { meleeWant } from './ai.js';
import { wrapAngle } from '../core/util.js';
import { BODY } from './gauge.js';
import { LEG_KNEE } from './models.js';
import { POSE_DIST } from './character.js';

// the target is picked anew this often in the windup and the hold (s); a
// new point is reached in this long (s: with the step it is picked in and
// the frame that shows it, within 0.08 s of a change at 60 Hz)
export const PICK_EVERY = 0.1;
// (in the swing: every step within character.js POSE_DIST[0] of the camera,
// within [1] and farther every so often (s), as Agent.swingPose looks at
// the point it goes to: poseTier)
const SWING_PICK = [0, 0.06, 0.12];
export const SHIFT_TIME = 0.06;
// a guard raised for a thrust at a rider, or lowered, at this rate (1/s)
const HIGH_RATE = 6;
// the striking part of a weapon (share of its length from the grip; the
// least and most it slides to): the blade's of a sword, a sabre, a
// two-handed sword; the head of an axe, a mace, a club
const STRIKE = { blade: [0.65, 0.38, 0.97], head: [0.88, 0.72, 0.97] };
const HEADS = new Set(['axe', 'axe_war', 'mace', 'club', 'greataxe', 'throwaxe']);
// how far a weapon may slide back in the hand to strike one too near (share
// of its length: pointStrike): a spear's shaft or a lance, an axe's or a
// mace's haft, a two-handed sword's grip and the blade above it (its blade
// half-held, the hand on it; a one-handed sword's hilt not at all)
const SLIDES = { pole: 0.45, haft: 0.35, long: 0.3 };
// the body a blow lands on (m, of a man the model's height): a cut's
// contact on a cylinder about his shoulders this wide (at the level of the
// top of his shoulders, below his collarbones), a thrust's on his chest
// this far ahead of his spine (between the top of his spine and his neck:
// CHEST of the way), an overhead blow's on a ball this big round his
// skull; a rider's thigh this thick (its outside: THIGH of the way from his
// knee to his hip), his side this wide at his hip
const SIDE_R = 0.19;
const SHOULDER_DROP = 0.03;
const CHEST_R = 0.21;
const CHEST = 0.45;
const SKULL_R = 0.16;
const SKULL = 0.1;
const THIGH_R = 0.09;
const THIGH = 0.6;
const THIGH_TOP = 0.8;
const HIP_R = 0.19;
const HIP_UP = 0.15;
// the descent of a cut's blade where it lands (rad: 0 level, down towards
// its point)
const CUT_DESCENT = 0.3;
// with nobody struck at, a man of the model's height on the line of the
// aim: his shoulder above the ground, his skull and chest above and below it
// (m)
const AIM_HEIGHT = 1.38;
const AIM_SKULL = 0.3;
const AIM_CHEST = -0.1;
// a block's contact: on the face of his shield (this far out of it), on his
// blade (this share of its length from his grip)
const SHIELD_OUT = 0.04;
const PARRY_AT = 0.55;

const UP = new THREE.Vector3(0, 1, 0);
const V = Array.from({ length: 13 }, () => new THREE.Vector3());
const M = new THREE.Matrix4();
const M2 = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);
// (the procedural body's knee in its leg's frame)
const LOW_KNEE = new THREE.Vector3().fromArray(LEG_KNEE);

// The state of a soldier's blow (Agent.strike), one for good: plain numbers
// and vectors.
export function strikeState() {
  return {
    // the attack (its action's id) followed, the time to the next pick, whom
    // the rule would hit now
    id: -1,
    next: 0,
    target: null,
    // the point the blade goes to, as shown (world), and the shift to a new
    // one: from where, since when (the battle's time), for what (the target,
    // a block, the aim: strikePoint)
    point: new THREE.Vector3(),
    from: new THREE.Vector3(),
    shiftAt: -Infinity,
    pointId: -1,
    // (the swing's first step seen: trackStrike)
    swung: false,
    key: null,
    keyYaw: 0,
    has: false,
    // the contact the pose solves for (contactOf)
    contact: { kind: 'cut', c: new THREE.Vector3(), r: 0, side: 1, descent: 0, thrust: false, dir: null, rider: false, parry: false, body: new THREE.Vector3() },
    // the outcome at the hit (strikeHit): 'hit', 'horse', 'block' or 'miss',
    // of which attack, on whom, where (and whether this frame shows it:
    // Agent.hitFrame)
    outcome: null,
    outcomeId: -1,
    dir: null,
    hitTarget: null,
    hitPoint: new THREE.Vector3(),
    // the attack whose pose at the hit is kept for the rest of its swing
    // (Agent.swingPose)
    frozenId: -1,
    // how far his guard is raised for a thrust at a rider (Agent.guard)
    high: 0,
  };
}

// How far `a` is from the camera, the level of detail of his pose: within
// character.js POSE_DIST[0] (0), within [1] (1), farther (2).
export function poseTier(battle, a) {
  const cam = battle && battle.camera;
  const d2 = cam ? cam.position.distanceToSquared(a.pos) : 0;
  return d2 < POSE_DIST[0] ** 2 ? 0 : d2 < POSE_DIST[1] ** 2 ? 1 : 2;
}

// Whom `a`'s attack will hit, by the rule of the hit (pickMeleeTarget): in
// the windup and the hold every PICK_EVERY s, in the swing from its first
// step every SWING_PICK s (near the camera every step) until it lands.
// (Battle.step, after the soldiers moved: dt its step.)
export function trackStrike(battle, a, dt) {
  const act = a.action;
  const s = a.strike;
  if (act.s !== 'windup' && act.s !== 'hold' && act.s !== 'swing') return;
  if (act.s === 'swing' && act.hitDone) return;
  if (s.id !== act.id) {
    s.id = act.id;
    s.next = 0;
    s.target = null;
    s.swung = false;
  }
  // (a thrust at a rider, on foot: his guard with its point up over the
  // horse, Agent.guard, eased to)
  const w = a.weapon;
  const high = s.target && s.target.horse && !a.horse && (act.dir === 'thrust' || w.cls === 'spear') ? 1 : 0;
  s.high += (high - s.high) * Math.min(1, dt * HIGH_RATE);
  if (act.s === 'swing' && !s.swung) {
    s.swung = true;
    s.next = 0;
  }
  s.next -= dt;
  if (s.next > 0) return;
  s.next = act.s === 'swing' ? SWING_PICK[poseTier(battle, a)] : PICK_EVERY;
  s.target = pickMeleeTarget(battle, a, a.weapon, act.dir, NEAR);
}
// (whom trackStrike asks about, kept for good)
const NEAR = [];

// The outcome of `a`'s blow as the rule found it (Battle.resolveMelee): `hit`
// findMeleeTarget's, `blocked` isBlocked's. The frame shows him with his
// blade there (Agent.hitFrame, animate); the point it lands on (for the
// blood) into s.hitPoint.
export function strikeHit(battle, a, hit, blocked) {
  const s = a.strike;
  s.outcomeId = a.action.id;
  s.dir = a.action.dir;
  s.hitTarget = hit ? hit.target : null;
  s.outcome = !hit ? 'miss' : blocked ? 'block' : hit.horse ? 'horse' : 'hit';
  a.hitFrame = !!hit;
  if (s.id !== a.action.id) {
    s.id = a.action.id;
    s.next = PICK_EVERY;
  }
  s.target = s.hitTarget;
  if (hit) {
    contactOf(battle, a, s.hitTarget, a.action.dir, 0, blocked, s.contact);
    contactPoint(a, s.contact, s.hitPoint);
  }
}

// ---- where it lands ----------------------------------------------------------------------

// The part `part` of `t`'s body a blow goes to, in the world, from his last
// pose (the realistic body's bones, the procedural rig's parts), moved with
// him to where he is now: 'skull' (the middle of his head, and his neck),
// 'chest' (and his neck), 'shoulders' (the middle between them, its height
// the top of his shoulders), 'legs' (his pelvis, and his thighs: hip and
// knee, left and right). Into AN.
const AN = { neck: V[0], skull: V[1], chest: V[2], shoulders: V[3], pelvis: V[4], hipL: V[5], kneeL: V[6], hipR: V[7], kneeR: V[8] };
const PARTS = { skull: [AN.neck, AN.skull], chest: [AN.neck, AN.chest], shoulders: [AN.shoulders], legs: [AN.pelvis, AN.hipL, AN.kneeL, AN.hipR, AN.kneeR] };
// (a bone of the realistic body in the world: its bones are in his own
// space, the root's, placed as the root is now)
const boneAt = (t, name, out) => out.setFromMatrixPosition(t.body.bones[name].matrixWorld).applyQuaternion(t.rig.root.quaternion).add(t.rig.root.position);
function anatomy(t, part) {
  const root = t.rig.root;
  // (how far he has moved since: the root stands on his feet, or on his
  // horse's saddle above them. The realistic body's bones placed as the
  // root is now; the procedural rig's parts as the last frame left their
  // world matrices.)
  const at0 = t.body ? root.position : V[11].setFromMatrixPosition(root.matrixWorld);
  const dx = t.pos.x - at0.x;
  const dz = t.pos.z - at0.z;
  const dy = t.horse ? 0 : t.pos.y - at0.y;
  if (t.body) {
    if (part === 'skull') {
      boneAt(t, 'neck_01', AN.neck);
      boneAt(t, 'head', AN.skull);
      AN.skull.sub(AN.neck).multiplyScalar(1 + SKULL / Math.max(0.05, AN.skull.length())).add(AN.neck);
    } else if (part === 'chest') boneAt(t, 'spine_03', AN.chest).lerp(boneAt(t, 'neck_01', AN.neck), CHEST);
    else if (part === 'shoulders') {
      boneAt(t, 'upperarm_l', AN.shoulders);
      boneAt(t, 'upperarm_r', V[9]);
      AN.shoulders.add(V[9]).multiplyScalar(0.5);
      boneAt(t, 'clavicle_l', V[9]);
      boneAt(t, 'clavicle_r', V[10]);
      AN.shoulders.y = (V[9].y + V[10].y) / 2 - SHOULDER_DROP * t.body.k;
    } else {
      boneAt(t, 'pelvis', AN.pelvis);
      boneAt(t, 'thigh_l', AN.hipL);
      boneAt(t, 'calf_l', AN.kneeL);
      boneAt(t, 'thigh_r', AN.hipR);
      boneAt(t, 'calf_r', AN.kneeR);
    }
  } else {
    const r = t.rig;
    const k = root.scale.x;
    if (part === 'skull' || part === 'chest') {
      AN.neck.setFromMatrixPosition(r.neck.matrixWorld);
      // (up the torso: its y axis)
      V[9].setFromMatrixColumn(r.torso.matrixWorld, 1).normalize();
      if (part === 'skull') AN.skull.copy(AN.neck).addScaledVector(V[9], 0.16 * k);
      else AN.chest.setFromMatrixPosition(r.torso.matrixWorld).addScaledVector(V[9], 0.35 * k);
    } else if (part === 'shoulders') {
      AN.shoulders.setFromMatrixPosition(r.armL.matrixWorld).add(V[10].setFromMatrixPosition(r.armR.matrixWorld)).multiplyScalar(0.5);
      AN.shoulders.y -= SHOULDER_DROP * k;
    } else {
      AN.pelvis.setFromMatrixPosition(r.hips.matrixWorld);
      AN.hipL.setFromMatrixPosition(r.legL.matrixWorld);
      AN.kneeL.copy(LOW_KNEE).applyMatrix4(r.legL.matrixWorld);
      AN.hipR.setFromMatrixPosition(r.legR.matrixWorld);
      AN.kneeR.copy(LOW_KNEE).applyMatrix4(r.legR.matrixWorld);
    }
  }
  const moved = PARTS[part];
  for (let i = 0; i < moved.length; i++) {
    const v = moved[i];
    v.x += dx;
    v.y += dy;
    v.z += dz;
  }
  return AN;
}

// The contact a blow of `a` in direction `dir` on `t` (null: nobody) makes
// `ahead` s from now, into `out` ({ kind, c, r, side, descent, thrust,
// parry }):
// - 'cut': on a vertical cylinder of radius r about c (c at the height it
//   lands at), from the side `side` (1 his right, -1 his left), the blade
//   coming down `descent` rad;
// - 'top': on a ball of radius r about c, from above, the blade past it
//   clear of his body (`body`: the top of its axis, gauge.js BODY);
// - 'point': on a vertical cylinder of radius r about c, on its side
//   towards him, with the end of the weapon (`thrust`: its point; else the
//   end of its blade: a cut at a rider's thigh, which would go on into him
//   and his horse), the hand coming from below (a thrust), or from the side
//   of the blow, or above;
// `parry`: on his shield or his blade (`blocked`: true, it is; null, not
// known yet: if he will be blocking then, blockAhead).
export function contactOf(battle, a, t, dir, ahead, blocked, out) {
  const w = a.weapon;
  out.side = dir === 'left' ? -1 : 1;
  out.parry = false;
  out.descent = CUT_DESCENT;
  out.thrust = dir === 'thrust' || w.cls === 'spear' || !!w.lance;
  out.dir = dir;
  out.rider = false;
  out.kind = out.thrust ? 'point' : dir === 'overhead' ? 'top' : 'cut';
  if (!t) {
    // on the line of his aim: a man of the model's height there, his
    // shoulder, skull or chest
    const want = meleeWant(w, MAN_RADIUS, false) + (a.horse ? HORSE_REACH : 0);
    const x = a.pos.x + Math.sin(a.aimYaw) * want;
    const z = a.pos.z + Math.cos(a.aimYaw) * want;
    const g = battle && battle.terrain ? battle.terrain.heightAt(x, z) : a.pos.y;
    out.c.set(x, g + AIM_HEIGHT + (out.kind === 'top' ? AIM_SKULL : out.thrust ? AIM_CHEST : 0), z);
    out.r = out.thrust ? CHEST_R : out.kind === 'top' ? SKULL_R : SIDE_R;
    if (out.body) out.body.set(x, g + BODY.to, z);
    return out;
  }
  // (a block raised only after the blow began: the blade to his body till
  // the block is up, then to it; his shield or blade in the middle of rising
  // moves faster than a blade could follow)
  if (blocked === true || (blocked === null && battle && raised(t) && blockAhead(a, t, dir, ahead, battle.time || 0))) {
    if (parryOf(t, out)) return out;
  }
  if (t.horse && !a.horse) {
    const an = anatomy(t, 'legs');
    // his thigh on our side, by the horse's shoulder; a polearm his hip and
    // side (whatever he aims, the end of the weapon there)
    const near = an.hipL.distanceToSquared(a.pos) < an.hipR.distanceToSquared(a.pos);
    out.kind = 'point';
    out.rider = true;
    if (w.reach >= 1.5) {
      out.c.copy(an.pelvis);
      out.c.y += HIP_UP * (t.stature ? t.stature.height : 1);
      out.r = HIP_R;
    } else {
      out.c.lerpVectors(near ? an.kneeL : an.kneeR, near ? an.hipL : an.hipR, dir === 'overhead' ? THIGH_TOP : THIGH);
      out.r = THIGH_R;
    }
  } else if (out.thrust) {
    out.c.copy(anatomy(t, 'chest').chest);
    out.r = CHEST_R;
  } else if (out.kind === 'top') {
    out.c.copy(anatomy(t, 'skull').skull);
    out.r = SKULL_R;
    if (out.body) {
      out.body.set(t.pos.x, t.pos.y + BODY.to * (t.stature ? t.stature.height : 1), t.pos.z);
      out.body.x += (t.vel.x - a.vel.x) * ahead;
      out.body.z += (t.vel.z - a.vel.z) * ahead;
    }
  } else {
    out.c.copy(anatomy(t, 'shoulders').shoulders);
    out.r = SIDE_R;
  }
  // (where he moves to meanwhile, as `a` sees it)
  out.c.x += (t.vel.x - a.vel.x) * ahead;
  out.c.z += (t.vel.z - a.vel.z) * ahead;
  return out;
}

// Whether `t` holds a block raised (combat.js T.blockRaise after he began
// it): his shield or blade where it stays as he blocks.
const raised = (t) => t.action.s === 'block' && t.action.t >= T.blockRaise;

// A block's contact (contactOf): the face of `t`'s shield towards the blow,
// or his blade. False if he holds neither.
function parryOf(t, out) {
  const sh = t.activeShield() && t.shieldMesh;
  const m = sh || t.weaponMesh;
  if (!m) return false;
  // (a shield on the rig: as the rig is set now, anatomy; a weapon in the
  // realistic body's hand: its place in his own space, the root's, placed as
  // the root is now)
  if (m.userData.space) M.copy(m.matrixWorld).premultiply(M2.compose(t.rig.root.position, t.rig.root.quaternion, ONE));
  else rigWorld(t, m, M);
  if (sh) {
    out.c.setFromMatrixPosition(M).addScaledVector(V[11].setFromMatrixColumn(M, 2).normalize(), SHIELD_OUT);
    out.r = 0.05;
  } else {
    const geo = m.userData.prop && m.userData.prop.geo;
    if (geo && !geo.boundingBox) geo.computeBoundingBox();
    const len = geo ? geo.boundingBox.max.z : 0.8;
    out.c.set(0, 0, len * PARRY_AT).applyMatrix4(M);
    out.r = 0.03;
  }
  // (the end of the blade on it, not on past it into him)
  out.parry = true;
  out.kind = 'point';
  return true;
}

// The world matrix of `o`, a part of `t`'s pose rig or a thing it holds, as
// its place and turn and its parents' up to the rig's root are set now (not
// its world matrix: anatomy).
function rigWorld(t, o, out) {
  out.compose(o.position, o.quaternion, o.scale);
  for (let p = o.parent; p; p = p.parent) {
    out.premultiply(M2.compose(p.position, p.quaternion, p.scale));
    if (p === t.rig.root) break;
  }
  return out;
}

// A point of the contact `c` towards `a` (where blood comes from): on the
// cylinder's side towards him, round to the side a cut's blade comes from;
// on top of the ball.
export function contactPoint(a, c, out) {
  if (c.kind === 'top') return out.copy(c.c).addScaledVector(UP, c.r);
  const dx = a.pos.x - c.c.x;
  const dz = a.pos.z - c.c.z;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  // (a cut: a radian round, landAt's; a point: right there)
  const cp = c.kind === 'cut' ? Math.cos(1) : 1;
  const sp = c.kind === 'cut' ? Math.sin(1) : 0;
  return out.set(c.c.x + c.r * (cp * ux + sp * uz * c.side), c.c.y, c.c.z + c.r * (cp * uz - sp * ux * c.side));
}

// The point `a`'s blow goes to now (strike state, contact): the contact
// (contactOf) for whom it will hit (`target`, null: nobody), `ahead` s from
// now; a change of whom (or whether at a block, or of his aim with nobody,
// by more than a little) moved to over SHIFT_TIME s from where it was shown.
// `exact`: the frame of the hit, where it is (and moved on from there).
// Returns the contact, its `c` moved so.
export function strikePoint(battle, a, target, ahead, blocked, exact = false) {
  const s = a.strike;
  const c = contactOf(battle, a, target, s.dir && exact ? s.dir : a.action.dir, ahead, blocked, s.contact);
  const now = battle ? battle.time || 0 : 0;
  const key = target ? (c.parry ? -target.id : target.id) : 0;
  // (a new attack starts from where it goes)
  if (!exact && s.pointId !== a.action.id) {
    s.pointId = a.action.id;
    s.has = false;
  }
  const turned = !target && Math.abs(wrapAngle(a.aimYaw - s.keyYaw)) > 0.25;
  if (s.has && !exact && (key !== s.key || turned)) {
    s.from.copy(s.point);
    s.shiftAt = now;
  }
  s.key = key;
  if (!target) s.keyYaw = a.aimYaw;
  const k = s.has && !exact ? smooth((now - s.shiftAt) / SHIFT_TIME) : 1;
  if (exact) s.shiftAt = -Infinity;
  if (k < 1) c.c.lerpVectors(s.from, c.c, k);
  s.point.copy(c.c);
  s.has = true;
  return c;
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// ---- how ---------------------------------------------------------------------------------

// The striking part of `a`'s weapon: { len (its length from the grip),
// at, from, to (the share of it a cut lands with, the least and the most
// it slides to), slide (how far it may slide back in the hand, m: SLIDES) },
// or null (nothing held that has a model).
const SPECS = new Map();
export function weaponSpec(a) {
  const w = a.weapon;
  const spec = SPECS.get(w.model);
  if (spec) return spec;
  const m = a.weaponMesh;
  const geo = m && m.userData.prop && m.userData.prop.geo;
  if (!geo) return null;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const [at, from, to] = HEADS.has(w.model) ? STRIKE.head : STRIKE.blade;
  const len = geo.boundingBox.max.z;
  const slide = len * (w.cls === 'spear' || w.lance ? SLIDES.pole : HEADS.has(w.model) ? SLIDES.haft : w.twoHanded ? SLIDES.long : 0);
  const out = { len, at, from, to, slide };
  SPECS.set(w.model, out);
  return out;
}

// The hand (its grip, `out.hand`) and the blade's way (`out.blade`, unit) of
// a blow from the shoulder S onto the contact `c` (contactOf), the weapon
// `spec` (weaponSpec), the grip `reach` m from the shoulder ({ min, max,
// want }: a bent or a straight arm; the procedural body's arm does not bend,
// all three alike, but made a little shorter with both hands on the
// weapon; fwd: his torso's forward, a thrust's hand ahead of the shoulder
// along it); `out.s`: how far along the blade from the grip it lands,
// `out.slide`: how far the weapon slid back in the hand, `out.way`: the way
// round the contact it comes (cutStrike), `out.near`: too near for its
// striking part.
// A cut's striking part on the contact, its blade along the surface there,
// the hand out of his body; a thrust's point (or the end of a blade at a
// rider's thigh) on it, the hand from below (`low`: from the hip, a
// polearm or a two-handed weapon) or the side the blow comes from.
// `two`: a weapon held in both hands (twoHands): the grip where the second
// hand reaches the handle too, if it can be (else as if in one).
export function solveStrike(S, c, spec, reach, low, out, end = false, two = null) {
  if (c.kind === 'point' || end) return pointStrike(S, c, spec, reach, low, out, two);
  if (two && cutStrike(S, c, spec, reach, out, two) && seconds(out.hand, out.blade, two)) return out;
  return cutStrike(S, c, spec, reach, out, null);
}

// A cut or an overhead blow (solveStrike); false if the striking part
// reaches the contact no way round it with both hands (`two`) on the weapon.
// (Its ways round the contact, a dozen and more for every blow worked out,
// in plain numbers: landAt.)
function cutStrike(S, c, spec, reach, out, two) {
  out.slide = 0;
  const top = c.kind === 'top';
  const ways = top ? TOP_SCAN : CUT_SCAN;
  const lo = ways.th[0];
  const pref = ways.pref;
  const s0 = spec.len * spec.at;
  const sMin = spec.len * spec.from;
  const sMax = spec.len * spec.to;
  // (how high his head is, below which the hand keeps out of his body)
  const crown = top ? c.c.y + c.r : c.c.y + 0.45;
  const P = V[0];
  const b = V[1];
  landFrom(S, c, reach, two, top);
  const L = LAND;
  const parry = c.parry;
  const body = top && !parry ? c.body : null;
  // the ways round the contact: where along the blade it lands with the
  // grip `reach.want` from S (SL[i], NaN: out of reach), how bad that is
  // (past where it may slide to, much; away from its striking part, a
  // little; the hand in his body, much)
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i <= SCAN; i++) {
    const sl = landAt(ways.co[i], ways.si[i]);
    SL[i] = sl;
    OK[i] = 0;
    if (!Number.isFinite(sl)) continue;
    // (the hand in his body, the grip `sl` back along the blade from the
    // point; an overhead blow's blade past his head in it)
    let bad = 0;
    if (!parry) {
      bad = inside(L.px + L.bx * -sl, L.py + L.by * -sl, L.pz + L.bz * -sl, crown);
      if (body) bad += Math.max(0, intoBody(spec.len - sl, body) - TOP_CLEAR);
    }
    OK[i] = bad > 0 ? 0 : 1;
    const cl = sl < sMin ? sMin : sl > sMax ? sMax : sl;
    const cost = 10 * Math.abs(sl - cl) + Math.abs(cl - s0) + 10 * bad;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  // where it lands with its striking part, the hand out of him: between two
  // ways that land nearer the grip and nearer the point, the one nearest
  // the way it comes most often (pref). An overhead blow's coming down onto
  // the head (TOP_LEAST): with its striking part, else as near the end of
  // its blade as it slides to; rising only where nothing else reaches
  let land = s0;
  let th = wayTo(ways.th, s0, top ? TOP_LEAST : lo, pref);
  if (top && !Number.isFinite(th)) {
    land = sMax - TOP_SHORT;
    th = wayTo(ways.th, land, TOP_LEAST, pref);
    if (!Number.isFinite(th)) {
      land = s0;
      th = wayTo(ways.th, s0, lo, pref);
    }
  }
  if (Number.isFinite(th)) {
    wayAt(th, P, b);
    out.blade.copy(b);
    out.hand.copy(P).addScaledVector(b, -land);
    out.s = land;
    out.way = th;
    out.near = false;
    return true;
  }
  // (too near for its striking part every way: landing nearer the grip)
  out.near = best >= 0 && SL[best] < s0;
  if (best >= 0) {
    // (close or far: the blade slid as far as it goes, the arm bent or
    // stretched as far as it goes)
    out.way = ways.th[best];
    wayAt(ways.th[best], P, b);
    const sl = Math.min(sMax, Math.max(sMin, SL[best]));
    out.blade.copy(b);
    out.hand.copy(P).addScaledVector(b, -sl);
    out.s = sl;
    clampReach(S, reach, out);
    return true;
  }
  if (two) return false;
  // out of reach every way: the way that comes nearest, the end of its
  // blade there, at the end of the arm
  let bestD = Infinity;
  let near = lo;
  for (let i = 0; i <= SCAN; i++) {
    landAt(ways.co[i], ways.si[i]);
    const wx = L.px - L.sx;
    const wy = L.py - L.sy;
    const wz = L.pz - L.sz;
    const d = wx * wx + wy * wy + wz * wz - (wx * L.bx + wy * L.by + wz * L.bz) ** 2;
    if (d < bestD) {
      bestD = d;
      near = ways.th[i];
    }
  }
  wayAt(near, P, b);
  out.blade.copy(b);
  out.hand.copy(P).addScaledVector(b, -sMax);
  out.s = sMax;
  out.way = near;
  clampReach(S, reach, out);
  return true;
}

// The way round the contact (cutStrike's scan: `th` its ways, SL and OK
// where each lands and whether the hand is out of him; landFrom the blow)
// from `least` on where the blade lands `s` along it with the grip
// `reach.want` from S (and both hands on it), the hand out of him: of those
// between two ways of the scan, the one nearest `pref`, halved down to it
// eight times; NaN if there is none.
function wayTo(th, s, least, pref) {
  let way = NaN;
  for (let i = 0; i < SCAN; i++) {
    if (th[i + 1] < least || !OK[i] || !OK[i + 1] || (SL[i] - s) * (SL[i + 1] - s) > 0) continue;
    let a0 = th[i];
    let a1 = th[i + 1];
    let s1 = SL[i];
    for (let k = 0; k < 8; k++) {
      const m = (a0 + a1) / 2;
      const sm = landAt(Math.cos(m), Math.sin(m));
      if (!Number.isFinite(sm)) break;
      if ((s1 - s) * (sm - s) <= 0) a1 = m;
      else {
        a0 = m;
        s1 = sm;
      }
    }
    const m = (a0 + a1) / 2;
    if (m >= least && (!Number.isFinite(way) || Math.abs(m - pref) < Math.abs(way - pref))) way = m;
  }
  return way;
}

// How much deeper into a man's body (an upright capsule of BODY.r below
// `top`, the top of its axis) than at the point the blade from it (landAt's,
// LAND.px.., along LAND.bx..) goes in its next `len` m (m, 0 if not): an
// overhead blow's past his head (cutStrike; his head is in the top of that
// capsule).
function intoBody(len, top) {
  const L = LAND;
  let at = 0;
  let near = Infinity;
  for (let i = 0; i <= 3; i++) {
    const t = (len * i) / 3;
    const x = L.px + L.bx * t - top.x;
    const y = L.py + L.by * t - top.y;
    const z = L.pz + L.bz * t - top.z;
    const d = y > 0 ? Math.sqrt(x * x + y * y + z * z) : Math.hypot(x, z);
    if (i === 0) at = d;
    else if (d < near) near = d;
  }
  return Math.max(0, Math.min(at, BODY.r) - near);
}

// the ways round a contact cutStrike tries (rad: from, to, the one it likes
// best): a cut's round the body from the side towards him; an overhead
// blow's blade coming down onto the head (rising, a poke over it, only where
// nothing else reaches: then the end of its blade on its near side instead,
// more and more, Agent.hitPose), its blade past the head no deeper in his
// body than TOP_CLEAR more than where it lands
const CUT_WAYS = [0.25, 2.0, 1.25];
const TOP_WAYS = [-0.25, 0.9, 0.45];
export const TOP_LEAST = 0.15;
const TOP_CLEAR = 0.03;
// (an overhead blow too far for its striking part lands this far short of
// the end of its blade, m)
const TOP_SHORT = 0.02;

// the end of a blade on a ball (pointStrike, far: solveStrike's `end`)
// this high up it towards him (sine)
const TOP_UP = 0.35;
// a weapon slid back in the hand (pointStrike) goes this much farther than
// it must (m)
const SLIDE_CLEAR = 0.03;
// a thrust's (or a blade's end's) grip at least this far ahead of the
// shoulder towards the point (m): a weapon too long for that slides back in
// the hand (weaponSpec's slide), and what is still too long is held with
// the hand no farther back than HAND_LEAST, landing nearer the grip
const HAND_AHEAD = 0.15;
const HAND_LEAST = -0.08;
// a two-handed weapon's grip tried this many ways round the line to the
// point for one the second hand reaches too (pointStrike): a little each
// way more and more, their cosines and sines (worked out once)
const TURNS = 12;
const TURN_CO = new Float64Array(TURNS + 1);
const TURN_SI = new Float64Array(TURNS + 1);
for (let i = 1; i <= TURNS; i++) {
  const phi = (Math.PI * ((i + 1) >> 1)) / (TURNS / 2 + 1) * (i & 1 ? 1 : -1);
  TURN_CO[i] = Math.cos(phi);
  TURN_SI[i] = Math.sin(phi);
}
// How far the striking part of a blow (solveStrike's `sol`) is from the
// surface of the contact `c` (m; 0 if on it or in).
export function shortOf(c, sol) {
  const P = V[6].copy(sol.blade).multiplyScalar(sol.s).add(sol.hand);
  if (c.kind === 'cut') return Math.max(0, Math.hypot(P.x - c.c.x, P.z - c.c.z) - c.r);
  return Math.max(0, P.distanceTo(c.c) - c.r);
}

// the ways round a contact solveStrike tries (the scan's: their angles, as
// they are tried, and cosines and sines, a cut's and an overhead blow's,
// worked out once); theirs: where each lands, whether the hand is out of him
const SCAN = 12;
function scanOf([lo, hi, pref]) {
  const th = new Float64Array(SCAN + 1);
  const co = new Float64Array(SCAN + 1);
  const si = new Float64Array(SCAN + 1);
  for (let i = 0; i <= SCAN; i++) {
    th[i] = lo + ((hi - lo) * i) / SCAN;
    co[i] = Math.cos(th[i]);
    si[i] = Math.sin(th[i]);
  }
  return { th, co, si, pref };
}
const CUT_SCAN = scanOf(CUT_WAYS);
const TOP_SCAN = scanOf(TOP_WAYS);
const SL = new Float64Array(SCAN + 1);
const OK = new Uint8Array(SCAN + 1);
// a hand this far from the middle of the body struck at (m: his body 0.2,
// the wrist behind the grip, 3 cm clear) below the top of his head (its
// square, and a hair more: beyond that the hand is surely clear of him, no
// Math.hypot worked out)
const HAND_CLEAR = 0.28;
const HAND_CLEAR2 = (HAND_CLEAR * (1 + 1e-9)) ** 2;

// How far the hand at (hx, hy, hz) is inside the body about the contact
// (landFrom's: m, 0 if not): within HAND_CLEAR of the upright line through
// it, below `crown`.
function inside(hx, hy, hz, crown) {
  if (hy > crown) return 0;
  const dx = hx - LAND.cx;
  const dz = hz - LAND.cz;
  if (dx * dx + dz * dz > HAND_CLEAR2) return 0;
  return Math.max(0, HAND_CLEAR - Math.hypot(dx, dz));
}

// The blow cutStrike works out, for landAt (landFrom): the shoulder S, the
// contact's middle and radius, the frame of the ways round it (the level way
// from its middle towards S, u, and a cut's, his right seen from him on the
// side the blade comes from, r; the descent's cosine and sine), how far the
// grip reaches (reach.want, reach.min, squared); with both hands on the
// weapon (`two`), the second hand's shoulder, how far it reaches (squared)
// and where it takes the handle. And landAt's way round the contact: its
// point and the blade's way there. (Fields of one object, not variables of
// the module: those are kept in the bundle's closure, where a number with a
// fraction written to one is a new number made, every evaluation of the
// scan; a field's is written in place.)
const LAND = {
  sx: 0.5, sy: 0.5, sz: 0.5,
  cx: 0.5, cy: 0.5, cz: 0.5, cr: 0.5,
  ux: 0.5, uz: 0.5, rx: 0.5, rz: 0.5, cd: 0.5, sd: 0.5,
  want2: 0.5, min2: 0.5,
  top: false, both: false,
  tx: 0.5, ty: 0.5, tz: 0.5, tMax2: 0.5, tFrom: 0.5, tTo: 0.5,
  px: 0.5, py: 0.5, pz: 0.5, bx: 0.5, by: 0.5, bz: 0.5,
};
function landFrom(S, c, reach, two, top) {
  const L = LAND;
  L.sx = S.x;
  L.sy = S.y;
  L.sz = S.z;
  L.cx = c.c.x;
  L.cy = c.c.y;
  L.cz = c.c.z;
  L.cr = c.r;
  let ux = S.x - c.c.x;
  let uz = S.z - c.c.z;
  const d = Math.hypot(ux, uz) || 1;
  ux /= d;
  uz /= d;
  L.ux = ux;
  L.uz = uz;
  L.rx = uz * c.side;
  L.rz = -ux * c.side;
  L.cd = Math.cos(c.descent);
  L.sd = Math.sin(c.descent);
  L.want2 = reach.want * reach.want;
  L.min2 = reach.min * reach.min;
  L.top = top;
  L.both = !!two;
  if (!two) return;
  L.tx = two.s.x;
  L.ty = two.s.y;
  L.tz = two.s.z;
  L.tMax2 = two.max * two.max;
  L.tFrom = two.from;
  L.tTo = two.to;
}

// The way round the contact whose cosine and sine are `co`, `si` (landFrom):
// its point and the blade's way there (into LAND's px.., bx..): a cut's onto
// the cylinder landing that far round it from the side towards S (u),
// on the side c.side, the blade along the surface (square to its normal),
// away from him, coming down c.descent; an overhead blow's blade coming down
// that far in the upright plane through S and the ball's middle (from S to
// it, -u), the point on the ball where the blade's line touches it. And how
// far from the grip along the blade the point is when the grip is reach.want
// from S (the nearer of the two; NaN if the line is farther than that).
// With both hands on the weapon, the nearest where the second hand's grip is
// within two.max of its shoulder too: the grip drawn back along the blade,
// the arm bent (but no nearer S than reach.min: the procedural body's
// straight arm not at all); NaN if it cannot be.
function landAt(co, si) {
  const L = LAND;
  let px, py, pz, bx, by, bz;
  if (L.top) {
    const fx = -L.ux;
    const fz = -L.uz;
    bx = co * fx;
    by = -si;
    bz = co * fz;
    px = L.cx + L.cr * si * fx;
    py = L.cy + L.cr * co;
    pz = L.cz + L.cr * si * fz;
  } else {
    const ux = L.ux;
    const uz = L.uz;
    const rx = L.rx;
    const rz = L.rz;
    px = L.cx + L.cr * (co * ux + si * rx);
    py = L.cy;
    pz = L.cz + L.cr * (co * uz + si * rz);
    bx = L.cd * (-si * ux + co * rx);
    by = -L.sd;
    bz = L.cd * (-si * uz + co * rz);
  }
  L.px = px;
  L.py = py;
  L.pz = pz;
  L.bx = bx;
  L.by = by;
  L.bz = bz;
  const wx = px - L.sx;
  const wy = py - L.sy;
  const wz = pz - L.sz;
  const wb = wx * bx + wy * by + wz * bz;
  const w2 = wx * wx + wy * wy + wz * wz;
  const disc = wb * wb - w2 + L.want2;
  if (disc < 0) return NaN;
  const s = wb - Math.sqrt(disc);
  if (!L.both) return s;
  // (the second grip q along the blade from the first, two.from to two.to:
  // P - (s - q) b within two.max of its shoulder)
  const lx = px - L.tx;
  const ly = py - L.ty;
  const lz = pz - L.tz;
  const lb = lx * bx + ly * by + lz * bz;
  const dl = lb * lb - (lx * lx + ly * ly + lz * lz) + L.tMax2;
  if (dl < 0) return NaN;
  const inner = wb * wb - w2 + L.min2;
  const most = Math.min(inner > 0 ? wb - Math.sqrt(inner) : wb + Math.sqrt(disc), L.tTo + lb + Math.sqrt(dl));
  const least = Math.max(s, L.tFrom + lb - Math.sqrt(dl));
  return least <= most + 1e-9 ? least : NaN;
}

// Whether the second hand (`two`) reaches the handle of a weapon held at H
// along `b`: a place of it (two.from to two.to along it from H) two.min to
// two.max from its shoulder.
// (A place q along it is l2 + 2 q lb + q^2 squared from the shoulder.)
function seconds(H, b, two) {
  const l = V[7].subVectors(H, two.s);
  const lb = l.dot(b);
  const l2 = l.lengthSq();
  const from = two.from;
  const to = two.to;
  const q = Math.min(to, Math.max(from, -lb));
  if (!(l2 + 2 * q * lb + q * q <= two.max * two.max)) return false;
  return Math.max(l2 + 2 * from * lb + from * from, l2 + 2 * to * lb + to * to) >= two.min * two.min;
}

// The grip moved to within `reach` of S (along the line from S: no farther
// than reach.want, which Agent.fitStrike draws in for the realistic body's
// wrist), the blade as it was.
function clampReach(S, reach, out) {
  const d = V[4].subVectors(out.hand, S);
  const l = d.length();
  const to = Math.min(reach.want, Math.max(reach.min, l));
  if (Math.abs(to - l) > 1e-6) out.hand.copy(S).addScaledVector(d, to / (l || 1));
  return out;
}

// The way `th` round the contact (cutStrike's, after landFrom): its point
// into P, the blade's way there into b (landAt).
function wayAt(th, P, b) {
  const L = LAND;
  landAt(Math.cos(th), Math.sin(th));
  P.set(L.px, L.py, L.pz);
  b.set(L.bx, L.by, L.bz);
}

// The end of the weapon on a point (contactOf 'point': on the side of the
// cylinder towards S; a thrust's point, a cut's end of its blade), the grip
// on the circle `reach.want` from S and that far from the point, on the side
// the hand comes from: a thrust's below and out to his right (`low`: lower,
// from the hip), a cut's from the side of the blow and above, an overhead
// blow's above. Too far: the arm straight at it, the point short. Nearer,
// the hand ahead of the shoulder (HAND_AHEAD): a weapon too long for that
// slid back in the hand, as far as it may; still too long, the hand no
// farther back than HAND_LEAST and the weapon landing nearer its grip.
// Too near for a short one: the arm bent. Both hands on it (`two`): the
// grip turned round the line to the point as little as lets the second
// hand reach the handle too (if it can).
function pointStrike(S, c, spec, reach, low, out, two) {
  out.near = false;
  out.way = 0;
  let ux = S.x - c.c.x;
  let uz = S.z - c.c.z;
  const dd = Math.hypot(ux, uz) || 1;
  ux /= dd;
  uz /= dd;
  // (a ball's: on its top towards him)
  const up = c.kind === 'top' ? TOP_UP : 0;
  const out_ = Math.sqrt(1 - up * up);
  const P = V[0].set(c.c.x + c.r * out_ * ux, c.c.y + c.r * up, c.c.z + c.r * out_ * uz);
  // (a thrust's point, an overhead blow's very end: none of it on past
  // into him)
  let s = c.thrust || c.kind === 'top' ? spec.len : spec.len * spec.to;
  const u = V[1].subVectors(P, S);
  const D = u.length() || 1;
  u.divideScalar(D);
  out.slide = 0;
  let rho = reach.want;
  // (where along the weapon it lands, the hand placed so)
  let land = s;
  const far = D >= rho + s;
  if (far) {
    out.hand.copy(S).addScaledVector(u, rho);
    out.blade.copy(u);
    out.s = s;
    if (!two || seconds(out.hand, out.blade, two)) return out;
    // (both hands on it: the arm a little off the line, the point as short,
    // as below; if that does not let the second hand reach either, straight
    // at it with one)
    land = D - rho * Math.cos(FAR_OFF);
  } else if (D < rho - s) rho = Math.max(reach.min, D + s - 0.02);
  // (his right, seen along the line, is -u.z, u.x)
  const e = V[2].set(-u.z, 0, u.x);
  if (c.thrust && (c.dir !== 'overhead' || c.rider)) e.multiplyScalar(low ? 0.45 : 0.6).addScaledVector(UP, low ? -0.9 : -0.8);
  else if (c.dir === 'overhead') e.multiplyScalar(0.2).add(UP);
  else e.multiplyScalar(c.side).addScaledVector(UP, 0.5);
  e.addScaledVector(u, -e.dot(u)).normalize();
  if (!far && D >= rho - s) {
    // (the hand ahead of the shoulder along his torso's forward, reach.fwd:
    // the weapon slid back in the hand for that, as far as it may; what is
    // still too long, the hand less far ahead, and landing nearer the grip)
    let fit = fitAhead(D, rho, u, e, reach.fwd, HAND_AHEAD);
    if (s > fit) {
      out.slide = Math.min(s - fit + SLIDE_CLEAR, spec.slide);
      s -= out.slide;
      fit = fitAhead(D, rho, u, e, reach.fwd, HAND_LEAST);
      if (s > fit) s = fit;
    }
    land = s;
  }
  out.s = Math.min(s, land);
  const a = (rho * rho - land * land + D * D) / (2 * D);
  const r = Math.sqrt(Math.max(0, rho * rho - a * a));
  out.hand.copy(S).addScaledVector(u, a).addScaledVector(e, r);
  out.blade.subVectors(P, out.hand).normalize();
  if (!two || r < 1e-4 || seconds(out.hand, out.blade, two)) {
    if (far) out.s = s;
    return out;
  }
  // both hands on it: round the line to the point, a little each way more
  // and more, to where the second hand reaches the handle (else as it was)
  const f = V[8].crossVectors(u, e);
  const H = V[9];
  const bl = V[10];
  for (let i = 1; i <= TURNS; i++) {
    H.copy(S).addScaledVector(u, a).addScaledVector(e, r * TURN_CO[i]).addScaledVector(f, r * TURN_SI[i]);
    bl.subVectors(P, H).normalize();
    if (seconds(H, bl, two)) {
      out.hand.copy(H);
      out.blade.copy(bl);
      if (far) out.s = s;
      return out;
    }
  }
  if (far) {
    out.hand.copy(S).addScaledVector(u, rho);
    out.blade.copy(u);
    out.s = s;
  }
  return out;
}

// (too far for both hands on the weapon with the arm straight at the point:
// this far off the line, rad)
const FAR_OFF = 0.5;

// The longest a weapon may be from the grip to the point P (D from the
// shoulder, along `u`) with the grip `rho` from the shoulder (on the circle
// round the line, the way `e`: pointStrike) at least `ahead` ahead of it
// along `fwd` (his torso's forward; none: along u). The grip's place on the
// circle: a along u, sqrt(rho^2 - a^2) along e; how far ahead of the
// shoulder that is: rho K cos(th - th0), a = rho cos th.
function fitAhead(D, rho, u, e, fwd, ahead) {
  const k1 = fwd ? u.dot(fwd) : 1;
  const k2 = fwd ? e.dot(fwd) : 0;
  const K = Math.hypot(k1, k2);
  // (the hand at its farthest back along u that is still so far ahead; if
  // none is, the one farthest ahead)
  const th0 = Math.atan2(k2, k1);
  const c = ahead / (rho * K || 1);
  const th = c >= 1 ? th0 : Math.min(Math.PI, th0 + Math.acos(Math.max(-1, c)));
  const a = rho * Math.cos(th);
  return Math.sqrt(Math.max(0, rho * rho + D * D - 2 * D * a));
}
