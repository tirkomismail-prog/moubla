// Realistic soldiers: a skinned MakeHuman body with motion-captured walking
// and running (CMU mocap) and standing (the Open Motion Project by ACCAD,
// CC BY 3.0; see assets/characters/CREDITS.md), whose arms, torso and head
// follow the procedural pose rig of an Agent (weapons, blocks, aiming).
// Built by tools/characters/build_soldier.py and packed into dist/characters.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { helmetGeo, setTileIndex, ARROW_REST, BOW_CANT, BOW_LOWER, STRING_NOCK } from './models.js';
import { handOnAxis, secondFor, secondGrip, secondRanges } from './grips.js';
import { bytesOf, decodeLayers, decodeTiles, deco, DULL_METAL, lodMesh, ownSpaceSkeleton, partLook, poolBones, posed, shadowStandIn, simplified, simplifierReady, surface, tiled, TILE_FRAGMENT } from './partmat.js';
import { JERKIN, SABLE, TINCTURES, UNDYED, lightness } from '../data/dyes.js';
import { horseTextures, loadHorse } from './horse.js';
import { loadTrees } from './trees.js';
import { loadGround } from './ground.js';
import { clamp, wrapAngle, smoothstep } from '../core/util.js';
import { NEUTRAL, handsOut } from './stature.js';
import { horseFrame, legOutOfHorse, legNearHorse, legReach, throwAt, throwY, ITEM_HORSE, THROW, FALL, LEG_PAST, KEEP_OUT } from './falls.js';
import { T } from './combat.js';
import { stanceState, stanceUpdate, stanceKind, groundOf, footShare, footLift, STANCE, IK_DIST, SPINE_MOST } from './stance.js';

const state = { status: 'idle', promise: null, t: null };

export function loadCharacters() {
  if (state.promise) return state.promise;
  const assets = typeof window !== 'undefined' && window.__CHARACTER_ASSETS;
  if (!assets || !assets.soldier) {
    state.status = 'missing';
    state.promise = Promise.resolve(false);
    return state.promise;
  }
  state.status = 'loading';
  state.promise = (async () => {
    try {
      const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(bytesOf(assets.soldier).buffer, '', resolve, reject));
      const t = prepare(gltf);
      // (for the farthest level of detail, made here)
      await simplifierReady();
      const tex = assets.textures;
      // (the soldiers' layers, the tiles and the horse's layers together:
      // the workers compressing them stay busy)
      const horseTex = assets.horse ? horseTextures(assets) : null;
      // (and the trees and the ground meanwhile: the main thread is free)
      const trees = assets.trees ? loadTrees(assets) : null;
      const ground = assets.ground ? loadGround(assets) : null;
      for (const job of [horseTex, trees, ground]) if (job) job.catch(() => {});
      [t.layers, t.tiles, t.heraldry] = await Promise.all([
        tex ? decodeLayers(tex.size, tex.layers, THREE.SRGBColorSpace) : null,
        tex && tex.tiles ? decodeTiles(tex.tiles) : null,
        // the knights' coats of arms (tools/heraldry): not repeated (each
        // ends at its edges, carried on to the seams)
        assets.heraldry ? decodeLayers(assets.heraldry.size, assets.heraldry.layers, THREE.SRGBColorSpace) : null,
      ]);
      if (t.heraldry) {
        t.heraldry.texture.wrapS = t.heraldry.texture.wrapT = THREE.ClampToEdgeWrapping;
        t.heraldry.texture.needsUpdate = true;
        t.heraldry.meta = assets.heraldry.meta || [];
      }
      // weapons and shields name their materials by these layers
      if (t.tiles) setTileIndex(t.tiles.index);
      if (t.tiles) ironHelmets(t.helmets, t.tiles.index);
      // the horse (tools/characters/build_horse.py); the soldiers work without it
      if (assets.horse) {
        try {
          await loadHorse(assets, t.tiles, horseTex);
        } catch (e) {
          console.warn('Horse model unusable:', e);
        }
      }
      // the trees (tools/trees/build_trees.py); the procedural ones without them
      if (assets.trees) {
        try {
          await trees;
        } catch (e) {
          console.warn('Tree models unusable:', e);
        }
      }
      // the photographed ground (tools/ground/build_ground.py)
      if (assets.ground) {
        try {
          await ground;
        } catch (e) {
          console.warn('Ground textures unusable:', e);
        }
      }
      state.t = t;
      state.status = 'ready';
      return true;
    } catch (e) {
      console.warn('Character model unusable:', e);
      state.status = 'failed';
      return false;
    }
  })();
  return state.promise;
}

export function charactersReady() {
  return state.status === 'ready';
}

// The coat of arms of a knight (troops.js `arms`) among the coats of
// tools/heraldry: the first LORD_ARMS are the king's and the lords' of
// Velmar, the knights' are the rest, one for each `n` (an agent's id); -1
// without the coats.
const LORD_ARMS = 6;
export function knightArms(n) {
  const h = state.t && state.t.heraldry;
  const count = h ? Object.keys(h.index).length - LORD_ARMS : 0;
  return count > 0 ? LORD_ARMS + ((Math.imul(n, 2654435761) >>> 0) % count) : -1;
}

// ---------------------------------------------------------------------------
// Template: things measured once on the loaded model in its rest pose
// ---------------------------------------------------------------------------


const FINGER = /^(thumb|index|middle|ring|pinky)_0\d_[lr]$/;

function prepare(gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const rest = [];
  scene.traverse((o) => {
    if (o.isBone) rest.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
  });
  const bones = {};
  let armature = null;
  scene.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.userData && o.userData.hair_center) armature = o;
  });
  const fit = armature ? armature.userData : {};
  const clips = {};
  for (const clip of gltf.animations) {
    const [name, speed] = clip.name.split('|');
    // only what moves: the bones' rotations and the pelvis' position (the
    // export keeps every bone's rest position, rotation and scale too; the
    // fingers are posed by fingers()), a third of the work of the mixer
    clip.tracks = clip.tracks.filter((track) => {
      const [bone, prop] = track.name.split('.');
      if (bone === 'Root' || FINGER.test(bone)) return false;
      return prop === 'quaternion' || (prop === 'position' && bone === 'pelvis');
    });
    clips[name] = { clip, speed: Number(speed) || 0, dur: clip.duration, offset: 0 };
  }
  // standing: idle, idle2, ... (the same, done differently: one each soldier)
  const idles = Object.keys(clips).filter((k) => /^idle\d*$/.test(k)).sort();
  const t = { scene, clips, idles, fit, hands: {}, limbs: {} };
  // the parts in the order of their numbers (_part) and their texture layers
  t.parts = fit.parts || ['Body', 'Shirt', 'Skirt', 'Hose', 'Boots', 'Belt', 'Hair', 'Beard', 'Eyes'];
  t.partLayers = fit.part_layers || {};
  const wpos = (b) => b.getWorldPosition(new THREE.Vector3());
  for (const s of ['l', 'r']) {
    const hand = bones[`hand_${s}`];
    // hand frame in the hand bone's local space: length (wrist -> knuckles),
    // knuckle line (little finger -> index finger), palm normal
    const len = bones[`middle_01_${s}`].position.clone().normalize();
    const knuck = bones[`index_01_${s}`].position.clone().sub(bones[`pinky_01_${s}`].position);
    knuck.addScaledVector(len, -knuck.dot(len)).normalize();
    const palm = s === 'r' ? new THREE.Vector3().crossVectors(knuck, len) : new THREE.Vector3().crossVectors(len, knuck);
    const basis = handBasis(len, knuck, new THREE.Matrix4());
    const knuckDist = bones[`middle_01_${s}`].position.length();
    const grip = len.clone().multiplyScalar(knuckDist * 0.9).addScaledVector(palm, 0.028);
    // weapon frame in hand space: +Z along the knuckle line, +Y back to the wrist
    const wy = len.clone().negate();
    const wx = new THREE.Vector3().crossVectors(wy, knuck);
    const gripQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(wx, wy, knuck));
    // (the grip point `back` along the hand's length from the wrist and
    // `side` towards its palm: grips.js handOnAxis)
    t.hands[s] = { len, knuck, palm, basisQ: new THREE.Quaternion().setFromRotationMatrix(basis), grip, gripQ, back: grip.dot(len), side: grip.dot(palm) };
    t.limbs[`arm_${s}`] = limbInfo(bones[`upperarm_${s}`], bones[`lowerarm_${s}`], hand, new THREE.Vector3(1, 0, 0));
    t.limbs[`leg_${s}`] = limbInfo(bones[`thigh_${s}`], bones[`calf_${s}`], bones[`foot_${s}`], new THREE.Vector3(1, 0, 0));
    t.hands[s].fist = fingerPose(bones, s, t.hands[s], 1);
    // a hand at rest: the little finger more curled than the index
    t.hands[s].relaxed = fingerPose(bones, s, t.hands[s], RELAXED);
    // round a handle: thin (swords, shield grips) and thicker (axes,
    // spears, maces, bows; the thickest are held as these)
    for (const [name, r] of Object.entries(HANDLES)) t.hands[s][name] = wrapPose(bones, s, t.hands[s], r);
  }
  t.shoulder = { l: wpos(bones.upperarm_l), r: wpos(bones.upperarm_r) };
  t.reach = t.limbs.arm_r.a + t.limbs.arm_r.b + bones.middle_01_r.position.length() * 0.9;
  t.pelvisY = wpos(bones.pelvis).y;
  // (the ankle's height over the soles, standing, and the feet's turns
  // flat on the ground: stance.js)
  t.ankleY = wpos(bones.foot_l).y;
  t.footRest = [bones.foot_l.getWorldQuaternion(new THREE.Quaternion()), bones.foot_r.getWorldQuaternion(new THREE.Quaternion())];
  // the rest pose of the bones a fall moves: a lying pose is built from it
  t.fallRest = FALL_BONES.map((n) => bones[n].quaternion.clone());
  t.pelvisRest = bones.pelvis.position.clone();
  t.headRestQ = bones.head.getWorldQuaternion(new THREE.Quaternion());
  t.headRestInv = new THREE.Matrix4().copy(bones.head.matrixWorld).invert();
  // the trunk's bones' sideways and forward in their own space as bound (a
  // man's build widens them: SkinnedHuman.shape)
  const bound = scene.getObjectByName('Soldier_LOD0');
  t.girth = bound ? Object.entries(GIRTH).map(([bone, part]) => {
    const i = bound.skeleton.bones.findIndex((o) => o.name === bone);
    const m = new THREE.Matrix3().setFromMatrix4(bound.skeleton.boneInverses[i]);
    return { bone, part, axes: [new THREE.Vector3(1, 0, 0).applyMatrix3(m).normalize(), new THREE.Vector3(0, 0, 1).applyMatrix3(m).normalize()] };
  }) : [];
  // garments (Piece_<name>_LOD<n>): joined with the head and hands of each
  // level of detail (Soldier_LOD<n>) into one mesh per outfit, see outfitGeometry
  t.common = [];
  t.pieces = {};
  // the vertex colours are masks (partmat.js), and the shades of the
  // outfits (tools/characters/masks.py) are taken out of the geometries
  // (the pieces of an outfit must have the same attributes to be joined):
  // outfitGeometry puts the outfit's into R
  t.masks = !!fit.masks;
  t.ao = new Map();
  const pieces = [];
  scene.traverse((o) => {
    const m = o.isSkinnedMesh && /^(Soldier|Piece_(.+))_LOD(\d)$/.exec(o.name);
    if (!m) return;
    if (m[2]) {
      (t.pieces[m[2]] ||= [])[+m[3]] = o.geometry;
      pieces.push(o);
    } else t.common[+m[3]] = o.geometry;
    const packed = [];
    for (let i = 0; o.geometry.getAttribute(`_ao${i}`); i++) {
      packed.push(o.geometry.getAttribute(`_ao${i}`));
      o.geometry.deleteAttribute(`_ao${i}`);
    }
    const table = fit.ao && fit.ao[m[2] ? `Piece_${m[2]}` : 'Soldier'];
    if (table && packed.length) t.ao.set(o.geometry, { kept: table.kept, use: table.use, packed });
  });
  for (const o of pieces) o.removeFromParent();
  // helmets (tools/characters/helmets.py), moved into the head bone's space;
  // they are drawn as carried items (props.js), not as part of the body
  t.helmets = {};
  const loose = [];
  scene.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh && o.name.startsWith('Helmet_')) loose.push(o);
  });
  for (const o of loose) {
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(t.headRestInv);
    // the attributes of itemMaterial: tint (the colour) and metal
    g.setAttribute('tint', g.getAttribute('color'));
    g.setAttribute('metal', g.getAttribute('_metal'));
    g.deleteAttribute('_metal');
    t.helmets[o.name.slice('Helmet_'.length)] = g;
    o.removeFromParent();
  }
  // phase of each walking clip at which the left foot is furthest forward,
  // so that walk and run can be blended in step
  const mixer = new THREE.AnimationMixer(scene);
  for (const k of ['walk', 'run', 'walk_back']) {
    const c = clips[k];
    if (!c) continue;
    const act = mixer.clipAction(c.clip);
    act.play();
    let best = -Infinity;
    let bestR = -Infinity;
    for (let i = 0; i < 32; i++) {
      act.time = (i / 32) * c.dur;
      mixer.update(0);
      scene.updateMatrixWorld(true);
      const z = wpos(bones.foot_l).z - wpos(bones.pelvis).z;
      const score = k === 'walk_back' ? -z : z;
      if (score > best) {
        best = score;
        c.offset = i / 32;
      }
      // (and the right foot's: setting off from a blow with it ahead,
      // SkinnedHuman.legsAndHips)
      const zr = wpos(bones.foot_r).z - wpos(bones.pelvis).z;
      if ((k === 'walk_back' ? -zr : zr) > bestR) {
        bestR = k === 'walk_back' ? -zr : zr;
        c.offsetR = i / 32;
      }
    }
    act.stop();
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  for (const [o, p, q, sc] of rest) {
    o.position.copy(p);
    o.quaternion.copy(q);
    o.scale.copy(sc);
  }
  scene.updateMatrixWorld(true);
  return t;
}

// lengths and the rest-pose hinge axis (in the upper bone's local space) of a
// two-bone limb
function limbInfo(upper, lower, end, fallback) {
  const a = lower.position.length();
  const b = end.position.length();
  const u = lower.position.clone().normalize();
  const l = end.position.clone().applyQuaternion(lower.quaternion).normalize();
  const hinge = new THREE.Vector3().crossVectors(u, l);
  if (hinge.length() < 0.05) {
    // straight in the rest pose: use the given axis (upper bone world frame)
    const inv = upper.getWorldQuaternion(new THREE.Quaternion()).invert();
    hinge.copy(fallback).applyQuaternion(inv);
  }
  hinge.normalize();
  return { a, b, hinge, lowerDir: u, endDir: end.position.clone().normalize() };
}

// the bend of each finger's joints in a fist (radians)
const FIST = { index: [1.1, 1.3, 0.9], middle: [1.2, 1.35, 0.9], ring: [1.25, 1.35, 0.9], pinky: [1.3, 1.3, 0.9] };
const THUMB = [0.5, 0.6, 0.5];
// weapons held by a sword's hilt (the rest by a haft or a bow's grip)
const HILTS = new Set(['sword', 'sword_long', 'sabre', 'cleaver', 'greatsword']);
// how much of a fist each finger of a hand at rest is
const RELAXED = { index: 0.25, middle: 0.35, ring: 0.45, pinky: 0.55, thumb: 0.3 };
// The archer's anchor: where his drawing hand holds the string at full
// draw, in the head bone's space: a finger's breadth (2.5 cm) out from the
// right side of his jaw (the skin there: JAW_SKIN), halfway from its angle
// to the corner of his mouth. How far from it he draws the string at most
// (to the arrow's rest: the arrow's head just past the bow), and holds the
// bow as he nocks the arrow (his drawing hand reaches the string there; he
// pushes the bow out as he draws); his drawing elbow bends towards a point
// this far behind his shoulder along the arrow and up (m).
export const JAW_SKIN = new THREE.Vector3(-0.06, -0.085, 0.003);
const JAW = JAW_SKIN.clone().add(new THREE.Vector3(-0.025, 0, 0));
const DRAW = 0.74;
const NOCK_REST = 0.4;
const DRAW_POLE = [0.6, 0.3];
// a bow is held turned about its length (its string towards the archer)
const FLIP = new THREE.Quaternion(0, 0, 1, 0);
// an arm reaches this share of its length (the IK straightens it at 0.999)
const REACH = 0.99;
// how fast the second hand takes a two-handed weapon and lets go of it (1/s)
const SECOND_EASE = 12;
// the arms' bones turned no faster than this out of a swing (rad/s, each
// in his own space: steadyArm)
const ARM_TURN = 14.5;
const ARM_CATCH = 1.6;
// (the first this long of an action: steadyArm, and on the second hand
// too, s; and all through these)
const TRANSITION = 0.25;
const STEADY = new Set(['windup', 'hold', 'recover', 'block', 'bounce', 'stun']);
// a two-handed weapon drawn towards the left shoulder for the second hand
// to reach its handle (pullSecond): as far as that if it is short by up to
// [0] m (by PULL_STEP more), less and less by more, not at all by [1]
const SECOND_PULL = [0.3, 0.45];
// (as a blow lands, within SECOND_PULL_NEAR s of its hit, the weapon turned
// about where it strikes instead (Agent.strikeLength), more and more: the
// blade stays where the pose of the hit put it; at the hit, all of it; if
// no turn brings the handle within reach, only drawn this far,
// SECOND_PULL_HIT)
const SECOND_PULL_NEAR = 0.1;
const SECOND_PULL_HIT = [0.1, 0.2];
// (turned so at most this far, rad, found to within PIVOT_MOST / 2^PIVOT_STEPS)
const PIVOT_MOST = 0.6;
const PIVOT_STEPS = 6;
// (a turn of more than PIVOT_FADE of PIVOT_MOST: less and less of it)
const PIVOT_FADE = 0.6;
const PULL_STEP = 0.01;
// handle radii (m) the hands close round (models.js: sword grips 16-18 mm,
// axes, spears, maces and bows 20-24)
const HANDLES = { hilt: 0.016, haft: 0.02 };
// from a finger's bone to the skin of its inside
const FINGER_DEPTH = 0.008;

// local rotations of the finger bones for a hand curled by `amount` (1 =
// fist; a number, or one per finger and the thumb)
function fingerPose(bones, s, hand, amount) {
  const out = {};
  const sign = s === 'r' ? 1 : -1;
  const of = (f) => (typeof amount === 'number' ? amount : amount[f]);
  const handQ = bones[`hand_${s}`].getWorldQuaternion(new THREE.Quaternion());
  const knuckW = hand.knuck.clone().applyQuaternion(handQ);
  const lenW = hand.len.clone().applyQuaternion(handQ);
  for (const [f, angles] of Object.entries(FIST)) {
    for (let j = 0; j < 3; j++) {
      const b = bones[`${f}_0${j + 1}_${s}`];
      const bw = b.getWorldQuaternion(new THREE.Quaternion());
      const axis = knuckW.clone().applyQuaternion(bw.clone().invert());
      const rot = new THREE.Quaternion().setFromAxisAngle(axis, sign * angles[j] * of(f));
      out[b.name] = b.quaternion.clone().multiply(rot);
    }
  }
  // thumb: fold across the palm and bend
  for (let j = 0; j < 3; j++) {
    const b = bones[`thumb_0${j + 1}_${s}`];
    const bw = b.getWorldQuaternion(new THREE.Quaternion());
    const axis = (j === 0 ? lenW : knuckW).clone().applyQuaternion(bw.clone().invert());
    const rot = new THREE.Quaternion().setFromAxisAngle(axis, sign * THUMB[j] * of('thumb'));
    out[b.name] = b.quaternion.clone().multiply(rot);
  }
  return out;
}

// Local rotations of the finger bones for a hand round a handle of radius r
// held at its grip (hand.grip, along the knuckle line): each joint, from the
// knuckle out, bends until its part of the finger reaches the handle, at most
// as far as in a fist; the thumb as in a fist, but stopped at the handle too.
function wrapPose(bones, s, hand, r) {
  const out = {};
  const sign = s === 'r' ? 1 : -1;
  const handBone = bones[`hand_${s}`];
  handBone.updateWorldMatrix(true, true);
  const handQ = handBone.getWorldQuaternion(new THREE.Quaternion());
  const knuckW = hand.knuck.clone().applyQuaternion(handQ);
  const lenW = hand.len.clone().applyQuaternion(handQ);
  const centre = handBone.localToWorld(hand.grip.clone());
  const reach = r + FINGER_DEPTH;
  const off = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  // distance of a point from the handle's axis
  const away = (p) => {
    off.subVectors(p, centre);
    return off.addScaledVector(knuckW, -off.dot(knuckW)).length();
  };
  const rest = [];
  const fingers = [...Object.entries(FIST), ['thumb', THUMB]];
  for (const [f, angles] of fingers) {
    const chain = [1, 2, 3].map((j) => bones[`${f}_0${j}_${s}`]);
    // the tip: past the last joint as far as that is from the one before
    const p2 = chain[1].getWorldPosition(new THREE.Vector3());
    const tip = chain[2].worldToLocal(chain[2].getWorldPosition(new THREE.Vector3()).multiplyScalar(1.8).addScaledVector(p2, -0.8));
    for (let j = 0; j < 3; j++) {
      const b = chain[j];
      rest.push([b, b.quaternion.clone()]);
      const q0 = b.quaternion.clone();
      const axis = (f === 'thumb' && j === 0 ? lenW : knuckW).clone().applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert());
      const start = b.getWorldPosition(new THREE.Vector3());
      const end = new THREE.Vector3();
      const bend = (a) => {
        b.quaternion.copy(q0).multiply(rot.setFromAxisAngle(axis, sign * a));
        b.updateWorldMatrix(false, true);
      };
      const touches = (a) => {
        bend(a);
        if (j < 2) chain[j + 1].getWorldPosition(end);
        else chain[2].localToWorld(end.copy(tip));
        for (let k = 1; k <= 4; k++) if (away(mid.lerpVectors(start, end, k / 4)) < reach) return true;
        return false;
      };
      // the first bend that reaches the handle (in steps, then halved)
      let lo = 0;
      let hi = angles[j];
      if (!touches(0)) {
        const step = angles[j] / 8;
        let a = step;
        while (a <= angles[j] + 1e-6 && !touches(a)) {
          lo = a;
          a += step;
        }
        hi = Math.min(a, angles[j]);
        if (a <= angles[j] + 1e-6) {
          for (let i = 0; i < 8; i++) {
            const m = (lo + hi) / 2;
            if (touches(m)) hi = m;
            else lo = m;
          }
        } else lo = angles[j];
      }
      bend(lo);
      out[b.name] = b.quaternion.clone();
    }
  }
  for (const [b, q] of rest) b.quaternion.copy(q);
  handBone.updateWorldMatrix(false, true);
  return out;
}

// ---------------------------------------------------------------------------
// Material (partmat.js): the whole body is one mesh (one draw call per
// soldier). A palette per soldier type gives each part its colour,
// roughness, metalness and texture, and can hide a part (no beard, hair
// under a helmet). Shared between soldiers who look alike.
// ---------------------------------------------------------------------------

// hair-like textures are grey with a mean of 0.8; skin textures are this light tone
const HAIR_MEAN = 0.8;
// hair is darker than its strands (they shade each other; the shade baked
// into the cards, masks.py, is only that of the head and the clothes)
const HAIR_SHADE = 0.65;
const SKIN_REF = new THREE.Color('#e8c3a0');

// Cloth of a colour (of the dyed cloth seen in daylight, src/data/dyes.js)
// as the tint of a tile whose mean albedo is `mean` (linear, per channel):
// faded by `fade` towards undyed wool, made lighter or darker by `shade`.
// (the wool tile's; every tile dyed so is made to it: WOOL in
// tools/characters/materials.py)
const WOOL_MEAN = [0.77, 0.729, 0.669];
// (the colours in dyes.js are of the cloth / 0.75)
const UNDYED_SRGB = new THREE.Color(UNDYED).convertLinearToSRGB();
function clothColor(hex, fade = 0, shade = 1, mean = WOOL_MEAN) {
  // (faded as the eye sees it, in sRGB: in linear light a little of the
  // undyed white makes a dark cloth much lighter)
  const c = new THREE.Color(hex).convertLinearToSRGB().lerp(UNDYED_SRGB, fade).convertSRGBToLinear();
  return c.setRGB((c.r * shade * 0.75) / mean[0], (c.g * shade * 0.75) / mean[1], (c.b * shade * 0.75) / mean[2]);
}

// Lamellar (one tile, two finishes, for its light grey plates): worn iron,
// darker than the helmets, laced with a brown thong; or the Kaganate's
// leather lacquered dark brown (soaked with pitch, Carpini; not black: the
// light side must stay lighter than the dark at 40 m, its sleeves and hem
// alone do not keep it so), laced in the side's colour. A brigandine's
// rivet heads are tinned iron.
const LAMELLAR_IRON = '#aaaaaa';
const LAMELLAR_LACQUER = '#6e5a48';
const THONG = clothColor('#7d5f47');
const RIVETS = '#d0d0d0';

// A soldier's look of each part, with his side's sign or his arms on the
// part of his outfit (`parts`, outfitParts) that bears it. (Exported for
// the tests.)
export function palette(spec, parts) {
  const look = spec.look || 'cloth';
  const sign = clothColor(spec.sign || spec.team, spec.fade, spec.shade);
  const team = tiled('wool', sign);
  // a shirt and a surcoat of linen
  const linen = tiled('linen', sign);
  // metal without chrome: worn iron and mail as a whole (their roughness and
  // darkness are in the tiles, so that the helmets have the same)
  const mail = tiled('mail', '#ffffff', 1, 0.75);
  const plate = tiled('iron', '#ffffff', 1, 0.9);
  const lamellar = spec.faction === 'kaganate'
    ? tiled('lamellar', LAMELLAR_LACQUER, 0.72, 0, { color: sign, metalness: 0 })
    : tiled('lamellar', LAMELLAR_IRON, 0.9, 0.85, { color: THONG, metalness: 0 });
  // a gambeson (and a knight's jupon: padded cloth over the plates) quilted
  // in channels, dyed the side's colour like its other cloth (a pale one is
  // not told apart at a distance)
  const quilted = tiled('quilted', sign);
  // the wearer's own cloth (a hood, an under-tunic)
  const own = tiled('wool', clothColor(spec.hood || spec.sign || spec.team, spec.fade, spec.shade));
  const armoured = look === 'mail' || look === 'brigandine';
  const leather = tiled('leather', JERKIN[spec.faction] || JERKIN.default);
  const skin = new THREE.Color(spec.skin);
  skin.setRGB(skin.r / SKIN_REF.r, skin.g / SKIN_REF.g, skin.b / SKIN_REF.b);
  const hair = new THREE.Color(spec.hair).multiplyScalar((state.t && state.t.masks ? HAIR_SHADE : 1) / HAIR_MEAN);
  return decorate(spec, parts, {
    Body: surface(skin, 0.55),
    // (the cloth look's shirt; the Norse kyrtle's body is wool)
    Tunic: look === 'cloth' && spec.kit !== 'norse' ? linen : team,
    Gambeson: quilted,
    Hauberk: mail,
    Surcoat: linen,
    Jerkin: leather,
    // a brigandine: plates riveted inside cloth of the side's colour
    Cuirass: look === 'plate' ? plate
      : look === 'brigandine' ? tiled('brigandine', sign, 1, 0, { color: RIVETS, metalness: 0.9 }) : lamellar,
    Plates: plate,
    Jupon: quilted,
    Coif: mail,
    // a hood of the wearer's own cloth
    Hood: own,
    // the Norse kyrtle (tools/characters/viking.py): the chest and the short
    // sleeves are a byrnie on the mail looks, the chest a leather vest on the
    // leather look; the long sleeves the wearer's own on the levy, mail on a
    // hauberk; the shafts of the boots wool leg wraps unless armoured
    Vest: armoured ? mail : look === 'leather' ? leather : team,
    Oversleeves: armoured ? mail : team,
    Undersleeves: look === 'mail' && spec.coif ? mail : look === 'cloth' ? own : team,
    Trousers: tiled('wool', clothColor(spec.pants, spec.fade * 0.5, spec.shade)),
    Wraps: armoured ? tiled('leather', '#b0a090') : tiled('wool', clothColor(spec.hood || spec.pants, spec.fade * 0.5, spec.shade)),
    Hose: look === 'plate' || look === 'mail' || look === 'brigandine' ? mail : tiled('wool', clothColor(spec.pants, spec.fade * 0.5, spec.shade)),
    Boots: tiled('leather', '#b0a090'),
    Shoes: tiled('leather', '#b0a090'),
    Hands: surface(skin, 0.55),
    // mail mittens, a knight's gauntlets, leather gloves
    Gloves: look === 'mail' ? mail : look === 'plate' ? plate : tiled('leather', '#6a5444'),
    Belt: tiled('leather', '#8a7a6a'),
    Hair: surface(hair, 0.7),
    Beard: surface(hair, 0.7),
    Moustache: surface(hair, 0.7),
    Brows: surface(hair, 0.7),
    Lashes: surface('#2a211b', 0.7),
    Eyes: surface('#ffffff', 0.12),
  });
}

// The tiles of the cloth dyed in the sides' colours (made to WOOL_MEAN),
// and the mean albedo of the others (tools/characters/materials.py TILES)
const DYED_TILES = new Set(['wool', 'linen', 'quilted', 'brigandine']);
const TILE_MEAN = { mail: [0.28, 0.28, 0.28], leather: [0.171, 0.082, 0.071], lamellar: [0.55, 0.55, 0.55], iron: [0.42, 0.42, 0.42] };

// The lightness (L*) a part's look is seen with.
function seenLightness(s) {
  const mean = DYED_TILES.has(s.tile) ? WOOL_MEAN : TILE_MEAN[s.tile] || [1, 1, 1];
  const c = new THREE.Color(s.color);
  const y = 0.2126 * c.r * mean[0] + 0.7152 * c.g * mean[1] + 0.0722 * c.b * mean[2];
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

// The part that bears the army's sign or a knight's arms: the outer garment
// of the chest, or the sleeves for armbands. Of the parts the soldier's
// outfit has (outfitParts): the Norse kyrtle has its vest and oversleeves,
// the Norse gambeson, hauberk and brigandine are the others'.
const CHEST = { cloth: 'Tunic', padded: 'Gambeson', leather: 'Jerkin', mail: 'Surcoat', lamellar: 'Cuirass', brigandine: 'Cuirass', plate: 'Jupon' };
const SLEEVES = { cloth: 'Tunic', padded: 'Gambeson', leather: 'Tunic', lamellar: 'Tunic' };
function bearer(spec, sleeves, parts) {
  const look = OUTFITS[spec.look] ? spec.look : 'cloth';
  if (parts.has('Vest')) return sleeves ? 'Oversleeves' : 'Vest';
  const part = sleeves ? SLEEVES[look] || 'Hauberk' : CHEST[look];
  return parts.has(part) ? part : null;
}

// A knight's arms over his whole garment (of his field's colour: partmat.js
// DECO_FRAGMENT fades the arms out from 40 to 56 m, the field is seen
// beyond); or the army's sign on the
// part that bears it, on a patch of undyed or black cloth where it would not
// stand out (as the Scots' ordinance of 1385 has it).
function decorate(spec, parts, look) {
  const h = state.t && state.t.heraldry;
  if (spec.arms >= 0 && spec.armsWorn && h) {
    const part = bearer(spec, false, parts);
    const s = part && look[part];
    if (s && DYED_TILES.has(s.tile)) {
      const field = h.meta[spec.arms] && TINCTURES[h.meta[spec.arms].field];
      look[part] = { ...s, color: field ? clothColor(field, spec.fade, spec.shade) : s.color, deco: deco('coat', { coat: spec.arms }) };
      return look;
    }
  }
  const sign = spec.badge;
  const part = sign && bearer(spec, sign.shape === 'armbands', parts);
  const s = part && look[part];
  if (!s) return look;
  const L = lightness(sign.color);
  const boxed = sign.shape === 'cross' || sign.shape === 'saltire';
  // (against the side's cloth as it was dyed, not as this man's has faded:
  // the same sign for the whole side)
  const seen = DYED_TILES.has(s.tile) ? { ...s, color: clothColor(spec.sign || spec.team) } : s;
  const patch = boxed && Math.abs(L - seenLightness(seen)) < 30 ? (L > 50 ? SABLE : UNDYED) : null;
  look[part] = {
    ...s,
    deco: deco(sign.shape, { color: clothColor(sign.color), patch: patch && clothColor(patch), weave: DYED_TILES.has(s.tile) }),
  };
  return look;
}

// The garments of each armour look (see tools/characters/outfits.py); the
// coif, the feet and the hands are added by outfitOf. (DRESS in outfits.py
// repeats them with the feet, and NORSE: the model keeps only the skin they
// show. Change it with them.)
const OUTFITS = {
  cloth: ['Tunic', 'Belt-Tunic', 'Hose'],
  padded: ['Gambeson', 'Belt-Gambeson', 'Hose'],
  leather: ['Tunic', 'Jerkin', 'Belt-Jerkin', 'Hose'],
  mail: ['Hauberk', 'Surcoat', 'Belt-Surcoat', 'Hose'],
  lamellar: ['Tunic', 'Cuirass', 'Belt-Cuirass', 'Hose'],
  brigandine: ['Hauberk', 'Cuirass', 'Belt-Cuirass', 'Hose'],
  // a knight of c. 1330-60: mail, plates on the arms and legs, a jupon over
  // the plates of the chest
  plate: ['Hauberk', 'Plates', 'Jupon', 'Belt-Jupon', 'Hose'],
};
// a mail coif, its mantle over the outer garment (tools/characters/coif.py)
const COIF = { mail: 'Coif-Surcoat', plate: 'Coif-Jupon' };
// helmets with their own mail (an aventail): no coif under them
const AVENTAIL = new Set(['spangen', 'spiked']);
// a cloth hood, its cape over the outer garment (tools/characters/hood.py):
// the gambeson's standing collar has one of its own
const HOOD = { padded: 'Hood-Gambeson' };
// armour worn with gloves (mail mittens, gauntlets, leather), and the
// clothes worn with low shoes (the rest with boots)
const GLOVED = new Set(['mail', 'lamellar', 'brigandine', 'plate']);
const SHOD = new Set(['cloth', 'padded']);

// The Norse kit (the Nords): a kyrtle, trousers and soft boots
// (tools/characters/viking.py), or the gambeson or the hauberk and brigandine
// over the trousers and boots (and in DRESS, tools/characters/outfits.py)
const NORSE = {
  cloth: ['VikingTunic', 'VikingPants'],
  leather: ['VikingTunic', 'VikingPants'],
  mail: ['VikingTunic', 'VikingPants'],
  padded: ['Gambeson', 'Belt-Gambeson', 'VikingPants'],
  brigandine: ['Hauberk', 'Cuirass', 'Belt-Cuirass', 'VikingPants'],
};
let norseFailed = false;

// The outfit of a soldier: the garments of the armour's look, a cloth hood
// (instead of the carried helmet) or a mail coif if the armour has one and
// the helmet leaves room for it, shoes or boots (the riders of the steppe
// keep their boots) and bare or gloved hands. Pieces a model does not have
// are left out (an older model has the hands in the body, no shoes, no
// hood: the hood is then a carried helmet). Each with the name of its
// shade (tools/characters/outfits.py contexts: the look, ':hood' or ':coif').
const outfitList = new Map();
const outfitShade = new Map();
function outfitOf(spec) {
  const has = (n) => !!state.t.pieces[n];
  const look = OUTFITS[spec.look] ? spec.look : 'cloth';
  // (all or nothing: a model without the Norse pieces, or whose pieces do
  // not join, gives the other outfits)
  if (spec.kit === 'norse' && NORSE[look] && [...NORSE[look], 'VikingBoots'].every(has) && !norseFailed) {
    const hood = spec.helmet === 'hood' && HOOD[look] && has(HOOD[look]) ? HOOD[look] : null;
    const hands = look === 'brigandine' && has('Gloves') ? 'Gloves' : 'Hands';
    const key = ['norse', look, hood || '', hands].join(':');
    if (!outfitList.has(key)) {
      outfitList.set(key, [...NORSE[look], ...(hood ? [hood] : []), 'VikingBoots', hands]);
      const kit = look === 'padded' || look === 'brigandine' ? `norse-${look}` : 'norse';
      outfitShade.set(key, kit + (hood ? ':hood' : ''));
    }
    if (outfitGeometry(key, 0)) return { key, coif: false, hood: !!hood };
    console.warn('Norse outfit unusable:', key);
    norseFailed = true;
  }
  const hood = spec.helmet === 'hood' && has(HOOD[look] || 'Hood') ? HOOD[look] || 'Hood' : null;
  const coif = !hood && spec.coif && !AVENTAIL.has(spec.helmet) && COIF[look] && has(COIF[look]) ? COIF[look] : null;
  const feet = SHOD.has(look) && spec.faction !== 'kaganate' && has('Shoes') ? 'Shoes' : 'Boots';
  const hands = GLOVED.has(look) && has('Gloves') ? 'Gloves' : 'Hands';
  const head = hood || coif;
  const key = [look, head || '', feet, hands].join(':');
  if (!outfitList.has(key)) {
    outfitList.set(key, [...OUTFITS[look], ...(head ? [head] : []), feet, hands]);
    outfitShade.set(key, look + (hood ? ':hood' : coif ? ':coif' : ''));
  }
  return { key, coif: !!coif, hood: !!hood };
}

// The head with the pieces of an outfit (outfitOf), for one level of detail;
// the farthest (FAR_LEVEL) is the far one simplified further here.
const outfits = new Map();
const FAR_LEVEL = 3;
// of the far level's triangles; how far its surface may move (of the height)
const FAR_SHARE = 0.2;
const FAR_ERROR = 0.04;

function outfitGeometry(outfit, level) {
  const t = state.t;
  const key = `${outfit}:${level}`;
  let geo = outfits.get(key);
  if (geo !== undefined) return geo;
  if (level === FAR_LEVEL) {
    const far = outfitGeometry(outfit, FAR_LEVEL - 1);
    geo = far && simplified(far, FAR_SHARE, FAR_ERROR);
  } else {
    const names = outfitList.get(outfit).filter((n) => t.pieces[n] && t.pieces[n][level]);
    const parts = [t.common[level], ...names.map((n) => t.pieces[n][level])];
    geo = names.length ? mergeGeometries(parts) : null;
    if (geo) shade(geo, parts, outfitShade.get(outfit));
  }
  outfits.set(key, geo);
  return geo;
}

// The names of the parts an outfit's garments have (their _part numbers)
const partsOfOutfit = new Map();
function outfitParts(outfit) {
  let parts = partsOfOutfit.get(outfit);
  if (!parts) {
    parts = new Set();
    // (a model without garments: the parts of its one mesh)
    const geo = outfitGeometry(outfit, 0) || state.t.common[0];
    const a = geo && geo.getAttribute('_part');
    if (a) for (let i = 0; i < a.count; i++) parts.add(state.t.parts[Math.round(a.getX(i))]);
    partsOfOutfit.set(outfit, parts);
  }
  return parts;
}

// Each part's shade in the outfit `name` (prepare) into R of the joined
// geometry's colours (R stays where the part has none of its own), and into
// A its shade with the hair hidden under a carried helmet ('<name>:helmet',
// the head's; the others' as in R): partmat.js takes A when the hair is
// hidden (a helmet, a hood or a coif).
function shade(geo, parts, name) {
  const color = geo.getAttribute('color');
  if (!state.t.masks || !color || color.itemSize < 4) return;
  const helmet = name.includes(':') ? null : `${name}:helmet`;
  let start = 0;
  for (const g of parts) {
    const s = state.t.ao.get(g);
    const own = (outfit) => {
      const k = s && s.use[outfit] ? s.kept.indexOf(s.use[outfit]) : -1;
      return k >= 0 ? { from: s.packed[k >> 2], c: k & 3 } : null;
    };
    const r = own(name);
    const a = helmet && own(helmet);
    const count = g.getAttribute('position').count;
    for (let i = 0; i < count; i++) {
      const v = r ? r.from.getComponent(i, r.c) : color.getX(start + i);
      color.setX(start + i, v);
      color.setW(start + i, a ? a.from.getComponent(i, a.c) : v);
    }
    start += count;
  }
}

// parts made of see-through cards
const CARDS = new Set(['Hair', 'Beard', 'Moustache', 'Brows', 'Lashes']);

// The soldiers' material in a battle (`owner`) and this soldier's palette row.
function soldierLook(owner, spec, hidden, outfit) {
  const t = state.t;
  const layers = t.layers;
  const stubble = spec.stubble && layers && 'skin_stubble' in layers.index;
  const kind = { program: 'soldier', parts: t.parts, layers, tiles: t.tiles, mud: spec.mud, masks: t.masks, deco: t.masks, heraldry: t.heraldry };
  return partLook(owner, kind, {
    palette: palette(spec, outfitParts(outfit)),
    layerOf: (name) => ((name === 'Body' || name === 'Hands') && stubble ? 'skin_stubble' : t.partLayers[name]),
    cards: CARDS,
    hidden,
  });
}

// ---------------------------------------------------------------------------
// Carried items with tileable materials (helmets, weapons, shields): each
// vertex names its material (_tile, -1: plain colour), the tint of the
// texture and its metalness (metal). Drawn instanced by props.js, so one
// material for all of them. Null until the textures are loaded.
// ---------------------------------------------------------------------------

let itemMat = null;

export function itemMaterial() {
  if (itemMat) return itemMat;
  const tiles = state.t && state.t.tiles;
  if (!tiles) return null;
  const names = tiles ? Object.keys(tiles.index) : [];
  const repeat = new Float32Array(Math.max(1, names.length)).fill(1);
  names.forEach((n, i) => (repeat[i] = tiles.repeat[n]));
  itemMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0, vertexColors: true });
  itemMat.onBeforeCompile = (shader) => {
    shader.uniforms.tileColor = { value: tiles.color };
    shader.uniforms.tileSurface = { value: tiles.surface };
    shader.uniforms.tileRepeat = { value: repeat };
    shader.uniforms.heraldry = { value: state.t.heraldry ? state.t.heraldry.texture : null };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float _tile;
        attribute float metal;
        attribute vec3 tint;
        varying float vTile;
        varying float vMetal;
        varying vec3 vTint;
        varying vec2 vTileUv;
        varying float vCoat;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTile = _tile;
        vMetal = metal;
        vTint = tint;
        vTileUv = uv;`)
      // (the instance colour of a knight's shield is his coat of arms, not a colour)
      .replace('#include <color_vertex>', `
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA) || defined(USE_INSTANCING_COLOR)
        vColor = vec4(1.0);
        #endif
        #ifdef USE_COLOR_ALPHA
        vColor *= color;
        #elif defined(USE_COLOR)
        vColor.rgb *= color;
        #endif
        #ifdef USE_INSTANCING_COLOR
        vCoat = instanceColor.r;
        #else
        vCoat = -1.0;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${TILE_FRAGMENT}
        uniform float tileRepeat[${repeat.length}];
        uniform highp sampler2DArray heraldry;
        varying float vTile;
        varying float vMetal;
        varying vec3 vTint;
        varying vec2 vTileUv;
        varying float vCoat;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tileSurf = vec3(0.5, 0.5, -1.0);
        vec2 tileUv = vTileUv;
        vec3 itemTint = vTint;
        // a knight's arms on the face of his heater (metal -1 there; the
        // arms are the instance's, props.js): its field from the top, as
        // wide as the shield (on the face vTileUv is (y, x) in metres,
        // models.js), painted (x 1.25: the paint tile's mean is 0.6, the
        // dyes' colours are of the cloth / 0.75)
        vec2 coatUv = vec2((vTileUv.y + 0.25) * 2.0, (0.31 - vTileUv.x) / 0.583);
        vec2 coatDx = dFdx(coatUv);
        vec2 coatDy = dFdy(coatUv);
        if (vCoat > -0.5 && vMetal < -0.5) itemTint = 1.25 * textureGrad(heraldry, vec3(coatUv, vCoat), coatDx, coatDy).rgb;
        float itemMetal = max(vMetal, 0.0);
        if (vTile > -0.5) {
          tileUv *= tileRepeat[int(vTile + 0.5)];
          vec4 tileCol = texture(tileColor, vec3(tileUv, vTile));
          diffuseColor.rgb = itemTint * tileCol.rgb;
          tileSurf = vec3(texture(tileSurface, vec3(tileUv, vTile)).xy, tileCol.a);
        }
        // worn rims (a helmet's colour alpha is the distance to the nearest
        // rim, tools/characters/masks.py; 1 elsewhere): the metal rubbed
        // bright and smooth there, not drawn far away (smaller than a pixel)
        float rimWear = itemMetal * (1.0 - smoothstep(0.0, 0.6, vColor.a)) * (1.0 - smoothstep(12.0, 18.0, length(vViewPosition)));
        diffuseColor.rgb *= 1.0 + 0.4 * rimWear;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = (tileSurf.z < 0.0 ? 0.7 : clamp(tileSurf.z, 0.04, 1.0)) * (1.0 - 0.4 * rimWear);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = itemMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (tileSurf.z >= 0.0) {
          mat3 frame = tileFrame(-vViewPosition, normal, tileUv);
          normal = normalize(frame * tileNormal(tileSurf.xy));
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${DULL_METAL}`);
  };
  itemMat.customProgramCacheKey = () => 'tiled-item';
  return itemMat;
}

// Helmets are armour: worn iron, not the weapons' bright steel. (A model
// made before there was an iron tile names plate for their steel; brass,
// tinted yellow, stays plate.)
function ironHelmets(helmets, index) {
  if (!('iron' in index) || !('plate' in index)) return;
  for (const g of Object.values(helmets)) {
    const tile = g.getAttribute('_tile');
    const tint = g.getAttribute('tint');
    if (!tile || !tint) continue;
    for (let i = 0; i < tile.count; i++) {
      if (tile.getX(i) === index.plate && Math.abs(tint.getX(i) - tint.getZ(i)) < 0.1) tile.setX(i, index.iron);
    }
  }
}

// A helmet of `look` with the parts marked _team painted in `team`.
const helmetCache = new Map();

function helmetFor(look, team) {
  const base = state.t.helmets && state.t.helmets[look];
  if (!base) return null;
  const key = `${look}:${team}`;
  let geo = helmetCache.get(key);
  if (geo) return geo;
  geo = base;
  const flags = base.getAttribute('_team');
  const color = base.getAttribute('color');
  if (flags && color && flags.array.some((v) => v > 0.5)) {
    geo = base.clone();
    const col = geo.getAttribute('color');
    const c = new THREE.Color(team);
    for (let i = 0; i < col.count; i++) {
      if (flags.getX(i) > 0.5) col.setXYZ(i, c.r * col.getX(i), c.g * col.getY(i), c.b * col.getZ(i));
    }
    geo.setAttribute('tint', col);
  }
  helmetCache.set(key, geo);
  return geo;
}

// ---------------------------------------------------------------------------
// One soldier
// ---------------------------------------------------------------------------

const LOCO = ['idle', 'walk', 'run', 'walk_back'];
const CULL_SPHERE = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 1.6);
// levels of detail by the size on screen (at 900p a soldier is about
// 1400 / distance pixels tall): the full model up close, then 30 % and 10 %
// of the triangles, and 2 % from 32 m on (under 45 pixels); posed every
// frame, every second or every fourth frame
const LOD_DIST = [10, 20, 32];
export const POSE_DIST = [17, 45];
// the trunk's bones a man's build (stature.js) widens and deepens, by which
// of its factors: his waist (the hips and the belly, the belt between them,
// alike: the layers of his clothes bound to them differently move together),
// his chest, and the ribs between them
const GIRTH = { pelvis: 'waist', spine_01: 'waist', spine_02: 'ribs', spine_03: 'chest' };

// ---------------------------------------------------------------------------
// The fallen. Agent.lieLayout lays the frame of the soldier's own space on
// the ground (his length along it, the side LIE[].rho names to the sky);
// SkinnedHuman.fall bends the body in it to one of these poses, blended from
// the pose he died in while the frame tips over.
// ---------------------------------------------------------------------------

// the bones a fall moves: the trunk, the arms, the legs
const FALL_BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
const TRUNK = 6;
const LEGS = 14;
// (the neck's and the head's places among them)
const FALL_NECK = 4;
const FALL_HEAD = 5;
// the bones things he drops are laid clear of (the feet and the head first:
// the body's length)
const CLEAR_BONES = ['foot_l', 'foot_r', 'head', 'pelvis', 'spine_02', 'spine_03', 'neck_01', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r',
  'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'ball_l', 'ball_r'];
// how far a forearm turns on its length from the rest pose, how far down a
// hand on the ground may point (rad)
const FOREARM_TURN = 1.75;
const HAND_TILT = 0.45;
// the shield on the pose rig (Agent.animateRig: its mount on the torso,
// eased to these as he stands, blocks, carries it on his back or rides)
export const SHIELD_POSE = {
  idle: { pos: new THREE.Vector3(0.33, 0.1, 0.18), rotY: 1.0, rotX: 0 },
  block: { pos: new THREE.Vector3(0.06, 0.4, 0.45), rotY: 0.05, rotX: -0.08 },
  back: { pos: new THREE.Vector3(0, 0.3, -0.19), rotY: Math.PI, rotX: 0 },
  ride: { pos: new THREE.Vector3(0.36, 0.14, 0.12), rotY: 1.25, rotX: 0 },
};
// A rider thrown off his dying horse, the realistic body (SkinnedHuman.
// thrownRoot, thrown; falls.js planThrow has the throw's moments: 0 the
// horse's death, 1 ts he leaves the saddle, 2 tl he lands (slid off: on his
// knee), 3 te on his hands and knees (slid off: he begins to get up), 4
// THROW.time up). His frame's keys: [pitch forward, turn about his length
// to the side he goes to, lean out to it (rad), the moment, s after it]:
// thrown, pitched forward over the braking horse's neck, into the air head
// first and his near shoulder down by the landing, flat on that side a
// moment after, rolled onto his hands and knees as he slides to rest,
// kneeling up, up; slid off, leaning out over its side, upright on his
// knee, up.
const THROWN_FRAME = [
  [[0.35, 0.1, 0.08, 1, 0.08], [1.5, 1.35, 0, 2, 0], [1.55, 1.42, 0, 2, 0.04], [1.5, 0, 0, 3, -0.12], [1.5, 0, 0, 3, -0.02], [1.5, 0, 0, 3, 0.06], [0.3, 0, 0, 3, 0.3], [0, 0, 0, 4, 0]],
  [[0.1, 0, 0.3, 1, 0.08], [0.2, 0, 0.05, 2, 0], [0.15, 0, 0, 3, 0], [0, 0, 0, 4, 0]],
];
// His pelvis over the ground from his landing on: [m (times his height; -1
// kneeling, -2 standing, -3 as the plan lands him), the moment, s after it]
const THROWN_HIGH = [
  [[-3, 2, 0], [0.24, 2, 0.06], [0.24, 3, -0.2], [-1, 3, 0], [-1, 3, 0.16], [-2, 4, 0]],
  [[-3, 2, 0], [-1, 2, 0.1], [-1, 3, 0.05], [-2, 4, 0]],
];
// The keys of his trunk and limbs in his own space, for the side he goes
// to his left (mirrored for his right), times his height: the spine and the
// head bent forward, turned to that side and leant to it (rad; over the
// spine's bones, over the neck and the head), each limb's wrist or ankle and
// the way from its shoulder or hip its elbow or knee bends to [x, y, z, px,
// py, pz], the limb on that side (near) and the other (far): braced over
// the horse's neck as it brakes (by ts; his legs out of the stirrups by
// THROWN_WIDE s after it: the near one kicked up behind him, the far one
// swung out level over the horse's back as it rolls away under it), in the
// air (his arms out ahead of his head to the ground, his legs
// trailing, by THROWN_SIDE[0] s before tl), on his side as he lands (by [1]
// s after it), on his hands and knees (te), kneeling up; slid off, leaning
// out over the horse, upright on his knee. (arm_s: the near arm when it is
// his left with his shield on it, its elbow out to his side and back, so
// that the shield on his forearm comes down flat beside him, not on its
// rim into the ground as he rolls onto it.)
const THROWN_POSE = {
  brace: { spine: [0.25, 0, 0], head: [-0.3, 0, 0], arm_s: [0.2, 1.05, 0.42, 0.6, -0.5, -0.6], arm_n: [0.2, 1.05, 0.42, 0.6, -0.5, -0.6], arm_f: [-0.3, 1.1, 0.38, -0.6, -0.5, -0.6], leg_n: [0.22, 0.4, -0.25, 0.3, -1, 0.3], leg_f: [-0.68, 0.85, -0.22, -0.3, 1, 0.2] },
  air: { spine: [0.05, 0, 0.1], head: [-0.55, 0.1, 0], arm_s: [0.2, 1.6, 0.45, 0.7, 0.2, -0.6], arm_n: [0.2, 1.6, 0.45, 0.1, 0.3, 1], arm_f: [-0.45, 1.45, 0.3, -0.7, 0, -0.6], leg_n: [0.12, 0.12, -0.06, 0.2, -0.3, 1], leg_f: [-0.12, 0.2, -0.12, -0.2, -0.3, 1] },
  side: { spine: [0.15, 0, 0], head: [0.1, 0.2, -0.3], arm_s: [0.18, 1.55, 0.3, 0.7, 0.2, -0.6], arm_n: [0.18, 1.55, 0.3, -0.2, 0.2, 1], arm_f: [-0.15, 1.25, 0.35, -0.8, -0.3, -0.4], leg_n: [0.18, 0.2, -0.1, 0.2, -0.3, 1], leg_f: [-0.05, 0.3, -0.15, -0.2, -0.3, 1] },
  crawl: { leg_n: [0.12, 0.2, 0, 0.1, -0.2, 1], leg_f: [-0.12, 0.3, 0.04, -0.1, -0.2, 1] },
  quad: { spine: [0, 0, 0], head: [-1, 0, 0] },
  kneel: { spine: [0, 0, 0], head: [0, 0, 0] },
  slowBrace: { spine: [0.1, 0, 0.2], head: [0, 0, -0.2] },
  slowKneel: { spine: [0.15, 0, 0], head: [0, 0, 0] },
};
// (the keys of his trunk in turn: which, the moment, s after it)
const THROWN_TRUNK = [
  [['brace', 1, 0], ['air', 2, -0.1], ['side', 2, 0.12], ['quad', 3, -0.12], ['quad', 3, 0.08], ['kneel', 3, 0.28]],
  [['slowBrace', 1, 0], ['slowKneel', 2, 0]],
];
// Kneeling: the knee this high over the ground, the hip this much under
// the pelvis, the ankle (on the top of the foot, the shin along the ground)
// this high (m, times his height); a hand planted on the ground this far
// ahead of the shoulder at least (as far as bends the arm THROWN_REACH of
// its length), its wrist this high, a fist on its knuckles this high; an
// elbow bent out and down his body towards [x, y, z] (his own space, from
// the shoulder); his arms his living ones from [0] to [1] s after te; the
// toes down from along the shin as he kneels (of the way down); what he
// holds in his fist on the ground out and this much forward
const THROWN_KNEE = 0.065;
const THROWN_HIP = 0.004;
const THROWN_ANKLE = 0.06;
// (kneeling, the ankle behind the knee as far as this much of the shin: the
// shin along the ground)
const THROWN_SHIN = 0.97;
// (a fist on its knuckles on the ground, its length leant forward this much
// to its downward one)
const THROWN_FIST = 0.3;
const THROWN_HAND = [0.03, 0.035, 0.13];
const THROWN_REACH = 0.98;
const THROWN_ELBOW = [0.35, -1, 0.1];
const THROWN_LIFT = [0.06, 0.38];
// (a hand on its way to the ground or up off it kept this high over it, m
// times his height: under the flat hand's wrist where it is planted)
const THROWN_HAND_CLEAR = 0.025;
// (and a fist's wrist on its way down to the ground or up off it no lower
// than this over it: thrownArm)
const THROWN_FIST_CLEAR = 0.13;
// (a thrown leg straightened smoothly from this much of its length on: its
// foot short of where it would be by a little at most, thrownLeg)
const THROWN_STRAIGHT = 0.97;
// (the hand turned as it lives from this long after the arm begins to)
const THROWN_HAND_LATE = 0.1;
// (the last of the way into the living arm, bone by bone)
const THROWN_LAST = 0.15;
// (a living arm bent less than this off its line (m) leaves its elbow's way
// as the throw has it)
const THROWN_BEND = 0.02;
const THROWN_TOES = 0.25;
const THROWN_BLADE = 1;
// Up: the near foot lifted [0], the far one [1] m (times his height) at the
// middle of its step; slid off, the foot he knelt on lifted as the far one
// (when: THROWN_STEP_FAST, THROWN_STEP_SLOW)
const THROWN_STEP_LIFT = [0.12, 0.08];
// (thrown fast: the near foot stepping forward from [0] to [1] s after te,
// the far one from [2] to [3]: once he has been on his hands and knees
// THROWN_HOLD s and THROWN_STEP_ON more)
const THROWN_HOLD = 0.06;
const THROWN_STEP_ON = 0.04;
const THROWN_STEP_FAST = [THROWN_HOLD + THROWN_STEP_ON, 0.26, 0.26, 0.38];
// (slid off: the foot he knelt on stepping forward from [0] to [1] s after
// te, he is on his knee)
const THROWN_STEP_SLOW = [0.24, 0.38];
// (stepping up, the knee forward and up (its pole THROWN_KNEE_UP[2] m up
// and 1 m forward of the hip) from [0] s before the step begins to [1] s
// after)
const THROWN_KNEE_UP = [0.08, 0.04, 0.4];
// (the near foot out of its stirrup from THROWN_KICK[0] s before he leaves
// the saddle (slid off: to [1] s after it))
const THROWN_KICK = [0.03, 0.12];
// (slid off, the far knee bent forward and a little up over the horse's
// back (its pole off the hip, m), the far foot standing from THROWN_FAR_DOWN
// s before he is down on his near knee)
const THROWN_FAR_POLE = [0, 0.3, 1];
const THROWN_FAR_DOWN = 0.1;
// (his legs kept out of the dying horse until THROWN_NEAR s after he lands,
// THROWN_LEG_HORSE m off its body: more than a rider falling from the saddle
// (RIDE_FALL.horse), the drawn horse pitching on a slope as he leaves it)
const THROWN_NEAR = 0.1;
const THROWN_LEG_HORSE = 0.18;
// (his shins kept [0] m off the trunks within [1] m of his throw's path
// (their middles), the leg swung round about its hip no more than [2] rad
// for it: legOffTrunks)
const THROWN_OFF_TREE = [0.07, 2, 0.6];
const NO_TRUNKS = [];
const THROWN_OVER = 0.45;
// (slid off, the near foot down onto its knee no straighter than up this
// high at the middle of its way, m times his height)
const THROWN_DOWN = 0.25;
// (a foot turning flat from THROWN_FLAT s before its step)
const THROWN_FLAT = 0.08;
// (the arms from in the air to on his side from THROWN_SIDE[0] s before the
// landing to [1] s after it, then onto the ground, planted by [2] s before
// he is on his hands and knees; the legs onto his side from [3] s before the
// landing to [4] s after it)
const THROWN_SIDE = [0.1, 0.12, 0.08, 0.05, 0.2];
// (his legs kicked up off the horse's back until THROWN_WIDE s after he leaves
// the saddle; his hands pushing off the ground over THROWN_PUSH s from
// THROWN_HOLD s after te, rising straight off where they were planted,
// THROWN_RAISE m by then, times his height)
const THROWN_WIDE = 0.15;
// (his legs trailing in the air by THROWN_TRAIL s before he lands; drawn
// up as he rolls onto his front from THROWN_CRAWL[0] s after he lands to [1]
// s before he is on his hands and knees; his knees and ankles onto where
// they are planted from THROWN_KNEEL[0] s before then to [1] s before)
const THROWN_TRAIL = 0.1;
const THROWN_CRAWL = [0.06, 0.1];
const THROWN_KNEEL = [0.12, 0.02];
// (a leg's turn out of the dying horse, rad/s at most: legOutOfHorse would
// turn it at once)
const THROWN_LEG_OUT = 30;
// (his elbows and knees, their joints' middles, kept this far over the
// ground, m times his height: thrown, jointUp)
const THROWN_JOINT = 0.035;
// (swung up about the limb's line no more than THROWN_SWING_MOST rad, the
// arms' and the legs', changing no faster than THROWN_SWING rad/s)
const THROWN_SWING_MOST = [2, 1.2];
const THROWN_SWING = 20;
// (what he holds kept this far over the ground, m: liftItem)
const THROWN_ITEM = 0.01;
// (dead in his throw, his bones turning no faster than this, rad/s: fall;
// his arms in it, thrown; the procedural head's turn up out of the ground,
// agent.js lowHead)
export const THROWN_DEAD_RATE = 14;
// (dead in his throw, a leg the dying horse has held (deadLegOut) falls from
// where it last held it in place or pushed it out under its own weight: its
// ankle comes down against its hip, in the world, no faster than a limp leg
// swinging down about a still hip from rest turns it, DEAD_LEG_FALL[0] u
// rad/s u s after, up to [1] (fallTurn), nor farther past his hip's own drop
// than a free fall from where it was let go takes it (freeDrop: thrown, his
// whole body falling, the leg falls with it, not against it), or as far as
// its pose's own ankle comes down if more (a leg held as posed falls as
// posed): deadLegFall, legFloors; Agent.lieRig. A limp leg's angular
// acceleration about its hip is m g d / I times the sine of its angle off
// straight down: level, 1.43 g / L at the most (Winter's lower limb: d 0.447
// L, its radius of gyration about the hip 0.56 L; a uniform rod 1.5 g / L),
// 15.5 to 16.3 rad/s/s for a leg of 0.9 m. From rest its ankle then drops
// 0.2, 0.8, 1.8, 3.1, 4.9 and 7 cm against the hip in its first 1 to 6
// frames of 1/60 s, and never faster than 5.2 cm a frame let go level, 9 cm
// let go upright (8567cce: at THROWN_DEAD_RATE at once as the horse let it
// go, 0.23 rad and up to 22.7 cm a 60 Hz frame). In the world, not on his
// hip: the leg's turn on his hip so bounded (step 8 part 6 as first made),
// it rode up with his trunk as he dived and rolled, its ankle more than 40
// cm over his pelvis for 0.2 s and more in 309 of 2862 deaths before te
// (8567cce: 6), up to 72 cm, its thigh out 109° from his trunk as he lay
// (63°). Without the free fall's bound, a leg the horse let go as his body
// slid down a slope 7 to 8 m/s fell 15 cm and more a 60 Hz frame in 21
// deaths more than 568b0b8's 22, its hip 11 to 14 cm of it.)
export const DEAD_LEG_FALL = [16, 8];
// (freeDrop's: the fall's pull, m/s/s)
const FREE_FALL = 9.81;
// (dead in his throw, his legs from as shown to how they lie by this long
// after his death, s: limp at once (fall))
const THROWN_LIMP = 0.35;
// (dead in his throw before he lands, a leg moved on no farther than keeps
// it out of the dying horse, the share found in this many halvings:
// deadLegOut)
const DEAD_LEG_HALVES = 6;
// (dead on his hands and knees or getting up, his arms limp by this share of
// his fall: fall)
const RISE_ARMS = 0.6;
// (a knee this low over the ground as he died, m times his height, is on
// it; his knees bent no more than this more than as he died or lies, rad:
// riseLegs)
const RISE_KNEE_DOWN = 0.15;
const RISE_BEND = 0.15;
// (and his feet no more than this higher than as he died, m times his
// height)
const RISE_FOOT_UP = 0.03;
// (and kept no deeper in the ground than [0] after it, as far as their
// turn's limit leaves room for, and no deeper than [1] whatever it takes, m
// times his height)
const THROWN_DEAD_DEEP = [0.025, 0.045];
// (dead in his throw, not getting up, his poses as he died no farther apart
// than DEAD_NEAR[0] s (poseGap): each foot, once his knee is out of the
// ground (deadKnee), lifted by its thigh, as far as their turn's limit
// leaves room for, to no lower than THROWN_DEAD_DEEP[0] under how high it
// lies (RIDE_FALL.foot), not under the ground (held there, half in it, his
// feet came back up to how they lie in his fall's last frames, as much as 9
// cm in three frames; lifted before deadKnee, his legs flicked more as they
// came down onto the ground); but a foot more than DEAD_FEET_SWING (m times
// his height) deeper than THROWN_DEAD_DEEP[0] then, swinging through the
// ground faster than their limit let the deep pass lift it, left so
// (lifted, it swung deeper the next frame): fall. No farther apart than
// DEAD_NEAR[1] s, his legs kept out of the dying horse: deadLegOut.
// Decided once, as he dies (layDown), for all his fall: decided pose by
// pose, by each pose's own time since the one before, uneven frames
// switched them on and off from one pose to the next (a foot lifted 3.5 cm
// and let down again, a leg held over the horse's back and dropped 35 cm:
// an ankle up and down again over 10 cm in one pose and the next in 417 of
// 2700 deaths before te, posed 2 and 4 steps apart in turn). Farther apart,
// as before: his legs kept out of the horse, the horse rolling far into a
// leg between poses, flicked to and fro and kicked up and down (deaths with
// 3 and more big turns back, of 2916: 50 ms apart 137 to 176, and 319
// kicks; 67 ms, 177 to 231); 40 ms apart, a held leg turned up out of the
// horse a whole pose's turn (THROWN_DEAD_RATE) and moved on the next kicked
// (an ankle up and down over 10 cm in 22 of 1188 deaths, up to 13.6 cm;
// 568b0b8: none; 37 ms apart, none). So near the camera (posed every frame)
// at 20 fps and more for his feet, 27 for his legs; 17 to 45 m off (every
// second frame: POSE_DIST) at 40 and 54 fps; farther (every fourth) at 80
// and 107. One pose a little late, as a frame's time is uneven at 30 fps,
// neither decides them far (one 42 ms pose takes poseGap from 1/30 s to
// 35.4 ms: POSE_GAP_W) nor lets them go: at an uneven 30 fps (posed 4, 4,
// 4, 5, 4, 4, 3 and 4 steps of 1/120 s apart), decided far over 35 ms and
// let go at the first pose farther apart, his far leg was let into the
// horse in 1108 of 5616 deaths before te; let go there alone, in 864, up to
// 37 cm (568b0b8: 902); here in 43, up to 5.4 cm, as 8567cce, and kicked
// no more. A pose farther from the one before than DEAD_NEAR[1] alone, a
// frame late, is held as any (fall, poseDt): let go there, the dying horse
// rolled onto the leg as it fell (one 50 ms pose in eight at 60 Hz: 539 of
// 2862 deaths before te in the horse, up to 38 cm; held, as 8567cce, 29,
// up to 6.1 cm). At one with another among the
// DEAD_LET_GO before it (f.longPose) his legs are let go for good: held on
// as his poses came farther apart after a decision taken posed every frame
// (the camera moving off, the frame rate falling), a leg was turned up a
// long pose's turn and dropped the next (posed every step until he died and
// every 4th since, 333 ankles of 2862 deaths before te up and down over 10
// cm in a pose and the next, up to 49 cm, and 208 knees; 568b0b8: none).
// At that pose a leg the horse held is left where it was, its knee and its
// ankle as high over the ground as they were (legsLeft), and falls from
// there (deadLegFall): let fall with his body at once, a leg the horse had
// just carried up dropped with it (231 ankles and 189 knees; here none).)
export const DEAD_NEAR = [0.05, 0.0375];
const DEAD_LET_GO = 2;
const DEAD_FEET_SWING = 0.005;
// (dead in his throw, a leg the dying horse has let go turned up out of the
// ground about its hip, its turn worked out this many times, each for the
// ground under where the last one took its ankle (looseFoot: on a 13° slope
// the ground under the ankle moves with it as it turns; worked out once, it
// came as much as 1.6 cm lower than worked out five times, twice 0.2 cm,
// three times 0.03 cm)
const LOOSE_TRIES = 3;
// (poseGap: the time between his poses, s, its last ones weighed this much
// a pose against those before; the procedural body's too, Agent.poseGap)
export const POSE_GAP_W = 0.25;
// (dead in his throw, not getting up, his knees (their joints' middles) no
// lower than THROWN_DEAD_KNEE[0] over the ground (m times his height), and
// higher by as far as his hip comes down in KNEE_LEAD s (at its speed down
// over the pose before: his leg giving way a 60 Hz frame ahead of his body
// coming down onto it, whatever the frame rate and the level of detail of
// poses), as far as THROWN_DEAD_RATE leaves room for, his ankle moved out
// along the ground no more than [1] m for it: deadKnee)
const THROWN_DEAD_KNEE = [0, 0.5];
const KNEE_LEAD = 1 / 60;
// (deadKnee: its leg no straighter than this share of its length (a dead
// leg lies near straight: at 0.98 its knee stays 9 cm off the line from hip
// to ankle, at this 4.5 cm); the least move found in this many halvings;
// the ankle's way out from the hip tried as it is and, if that leaves the
// knee short, turned KNEE_TURN about the upright either way (going down a
// slope that way is up the hill, and the ground under the knee rises as
// fast as the knee does), a turned way taken only for KNEE_TIE m more; the
// way the leg was last moved on kept as long as it lifts the knee to its
// floor, and a turned one left for another only for KNEE_KEEP m more (else
// the leg flicks from way to way, pose to pose); and the leg no farther
// from how it lies than THROWN_DEAD_RATE brings it back by KNEE_END s
// before his fall ends (he lies as it ends: fall, f.to))
const KNEE_REACH = 0.995;
const KNEE_HALVES = 7;
const KNEE_TURN = Math.PI / 4;
const KNEE_TIE = 0.002;
const KNEE_KEEP = 0.01;
const KNEE_END = 0.04;
const THROWN_ARM_RATE = 16;
// (thrown up off the saddle at most this far over his path's own height, m)
const THROWN_HOP = 0.2;
// (his landing cushioned from THROWN_LAND[0] s before it to [1] s after)
const THROWN_LAND = [0.08, 0.05];
const THROWN_PUSH = 0.18;
const THROWN_RAISE = 0.25;
// (from as shown to the throw's keys by THROWN_IN s after he leaves the
// saddle, into his living pose over the last THROWN_OUT s; his pelvis' seat
// offset gone in THROWN_EASE s at least; the ground's tilt looked at
// THROWN_TILT m about him)
const THROWN_IN = 0.1;
const THROWN_OUT = 0.15;
// (thrown fast, his living pose posed again from this long before te, s: its
// eased parts settled before his arms go back to it, THROWN_LIFT)
const THROWN_LIVE = 0.1;
const THROWN_EASE = 0.06;
const THROWN_TILT = 0.35;
// (his root raised so that these bones are this high over the ground at
// least, m times his height: the pelvis, the chest, the shoulders, the head)
const THROWN_OFF = ['pelvis', 0.12, 'spine_03', 0.11, 'upperarm_l', 0.07, 'upperarm_r', 0.07, 'head', 0.1];
// A rider's fall (SkinnedHuman.fall, rideOff; s): his trunk turns to how he
// lies by `trunk` s after he touches the ground, his arms from arms[0] s
// to arms[1] s after; his legs' keys (layDown): [the way from the hip x out
// to their side, y up, z ahead, by when (s), the knee's way x out to their
// side, y, z, the length (of the leg's)]: the near one down, the far one out
// and up over the horse (and down from `down` s before he touches the
// ground); where they lie by `lie` of his time on the ground (and `into`
// s); his hands and feet no lower than `hand`, `foot` over the ground (m,
// the model's): the limb turned up for that `share` of the way at the hip or
// shoulder, the rest at the knee or elbow (liftOut); a leg, its hip to its
// foot, pointing no higher than `legUp` (rad) over the level as he rolls
// over onto his side while the horse is within its reach, `legLow` once out
// of it (keepDown: the far leg over the horse's back would stand straight
// up), unless it has to stay up out of the horse he fell from: each leg
// `horse` m off its body (legOut)
export const RIDE_FALL = {
  legUp: 0.7,
  legLow: 0.15,
  horse: 0.12,
  trunk: 0.1,
  arms: [0.05, 0],
  near: [0.35, -1, 0.1, 0.25, 0.3, 0, 1, 0.97],
  far: [1, 0.27, -0.18, 0.22, 0.2, 1, 0.4, 0.9],
  down: 0.1,
  lie: 0.5,
  into: 0.1,
  hand: 0.04,
  foot: 0.06,
  share: 0.7,
};
// (liftOut: a limb pointing this near the upright, as the sine of its tilt,
// is turned about the body's forward line, the more the nearer)
const LIFT_AXIS = 0.3;
// (fallen from the saddle: his elbows and knees turned up off the ground no
// faster than this, rad/s: jointLift)
const RIDE_JOINT_RATE = 14;
// (no more than this, rad; and only with his forward line this far off the
// upright, as the sine of its tilt)
const RIDE_JOINT_MOST = 2;
const RIDE_JOINT_LEVEL = 0.5;
// (fallen from the saddle or dead in his throw: his skull, gauge.js limbsOf's
// capsule (from his head bone SKULL_CAPSULE[0] m on along his neck,
// SKULL_CAPSULE[1] m round), no deeper in the ground than TRUNK_UP[0] m as
// he comes down (as he lies it is 4.9 cm at the deepest, and he lies as he
// did); his trunk turned up from his waist for it no more than TRUNK_UP[1]
// rad, changing no faster than TRUNK_UP[2] rad/s (slower, killed as he
// leaves the saddle on a slope, his head would go 6.6 cm in): trunkUp)
const SKULL_CAPSULE = [0.12, 0.12];
const TRUNK_UP = [0.05, 0.6, 8];
// (legOut's: a leg's hip, knee, ankle and ball, and where they are in the
// world)
const LEG_CHAIN = [['thigh_l', 'calf_l', 'foot_l', 'ball_l'], ['thigh_r', 'calf_r', 'foot_r', 'ball_r']];
// (deadLegOut's: a leg's bones as posed this frame)
const DL = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
// (deadLegOut's: held where it was or pushed out, moved on)
export const DEAD_LEG_UP = 2;
export const DEAD_LEG_ON = 1;
// (legFloors': each leg's lowest its ankle comes over its hip in the world
// this frame as it falls (Infinity: no bound), and its hip's height in the
// world; ankleOverHip's: the leg's length and its hip's height, and
// deadLegFall's thigh and calf as posed)
const FALL_LOW = new Float64Array(2);
const HIP_Y = new Float64Array(2);
const FL = { h: new THREE.Vector3(), a: new THREE.Vector3(), l: 0, hy: 0, q: [new THREE.Quaternion(), new THREE.Quaternion()] };
const LEGP = new Float64Array(12);
const SIDES = ['l', 'r'];
const THIGHS = ['thigh_l', 'thigh_r'];
const FEET = ['foot_l', 'foot_r'];
const UPPERARMS = ['upperarm_l', 'upperarm_r'];
const LOWERARMS = ['lowerarm_l', 'lowerarm_r'];
const CALVES = ['calf_l', 'calf_r'];
const HANDS = ['hand_l', 'hand_r'];
const LEG_LIMBS = ['leg_l', 'leg_r'];

// The ways of lying, in the soldier's own space (x his left, y up his body,
// z forward), the right and left as given for `mirror` 1 (-1 swaps them):
// - rho: his roll about his length, 0 on the back, PI on the face (a side:
//   one after a fall on the back, one after a fall on the face);
// - reach: how far from his feet his pelvis lands (m);
// - spine, head: bend forward, turn left, lean left (rad), over the three
//   spine bones and over the neck and head;
// - arm_l .. leg_r: where the wrist or ankle goes (`at`; with `ground`, on
//   the ground under it, that high above it), where the elbow or knee
//   points (`pole`, from the shoulder or hip), a hand on the ground with its
//   palm up (1) or down (-1), a foot pointed by `point` (rad) or set flat on
//   its sole.
export const LIE = [
  // on the back, the arms out, the right knee fallen out
  {
    rho: 0, reach: 0.45, spine: [-0.06, 0, 0.06], head: [-0.4, 0.45, 0.1],
    arm_l: { at: [0.62, 1.38, 0], pole: [0.1, -1, -0.4], ground: 0.04, palm: 1 },
    arm_r: { at: [-0.42, 0.98, 0], pole: [-1, 0, -0.4], ground: 0.04, palm: -1 },
    leg_l: { at: [0.26, 0.11, 0], pole: [0.6, 0, 1], ground: 0.075, point: 0.4 },
    leg_r: { at: [-0.25, 0.14, 0], pole: [-1, 0, 0.6], ground: 0.075, point: 0.5 },
  },
  // on the back, the right knee up, the left arm across the chest
  {
    rho: 0, reach: 0.4, spine: [0, 0.1, -0.05], head: [-0.35, -0.5, -0.1],
    arm_l: { at: [-0.19, 1.08, 0.08], pole: [0.6, -0.2, 0.6] },
    arm_r: { at: [-0.6, 1.22, 0], pole: [-0.3, -1, -0.4], ground: 0.04, palm: 1 },
    leg_l: { at: [0.24, 0.08, 0], pole: [0.6, 0, 1], ground: 0.075, point: 0.45 },
    leg_r: { at: [-0.12, 0.4, 0], pole: [0.25, 0.3, 1], ground: 0.085, flat: true },
  },
  // on the face, the head turned, the left knee drawn up to the side
  {
    rho: Math.PI, reach: 0.6, spine: [0, 0, 0.1], head: [0.25, 1.15, 0.2],
    arm_l: { at: [0.3, 1.62, 0], pole: [1, -0.3, 0.5], ground: 0.04, palm: -1 },
    arm_r: { at: [-0.26, 0.98, 0], pole: [-1, 0, -0.5], ground: 0.04, palm: 1 },
    leg_l: { at: [0.2, 0.32, 0], pole: [1, 0.3, 0.3], ground: 0.06, point: 0.6 },
    leg_r: { at: [-0.17, 0.1, 0], pole: [0, 0, 1], ground: 0.06, point: 1.2 },
  },
  // on the right side (rolled a little from the back, or from the face), the
  // knees bent, the lower arm forward by the head, the upper one before the
  // chest
  {
    rho: [1.4, 1.8], reach: 0.4, spine: [0.15, 0, 0], head: [0.15, -0.2, -0.6],
    arm_l: { at: [-0.2, 1.25, 0.28], pole: [0.8, -0.6, 0.2], ground: 0.04, palm: 1 },
    arm_r: { at: [-0.2, 1.62, 0.35], pole: [0.2, -0.4, 1], ground: 0.04, palm: -1 },
    leg_l: { at: [-0.1, 0.45, 0.35], pole: [-0.5, 0, 1], ground: 0.055, point: 0.5 },
    leg_r: { at: [-0.2, 0.2, 0.25], pole: [0, 0, 1], ground: 0.055, point: 0.5 },
  },
];

// A LIE's spine or head turn (bend forward, turn left, lean left) as Euler
// angles in the soldier's own space, mirrored by the sign of k, times |k|.
export function lieTurn(a, k, out = new THREE.Euler()) {
  return out.set(a[0] * Math.abs(k), a[1] * k, -a[2] * k, 'YXZ');
}

// Where the wrist or ankle of `limb` ('arm_l' .. 'leg_r', his own side) goes
// as he lies as `lie`, in his own space (`out`), on the ground under it or
// not as LIE gives it (for the model: lie.k times as far on a man lie.k times
// as tall); the LIE spec it comes from.
export function lieTarget(lie, limb, terrain, out) {
  const m = lie.mirror;
  const s = limb.endsWith('_l') ? 'l' : 'r';
  // (mirrored: this side as the other side's given)
  const spec = LIE[lie.variant][limb.slice(0, -1) + (m > 0 ? s : s === 'l' ? 'r' : 'l')];
  out.set(spec.at[0] * m, spec.at[1], spec.at[2]).multiplyScalar(lie.k);
  if (spec.ground !== undefined) onGround(out, spec.ground, lie, terrain);
  return spec;
}

// How high the pelvis lies over the ground (m) rolled by rho: its bone is
// nearer the back than the belly, half the hips' width from either side
// (the model's; `k` times as high for a man `k` times as tall, or broad).
export function lieHeight(rho, k = 1) {
  const c = Math.cos(rho);
  return k * Math.hypot(0.2 * Math.sin(rho), (c >= 0 ? 0.14 : 0.17) * c);
}

export class SkinnedHuman {
  // `props` draws the helmet (see props.js)
  constructor(spec, props) {
    const t = state.t;
    this.t = t;
    this.spec = spec;
    this.object = cloneSkinned(t.scene);
    this.bones = {};
    this.lod = [];
    this.object.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      const m = o.isSkinnedMesh && /_LOD(\d)$/.exec(o.name);
      if (m) this.lod[+m[1]] = o;
    });
    const outfit = outfitOf(spec);
    // (the mail look's long surcoat: its stiff hem would stand up off a
    // raised knee as he lies, Agent.lieOf)
    this.longSkirt = outfitList.get(outfit.key).includes('Surcoat');
    // (a cloth hood is a part of the outfit, other helmets are carried)
    if (!outfit.hood) this.addHelmet(spec, props);
    // beards: none, a moustache or a full beard; helmets and hoods hide the
    // hair, a coif the hair and the beard
    const hide = new Set();
    if (spec.beard !== 'full') hide.add('Beard');
    if (!spec.beard) hide.add('Moustache');
    if (this.helmet || outfit.hood) hide.add('Hair');
    if (outfit.coif) hide.add('Hair').add('Beard');
    const { material: mat, row } = soldierLook(props, spec, t.parts.map((name) => (hide.has(name) ? 1 : 0)), outfit.key);
    // the farthest level, made at run time (outfitGeometry)
    const far = outfitGeometry(outfit.key, FAR_LEVEL);
    if (far) this.lod[FAR_LEVEL] = lodMesh(this.lod[FAR_LEVEL - 1], far, mat, `Soldier_LOD${FAR_LEVEL}`);
    // the levels of detail share one skeleton: one bone update and one bone
    // texture per soldier
    const shared = this.lod[0].skeleton;
    this.lod.forEach((o, level) => {
      if (o.skeleton !== shared) o.bind(shared, o.bindMatrix);
      o.geometry = outfitGeometry(outfit.key, level) || o.geometry;
      o.material = mat;
      o.customDepthMaterial = mat.userData.depth;
      // shadows: cast by a lighter level (shadowStandIn, setLod)
      o.castShadow = false;
      o.receiveShadow = true;
      // a sphere that holds the body in any pose (arms up, lying dead), in
      // the mesh's own space: soldiers outside the view are not drawn
      o.boundingSphere = CULL_SPHERE;
    });
    // the bones in the soldier's own space, out of the scene, and in the
    // battle's bone texture
    this.space = ownSpaceSkeleton(this.object, this.lod);
    this.skeleton = shared;
    poolBones(props, shared, this.lod, row, spec.dirt || 0, spec.wear || 0);
    this.shadow = shadowStandIn(this.lod[this.lod.length - 1], mat, CULL_SPHERE);
    this.lodLevel = -1;
    this.setLod(0);
    this.frameNo = Math.floor(Math.random() * 4);
    this.pending = 0;
    // how many times he has been posed (poseAt: bench.js tells by it whether
    // a frame posed him); his trunk as he began his blow (holdTrunk), for
    // which of his actions
    this.poses = 0;
    this.held = null;
    this.heldFor = null;
    this.mixer = new THREE.AnimationMixer(this.space);
    this.actions = {};
    // his own way of standing, a little quicker or slower
    const idle = t.clips[spec.idle] ? spec.idle : t.idles[Math.floor(Math.random() * t.idles.length)];
    this.idleRate = 0.9 + Math.random() * 0.2;
    for (const k of LOCO) {
      const c = t.clips[k === 'idle' ? idle : k];
      if (!c) continue;
      const a = this.mixer.clipAction(c.clip);
      a.play();
      a.setEffectiveWeight(k === 'idle' ? 1 : 0);
      this.actions[k] = { action: a, clip: c, weight: k === 'idle' ? 1 : 0 };
    }
    this.phase = Math.random();
    this.idleTime = Math.random() * (this.actions.idle ? this.actions.idle.clip.dur : 1);
    // the bones pose() turns relatively, each with its value from the clips
    this.turned = [];
    for (const name of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head']) {
      this.turned.push(this.bones[name], this.bones[name].quaternion.clone());
    }
    this.hipYaw = 0;
    // the body in a blow (stage 4.6): the stance (stance.js), the bones of
    // the legs and the pelvis' place as the clips left them (pose: the legs'
    // IK and the pelvis moved are put back before the clips' next frame),
    // the clips' feet in the world, the body shown (Agent.bodyNow as the
    // stance takes it)
    this.legs = stanceState();
    this.legBones = ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'].map((n) => this.bones[n]);
    this.legKept = this.legBones.map(() => new THREE.Quaternion());
    this.pelvisKept = new THREE.Vector3();
    this.legsTouched = false;
    // thrown off his dying horse: his bones as shown as it died, his living
    // pose kept apart under them (thrown, thrownBack)
    this.thrownHeld = null;
    this.thrownKept = false;
    // (his root raised off the ground in his throw by his last pose, for
    // which throw: thrownRoot; his pelvis, hips and shoulders at rest in his
    // own space: restOwn; the bones a fall moves)
    this.thrownLift = 0;
    this.thrownLiftAt = NaN;
    this.rest = { done: false, pelvis: new THREE.Vector3(), hip: [new THREE.Vector3(), new THREE.Vector3()], shoulder: [new THREE.Vector3(), new THREE.Vector3()] };
    this.fallBones = null;
    this.clipFeet = [0, 1].map(() => ({ x: 0, y: 0, z: 0, q: new THREE.Quaternion(), flat: new THREE.Quaternion(), hip: new THREE.Vector3(), knee: new THREE.Vector3(), ankle: new THREE.Vector3() }));
    // (the clips' feet worked out only when a stance's pose needs them:
    // stanceUpdate's `fresh`, legsAndHips; whether they were this pose;
    // clipEager: every stance's pose, as a gauge reading them asks)
    this.clipFresh = false;
    this.clipEager = false;
    this.clipFeetFn = () => {
      this.clipFeetNow();
      this.clipFresh = true;
    };
    this.bodyShown = { yaw: 0, fwd: 0, side: 0, drop: 0 };
    this.rootInv = null;
    this.rootScale = 1;
    // (nearer the camera than the legs' IK as last posed; the ground under
    // the feet, made as first needed; the arms as shown (steadyArm), behind
    // where they go, catching up)
    this.legsNear = undefined;
    this.groundFn = null;
    this.armPrev = null;
    this.armBehind = false;
    this.armCatch = false;
    // (the poses so far; each elbow's way off its arm in his own space as
    // the IK last placed it, and in which pose: placeWrist)
    this.poseN = 0;
    this.poseDt = 0;
    // (and the time between them, s, the last ones weighed most (POSE_GAP_W;
    // NaN before the first): a fall's near or far, DEAD_NEAR)
    this.poseGap = NaN;
    this.elbowPrev = { l: { v: new THREE.Vector3(), n: -2 }, r: { v: new THREE.Vector3(), n: -2 } };
    // (the second hand's palm on its handle, its way in his own space, and
    // in which pose: secondRoll)
    this.handRoll = { v: new THREE.Vector3(), n: -2 };
    // grips: where a held item sits in each hand
    this.grip = {};
    for (const s of ['l', 'r']) {
      const g = new THREE.Object3D();
      g.position.copy(t.hands[s].grip);
      g.quaternion.copy(t.hands[s].gripQ);
      this.bones[`hand_${s}`].add(g);
      g.updateMatrix();
      this.grip[s] = g;
    }
    this.handPose = { l: 'relaxed', r: 'relaxed' };
    this.fingersAs = { l: null, r: null };
    // (and their own matrices worked out as fingers() turns them, not with
    // every pose of his skeleton: nothing else moves them)
    for (const name in this.bones) {
      if (!FINGER.test(name)) continue;
      const bone = this.bones[name];
      bone.updateMatrix();
      bone.matrixAutoUpdate = false;
    }
    // the arms' bones from the spine out (arms() works out their world
    // matrices), and each arm's upper, lower and hand
    this.armChain = ['l', 'r'].flatMap((s) => [`clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`].map((n) => this.bones[n]));
    this.armL = this.armChain.slice(1, 4);
    this.armR = this.armChain.slice(5, 8);
    // how far the second hand is on a two-handed weapon (0: hanging), and
    // where along it (secondHand)
    this.second = 0;
    this.secondAt = 0;
    this.shape(spec.stature || NEUTRAL);
  }

  // His build (stature.js), once. The space of his bones is his height times
  // the model's (so is the pose rig's root, Agent: its targets are where his
  // hands reach), the clips turn the bones and move the pelvis in it; his
  // meshes are drawn as they are in it (the rig's root, their parent, would
  // make them larger again). His neck bone is his head's size, the head on
  // it with it (the helmet on that), and a hood or a coif round both; his
  // collarbones longer or shorter, his arms out or in with them; his trunk
  // wider and deeper: the bind of its bones, the skin round them with every
  // garment layer on it alike, not the bones further out. What his hands
  // hold stays the size it is (their grips the other way); the lengths the
  // pose works with (of his limbs and his hands) are his own.
  shape(st) {
    const t = this.t;
    const b = this.bones;
    const k = st.height;
    this.k = k;
    this.legs.ankle = t.ankleY * k;
    // (his hands hang as far from his hips as the model's: hang)
    this.handsOut = handsOut(st);
    this.space.position.multiplyScalar(k);
    this.space.scale.multiplyScalar(k);
    this.object.scale.setScalar(1 / k);
    b.neck_01.scale.setScalar(st.head);
    this.limbs = {};
    for (const [name, limb] of Object.entries(t.limbs)) this.limbs[name] = { ...limb, a: limb.a * k, b: limb.b * k };
    this.hand = {};
    for (const s of ['l', 'r']) {
      b[`upperarm_${s}`].position.multiplyScalar(st.shoulders);
      this.grip[s].scale.setScalar(1 / k);
      this.grip[s].updateMatrix();
      const h = t.hands[s];
      this.hand[s] = { grip: h.grip.clone().multiplyScalar(k), back: h.back * k, side: h.side * k };
    }
    // (each soldier's own bind of the bones his build changes)
    const skeleton = this.skeleton;
    const inv = (skeleton.boneInverses = skeleton.boneInverses.slice());
    const widen = (name, f, axes) => {
      const i = skeleton.bones.indexOf(b[name]);
      if (f !== 1) inv[i] = scaledBind(inv[i], f, axes);
    };
    for (const g of t.girth) widen(g.bone, st[g.part], g.axes);
    for (const s of ['l', 'r']) widen(`clavicle_${s}`, st.shoulders, [Y]);
  }

  setLod(level) {
    if (level === this.lodLevel) return;
    this.lodLevel = level;
    this.lod.forEach((o, i) => (o.visible = i === level));
    // the shadow: the far level (10 %) up close, the farthest in the middle
    // (the shadow map has some 20 texels per metre); the farthest soldiers
    // cast none (each would be one more draw)
    this.shadow.geometry = this.lod[Math.min(Math.max(level + 1, 2), this.lod.length - 1)].geometry;
    this.shadow.visible = level < this.lod.length - 1;
  }

  addHelmet(spec, props) {
    // (a hood is of the wearer's own cloth)
    const fitted = helmetFor(spec.helmet, spec.helmet === 'hood' && spec.hood ? spec.hood : spec.team);
    if (fitted) {
      const m = props.add(fitted, itemMaterial());
      this.bones.head.add(m);
      m.userData.space = this.object;
      this.helmet = m;
      return;
    }
    const geo = helmetGeo(spec.helmet, spec.team);
    if (!geo) return;
    const fit = this.t.fit;
    const m = props.add(geo);
    // the procedural helmets are sized for a head whose hair is 0.12 m wide
    // (half) around (0, 0.19, 0) above the neck: scale and place them on
    // this head
    const hh = fit.hair_half || [0.08, 0.09, 0.1];
    const s = (Math.max(hh[0], hh[2] * 0.9) + 0.012) / 0.132;
    const c = new THREE.Vector3().fromArray(fit.hair_center || [0, 1.65, 0.04]);
    c.y -= hh[1] * 0.35;
    const local = c.applyMatrix4(this.t.headRestInv);
    const holder = new THREE.Object3D();
    holder.quaternion.copy(this.t.headRestQ).invert();
    holder.position.copy(local);
    m.scale.setScalar(s);
    m.position.set(0, -0.19 * s, 0);
    holder.add(m);
    this.bones.head.add(holder);
    m.userData.space = this.object;
    this.helmet = m;
  }

  // Move the pose rig's shoulders and hands to where this body's are, so that
  // the targets it produces are within reach.
  fitDriver(rig) {
    const t = this.t;
    const hipY = rig.hips.position.y;
    rig.armR.position.set(t.shoulder.r.x, t.shoulder.r.y - hipY, t.shoulder.r.z);
    rig.armL.position.set(t.shoulder.l.x, t.shoulder.l.y - hipY, t.shoulder.l.z);
    rig.shoulder.copy(rig.armR.position);
    rig.armLen = t.reach * 0.96;
    rig.handR.position.y = -rig.armLen;
    rig.handL.position.y = -rig.armLen;
  }

  attach(obj, side) {
    this.grip[side].add(obj);
    obj.position.set(0, 0, 0);
    obj.rotation.set(0, 0, 0);
    // (the hands are in the soldier's space: props.js places it in the world)
    obj.userData.space = this.object;
  }

  // ---- per frame ----------------------------------------------------------------------

  // the level of detail by the camera's distance (of the fallen too, who
  // are no longer posed: Battle.animateAgents); the distance squared
  updateLod(camera, pos) {
    const d2 = camera.position.distanceToSquared(pos);
    let level = 0;
    while (level < this.lod.length - 1 && d2 >= LOD_DIST[level] ** 2) level++;
    this.setLod(level);
    return d2;
  }

  // Whether he is to be posed this frame (posePending: Agent.animate), `dt`
  // on from the last: not, between the poses of the level of detail (the
  // time kept for the next).
  due(agent, dt) {
    const d2 = this.updateLod(agent.battle.camera, agent.pos);
    // animation level of detail: distant soldiers are posed less often
    this.pending += dt;
    const every = d2 < POSE_DIST[0] ** 2 ? 1 : d2 < POSE_DIST[1] ** 2 ? 2 : 4;
    // (a fall's first pose and its last, always: the first works out how he
    // will lie, and after the last he is not posed again)
    const must = !agent.alive && (!this.fallen || agent.fallT >= 1);
    if (dt > 0 && !must && this.frameNo++ % every !== 0) return false;
    // paused: the pose stays (nothing moves)
    if (dt === 0 && this.posedOnce && !must) return false;
    return true;
  }

  // Posed, on by the time since his last pose (due).
  posePending(agent) {
    this.posedOnce = true;
    const dt = this.pending;
    this.pending = 0;
    this.poseAt(agent, dt);
  }

  // Posed now, as he is this moment, whatever the level of detail of poses
  // would do, and nothing moved on (the clips, their weights, the eased
  // hands: dt 0). For a measurement of the pose at an exact moment of an
  // action (bench.js), which sets the action's time, poses and puts it back.
  poseNow(agent) {
    this.poseAt(agent, 0);
  }

  poseAt(agent, dt) {
    // Pose in the soldier's own space, where its bones are (see
    // ownSpaceSkeleton): the pose rig's root stands at the origin meanwhile,
    // so that everything the pose code reads of the rig is in that space too.
    const root = agent.rig.root;
    U.p.copy(root.position);
    U.q.copy(root.quaternion);
    U.toLocal.compose(U.p, U.q, U.one).invert();
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    this.pose(agent, dt);
    // (the time between his poses, this one's in after it: a fall's first
    // pose, made whatever the level of detail of poses would do (due), not
    // in the gap its near or far is decided by, layDown)
    if (dt > 0) this.poseGap = Number.isNaN(this.poseGap) ? dt : this.poseGap + POSE_GAP_W * (dt - this.poseGap);
    root.position.copy(U.p);
    root.quaternion.copy(U.q);
    posed(this.space, this.skeleton);
    this.poses++;
  }

  pose(agent, dt) {
    const r = agent.rig;
    const b = this.bones;
    this.poseN++;
    this.poseDt = dt;
    if (!agent.alive) {
      // (the clips stop where he died)
      this.fall(agent);
      this.fingers();
      return;
    }
    // (thrown off his dying horse: his bones as they were as it died, kept
    // over his living pose till he gets up: thrown; that pose back first)
    const thrown = agent.action.s === 'thrown';
    if (thrown || this.thrownKept) this.thrownBack(agent, thrown);
    // (thrown fast, his living pose is not looked at until THROWN_LIVE s
    // before he is on his hands and knees: not posed till then)
    if (thrown && !agent.throwPlan.slow && agent.throwPlan.now < agent.throwPlan.te - THROWN_LIVE) {
      this.thrown(agent, dt, false);
      this.fingers();
      return;
    }
    // The bones turned below on top of the clips are put back as the clips
    // left them first: the mixer only sets a bone whose clip value changed,
    // and the turns would otherwise add up.
    const turned = this.turned;
    for (let i = 0; i < turned.length; i += 2) turned[i].quaternion.copy(turned[i + 1]);
    const legs = this.legBones;
    if (this.legsTouched) {
      for (let i = 0; i < legs.length; i++) legs[i].quaternion.copy(this.legKept[i]);
      b.pelvis.position.copy(this.pelvisKept);
      this.legsTouched = false;
    }
    this.locomotion(agent, dt);
    for (let i = 0; i < turned.length; i += 2) turned[i + 1].copy(turned[i].quaternion);
    // (in a blow the legs and the pelvis' place too: blowing)
    const blowing = !agent.horse && this.blowing(agent);
    // (mounted mid-blow: his stance over, its feet not kept for when he
    // is next on foot, as the low graphics' rig ends it: Agent.lowBody)
    if (agent.horse && this.legs.on) {
      this.legs.on = false;
      this.legs.w = 0;
    }
    if (blowing) {
      for (let i = 0; i < legs.length; i++) this.legKept[i].copy(legs[i].quaternion);
      this.pelvisKept.copy(b.pelvis.position);
      this.legsTouched = true;
    }
    b.pelvis.updateWorldMatrix(true, false);
    const rootQ = r.root.getWorldQuaternion(U.rootQ);
    // (his trunk as the clips pose it as he begins a blow, kept for it:
    // shoulderAt)
    const id = agent.action.id;
    if (!this.held || (agent._pose && agent._pose.steady > 0 && id !== undefined && this.heldFor !== id)) {
      this.holdTrunk(agent);
      this.heldFor = id;
    }

    // hips turn towards the walking direction (and an archer's in the
    // saddle towards his aim, Agent.seatTurn); the torso follows the aim;
    // in a blow they turn and move with it (legsAndHips)
    const extra = blowing ? this.legsAndHips(agent, dt, rootQ) : 0;
    const hipYaw = this.hipYaw + (agent.seatTurn || 0) + extra;
    if (Math.abs(hipYaw) > 1e-3) rotateWorld(b.pelvis, worldRot(rootQ, U.a.setFromAxisAngle(Y, hipYaw), U.inc));
    // (the legs: held by the IK in the stance; else on the clips' way as
    // they were, his pelvis turned on top of them)
    const ik = blowing && this.legs.on && this.legs.ik && this.legs.w > 0;
    if (blowing && extra && !ik) {
      U.a.setFromAxisAngle(Y, -extra);
      for (let i = 0; i < 8; i += 4) rotateWorld(legs[i], worldRot(rootQ, U.a, U.inc));
    }
    if (agent.horse) this.ride(rootQ, agent.horse.rig, U.toLocal);
    const torsoQ = U.a.copy(r.torso.quaternion).premultiply(U.b.setFromAxisAngle(Y, -hipYaw));
    const step = U.c.identity().slerp(torsoQ, 1 / 3);
    const inc = worldRot(rootQ, step, U.inc);
    rotateWorld(b.spine_01, inc);
    rotateWorld(b.spine_02, inc);
    rotateWorld(b.spine_03, inc);
    // look up and down
    const torsoWorld = U.d.copy(rootQ).multiply(r.torso.quaternion);
    const half = U.c.identity().slerp(r.neck.quaternion, 0.5);
    const neckInc = worldRot(torsoWorld, half, U.inc);
    rotateWorld(b.neck_01, neckInc);
    rotateWorld(b.head, neckInc);
    if (ik) this.standLegs();
    this.arms(agent, rootQ, dt);
    if (thrown) this.thrown(agent, dt);
    this.fingers();
  }

  // A rider thrown off his dying horse (Agent.killHorse; falls.js planThrow
  // has his path and its moments: ts he leaves the saddle, tl he lands (slid
  // off: on his knee), te on his hands and knees (slid off: he begins to get
  // up), THROW.time up): his frame and pelvis `tt` s into it, the pose's
  // alone (nothing of it read back). Over the horse's shoulder into the air
  // pitched forward, head first, his near shoulder (the side he goes to, n)
  // down by the landing, flat on that side a moment after, rolled onto his
  // hands and knees as he slides to rest, kneeling up, up; slid off it,
  // leaning out over its side, upright on his knee, up (THROWN_FRAME). His
  // pelvis on his path (falls.js throwAt; in the air as high as the plan has
  // it, throwY), off it as it was in the saddle until he leaves it (S:
  // Agent's throwStart, taken as the throw began), on the ground as high as
  // he lies on his side, kneels and stands (thrownHeight); the root about
  // the pelvis as the pose has it (thrownPivot), up by as much as keeps his
  // trunk and head off the ground (thrownLift, his last pose's).
  thrownRoot(agent, root, tt, p) {
    const S = agent.throwStart;
    const terrain = agent.battle.terrain;
    if (this.thrownLiftAt !== p.at) {
      this.thrownLiftAt = p.at;
      this.thrownLift = 0;
    }
    let y = this.thrownY(p, tt, S, terrain);
    // (his landing cushioned: from THROWN_LAND[0] s before it to [1] s after
    // it eased from the air's height and speed onto the ground's)
    if (!p.slow && tt > p.tl - THROWN_LAND[0] && tt < p.tl + THROWN_LAND[1]) {
      const a = p.tl - THROWN_LAND[0];
      const d = THROWN_LAND[0] + THROWN_LAND[1];
      const y0 = this.thrownY(p, a, S, terrain);
      const v0 = (y0 - this.thrownY(p, a - THROWN_DV, S, terrain)) / THROWN_DV;
      y = cushion(y0, v0, this.thrownY(p, p.tl + THROWN_LAND[1], S, terrain), d, (tt - a) / d);
    }
    const at = throwAt(p, tt, TH.at);
    const e = 1 - smoothstep(S.tc, Math.max(p.ts, S.tc + THROWN_EASE), tt);
    const P = TH.P.set(at.x + (S.dx + S.vx * (tt - S.tc)) * e, y, at.z + (S.dz + S.vz * (tt - S.tc)) * e);
    const q = this.thrownFrame(p, tt, S, root.quaternion, terrain, at.x, at.z);
    root.position.copy(this.thrownPivot(p, tt, S, TH.pivot)).applyQuaternion(q).negate().add(P);
    root.position.y += this.thrownLift;
  }

  // (his pelvis' height `tt` s into his throw: in the saddle and in the air
  // as the plan has it (throwY: off his path as he sat until he leaves the
  // saddle), thrown up off the saddle over the horse's back as it rolls away
  // (up THROWN_HOP m at a third of the way through the air, the landing as
  // planned); on the ground, thrownHeight)
  thrownY(p, tt, S, terrain) {
    const at = throwAt(p, tt, TH.at);
    if (tt > p.tl) return terrain.heightAt(at.x, at.z) + this.thrownHeight(p, tt);
    const e = 1 - smoothstep(S.tc, Math.max(p.ts, S.tc + THROWN_EASE), tt);
    let y = throwY(p, tt, terrain, at.x, at.z) + (S.dy + S.vy * (tt - S.tc)) * e;
    if (!p.slow && tt > p.ts) {
      const x = (tt - p.ts) / (p.tl - p.ts);
      y += THROWN_HOP * 6.75 * x * (1 - x) * (1 - x);
    }
    return y;
  }

  // (his pelvis over the ground on it, `tt` s into his throw, from his
  // landing on: THROWN_HIGH's keys, kneeling as high as his thigh over his
  // knee, standing as the clips have it)
  thrownHeight(p, tt) {
    const k = this.k;
    const kneel = this.kneelHigh();
    const stand = this.t.pelvisY * k;
    const K = THROWN_HIGH[p.slow ? 1 : 0];
    let a = momentOf(p, K[0]);
    let va = highOf(K[0], k, kneel, stand, p);
    for (let i = 1; i < K.length; i++) {
      const b = momentOf(p, K[i]);
      const vb = highOf(K[i], k, kneel, stand, p);
      if (tt < b) return va + (vb - va) * smoothstep(a, b, tt);
      a = b;
      va = vb;
    }
    return va;
  }

  // (his pelvis over the ground as he kneels: his thigh upright over his
  // knee, THROWN_KNEE m up)
  kneelHigh() {
    return THROWN_KNEE * this.k + this.limbs.leg_l.a + THROWN_HIP * this.k;
  }

  // His frame `tt` s into his throw (into `out`): THROWN_FRAME's keys
  // (throwFrame).
  thrownFrame(p, tt, S, out, terrain, x, z) {
    return throwFrame(THROWN_FRAME[p.slow ? 1 : 0], p, tt, S, out, terrain, x, z, THROWN_GROUND_HELD);
  }

  // (the point of his own space his root turns about, `tt` s into his
  // throw: his pelvis as shown as it began, at rest as the throw poses him,
  // over his feet as he stands)
  thrownPivot(p, tt, S, out) {
    const wIn = smoothstep(S.tc, p.ts + THROWN_IN, tt);
    const wOut = smoothstep(THROW.time - THROWN_OUT, THROW.time, tt);
    out.lerpVectors(S.pivot, this.restOwn().pelvis, wIn);
    return out.lerp(TH.v1.set(0, this.t.pelvisY * this.k, 0), wOut);
  }

  // (his pelvis, hips and shoulders at rest in his own space: once)
  restOwn() {
    const R = this.rest;
    if (R.done) return R;
    const b = this.bones;
    const bones = this.thrownBones();
    const keep = bones.map((o) => o.quaternion.clone());
    const pelvis = b.pelvis.position.clone();
    bones.forEach((o, i) => o.quaternion.copy(this.t.fallRest[i]));
    b.pelvis.position.copy(this.t.pelvisRest);
    this.space.updateMatrixWorld(true);
    R.pelvis.setFromMatrixPosition(b.pelvis.matrixWorld);
    for (let i = 0; i < 2; i++) {
      R.hip[i].setFromMatrixPosition(b[THIGHS[i]].matrixWorld);
      R.shoulder[i].setFromMatrixPosition(b[UPPERARMS[i]].matrixWorld);
    }
    bones.forEach((o, i) => o.quaternion.copy(keep[i]));
    b.pelvis.position.copy(pelvis);
    this.space.updateMatrixWorld(true);
    R.done = true;
    return R;
  }

  // (FALL_BONES, once)
  thrownBones() {
    return this.fallBones || (this.fallBones = FALL_BONES.map((n) => this.bones[n]));
  }

  // His body thrown (the frame and the pelvis: thrownRoot): from as shown as
  // the throw began (thrownHeld.held: taken at his first pose since,
  // thrownBack) into the throw's keys (THROWN_POSE: braced over the horse's
  // neck as it brakes, in the air his arms out ahead to the ground and his
  // legs trailing (out of the stirrups, each out of the dying horse:
  // legOut), on his side as he lands), onto his hands and knees as he
  // slides to rest (each knee, ankle and hand planted on the ground: the
  // legs' and arms' IK), kneeling up, a foot forward, up onto it, the other
  // beside it: on his feet as the clips have them (his living pose, as
  // pose() has it, kept apart: thrownHeld.live). Slid off it, onto his near
  // knee, his far foot forward, and up. His trunk and head kept off the
  // ground (thrownLift: his root raised), his hands and feet (liftOut); his
  // shield on his left forearm, what he holds in his hands (thrownItems).
  thrown(agent, dt, live = true) {
    const H = this.thrownHeld;
    const p = agent.throwPlan;
    const S = agent.throwStart;
    const tt = Math.min(THROW.time, p.now);
    const b = this.bones;
    const n = p.side;
    const T = THROW.time;
    const bones = H.bones;
    // (the living pose of this frame kept; its feet and knees in his own
    // space: he gets up onto them; not posed this frame (pose), as it was)
    if (live) {
      H.liveAt = H.at;
      for (let i = 0; i < bones.length; i++) H.live[i].copy(bones[i].quaternion);
      H.pelvisLive.copy(b.pelvis.position);
      refresh(b.pelvis);
      for (let i = 0; i < 2; i++) {
        const c = LEG_CHAIN[i];
        refresh(b[c[0]]);
        refresh(b[c[1]]);
        refresh(b[c[2]]);
        H.liveKnee[i].setFromMatrixPosition(b[c[1]].matrixWorld);
        H.liveFoot[i].setFromMatrixPosition(b[c[2]].matrixWorld);
        worldQuat(b[c[2]], H.liveFootQ[i]);
        // (the arms as arms() left them, their matrices fresh)
        const [, lower, hand] = i ? this.armR : this.armL;
        H.liveElbow[i].setFromMatrixPosition(lower.matrixWorld);
        H.liveWrist[i].setFromMatrixPosition(hand.matrixWorld);
        worldQuat(hand, H.liveHand[i]);
      }
    }
    const wIn = smoothstep(S.tc, p.ts + THROWN_IN, tt);
    const wOut = smoothstep(T - THROWN_OUT, T, tt);
    // the trunk: the rest pose bent as the keys have it, eased from as shown
    // and into the living pose
    const rest = this.t.fallRest;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(rest[i]);
    b.pelvis.position.copy(this.t.pelvisRest);
    refresh(b.pelvis);
    this.thrownBend(p, tt, n);
    for (let i = 0; i < TRUNK; i++) {
      const q = bones[i].quaternion;
      TH.kq.copy(q);
      q.slerpQuaternions(H.held[i], TH.kq, wIn).slerp(H.live[i], wOut);
    }
    b.pelvis.position.lerpVectors(H.pelvisHeld, this.t.pelvisRest, wIn).lerp(H.pelvisLive, wOut);
    for (let i = 0; i < TRUNK; i++) refresh(bones[i]);
    // his root up off the ground as far as his trunk and head need
    this.thrownLiftUp(agent);
    // where his knees, ankles and hands are planted, and where he will stand
    this.thrownPlants(agent, p);
    // the arms and the legs (his hands turned as they live only once off
    // the ground: what they hold lifted clear first, THROWN_HAND_LATE)
    H.handTurn = smoothstep(p.te + THROWN_LIFT[0] + THROWN_HAND_LATE, p.te + THROWN_LIFT[1], tt);
    for (let i = 0; i < 2; i++) this.thrownArm(agent, p, tt, i, n, wIn);
    for (let i = 0; i < 2; i++) this.thrownLeg(agent, p, tt, i, n, wOut);
    // each leg out of the dying horse as he leaves it (falls.js
    // legOutOfHorse: turned up about the hip as far as that takes), the turn
    // coming and going no faster than THROWN_LEG_OUT rad/s
    // (and swung round about the hip out of the trunks by his path from his
    // leaving the saddle till he is on his hands and knees: legOffTrunks)
    const near = tt < p.tl + THROWN_NEAR;
    const trunks = H.trunks.length > 0 && tt > p.ts && tt < p.te;
    if (near) horseFrame(p, tt, agent.battle.terrain);
    if (near || trunks) b.pelvis.updateWorldMatrix(true, false);
    for (let i = 0; i < 2; i++) {
      const thigh = b[THIGHS[i]];
      TH.kq.copy(thigh.quaternion);
      const need = TH.q.identity();
      if (near || trunks) {
        refresh(thigh);
        // (the horse's say the last)
        if (trunks) this.legOffTrunks(i, H.trunks);
        if (near) this.legOut(p, tt, i, H.legs0[i], true);
        need.copy(thigh.quaternion).multiply(TH.q1.copy(TH.kq).invert());
      }
      const c = H.legC[i];
      if (dt > 0) c.rotateTowards(need, THROWN_LEG_OUT * dt);
      thigh.quaternion.copy(c).multiply(TH.kq);
      refresh(thigh);
    }
    // (his arms and hands turning no faster than THROWN_ARM_RATE from his
    // last pose: no snap as a hand leaves the ground, nor as it turns to
    // lie on it; his legs too until he lands)
    const A = H.arms;
    if (H.armsAt !== p.at) {
      H.armsAt = p.at;
      for (let i = 0; i < A.length; i++) A[i].copy(H.held[H.armIndex[i]]);
    }
    if (dt > 0) {
      const n = tt < p.tl ? A.length : 6;
      for (let i = 0; i < n; i++) {
        const o = H.bones[H.armIndex[i]];
        o.quaternion.copy(A[i].rotateTowards(o.quaternion, THROWN_ARM_RATE * dt));
      }
    }
    // his elbows and knees THROWN_JOINT m over the ground at least, each
    // limb swung up about the line from its shoulder or hip to its wrist or
    // ankle (those kept where they are)
    const k = this.k;
    for (let i = 0; i < 2; i++) {
      this.jointUp(agent, b[UPPERARMS[i]], b[LOWERARMS[i]], b[HANDS[i]], THROWN_JOINT * k, i, THROWN_SWING_MOST[0], dt);
      this.jointUp(agent, b[THIGHS[i]], b[CALVES[i]], b[FEET[i]], THROWN_JOINT * k, 2 + i, THROWN_SWING_MOST[1], dt);
    }
    // his hands and feet off the ground where they are not planted (their
    // matrices fresh from jointUp); a hand on its way to where it is planted
    // or up off it flat (not a fist: handDown) only THROWN_HAND_CLEAR over
    // it (under its wrist there: not lifted against its way down)
    const plant = !p.slow && tt > p.tl + THROWN_SIDE[1] && tt < p.te + THROWN_LIFT[1];
    const bow = !!(agent.weapon && agent.weapon.cls === 'bow');
    for (let i = 0; i < 2; i++) {
      const hc = (plant && (i === 0 || bow) ? THROWN_HAND_CLEAR : RIDE_FALL.hand) * k;
      if (H.footFree[i] && this.liftOut(agent, b[THIGHS[i]], b[FEET[i]], RIDE_FALL.foot * k, i, RIDE_FALL.share, true)) {
        refresh(b[CALVES[i]]);
        refresh(b[FEET[i]]);
        this.liftOut(agent, b[CALVES[i]], b[FEET[i]], RIDE_FALL.foot * k, i, 1, true);
      }
      if (H.handFree[i] && this.liftOut(agent, b[UPPERARMS[i]], b[HANDS[i]], hc, i, RIDE_FALL.share, true)) {
        refresh(b[LOWERARMS[i]]);
        refresh(b[HANDS[i]]);
        this.liftOut(agent, b[LOWERARMS[i]], b[HANDS[i]], hc, i, 1, true);
      }
    }
    for (let i = 0; i < A.length; i++) A[i].copy(H.bones[H.armIndex[i]].quaternion);
    this.thrownItems(agent, p, tt, wOut, dt);
    this.thrownKept = true;
  }

  // (a limb's middle joint (`lower`'s origin) kept `clear` m over the ground
  // under it: the limb (from `upper`) turned about the line from its root to
  // its end (`upper`'s origin to `end`'s) no farther than lifts the joint
  // so, at most to its highest and `most` rad, the turn (H.swing[slot])
  // changing no faster than THROWN_SWING rad/s (`dt` s since); its end
  // where it was, the end's turn kept; his own space, U his root)
  jointUp(agent, upper, lower, end, clear, slot, most, dt) {
    const H = this.thrownHeld;
    // (from its parent: a clavicle turned with the arm since it was last
    // refreshed)
    refresh(upper.parent);
    refresh(upper);
    refresh(lower);
    refresh(end);
    const j = JU.j.setFromMatrixPosition(lower.matrixWorld);
    const w = JU.w.copy(j).applyQuaternion(U.q).add(U.p);
    const need = agent.battle.terrain.heightAt(w.x, w.z) + clear - w.y;
    const last = H.swing[slot];
    if (need <= 0 && last === 0) return;
    const a = JU.a.setFromMatrixPosition(upper.matrixWorld);
    const n = JU.n.setFromMatrixPosition(end.matrixWorld).sub(a);
    const len = n.length();
    const u = JU.u.copy(j).sub(a);
    u.addScaledVector(n, len > 1e-6 ? -u.dot(n) / (len * len) : 0);
    const rho = u.length();
    if (len < 1e-6 || rho < 1e-4) {
      H.swing[slot] = 0;
      return;
    }
    n.divideScalar(len);
    u.divideScalar(rho);
    let th = 0;
    if (need > 0) {
      const v = JU.v.crossVectors(n, u);
      // (the world's up in his own space: how high the joint goes as it
      // swings)
      const up = JU.up.set(0, 1, 0).applyQuaternion(JU.q.copy(U.q).invert());
      const uy = u.dot(up);
      const vy = v.dot(up);
      const A = Math.hypot(uy, vy);
      if (A > 1e-6) {
        const best = Math.atan2(vy, uy);
        const alpha = Math.acos(clamp((uy + need / rho) / A, -1, 1));
        th = best >= 0 ? Math.max(0, best - alpha) : Math.min(0, best + alpha);
      }
    }
    th = clamp(th, -most, most);
    if (dt > 0) th = last + clamp(th - last, -THROWN_SWING * dt, THROWN_SWING * dt);
    H.swing[slot] = th;
    if (th === 0) return;
    worldQuat(end, JU.q);
    rotateWorld(upper, JU.r.setFromAxisAngle(n, th));
    refresh(lower);
    setWorldQuat(end, JU.q);
  }

  // (the spine, neck and head bent as THROWN_POSE's keys have them `tt` s
  // into the throw: the rest pose's bones turned, rotateWorld)
  thrownBend(p, tt, n) {
    const b = this.bones;
    const s = TH.bend;
    const h = TH.head;
    thrownMix(p, tt, 'spine', s);
    thrownMix(p, tt, 'head', h);
    for (let i = 1; i < 4; i++) rotateWorld(b[FALL_BONES[i]], U.a.setFromEuler(lieTurn(s, n / 3, U.e)));
    for (let i = 4; i < 6; i++) rotateWorld(b[FALL_BONES[i]], U.a.setFromEuler(lieTurn(h, n / 2, U.e)));
  }

  // (his root raised by as much as keeps his pelvis, chest, shoulders and
  // head THROWN_OFF m (times his height) over the ground, eased: the
  // pose's root, U, and kept for his root's next frames, thrownLift)
  thrownLiftUp(agent) {
    const terrain = agent.battle.terrain;
    const b = this.bones;
    const k = this.k;
    refresh(b.clavicle_l);
    refresh(b.clavicle_r);
    refresh(b.upperarm_l);
    refresh(b.upperarm_r);
    let need = -Infinity;
    for (let i = 0; i < THROWN_OFF.length; i += 2) {
      const v = TH.v1.setFromMatrixPosition(b[THROWN_OFF[i]].matrixWorld).applyQuaternion(U.q).add(U.p);
      need = Math.max(need, terrain.heightAt(v.x, v.z) + THROWN_OFF[i + 1] * k - (v.y - this.thrownLift));
    }
    need = Math.max(0, need);
    const d = need - this.thrownLift;
    this.thrownLift = need;
    if (d !== 0) {
      U.p.y += d;
      U.toLocal.compose(U.p, U.q, U.one).invert();
    }
  }

  // (once a throw: where his knees, ankles and hands are planted as he is on
  // his hands and knees (slid off: his near knee and ankle, his far foot),
  // in the world, from his frame and his pelvis at that moment; and his
  // way; then, each pose, where his feet will be as he stands: his living
  // pose's on his last place)
  thrownPlants(agent, p) {
    const H = this.thrownHeld;
    const L = H.plant;
    const terrain = agent.battle.terrain;
    const k = this.k;
    const R = this.restOwn();
    if (L.at !== p.at) {
      L.at = p.at;
      const t = p.slow ? p.tl : p.te;
      const at = throwAt(p, t, TH.at);
      const q = this.thrownFrame(p, t + 1e-9, agent.throwStart, TH.q, terrain, at.x, at.z);
      L.x = at.x;
      L.z = at.z;
      const fx = p.fx;
      const fz = p.fz;
      for (let i = 0; i < 2; i++) {
        const hip = TH.v1.copy(R.hip[i]).sub(R.pelvis).applyQuaternion(q);
        const kx = at.x + hip.x;
        const kz = at.z + hip.z;
        L.knee[i].set(kx, terrain.heightAt(kx, kz) + THROWN_KNEE * k, kz);
        const back = THROWN_SHIN * this.limbs.leg_l.b;
        const ax = kx - fx * back;
        const az = kz - fz * back;
        L.ankle[i].set(ax, terrain.heightAt(ax, az) + THROWN_ANKLE * k, az);
        // (the hands under the shoulders, as far ahead as bends the arms a
        // little: THROWN_REACH of their length)
        const sh = TH.v1.copy(R.shoulder[i]).sub(R.pelvis).applyQuaternion(q);
        const up = THROWN_HAND[i === 1 ? 2 : 1] * k;
        const sx = at.x + sh.x;
        const sz = at.z + sh.z;
        const drop = terrain.heightAt(at.x, at.z) + this.thrownHeight(p, t + 1e-9) + sh.y - terrain.heightAt(sx, sz) - up;
        const reach = THROWN_REACH * (this.limbs.arm_l.a + this.limbs.arm_l.b);
        const ahead = Math.max(THROWN_HAND[0] * k, Math.sqrt(Math.max(0, reach * reach - drop * drop)));
        const hx = sx + fx * ahead;
        const hz = sz + fz * ahead;
        L.hand[i].set(hx, terrain.heightAt(hx, hz) + up, hz);
      }
    }
    // (his last place, his frame there; his living pose's feet on it)
    const end = throwAt(p, THROW.time, TH.at);
    const ey = terrain.heightAt(end.x, end.z);
    const q = TH.q.setFromAxisAngle(Y, Math.atan2(p.fx, p.fz));
    for (let i = 0; i < 2; i++) {
      const f = L.foot[i].copy(H.liveFoot[i]).applyQuaternion(q);
      f.x += end.x;
      f.z += end.z;
      L.footY[i] = f.y + ey;
      f.y = terrain.heightAt(f.x, f.z) + this.t.ankleY * k;
    }
  }

  // (a thrown arm, `i` 0 his left: thrown, its wrist as THROWN_POSE's keys
  // have it (braced, in the air, as he lands), then on the ground where
  // thrownPlants has it, the elbow bent towards the keys' pole, its hand as
  // shown on the forearm, on the ground flat or on its knuckles round what
  // it holds; then as he lives (after his hands leave the ground; slid off:
  // from as shown on); from as shown as the throw began, by `wIn`)
  thrownArm(agent, p, tt, i, n, wIn) {
    const H = this.thrownHeld;
    const bones = H.bones;
    const j0 = 6 + 4 * i;
    H.handFree[i] = true;
    if (p.slow) {
      const w = smoothstep(agent.throwStart.tc, p.tl - THROWN_IN, tt);
      for (let j = j0; j < j0 + 4; j++) bones[j].quaternion.slerpQuaternions(H.held[j], H.live[j], w);
      return;
    }
    const near = (i ? -1 : 1) === n;
    const [upper, lower, hand] = i ? this.armR : this.armL;
    const live = smoothstep(p.te + THROWN_LIFT[0], p.te + THROWN_LIFT[1], tt);
    if (live < 1) {
      const a3 = smoothstep(p.tl + THROWN_SIDE[1], p.te - THROWN_SIDE[2], tt);
      thrownLimb(p, tt, near ? (i === 0 && H.shieldOn ? 'arm_s' : 'arm_n') : 'arm_f', n, this.k, TH.tgt, TH.pole);
      if (a3 > 0) {
        const at = this.plantAt(agent, p, tt, H.plant.hand[i], TH.v2).applyMatrix4(U.toLocal);
        TH.tgt.lerp(at, a3);
        TH.pole.lerp(TH.v3.set((i ? -1 : 1) * THROWN_ELBOW[0], THROWN_ELBOW[1], THROWN_ELBOW[2]), a3);
        if (a3 > 0.999 && tt < p.te + THROWN_LIFT[0]) H.handFree[i] = false;
      }
      refresh(bones[j0]);
      refresh(upper);
      // (pushing off the ground: up off where it was planted)
      if (a3 > 0 && tt > p.te + THROWN_HOLD) {
        const up = TH.v4.set(0, 1, 0).applyQuaternion(TH.q3.copy(U.q).invert());
        TH.tgt.addScaledVector(up, THROWN_RAISE * this.k * smoothstep(p.te + THROWN_HOLD, p.te + THROWN_HOLD + THROWN_PUSH, tt));
      }
      TH.pole.add(TH.v1.setFromMatrixPosition(upper.matrixWorld));
      // (back to his living arm: its wrist there, its elbow that way off
      // the line from the shoulder to the wrist, if it bends)
      if (live > 0) {
        TH.tgt.lerp(H.liveWrist[i], live);
        const sh = TH.v5.setFromMatrixPosition(upper.matrixWorld);
        const mid = TH.v6.copy(sh).add(H.liveWrist[i]).multiplyScalar(0.5);
        const off = TH.v7.copy(H.liveElbow[i]).sub(mid);
        const l = off.length();
        if (l > THROWN_BEND) TH.pole.lerp(off.multiplyScalar(0.5 / l).add(mid), live);
      }
      // (a fist on its way to the ground or up off it no lower than
      // THROWN_FIST_CLEAR over it: what it holds not swept through the
      // ground as he rolls onto it)
      if (a3 > 0 && i === 1 && !(agent.weapon && agent.weapon.cls === 'bow')) {
        const w = TH.v2.copy(TH.tgt).applyQuaternion(U.q).add(U.p);
        const floor = agent.battle.terrain.heightAt(w.x, w.z) + THROWN_FIST_CLEAR * this.k;
        if (w.y < floor) {
          w.y = floor;
          TH.tgt.copy(w).applyMatrix4(U.toLocal);
        }
      }
      solveLimb(upper, lower, hand, this.limbs[i ? 'arm_r' : 'arm_l'], TH.tgt, TH.pole, true);
      hand.quaternion.copy(H.held[j0 + 3]);
      refresh(hand);
      // (the hand turned as it lives only once it is off the ground: what
      // it holds lifted clear first, not swung round through it)
      const turn = H.handTurn;
      if (a3 > 0 || turn > 0) {
        const q = worldQuat(hand, TH.q4);
        if (a3 > 0) q.slerp(this.handDown(agent, i, p, TH.q), a3);
        if (turn > 0) q.slerp(H.liveHand[i], turn);
        setWorldQuat(hand, q);
      }
    }
    // (from as shown as the throw began; the last of the way into the living
    // arm turned bone by bone, the hand as it turns)
    const last = smoothstep(THROWN_LAST, 1, live);
    const lastHand = p.slow ? last : smoothstep(THROWN_LAST, 1, H.handTurn);
    for (let j = j0; j < j0 + 4; j++) {
      const q = bones[j].quaternion;
      TH.kq.copy(q);
      q.slerpQuaternions(H.held[j], TH.kq, wIn).slerp(H.live[j], j === j0 + 3 ? lastHand : last);
    }
  }

  // (a hand on the ground, `i` 0 his left, into `out` (his own space): flat,
  // its fingers his way; holding his weapon, a fist on its knuckles, what
  // it holds along the ground out and forward)
  handDown(agent, i, p, out) {
    const s = SIDES[i];
    const inv = TH.q3.copy(U.q).invert();
    const f = TH.v4.set(p.fx, 0, p.fz).applyQuaternion(inv);
    const up = TH.v5.set(0, 1, 0).applyQuaternion(inv);
    if (i === 1 && !(agent.weapon && agent.weapon.cls === 'bow')) {
      // (a fist on its knuckles: its length down, its knuckles out and on)
      const len = TH.v6.copy(up).multiplyScalar(-1).addScaledVector(f, THROWN_FIST).normalize();
      const out2 = TH.v7.crossVectors(up, f).multiplyScalar(-1).addScaledVector(f, THROWN_BLADE).normalize();
      out2.addScaledVector(len, -out2.dot(len)).normalize();
      return this.handFrame(s, len, out2, out);
    }
    // (flat: its length his way, its palm down)
    const len = TH.v6.copy(f).addScaledVector(up, -f.dot(up)).normalize();
    const knuck = s === 'r' ? TH.v7.crossVectors(len, up) : TH.v7.crossVectors(up, len);
    return this.handFrame(s, len, knuck.normalize(), out);
  }

  // (a point planted on the ground at the moment he is on his hands and
  // knees (`src`, the world's), as it is `tt` s into the throw: on with his
  // body sliding to rest before then, as high over the ground there; into
  // `out`)
  plantAt(agent, p, tt, src, out) {
    const terrain = agent.battle.terrain;
    const L = this.thrownHeld.plant;
    const at = throwAt(p, Math.min(tt, p.slow ? p.tl : p.te), TH.at);
    const up = src.y - terrain.heightAt(src.x, src.z);
    out.set(src.x + at.x - L.x, 0, src.z + at.z - L.z);
    out.y = terrain.heightAt(out.x, out.z) + up;
    return out;
  }

  // (a thrown leg, `i` 0 his left: in the stirrup as shown, out of it to
  // THROWN_POSE's keys (in the air trailing, on his side as he lands), then
  // its knee and ankle planted where thrownPlants has them, the shin along
  // the ground; up: the near one stepping forward onto where it will stand,
  // the other kneeling on until the pelvis rises, then beside it; slid off:
  // the near onto its knee, the far over the horse onto where it will
  // stand; at the end on the living pose's feet (`wOut`))
  thrownLeg(agent, p, tt, i, n, wOut) {
    const H = this.thrownHeld;
    const L = H.plant;
    const b = this.bones;
    const bones = H.bones;
    const k = this.k;
    const j0 = LEGS + 4 * i;
    const near = (i ? -1 : 1) === n;
    const thigh = b[LEG_CHAIN[i][0]];
    const calf = b[LEG_CHAIN[i][1]];
    const foot = b[LEG_CHAIN[i][2]];
    const leg = this.limbs[i ? 'leg_r' : 'leg_l'];
    refresh(thigh);
    const hip = TH.v8.setFromMatrixPosition(thigh.matrixWorld);
    // (how far out of the stirrup; kneeling (the shin along the ground);
    // standing on the foot (flat on it))
    let out;
    let kneel = 0;
    let stand = 0;
    const tgt = TH.tgt;
    const pole = TH.pole;
    H.footFree[i] = true;
    if (p.slow) {
      out = near ? smoothstep(p.ts - THROWN_KICK[0], p.ts + THROWN_KICK[1], tt) : smoothstep(agent.throwStart.tc, p.ts + THROWN_WIDE, tt);
      const w = smoothstep(p.ts, p.tl, tt);
      if (near) {
        // onto its knee; up once the pelvis rises, a step to where it stands
        const knee = this.plantAt(agent, p, tt, L.knee[i], TH.v2);
        const ankle = this.plantAt(agent, p, tt, L.ankle[i], TH.v3);
        const step = smoothstep(p.te + THROWN_STEP_SLOW[0], p.te + THROWN_STEP_SLOW[1], tt);
        this.stepTo(ankle, this.footEnd(i, wOut, TH.v4), step, THROWN_STEP_LIFT[1] * k, TH.v3);
        // (down to it bent, not straight: up THROWN_DOWN m at the middle)
        ankle.y += THROWN_DOWN * k * Math.sin(Math.PI * w) * (1 - step);
        tgt.copy(ankle).applyMatrix4(U.toLocal).lerp(TH.v9.copy(H.heldAnkle[i]), 1 - w);
        pole.copy(knee).applyMatrix4(U.toLocal).lerp(TH.v9.copy(hip).add(TH.v10.set(0, 0, 1)), Math.max(1 - w, step));
        kneel = w;
        stand = step;
        if (w > 0.999) H.footFree[i] = false;
      } else {
        // swung out level over the horse's back as it rolls away under it,
        // then over it onto where it will stand
        const w2 = smoothstep(p.ts + THROWN_WIDE, p.tl, tt);
        thrownLimb(p, tt, 'leg_f', n, k, tgt, pole);
        pole.add(hip);
        const f = this.footEnd(i, wOut, TH.v3);
        f.y += THROWN_OVER * k * Math.sin(Math.PI * w2);
        tgt.lerp(f.applyMatrix4(U.toLocal), w2);
        pole.lerp(TH.v9.copy(hip).add(TH.v10.fromArray(THROWN_FAR_POLE)), w2);
        stand = smoothstep(p.tl - THROWN_FAR_DOWN, p.tl, tt);
        if (w2 > 0.999) H.footFree[i] = false;
      }
    } else {
      // (the far leg up over the horse's back at once: the horse rolls onto
      // that side)
      out = near ? smoothstep(p.ts - THROWN_KICK[0], p.ts + THROWN_WIDE, tt) : smoothstep(agent.throwStart.tc, p.ts + THROWN_WIDE, tt);
      const a3 = smoothstep(p.te - THROWN_KNEEL[0], p.te - THROWN_KNEEL[1], tt);
      thrownLimb(p, tt, near ? 'leg_n' : 'leg_f', n, k, tgt, pole);
      pole.add(hip);
      if (a3 > 0) {
        const knee = this.plantAt(agent, p, tt, L.knee[i], TH.v2);
        const ankle = this.plantAt(agent, p, tt, L.ankle[i], TH.v3);
        // up: a step forward to where it will stand (the near one first)
        const s0 = THROWN_STEP_FAST[near ? 0 : 2];
        const s1 = THROWN_STEP_FAST[near ? 1 : 3];
        const step = smoothstep(p.te + s0, p.te + s1, tt);
        this.stepTo(ankle, this.footEnd(i, wOut, TH.v4), step, THROWN_STEP_LIFT[near ? 0 : 1] * k, TH.v3);
        const flat = smoothstep(p.te + s0 - THROWN_FLAT, p.te + s1, tt);
        tgt.lerp(TH.v9.copy(ankle).applyMatrix4(U.toLocal), a3);
        // (the knee towards where it is planted; stepping, forward and up)
        const lift = smoothstep(p.te + s0 - THROWN_KNEE_UP[0], p.te + s0 + THROWN_KNEE_UP[1], tt);
        TH.v10.copy(knee).applyMatrix4(U.toLocal).lerp(TH.v11.set(p.fx, 0, p.fz).applyQuaternion(TH.q3.copy(U.q).invert()).add(TH.v12.set(0, THROWN_KNEE_UP[2], 0).applyQuaternion(TH.q3)).add(hip), lift);
        pole.lerp(TH.v10, a3);
        kneel = a3;
        stand = flat;
        if (a3 > 0.999 && step < 1e-3) H.footFree[i] = false;
        if (step > 0.999) H.footFree[i] = false;
      }
    }
    // (at the end, its knee as the living pose bends it)
    if (wOut > 0) pole.lerp(TH.v9.copy(H.liveKnee[i]).sub(hip).multiplyScalar(4).add(hip), wOut);
    // (no snap as it straightens, the pelvis rising over the foot: the last
    // of the way from THROWN_STRAIGHT of its length eased out)
    const reach = leg.a + leg.b;
    const d0 = THROWN_STRAIGHT * reach;
    const to = TH.v9.subVectors(tgt, hip);
    const d = to.length();
    if (d > d0) tgt.copy(hip).addScaledVector(to, (d0 + (reach - d0) * (1 - Math.exp((d0 - d) / (reach - d0)))) / d);
    solveLimb(thigh, calf, foot, leg, tgt, pole, true);
    // the foot: as shown on the shin (in the stirrup, trailing in the air);
    // kneeling, pointed along the shin; standing, flat on the ground turned
    // his last way (and as the living pose has it at the end)
    foot.quaternion.copy(H.held[j0 + 2]);
    refresh(calf);
    refresh(foot);
    refresh(b[LEG_CHAIN[i][3]]);
    if (kneel > 0 || stand > 0) {
      const q0 = worldQuat(foot, TH.q1);
      const q = TH.q4.copy(q0);
      const inv = TH.q3.copy(U.q).invert();
      if (kneel > 0) {
        const ankle = TH.v2.setFromMatrixPosition(foot.matrixWorld);
        const shin = TH.v3.copy(ankle).sub(TH.v4.setFromMatrixPosition(calf.matrixWorld)).normalize();
        const toes = TH.v4.setFromMatrixPosition(b[LEG_CHAIN[i][3]].matrixWorld).sub(ankle).normalize();
        shin.addScaledVector(TH.v5.set(0, 1, 0).applyQuaternion(inv), -THROWN_TOES).normalize();
        q.slerp(TH.q.setFromUnitVectors(toes, shin).multiply(q0), kneel);
      }
      if (stand > 0) {
        TH.q2.setFromAxisAngle(Y, Math.atan2(p.fx, p.fz)).multiply(this.t.footRest[i]).premultiply(inv).slerp(H.liveFootQ[i], wOut);
        q.slerp(TH.q2, stand);
      }
      setWorldQuat(foot, q);
    }
    for (let j = j0; j < j0 + 4; j++) {
      const q = bones[j].quaternion;
      TH.kq.copy(q);
      q.slerpQuaternions(H.held[j], TH.kq, out).slerp(H.live[j], wOut);
    }
  }

  // (where foot `i` stands at the end, the world's: on the ground there, as
  // high as the living pose has it by the end, `wOut`)
  footEnd(i, wOut, out) {
    const L = this.thrownHeld.plant;
    out.copy(L.foot[i]);
    out.y += (L.footY[i] - out.y) * wOut;
    return out;
  }

  // (a foot stepping from `from` to `to` (the world's), `w` of the way,
  // lifted `lift` m at its middle: into `out`)
  stepTo(from, to, w, lift, out) {
    out.lerpVectors(from, to, w);
    out.y += lift * Math.sin(Math.PI * w);
    return out;
  }

  // (his shield on his left forearm as it was as the throw began (its frame
  // on his hand then: thrownHeld.shield), back on the pose rig's as he
  // stands at the end (SHIELD_POSE.idle, `wOut`))
  thrownItems(agent, p, tt, wOut, dt) {
    const H = this.thrownHeld;
    const terrain = agent.battle.terrain;
    // what he holds in his right hand: as held, turned about its grip as far
    // as keeps it THROWN_ITEM m over the ground (liftItem)
    const wm = agent.weaponMesh;
    if (wm && H.weaponOn && wm.parent) {
      wm.quaternion.copy(H.weaponQ);
      wm.updateMatrix();
      const geo = wm.userData.prop && wm.userData.prop.geo;
      if (geo) {
        if (!geo.boundingBox) geo.computeBoundingBox();
        refresh(this.bones.hand_r);
        refresh(wm.parent);
        const M = TH.m.multiplyMatrices(wm.parent.matrixWorld, wm.matrix);
        if (liftItem(M, geo.boundingBox, TH.v3.setFromMatrixPosition(M), terrain, THROWN_ITEM, U.q, U.p, null, H.lift[0], dt, TH.q, 0, THROW.time - tt)) {
          // (the turn in the world, about the grip: on the item's own)
          const pq = worldQuat(wm.parent, TH.q1);
          wm.quaternion.premultiply(TH.q2.copy(pq).invert().multiply(TH.q).multiply(pq));
        }
      }
    }
    const m = agent.rig.shieldMount;
    if (!agent.shieldMesh || !agent.activeShield() || !H.shieldOn) return;
    // (as his left arm comes to be his living one, round the shield's grip)
    const w = Math.max(wOut, p.slow ? smoothstep(agent.throwStart.tc, p.tl - THROWN_IN, tt) : H.handTurn);
    const hand = this.bones.hand_l;
    refresh(hand);
    const D = TH.m2.multiplyMatrices(hand.matrixWorld, H.shield);
    // (kept over the ground too, turned about its grip and his forearm: on
    // it as it is strapped)
    const geo = agent.shieldMesh.userData.prop && agent.shieldMesh.userData.prop.geo;
    if (geo) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const fore = TH.v4.setFromMatrixPosition(hand.matrixWorld).sub(TH.v5.setFromMatrixPosition(this.bones.lowerarm_l.matrixWorld)).normalize();
      liftItem(D, geo.boundingBox, TH.v3.set(0, 0, -0.05).applyMatrix4(D), terrain, THROWN_ITEM, U.q, U.p, fore, H.lift[1], dt, TH.q, w, THROW.time - tt);
    }
    const torso = agent.rig.torso;
    torso.updateWorldMatrix(true, false);
    const M = TH.m.copy(torso.matrixWorld).invert().multiply(D);
    M.decompose(TH.v1, TH.q, TH.v2);
    const sp = SHIELD_POSE.idle;
    m.position.copy(TH.v1).lerp(sp.pos, w);
    m.quaternion.copy(TH.q).slerp(TH.q2.setFromEuler(TH.e.set(sp.rotX, sp.rotY, 0)), w);
  }

  // (before a thrown rider's pose: his living pose of the last put back;
  // at his first pose in the throw, his bones as they were shown kept, and
  // his ankles in his own space, his shield's frame on his left hand)
  thrownBack(agent, thrown) {
    let H = this.thrownHeld;
    if (!H) {
      const bones = this.thrownBones();
      H = this.thrownHeld = {
        at: NaN,
        // (the throw (its `at`) whose living pose has been kept in `live`:
        // thrown)
        liveAt: NaN,
        bones,
        held: bones.map(() => new THREE.Quaternion()),
        live: bones.map(() => new THREE.Quaternion()),
        pelvisHeld: new THREE.Vector3(),
        pelvisLive: new THREE.Vector3(),
        heldAnkle: [new THREE.Vector3(), new THREE.Vector3()],
        liveFoot: [new THREE.Vector3(), new THREE.Vector3()],
        liveFootQ: [new THREE.Quaternion(), new THREE.Quaternion()],
        liveKnee: [new THREE.Vector3(), new THREE.Vector3()],
        liveWrist: [new THREE.Vector3(), new THREE.Vector3()],
        liveElbow: [new THREE.Vector3(), new THREE.Vector3()],
        liveHand: [new THREE.Quaternion(), new THREE.Quaternion()],
        legs0: [new Float64Array(3 * ITEM_HORSE.length), new Float64Array(3 * ITEM_HORSE.length)],
        legC: [new THREE.Quaternion(), new THREE.Quaternion()],
        handFree: [true, true],
        footFree: [true, true],
        shield: new THREE.Matrix4(),
        shieldOn: false,
        weaponQ: new THREE.Quaternion(),
        weaponOn: false,
        plant: { at: NaN, x: 0, z: 0, knee: [new THREE.Vector3(), new THREE.Vector3()], ankle: [new THREE.Vector3(), new THREE.Vector3()], hand: [new THREE.Vector3(), new THREE.Vector3()], foot: [new THREE.Vector3(), new THREE.Vector3()], footY: [0, 0] },
        // (his arms' and legs' bones as last posed in the throw: thrown's
        // turn limit)
        arms: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => new THREE.Quaternion()),
        armsAt: NaN,
        armIndex: [UPPERARMS[0], LOWERARMS[0], UPPERARMS[1], LOWERARMS[1], HANDS[0], HANDS[1], THIGHS[0], CALVES[0], THIGHS[1], CALVES[1]].map((n) => FALL_BONES.indexOf(n)),
        // (what he holds kept out of the ground: liftItem's, his weapon's
        // and his shield's)
        lift: [liftKeep(), liftKeep()],
        // (his elbows' and knees' swing up, rad: jointUp)
        swing: [0, 0, 0, 0],
        // (the trees' and rocks' trunks by his throw's path: legOffTrunks)
        trunks: [],
        // (how far his hands have turned as they live: thrown)
        handTurn: 0,
      };
    }
    const at = agent.throwPlan.at;
    if (thrown && H.at !== at) {
      H.at = at;
      for (let i = 0; i < H.bones.length; i++) H.held[i].copy(H.bones[i].quaternion);
      H.pelvisHeld.copy(this.bones.pelvis.position);
      for (let i = 0; i < 2; i++) {
        H.heldAnkle[i].setFromMatrixPosition(this.bones[FEET[i]].matrixWorld);
        H.legs0[i].fill(NaN);
        H.legC[i].identity();
      }
      for (let i = 0; i < 2; i++) H.lift[i].q.identity();
      H.swing.fill(0);
      // (the trunks within his legs' reach of his throw's path, once)
      const p = agent.throwPlan;
      const battle = agent.battle;
      const near = battle.obstaclesNear ? battle.obstaclesNear((p.x0 + p.ex) / 2, (p.z0 + p.ez) / 2, Math.hypot(p.ex - p.x0, p.ez - p.z0) / 2 + THROWN_OFF_TREE[1]) : NO_TRUNKS;
      H.trunks.length = 0;
      for (let i = 0; i < near.length; i++) H.trunks.push(near[i]);
      H.weaponOn = !!agent.weaponMesh;
      if (H.weaponOn) H.weaponQ.copy(agent.weaponMesh.quaternion);
      H.shieldOn = !!(agent.shieldMesh && agent.activeShield());
      if (H.shieldOn) {
        agent.shieldMesh.updateWorldMatrix(true, false);
        H.shield.copy(this.bones.hand_l.matrixWorld).invert().multiply(agent.shieldMesh.matrixWorld);
      }
      this.thrownKept = false;
      return;
    }
    if (!this.thrownKept) return;
    // (until his living pose has been kept in this throw (thrown fast, it
    // is not posed till THROWN_LIVE s before te), the pose he was shown in
    // as it began: what the clips left last, kept by a bone whose clip
    // value does not change as the mixer takes up again)
    const kept = H.liveAt === H.at;
    const back = kept ? H.live : H.held;
    for (let i = 0; i < H.bones.length; i++) H.bones[i].quaternion.copy(back[i]);
    this.bones.pelvis.position.copy(kept ? H.pelvisLive : H.pelvisHeld);
    // (and what he holds turned back as it was held, once he is up)
    if (!thrown && H.weaponOn && agent.weaponMesh) agent.weaponMesh.quaternion.copy(H.weaponQ);
    this.thrownKept = false;
  }

  // Whether `agent` is in a blow, his body in it (stage 4.6): from its
  // windup until the foot it stepped with is back (Agent.footBack) and the
  // recovery over, his body eased out of it (Agent.bodyNow), his stance
  // over.
  blowing(agent) {
    const a = agent.action;
    const s = a.s;
    return s === 'windup' || s === 'hold' || s === 'swing' || s === 'recover' || (agent.battle.time || 0) < agent.footBack || this.legs.on || (a === agent._bodyAct && a.t < agent._bodyDur);
  }

  // The body in a blow (strike.js blowBody, Agent.bodyNow), into bodyShown:
  // standing (the stance, stance.js), his pelvis turned and moved with it
  // and his legs held by the IK (standLegs) as far as the stance's weight;
  // on the move, his pelvis turned with it, his legs on the clips' way
  // (pose turns the thighs back); beyond IK_DIST of the camera his spine
  // alone turns. His pelvis kept within SPINE_MOST of his chest (the pose
  // rig's torso). Moves the pelvis; returns its turn on top of the clips'.
  legsAndHips(agent, dt, rootQ) {
    const S = this.legs;
    const b = this.bones;
    const battle = agent.battle;
    const now = battle.time || 0;
    const near = !battle.camera || battle.camera.position.distanceToSquared(agent.pos) < IK_DIST * IK_DIST;
    const a = agent.action;
    this.legsNear = near;
    // (beyond IK_DIST no stance at all: his spine alone turns, his legs on
    // the clips)
    if (S.on || (near && (a.s === 'windup' || a.s === 'hold') && agent.vel.x * agent.vel.x + agent.vel.z * agent.vel.z < STANCE.start * STANCE.start)) {
      // (the clips' feet worked out the first time the stance needs them,
      // and for the IK's blend from the clips' legs as its weight comes or
      // goes (standLegs): here, before the pelvis moves)
      this.clipFresh = false;
      if (this.clipEager) this.clipFeetFn();
      stanceUpdate(S, agent, this.clipFeet, now, dt, near, this.groundFn || (this.groundFn = groundOf(battle.terrain)), this.clipFresh ? null : this.clipFeetFn);
      if (!this.clipFresh && S.on && S.ik && S.w > 0 && S.w < 1) this.clipFeetFn();
      if (S.setOff) {
        // (walked off: into the walk with the foot that stepped ahead)
        const walk = this.actions.walk && this.actions.walk.clip;
        this.phase = S.setOff === 2 && walk ? (walk.offsetR - walk.offset + 1) % 1 : 0;
        S.setOff = 0;
      }
    }
    const prof = agent.bodyNow();
    const out = this.bodyShown;
    const w = S.on && S.ik ? S.w : 0;
    out.yaw = (S.on ? S.ik : near) ? prof.yaw : 0;
    out.fwd = prof.fwd * w;
    out.side = prof.side * w;
    out.drop = prof.drop * w;
    // (the spine turned no farther than SPINE_MOST: the pelvis after the
    // chest)
    const pelvis = this.hipYaw + (agent.seatTurn || 0) + out.yaw;
    const over = wrapAngle(agent.rig.torso.rotation._y - pelvis);
    if (Math.abs(over) > SPINE_MOST) out.yaw += over - Math.sign(over) * SPINE_MOST;
    if (out.fwd || out.side || out.drop) {
      // (moved in his own space: into the pelvis' parent's)
      this.rootFrame();
      b.pelvis.position.add(U.v4.set(out.side, out.drop, out.fwd).applyQuaternion(this.rootInv).divideScalar(this.rootScale));
      refresh(b.pelvis);
    }
    return out.yaw;
  }

  // The turn of the pelvis' parent (the root bone) in his own space, back
  // (rootInv), and its scale (rootScale): the same for good, worked out
  // once.
  rootFrame() {
    if (this.rootInv) return;
    const p = this.bones.pelvis.parent;
    p.updateWorldMatrix(true, false);
    this.rootInv = worldQuat(p, new THREE.Quaternion()).invert();
    this.rootScale = new THREE.Vector3().setFromMatrixColumn(p.matrixWorld, 0).length();
  }

  // The clips' feet in the world (clipFeet: ankles and turns, and the
  // turns flat on level ground, the way they point), as the clips posed the
  // legs this frame (their world matrices worked out).
  clipFeetNow() {
    const legs = this.legBones;
    const rest = this.t.footRest;
    for (let i = 0; i < 2; i++) {
      const c = this.clipFeet[i];
      refresh(legs[4 * i]);
      refresh(legs[4 * i + 1]);
      refresh(legs[4 * i + 2]);
      const m = legs[4 * i + 2].matrixWorld.elements;
      // (the hip, the knee and the ankle as the clips put them, in his own
      // space: standLegs bends the knee from there)
      c.hip.setFromMatrixPosition(legs[4 * i].matrixWorld);
      c.knee.setFromMatrixPosition(legs[4 * i + 1].matrixWorld);
      c.ankle.set(m[12], m[13], m[14]);
      U.v1.set(m[12], m[13], m[14]).applyQuaternion(U.q).add(U.p);
      c.x = U.v1.x;
      c.y = U.v1.y;
      c.z = U.v1.z;
      worldQuat(legs[4 * i + 2], c.q);
      // (its rest pose's forward turned as it is turned from its rest: the
      // way it points; flat, the rest pose turned so far about the upright)
      U.v2.set(0, 0, 1).applyQuaternion(U.b.copy(rest[i]).invert().premultiply(c.q));
      c.flat.setFromAxisAngle(Y, Math.atan2(U.v2.x, U.v2.z)).multiply(rest[i]).premultiply(U.q);
      c.q.premultiply(U.q);
    }
  }

  // His legs on the stance's feet (stance.js: where each is shown, its turn
  // along the ground), as far as its weight from the clips': two bones each
  // (solveLimb), the knee towards the way the foot points (from the clips'
  // knee as the weight comes: the leg's turn about its length not leaping as
  // the IK takes it); a foot out of the leg's reach raised on its ball (the
  // heel up), the rear one in a long step; as he walks off, the feet lifted
  // on their way back to the clips' (a step, not a slide).
  standLegs() {
    const S = this.legs;
    const legs = this.legBones;
    const w = S.w;
    const inv = SL2.inv.copy(U.q).invert();
    this.rootFrame();
    const wf = footShare(S);
    const lift = footLift(S) * this.k;
    for (let i = 0; i < 2; i++) {
      const f = S.feet[i];
      const c = this.clipFeet[i];
      const thigh = legs[4 * i];
      const calf = legs[4 * i + 1];
      const foot = legs[4 * i + 2];
      const ball = legs[4 * i + 3];
      const info = i ? this.limbs.leg_r : this.limbs.leg_l;
      // (the ankle and the foot's turn in his own space; the clips' feet
      // not looked at with the whole weight on the stance's: legsAndHips)
      const T = wf === 1 ? SL2.t.set(f.sx, f.sy + lift, f.sz).applyMatrix4(U.toLocal) : SL2.t.set(c.x + (f.sx - c.x) * wf, c.y + (f.sy - c.y) * wf + lift, c.z + (f.sz - c.z) * wf).applyMatrix4(U.toLocal);
      const q = SL2.q.copy(c.q).slerp(f.sq, wf).premultiply(inv);
      refresh(thigh);
      const hip = SL2.hip.setFromMatrixPosition(thigh.matrixWorld);
      const ballOff = SL2.ball.copy(ball.position).multiplyScalar(this.rootScale).applyQuaternion(q);
      const most = (info.a + info.b) * LEG_REACH;
      if (T.distanceTo(hip) > most) this.onBall(T, q, ballOff, hip, most);
      // (the knee towards the foot's way and a little out)
      const fx = ballOff.x;
      const fz = ballOff.z;
      const fl = Math.sqrt(fx * fx + fz * fz) || 1;
      const out = i ? -KNEE_OUT : KNEE_OUT;
      const pole = SL2.pole.set(hip.x + fx / fl + (out * fz) / fl, hip.y, hip.z + fz / fl - (out * fx) / fl);
      // (the clips' knee: as far out of the line from the hip to the ankle
      // again)
      if (w < 1) pole.lerp(SL2.v.copy(c.knee).multiplyScalar(2).sub(SL2.p.copy(c.hip).add(c.ankle).multiplyScalar(0.5)).sub(hip).normalize().add(hip), 1 - w);
      bendLeg(thigh, calf, info, hip, T, pole);
      setWorldQuat(foot, q);
      refresh(ball);
    }
  }

  // The ankle `T` (and the foot's turn `q`; its ball `ballOff` from the
  // ankle) raised about the ball until the hip reaches it (`most` m), in
  // place: the heel up (as far as HEEL_MOST).
  onBall(T, q, ballOff, hip, most) {
    const B = SL2.b.copy(T).add(ballOff);
    // (about the level line across the foot, the way that raises the heel)
    const axis = SL2.axis.set(ballOff.z, 0, -ballOff.x).normalize();
    const v = SL2.v.subVectors(T, B);
    let lo = 0;
    let hi = HEEL_MOST;
    if (heelAt(v, axis, B, 0.1, SL2.p).y < T.y) axis.negate();
    // (the turn about the axis, Rodrigues': v cos + (axis x v) sin + axis (axis . v)(1 - cos))
    const w = SL2.w.crossVectors(axis, v);
    const kv = axis.dot(v);
    const most2 = most * most;
    if (heelFar(hi, B, v, w, axis, kv, hip, most2)) lo = hi;
    else {
      for (let k = 0; k < 10; k++) {
        const m = (lo + hi) / 2;
        if (heelFar(m, B, v, w, axis, kv, hip, most2)) lo = m;
        else hi = m;
      }
    }
    heelAt(v, axis, B, lo === hi ? lo : hi, T);
    q.premultiply(SL2.r.setFromAxisAngle(axis, lo === hi ? lo : hi));
  }

  // The bones of his arm `s` (upper arm, forearm, hand; `placed`: as the
  // IK placed them this frame, placeWrist, not as the clips swing a free
  // arm) turned no faster than ARM_TURN (in his own space), but in a swing
  // and its frame of the hit: a new action eases the rig's arm into it
  // (Agent.easeFrom), and the IK on that can still turn a forearm through
  // half a turn in a frame where the arm passes straight. (The second hand
  // on a two-handed weapon's handle goes with it instead: arms().)
  steadyArm(agent, s, dt, placed) {
    if (!this.armSteady) return;
    const chain = s === 'l' ? this.armL : this.armR;
    const prev = (this.armPrev ||= { l: this.armL.map(() => new THREE.Quaternion()), r: this.armR.map(() => new THREE.Quaternion()) })[s];
    const most = ARM_TURN * dt * (this.armCatch ? ARM_CATCH : 1);
    // (the first frame it is needed: from where they are)
    const steady = placed && this.armStale === false;
    // (as the IK left them, all three first: a bone turned back moves its
    // children with it; the one turned back and those after it as they
    // would be, their parents turned back)
    for (let i = 0; i < 3; i++) worldQuat(chain[i], SA.want[i]);
    let moved = false;
    for (let i = 0; i < 3; i++) {
      const want = SA.want[i];
      const limit = steady && prev[i].angleTo(want) > most;
      if (limit) this.armBehind = true;
      if (limit) prev[i].rotateTowards(want, most);
      else prev[i].copy(want);
      if (limit || moved) {
        const bone = chain[i];
        bone.quaternion.copy(worldQuat(bone.parent, SA.p).invert().multiply(prev[i]));
        refresh(bone);
        moved = true;
      }
    }
  }

  // The places of his pelvis, his spine's three bones and his shoulders
  // (upperarm_r, upperarm_l) as the clips pose them, before pose() turns
  // them (in his own space), and the turn of his hips then: shoulderAt.
  // (`n`: how many times they were taken, for what shoulderAt keeps of them.)
  holdTrunk(agent) {
    const b = this.bones;
    const h = this.held || (this.held = { pel: new THREE.Vector3(), p1: new THREE.Vector3(), p2: new THREE.Vector3(), p3: new THREE.Vector3(), s0: new THREE.Vector3(), s0l: new THREE.Vector3(), hy: 0, n: 0, turned: null });
    h.n++;
    for (const name of ['spine_01', 'spine_02', 'spine_03', 'clavicle_r', 'upperarm_r', 'clavicle_l', 'upperarm_l']) refresh(b[name]);
    h.pel.setFromMatrixPosition(b.pelvis.matrixWorld);
    h.p1.setFromMatrixPosition(b.spine_01.matrixWorld);
    h.p2.setFromMatrixPosition(b.spine_02.matrixWorld);
    h.p3.setFromMatrixPosition(b.spine_03.matrixWorld);
    h.s0.setFromMatrixPosition(b.upperarm_r.matrixWorld);
    h.s0l.setFromMatrixPosition(b.upperarm_l.matrixWorld);
    h.hy = this.hipYaw + (agent.seatTurn || 0);
  }

  // Where his right shoulder (`left`: his left) is (in his own space, into
  // `out`) with the pose rig's torso turned `T` (its quaternion, in the
  // rig's root's frame) as pose() turns his spine: the pelvis to where he
  // walks (hipYaw), then the three spine bones a third of the rest each,
  // about their own pivots (not the rig's hips: bent forward, his shoulder
  // goes less far than the rig's). From his trunk and hips as the clips posed them as he began his
  // blow (holdTrunk): Agent.hitPose works out the blow from there, arms()
  // puts the hand as far from it (the same in both, whatever the clips do
  // meanwhile).
  // `body`: in a blow, the pelvis turned and moved more (Agent.bodyNow,
  // hitBody: legsAndHips turns and moves it so), the spine's thirds of the
  // rest.
  shoulderAt(agent, T, out, left = false, body = null) {
    const h = this.held;
    // (the trunk turned to where his hips were, worked out once for what
    // holdTrunk took: heldTurned)
    const k = h.turned && h.turned.n === h.n ? h.turned : heldTurned(h);
    if (!body || (!body.yaw && !body.fwd && !body.side && !body.drop)) {
      const step = SH.step.identity().slerp(SH.t.copy(T).premultiply(k.yi), 1 / 3);
      const d3s = SH.d.copy(left ? k.d3sl : k.d3s);
      // p1 + I (d12 + I (d23 + I d3s)), I the step
      d3s.applyQuaternion(step).add(k.d23).applyQuaternion(step).add(k.d12).applyQuaternion(step);
      return out.copy(k.p1).add(d3s);
    }
    // (the pelvis turned body.yaw more about its place, Y; the spine's step
    // a third of the rest; all of it moved)
    const yq = SH.y.setFromAxisAngle(Y, body.yaw);
    const step = SH.step.identity().slerp(SH.t.copy(T).premultiply(k.yi).premultiply(SH.y2.setFromAxisAngle(Y, -body.yaw)), 1 / 3);
    const d3s = SH.d.copy(left ? k.d3sl : k.d3s).applyQuaternion(yq);
    d3s.applyQuaternion(step).add(SH.d2.copy(k.d23).applyQuaternion(yq)).applyQuaternion(step).add(SH.d2.copy(k.d12).applyQuaternion(yq)).applyQuaternion(step);
    SH.d2.copy(k.p1).sub(h.pel).applyQuaternion(yq).add(h.pel);
    return out.copy(SH.d2).add(d3s).add(SH.d2.set(body.side, body.drop, body.fwd));
  }

  // How the stance holds the body in a blow as it lands (Agent.hitBody):
  // 'stand' (his legs' IK on), 'far' (beyond IK_DIST of the camera: his
  // spine alone turns), 'walk' (on the move, or not standing for it yet).
  stanceAt() {
    return stanceKind(this.legs, this.legsNear);
  }

  locomotion(agent, dt) {
    const acts = this.actions;
    const t = this.t;
    let sp = 0;
    let rel = 0;
    if (!agent.horse) {
      sp = Math.hypot(agent.vel.x, agent.vel.z);
      rel = wrapAngle(Math.atan2(agent.vel.x, agent.vel.z) - (agent.bodyYaw ?? agent.yaw));
    }
    const moving = smoothstep(0.15, 0.7, sp);
    const backward = Math.abs(rel) > 1.95;
    const wRun = backward ? 0 : smoothstep(2.0, 3.3, sp);
    const target = {
      idle: 1 - moving,
      walk: backward ? 0 : moving * (1 - wRun),
      run: backward ? 0 : moving * wRun,
      walk_back: backward ? moving : 0,
    };
    let hip = 0;
    if (moving > 0.01) hip = clamp(backward ? wrapAngle(rel - Math.PI) : rel, -1.1, 1.1) * moving;
    const k = Math.min(1, dt * 8);
    this.hipYaw += (hip - this.hipYaw) * k;
    // step frequency
    const cyc = (c) => (c ? Math.max(0.3, c.speed * c.dur) : 1);
    let freq;
    if (backward) freq = sp / cyc(t.clips.walk_back);
    else freq = (sp / cyc(t.clips.walk)) * (1 - wRun) + (sp / cyc(t.clips.run)) * wRun;
    // (a taller man's strides are longer)
    freq = clamp(freq / this.k, 0.35, 2.4);
    this.phase = (this.phase + dt * freq) % 1;
    // (his own way of standing paused through a blow, until the foot it
    // stepped with is back: his trunk stays where the blow was worked out
    // from, holdTrunk)
    if (!((agent.battle.time || 0) < agent.footBack)) this.idleTime += dt * this.idleRate;
    for (const [name, a] of Object.entries(acts)) {
      a.weight += (target[name] - a.weight) * k;
      // (a clip with no weight is not even sampled)
      if (a.weight < 0.002) a.weight = 0;
      a.action.setEffectiveWeight(a.weight);
      const c = a.clip;
      a.action.time = name === 'idle' ? this.idleTime % c.dur : ((this.phase + c.offset) % 1) * c.dur;
    }
    this.mixer.update(0);
  }

  // legs astride the horse, the feet in its stirrups (realistic horses; they
  // are in the world, `toLocal` brings them into the pose's space) or where
  // they would be
  ride(rootQ, horse, toLocal) {
    const b = this.bones;
    for (const s of ['l', 'r']) {
      const side = s === 'l' ? 1 : -1;
      const hip = b[`thigh_${s}`].getWorldPosition(U.v1);
      const foot = horse.stirrup ? horse.stirrup(s, U.v2).applyMatrix4(toLocal).add(U.v3.set(0, 0.07, -0.06).multiplyScalar(this.k).applyQuaternion(rootQ))
        : U.v2.set(side * 0.3, -0.78, 0.18).multiplyScalar(this.k).applyQuaternion(rootQ).add(hip);
      const pole = U.v3.set(side * 0.3, 0, 1).applyQuaternion(rootQ).add(hip);
      solveLimb(b[`thigh_${s}`], b[`calf_${s}`], b[`foot_${s}`], this.limbs[`leg_${s}`], foot, pole);
    }
  }

  arms(agent, rootQ, dt) {
    const r = agent.rig;
    const w = agent.weapon;
    this.placedL = false;
    // (his arms kept from turning too fast, steadyArm, where a new action
    // eases in and through what can turn them fast, but a swing and its
    // frame of the hit; at rest, on the move, in a swing: as the clips and
    // the IK have them, and worked out anew from there when needed)
    const a = agent.action;
    const changing = a.s === 'bounce' || a.s === 'stun' || a.t < TRANSITION;
    this.armSteady = dt > 0 && a.s !== 'swing' && !agent.hitFrame && w.cls !== 'bow' && (changing || STEADY.has(a.s));
    // (into a swing with an arm still behind where it goes: it catches up,
    // ARM_CATCH times as fast, not at once)
    this.armCatch = !this.armSteady && this.armBehind && dt > 0 && a.s === 'swing' && !agent.hitFrame && w.cls !== 'bow';
    if (this.armCatch) this.armSteady = true;
    this.armBehind = false;
    if (!this.armSteady) this.armStale = true;
    // the world matrices of the rig's arms and hands, and of the clips' arms
    // on the turned spine, worked out once for what follows (placeWrist
    // keeps an arm's up to date)
    r.wristR.updateWorldMatrix(true, false);
    r.armL.updateWorldMatrix(false, false);
    r.handL.updateWorldMatrix(false, false);
    for (const bone of this.armChain) refresh(bone);
    if (w.cls === 'bow') {
      this.archer(agent, rootQ);
      return;
    }
    // right hand: the weapon grip of the pose rig (moved with his shoulder
    // as the clips sway his body; a pole stood on the ground turned about
    // its butt to follow it there; a weapon held point down raised clear of
    // the ground under its point, or lowered nearer it: Agent.floorLift)
    const wristQ = worldQuat(r.wristR, A.wristQ);
    const wristP = A.wristP.setFromMatrixPosition(r.wristR.matrixWorld);
    const sway = this.sway(agent, 'r', A.pos);
    // While he strikes (the pose's `steady`), the hand goes as far from
    // where his shoulder was as he began the blow, turned as his torso is now
    // (shoulderAt: Agent.hitPose works out the blow from there), as the rig
    // puts it from its own: the clips' sway of his body no longer moves it.
    const steady = agent._pose.steady || 0;
    if (steady > 0 && this.held) sway.lerp(this.shoulderAt(agent, r.torso.quaternion, A.held, false, this.blowing(agent) && !agent.horse ? this.bodyShown : null).sub(A.sway), steady);
    const ground = agent.horse ? 0 : agent._pose.ground;
    if (ground) this.pivot(agent, wristP, wristQ, sway, ground);
    const floor = agent.horse ? 0 : agent._pose.floor;
    if (floor) {
      // (the weapon in the world, so held: his own space is the world's but
      // for his place and turn, U)
      const m = A.m.compose(A.grip.copy(wristP).add(sway), wristQ, U.one).premultiply(A.m2.compose(U.p, U.q, U.one));
      wristP.y += floor * agent.floorLift(m);
    }
    // (both hands on a two-handed weapon: drawn towards the left shoulder as
    // far as the second hand needs to take the handle, pullSecond; not a
    // crossbow, held as it was)
    const sh = agent.activeShield();
    const two = w.slot === 'melee' && !sh && !(w.lance && agent.horse) && agent._pose.free < 0.5 && secondRanges(w);
    wristP.add(sway);
    if (two) this.pullSecond(agent, wristP, wristQ);
    this.placeHand('r', wristP, wristQ, rootQ);
    this.steadyArm(agent, 'r', dt, true);
    // (a pole stood on the ground: its butt there from where the hand is)
    let slide = 0;
    if (ground) {
      const p = A.pos.copy(this.t.hands.r.grip).applyMatrix4(this.bones.hand_r.matrixWorld);
      const dir = A.dir.set(0, 0, 1).applyQuaternion(worldQuat(this.bones.hand_r, A.q).multiply(this.t.hands.r.gripQ));
      slide = ground * agent.slideFor(p, dir);
    }
    // (and a long weapon slid back in the hand to thrust at one too near:
    // the pose's `slide`, strike.js)
    agent.weaponMesh.position.z = -slide - (agent._pose.slide || 0);
    // (round the weapon's handle: a sword's hilt or a haft)
    const handle = HILTS.has(w.model) ? 'hilt' : 'haft';
    this.handPose.r = handle;
    // left hand
    if (sh && agent.shieldMesh) {
      agent.shieldMesh.updateWorldMatrix(true, false);
      const grip = agent.shieldMesh.localToWorld(A.pos.set(0, 0, -0.05));
      // hold the shield's handle: knuckles along the shield's up axis
      const q = agent.shieldMesh.getWorldQuaternion(A.q).multiply(A.q2.setFromAxisAngle(X, -Math.PI / 2));
      this.placeHand('l', grip, q, rootQ);
      this.handPose.l = 'hilt';
    } else if (w.lance && agent.horse) {
      // reins in the left hand
      this.placeHand('l', A.pos.setFromMatrixPosition(r.handL.matrixWorld).add(this.sway(agent, 'l', A.dir)), worldQuat(r.handL, A.q), rootQ);
      this.handPose.l = 'fist';
    } else if (secondRanges(w)) {
      this.secondHand(agent, rootQ, dt, handle);
    } else {
      this.freeHand('l', rootQ);
    }
    // (the left arm on the shield, the reins, or free, by his side; on a
    // two-handed weapon's handle as it goes, but as an action begins, in a
    // bounce, a stun and a windup: TRANSITION; a windup from the middle of a
    // recovery swings the handle round faster than the arm on it may turn)
    this.steadyArm(agent, 'l', dt, this.placedL && !this.armCatch && (changing || agent.action.s === 'windup' || !(this.second > 0.5 && secondRanges(w))));
    if (this.armSteady) this.armStale = false;
    // (the frame of a hit, its pose exactly: the arms kept from it, the
    // action after it (a bounce, a stun) easing them on from there)
    else if (agent.hitFrame && dt > 0 && w.cls !== 'bow') {
      const prev = (this.armPrev ||= { l: this.armL.map(() => new THREE.Quaternion()), r: this.armR.map(() => new THREE.Quaternion()) });
      for (let i = 0; i < 3; i++) {
        worldQuat(this.armL[i], prev.l[i]);
        worldQuat(this.armR[i], prev.r[i]);
      }
      this.armStale = false;
    }
  }

  // How far the clips have moved his shoulder `s` from the pose rig's (they
  // sway his body as he stands, the rig stays put): into `out`. (Their world
  // matrices as arms() has worked them out.)
  sway(agent, s, out) {
    const r = agent.rig;
    out.setFromMatrixPosition((s === 'l' ? this.bones.upperarm_l : this.bones.upperarm_r).matrixWorld);
    return out.sub(A.sway.setFromMatrixPosition((s === 'l' ? r.armL : r.armR).matrixWorld));
  }

  // A pole stood on the ground (`ground` of the way: Agent.planted), held at
  // `wrist` turned `q` as the rig holds it, turned about the point of the
  // ground its axis meets (in his own space, the ground at his feet) so that
  // it is held at `wrist` + `sway` instead: its butt stays where it stands as
  // the clips sway his body.
  pivot(agent, wrist, q, sway, ground) {
    const d0 = A.d0.set(0, 0, 1).applyQuaternion(q);
    const w = ground * agent.planted(d0.y);
    if (w <= 0) return;
    const butt = A.butt.copy(wrist).addScaledVector(d0, -wrist.y / d0.y);
    const d1 = A.d1.copy(wrist).add(sway).sub(butt).normalize();
    q.premultiply(A.qp.identity().slerp(A.qp2.setFromUnitVectors(d0, d1), w));
  }

  // A free hand: by his side standing, swinging with the captured walk when
  // moving.
  freeHand(s, rootQ) {
    if (this.hang(s, rootQ, A.pos, A.q)) this.placeWrist(s, A.pos, A.q, rootQ);
    this.handPose[s] = 'relaxed';
  }

  // Where a free hand is (its wrist into `wrist`, its world rotation into
  // `q`): as the clips put it, drawn towards hanging by his side as much as
  // he stands (the idle clip's weight). False if just as the clips put it.
  hang(s, rootQ, wrist, q) {
    const b = this.bones;
    const hand = s === 'l' ? b.hand_l : b.hand_r;
    wrist.setFromMatrixPosition(hand.matrixWorld);
    worldQuat(hand, q);
    const idleW = this.actions.idle ? this.actions.idle.weight : 0;
    if (idleW <= 0.02) return false;
    const shoulder = A.dir.setFromMatrixPosition((s === 'l' ? b.upperarm_l : b.upperarm_r).matrixWorld);
    const out = 0.08 + this.handsOut;
    wrist.lerp(A.hang.set(s === 'l' ? out : -out, -0.55, 0.035).multiplyScalar(this.k).applyQuaternion(rootQ).add(shoulder), idleW);
    q.slerp(this.handWorld(s, rootQ, A.q2), idleW);
    return true;
  }

  // The second (left) hand on a two-handed weapon (grips.js SECOND): round
  // its handle where it reaches it (secondGrip, on the axis of the weapon as
  // the right hand holds it), else, or while the weapon rests (the pose's
  // `free`), hanging; eased from one to the other.
  secondHand(agent, rootQ, dt, handle) {
    const b = this.bones;
    const hr = this.t.hands.r;
    const hl = this.hand.l;
    // the weapon's axis: through the right hand's grip, along the held item
    const p = S2.p.copy(hr.grip).applyMatrix4(b.hand_r.matrixWorld);
    const dir = S2.dir.set(0, 0, 1).applyQuaternion(worldQuat(b.hand_r, S2.q).multiply(hr.gripQ));
    const shoulder = S2.sh.setFromMatrixPosition(b.upperarm_l.matrixWorld);
    const arm = this.limbs.arm_l;
    let s = NaN;
    if (agent._pose.free < 0.5) {
      for (const range of secondRanges(agent.weapon)) {
        const [want, from, to] = secondFor(range, this.k, S2.range);
        s = secondGrip(shoulder, p, dir, from, to, want, (arm.a + arm.b) * REACH, hl.back, hl.side);
        if (!Number.isNaN(s)) break;
      }
    }
    const on = !Number.isNaN(s);
    if (on) this.secondAt = s;
    this.second += ((on ? 1 : 0) - this.second) * Math.min(1, dt * SECOND_EASE);
    // (hanging, or on the handle, or between)
    const hanging = this.second < 0.999 && this.hang('l', rootQ, S2.w, S2.q2);
    if (this.second < 0.01) {
      if (hanging) this.placeWrist('l', S2.w, S2.q2, rootQ);
      this.handPose.l = 'relaxed';
      return;
    }
    const h = handOnAxis(shoulder, p, dir, this.secondAt, hl.back, hl.side, S2.h);
    this.secondRoll(h, dir, rootQ, dt);
    const q = this.handFrame('l', h.len, h.knuck, S2.q3);
    if (this.second < 0.999) this.placeWrist('l', S2.w.lerp(h.wrist, this.second), S2.q2.slerp(q, this.second), rootQ);
    else this.placeWrist('l', h.wrist, q, rootQ);
    this.handPose.l = this.second > 0.5 ? handle : 'relaxed';
  }

  // The second hand on the handle (handOnAxis's `h`, the axis `dir`) turned
  // round the handle from where it was the pose before (handRoll) no faster
  // than HAND_ROLL rad/s: it is on the side of the handle that faces the
  // shoulder, and where the handle passes by the shoulder that side swings
  // round in a frame (a two-handed thrust's recovery, 1.9 rad).
  secondRoll(h, dir, rootQ, dt) {
    const prev = this.handRoll;
    if (prev.n === this.poseN - 1) {
      // (each square to the handle: the palm's way now and before)
      const e = S2.e.copy(prev.v).applyQuaternion(rootQ);
      e.addScaledVector(dir, -e.dot(dir));
      const pv = S2.pv.copy(h.palm).addScaledVector(dir, -h.palm.dot(dir));
      if (e.lengthSq() > 1e-10 && pv.lengthSq() > 1e-10) {
        e.normalize();
        pv.normalize();
        const ang = Math.atan2(S2.ax.crossVectors(e, pv).dot(dir), e.dot(pv));
        const most = HAND_ROLL * dt;
        if (Math.abs(ang) > most) {
          // (turned back about the handle by what is over)
          const R = S2.q4.setFromAxisAngle(dir, Math.sign(ang) * most - ang);
          h.len.applyQuaternion(R);
          h.knuck.applyQuaternion(R);
          h.palm.applyQuaternion(R);
          h.wrist.sub(h.grip).applyQuaternion(R).add(h.grip);
        }
      }
    }
    prev.v.copy(h.palm).applyQuaternion(S2.q4.copy(rootQ).invert());
    prev.n = this.poseN;
  }

  // A two-handed weapon held with its grip at `pos`, turned `q` (as the rig
  // holds it, arms()): drawn towards the left shoulder (in place, into
  // `pos`) as far as the second hand needs to take its handle (secondGrip),
  // and a little more (SECOND_PULL[0]); short of it by more than that,
  // less and less (none past SECOND_PULL[1]: it lets go, the weapon where
  // the right hand has it). The pose of a blow keeps the handle within reach
  // as it lands (Agent.twoHands); on the way there and after it the right
  // arm swings it out of the left's reach for a moment, and the hand would
  // let go and take it again.
  pullSecond(agent, pos, q) {
    const hl = this.hand.l;
    const dir = S2.dir.set(0, 0, 1).applyQuaternion(this.handWorld('r', q, S2.q).multiply(this.t.hands.r.gripQ));
    const shoulder = S2.sh.setFromMatrixPosition(this.bones.upperarm_l.matrixWorld);
    const arm = this.limbs.arm_l;
    const reach = (arm.a + arm.b) * REACH;
    const [want, from, to] = secondFor(secondRanges(agent.weapon)[0], this.k, S2.range);
    const a = agent.action;
    // (near the hit turned about where it strikes instead, more and more:
    // within SECOND_PULL_NEAR s of it, less and less over as long again
    // and once more; its recovery's time on from the swing's)
    const swing = T.swing / (agent.weapon.speed * agent.atkSpeed);
    const since = a.s === 'swing' ? Math.abs(a.t - T.hitAt * a.dur) : a.s === 'recover' ? (1 - T.hitAt) * swing + a.t : Infinity;
    const turn = 1 - smoothstep(SECOND_PULL_NEAR, 2.5 * SECOND_PULL_NEAR, since);
    if (turn > 0 && Number.isNaN(secondGrip(shoulder, pos, dir, from, to, want, reach, hl.back, hl.side))) {
      const P = S2.p2.copy(pos);
      const Q = S2.q3.copy(q);
      const th = this.pivotSecond(agent, P, Q, dir, shoulder, from, to, want, reach);
      // (as far as it is turned: less and less as the turn it needs nears
      // PIVOT_MOST, none past it; the rest drawn as below. From one frame
      // to the next the weapon goes on from where it was: switched whole
      // from turned to drawn, the left arm swung 2 rad in a frame)
      const w = th < 0 ? 0 : turn * (1 - smoothstep(PIVOT_FADE * PIVOT_MOST, PIVOT_MOST, th));
      this.pullSecond2(pos, dir, shoulder, from, to, want, reach, turn);
      if (w > 0) {
        pos.lerp(P, w);
        q.slerp(Q, w);
      }
      return;
    }
    // (a turn that does not bring it within reach: near the hit only drawn
    // as far as SECOND_PULL_HIT, the blade where the pose of the hit put it)
    this.pullSecond2(pos, dir, shoulder, from, to, want, reach, turn);
  }

  // (the weapon drawn, its grip at `pos` and its axis `dir`: pullSecond;
  // `near` of the way to SECOND_PULL_HIT from SECOND_PULL)
  pullSecond2(pos, dir, shoulder, from, to, want, reach, near) {
    const hl = this.hand.l;
    const p0 = SECOND_PULL[0] + (SECOND_PULL_HIT[0] - SECOND_PULL[0]) * near;
    const p1 = SECOND_PULL[1] + (SECOND_PULL_HIT[1] - SECOND_PULL[1]) * near;
    for (let i = 0; i < 3; i++) {
      if (!Number.isNaN(secondGrip(shoulder, pos, dir, from, to, want, reach, hl.back, hl.side))) return;
      // (the place of the handle nearest the shoulder: how far it is from
      // where the wrist behind it is within reach)
      const at = clamp(S2.w.subVectors(shoulder, pos).dot(dir), from, to);
      const g = S2.w.copy(pos).addScaledVector(dir, at).sub(shoulder);
      const d = g.length();
      const short = Math.max(0, d - reach - hl.back) + PULL_STEP;
      if (short > p0 && i === 0) {
        pos.addScaledVector(g, (-short * (1 - smoothstep(p0, p1, short))) / d);
        return;
      }
      pos.addScaledVector(g, -short / d);
    }
  }

  // The weapon (grip at `pos`, turned `q`, its axis `dir`) turned about
  // the place it strikes with (Agent.strikeLength) towards the left
  // shoulder, the least that brings its handle within the second hand's
  // reach (secondGrip; PIVOT_MOST rad at most): into pos and q; the turn
  // (rad), -1 if none does.
  pivotSecond(agent, pos, q, dir, shoulder, from, to, want, reach) {
    const len = agent.strikeLength(agent.action.dir, pos, dir);
    if (!len) return -1;
    const hl = this.hand.l;
    const P = S2.pv.copy(pos).addScaledVector(dir, len);
    const axis = S2.ax.subVectors(pos, P).cross(S2.w.subVectors(shoulder, P));
    if (axis.lengthSq() < 1e-10) return -1;
    axis.normalize();
    if (!pivotAt(PIVOT_MOST, axis, P, pos, dir, shoulder, from, to, want, reach, hl)) return -1;
    let lo = 0;
    let hi = PIVOT_MOST;
    for (let i = 0; i < PIVOT_STEPS; i++) {
      const m = (lo + hi) / 2;
      if (pivotAt(m, axis, P, pos, dir, shoulder, from, to, want, reach, hl)) hi = m;
      else lo = m;
    }
    pivotAt(hi, axis, P, pos, dir, shoulder, from, to, want, reach, hl);
    pos.copy(S2.g);
    q.premultiply(S2.q2);
    return hi;
  }

  // The archer (Agent.drawPose): his bow arm from hanging to straight at
  // the target, the bow upright (canted), the arrow's rest on its hand on
  // the line from the anchor by his jaw (JAW) to the target, as far out as
  // the arm reaches (DRAW at most); his drawing hand from hanging to the
  // string, drawing it from the bow to the jaw, the elbow up behind; the
  // string and the nocked arrow to where that hand holds it.
  archer(agent, rootQ) {
    const b = this.bones;
    const t = this.t;
    const r = agent.rig;
    const d = agent._draw;
    const hold = d.raise;
    // the bow lowered in his left hand as the rig holds it, the right hand
    // free (at rest)
    const pos = AR.p.setFromMatrixPosition(r.handL.matrixWorld).add(this.sway(agent, 'l', AR.v));
    const q = worldQuat(r.handL, AR.q2).multiply(AR.q.setFromAxisAngle(X, BOW_LOWER));
    this.handPose.l = 'haft';
    if (hold < 0.001) {
      this.placeHand('l', pos, q, rootQ);
      this.freeHand('r', rootQ);
      agent.drawString(null, false);
      return;
    }
    // the way to the target, up (the bow's, canted to his right), in his
    // own space
    const toOwn = AR.q.copy(U.q).invert();
    const T = AR.T.set(Math.sin(agent.aimYaw) * Math.cos(agent.aimPitch), Math.sin(agent.aimPitch), Math.cos(agent.aimYaw) * Math.cos(agent.aimPitch)).applyQuaternion(toOwn);
    const up = AR.up.set(0, 1, 0).applyQuaternion(toOwn);
    up.addScaledVector(T, -up.dot(T)).normalize();
    const right = AR.right.crossVectors(T, up);
    up.multiplyScalar(Math.cos(BOW_CANT)).addScaledVector(right, Math.sin(BOW_CANT));
    // the frame the hands hold the bow and the string in (the item up, the
    // hands' length towards the target), and the bow's
    const aimQ = AR.aimQ.setFromRotationMatrix(AR.m.makeBasis(AR.x.crossVectors(AR.y.copy(T).negate(), up), AR.y, up));
    const bowQ = AR.bowQ.copy(aimQ).multiply(FLIP);
    // the arrow's rest out from the jaw along the way to the target, as far
    // as the bow arm reaches: the bow's grip, and the left wrist, so far back
    const jaw = AR.jaw.copy(JAW).applyMatrix4(b.head.matrixWorld);
    const gripOff = AR.g.copy(this.hand.l.grip).applyQuaternion(this.handWorld('l', aimQ, AR.hq));
    const restOff = AR.ro.copy(ARROW_REST).applyQuaternion(bowQ);
    const arm = this.limbs.arm_l;
    const reach = (arm.a + arm.b) * REACH;
    const v = AR.v.copy(jaw).sub(restOff).sub(gripOff).sub(AR.s.setFromMatrixPosition(b.upperarm_l.matrixWorld));
    const vt = v.dot(T);
    const disc = vt * vt - v.lengthSq() + reach * reach;
    const full = Math.min(DRAW, disc > 0 ? Math.sqrt(disc) - vt : -vt);
    // (nearer as he nocks, NOCK_REST, pushed out as he draws)
    const nock = NOCK_REST * this.k;
    const draw = Math.min(full, nock + (full - nock) * d.pull);
    const rest = AR.rest.copy(jaw).addScaledVector(T, draw);
    const grip = AR.grip.copy(rest).sub(restOff);
    // the bow hand raised
    this.placeHand('l', pos.lerp(grip, hold), q.slerp(aimQ, hold), rootQ);
    // the drawing hand: from hanging to the string at its nocking point,
    // drawing it to the jaw
    const handR = this.handWorld('r', aimQ, AR.hr);
    const at = AR.at.copy(STRING_NOCK).applyQuaternion(bowQ).add(grip).lerp(jaw, d.pull);
    const wrist = AR.w.copy(this.hand.r.grip).applyQuaternion(handR).negate().add(at);
    const hanging = this.hang('r', rootQ, AR.wh, AR.qh);
    if (hold > 0.001 || hanging) {
      AR.wh.lerp(wrist, hold);
      AR.qh.slerp(handR, hold);
      // (the elbow down by his side hanging, up behind drawing)
      const shoulder = AR.s.setFromMatrixPosition(b.upperarm_r.matrixWorld);
      const pole = AR.pole.set(-0.55, -0.55, -0.45).applyQuaternion(rootQ).add(shoulder);
      pole.lerp(AR.pole2.copy(shoulder).addScaledVector(T, -DRAW_POLE[0]).addScaledVector(up, DRAW_POLE[1]), hold);
      this.placeWrist('r', AR.wh, AR.qh, rootQ, pole);
    }
    this.handPose.r = hold > 0.5 ? 'hilt' : 'relaxed';
    // the string to the hand and the arrow on it, in the bow's own space
    // (while an arrow is on it)
    if (!d.nocked) {
      agent.drawString(null, false);
      return;
    }
    const bowM = AR.bm.multiplyMatrices(b.hand_l.matrixWorld, this.grip.l.matrix).multiply(agent.weaponMesh.matrix).invert();
    const meet = AR.meet.copy(t.hands.r.grip).applyMatrix4(b.hand_r.matrixWorld).applyMatrix4(bowM);
    agent.drawString(meet, true);
  }

  // The world rotation of hand `s` whose length (wrist to knuckles) and
  // knuckle line (little finger to index) are `len` and `knuck` (unit,
  // square to each other).
  handFrame(s, len, knuck, out) {
    return out.setFromRotationMatrix(handBasis(len, knuck, H.m)).multiply(H.inv.copy(this.t.hands[s].basisQ).invert());
  }

  // World orientation of hand `s` holding an item whose frame is `q` (item
  // along +Z, the arm along -Y).
  handWorld(s, q, out) {
    const hand = this.t.hands[s];
    const len = H.len.set(0, -1, 0).applyQuaternion(q);
    const knuck = H.knuck.set(0, 0, 1).applyQuaternion(q);
    return out.setFromRotationMatrix(handBasis(len, knuck, H.m)).multiply(H.inv.copy(hand.basisQ).invert());
  }

  // The arm's elbow bends towards `pole` (a point; by default down, out and
  // back from the shoulder). (The arm's world matrices as arms() has worked
  // them out.)
  // The elbow towards its pole (down, back and out of the shoulder), but
  // turned round the arm from where it was the pose before (elbowPrev) no
  // faster than ELBOW_TURN rad/s: where the pole lies nearly along the arm
  // (a hand raised across him, the pole behind it) the way to it swings
  // round the arm, and the elbow with it, 2.5-3 rad in a frame (a cut from
  // the left, a spear's overhand blow).
  placeWrist(s, wrist, handWorldQ, rootQ, pole = null) {
    const side = s === 'l' ? 1 : -1;
    const [upper, lower, hand] = s === 'l' ? this.armL : this.armR;
    const shoulder = H.shoulder.setFromMatrixPosition(upper.matrixWorld);
    const prev = this.elbowPrev[s];
    if (!pole) {
      pole = H.pole.set(side * 0.55, -0.55, -0.45).applyQuaternion(rootQ).add(shoulder);
      const d = H.d.subVectors(wrist, shoulder);
      const dl = d.length();
      if (prev.n === this.poseN - 1 && dl > 1e-6) {
        // (each square to the arm: the way to the pole, and the elbow's way
        // before; the angle between them about the arm)
        d.divideScalar(dl);
        const pv = H.pv.subVectors(pole, shoulder);
        pv.addScaledVector(d, -pv.dot(d));
        const e = H.e.copy(prev.v).applyQuaternion(rootQ);
        e.addScaledVector(d, -e.dot(d));
        if (pv.lengthSq() > 1e-10 && e.lengthSq() > 1e-10) {
          pv.normalize();
          e.normalize();
          const ang = Math.atan2(H.c.crossVectors(e, pv).dot(d), e.dot(pv));
          const most = ELBOW_TURN * this.poseDt;
          if (Math.abs(ang) > most) pole = H.pole.copy(e.applyAxisAngle(d, Math.sign(ang) * most)).add(shoulder);
        }
      }
    }
    solveLimb(upper, lower, hand, s === 'l' ? this.limbs.arm_l : this.limbs.arm_r, wrist, pole, true);
    // (the elbow's way off the arm in his own space, as solveLimb bent it:
    // not the elbow's place, which an arm all but straight puts a hair off
    // the line, the arm's own move swamping it)
    prev.v.copy(SL.p).applyQuaternion(H.ri.copy(rootQ).invert());
    prev.n = this.poseN;
    setWorldQuat(hand, handWorldQ);
    if (s === 'l') this.placedL = true;
  }

  // Put hand `s` so that its grip sits at `pos` with the held item oriented
  // like the pose rig's `q` (item along +Z, the arm along -Y).
  placeHand(s, pos, q, rootQ, pole = null) {
    const handWorld = this.handWorld(s, q, H.q);
    // wrist position = grip minus the grip offset
    const wrist = H.wrist.copy(this.hand[s].grip).applyQuaternion(handWorld);
    wrist.subVectors(pos, wrist);
    this.placeWrist(s, wrist, handWorld, rootQ, pole);
  }

  // His fingers as his hands' poses have them (handPose); nothing else turns
  // them (the clips leave them out), so a hand's are set only when its pose
  // changes (fingersAs: the pose they are in), and their own matrices with
  // them (the skeleton's pose leaves them as they are: matrixAutoUpdate).
  fingers() {
    const b = this.bones;
    const as = this.fingersAs;
    for (let k = 0; k < 2; k++) {
      const s = k ? 'r' : 'l';
      const pose = this.t.hands[s][this.handPose[s]];
      if (as[s] === pose) continue;
      as[s] = pose;
      for (const name in pose) {
        const bone = b[name];
        bone.quaternion.copy(pose[name]);
        bone.updateMatrix();
      }
    }
  }

  // ---- the fall ------------------------------------------------------------------------

  // A fall at agent.fallT (0..1), in the frame Agent.fallRoot tips over: the
  // trunk and the arms turn from the pose he died in to the lying one (the
  // arms a little later); his feet stay where they stood a moment as his
  // knees give, then go where they lie, never under the ground (held there
  // in the world until the frame lies too: the lying legs are solved for its
  // end).
  fall(agent) {
    if (!this.fallen) this.layDown(agent);
    const f = this.fallen;
    const b = this.bones;
    const g = agent.fallT;
    // (a rider's by the time into his fall: falls.js, RIDE_FALL)
    const plan = agent.lie.ride ? agent.fallPlan : null;
    const tau = plan ? Math.min(agent.fallS, plan.time) : 0;
    // (dead getting up from his throw (Agent.riseRoot): his arms limp at
    // once)
    const rise = !!agent.lie.rise;
    const wt = plan ? smoothstep(0, plan.air + RIDE_FALL.trunk, tau) : smoothstep(0, 0.9, g);
    const wa = plan ? smoothstep(RIDE_FALL.arms[0], plan.air + RIDE_FALL.arms[1], tau) : rise ? smoothstep(0, RISE_ARMS, g) : smoothstep(0.1, 1, g);
    const wl = smoothstep(agent.fallDir > 0 ? 0.4 : 0.3, 0.95, g);
    for (let i = 0; i < LEGS; i++) f.bones[i].quaternion.slerpQuaternions(f.from[i], f.to[i], i < TRUNK ? wt : wa);
    b.pelvis.position.lerpVectors(f.pelvisFrom, this.t.pelvisRest, wt);
    // (a rider's trunk leaning out from his hips to the side he falls to,
    // at once: Agent.rideLean)
    const lean = plan ? agent.rideLean(tau) : 0;
    if (lean) {
      b.pelvis.updateWorldMatrix(true, false);
      U.a.setFromAxisAngle(Z, (-plan.side * lean) / 3);
      for (let i = 1; i < 4; i++) rotateWorld(f.bones[i], U.a);
    }
    // (a rider's from the saddle, or dead in his throw: his head out of the
    // ground as he rolls over onto his face, trunkUp)
    if (plan || agent.lie.shown) this.trunkUp(agent);

    // (dead getting up, as he lies too: his legs as riseLegs keeps them)
    if (g >= 1 && !rise) {
      for (let i = LEGS; i < FALL_BONES.length; i++) f.bones[i].quaternion.copy(f.to[i]);
      // (a rider's knees and elbows let down as he lies, as fast as they
      // were lifted: jointLift)
      const L = f.lift;
      if (plan && (L[0] || L[1] || L[2] || L[3])) this.rideJoints(agent);
    } else if (plan) {
      this.rideOff(agent, plan, tau);
    } else if (agent.lie.shown) {
      // (thrown off his horse and dead in his throw: his legs from as they
      // were shown, not standing on the ground, to how they lie, limp at
      // once (by THROWN_LIMP s); his hands and feet kept out of the ground
      // as he comes down, as a rider's (liftOut), each foot by its leg's
      // turn about the hip alone (no knee folding to lift a heel), and no
      // foot higher over the ground than it has been since he died
      // (footDown: a dead leg falls))
      const s = agent.fallS;
      // (dead getting up, his legs by the IK as his pelvis comes down over
      // them: riseLegs)
      if (rise) this.riseLegs(agent, agent.lie.rise.down);
      else {
        const limp = smoothstep(0, THROWN_LIMP, s);
        for (let i = LEGS; i < FALL_BONES.length; i++) f.bones[i].quaternion.slerpQuaternions(f.from[i], f.to[i], limp);
      }
      const k = this.k;
      this.deadLimbsFresh(f);
      for (let i = 0; i < 2; i++) {
        if (!rise && this.liftOut(agent, b[THIGHS[i]], b[FEET[i]], RIDE_FALL.foot * k, i, 1, true)) {
          refresh(b[CALVES[i]]);
          refresh(b[FEET[i]]);
        }
        if (!rise) this.footDown(agent, b[THIGHS[i]], b[CALVES[i]], b[FEET[i]], f.footTop[i], Infinity, Infinity);
        if (this.liftOut(agent, b[UPPERARMS[i]], b[HANDS[i]], RIDE_FALL.hand * k, i, RIDE_FALL.share, true)) {
          refresh(b[LOWERARMS[i]]);
          refresh(b[HANDS[i]]);
          this.liftOut(agent, b[LOWERARMS[i]], b[HANDS[i]], RIDE_FALL.hand * k, i, 1, true);
        }
      }
      // (no bone of his turning faster than THROWN_DEAD_RATE from as it was
      // shown: a limb kept out of the ground as it swings through it would
      // come round it at once, liftOut)
      if (!f.prevQ) {
        f.prevQ = f.bones.map((o, i) => f.from[i].clone());
        f.prevS = 0;
      }
      const most = THROWN_DEAD_RATE * Math.max(0, s - f.prevS);
      // (before he lands, the dying horse within his legs' reach for its
      // hold of them (near: deadLegOut); a leg it has held: the lowest its
      // ankle comes over its hip this frame as it falls from where the horse
      // last held it, as its pose is now: legFloors)
      let near = false;
      if (!rise && agent.lie.thrown) {
        const p = agent.fallPlan;
        near = p.t0 + Math.min(s, p.time) < p.tl + THROWN_NEAR;
      }
      const look = near && f.nearHorse;
      let falls = !rise && f.heldS !== null && (look || f.heldS[0] === f.heldS[0] || f.heldS[1] === f.heldS[1]) && this.legFloors(f, s, look);
      f.prevS = s;
      // (his legs lifting his knees no farther from how they lie than their
      // rate brings back by KNEE_END s before his fall ends: deadKnee, kneeTo)
      if (!rise) f.kneeBack = THROWN_DEAD_RATE * Math.max(0, agent.fallPlan.time - s - KNEE_END);
      for (let i = 0; i < f.bones.length; i++) f.bones[i].quaternion.copy(U.a.copy(f.prevQ[i]).rotateTowards(f.bones[i].quaternion, most));
      // (his legs let go by the dying horse for good at a pose farther from
      // the one before than DEAD_NEAR[1] with another among the DEAD_LET_GO
      // before it (a late frame alone held as any), each leg it held then
      // left where it was, as high over the ground: DEAD_NEAR, legsLeft)
      let letGo = false;
      if (f.nearHorse) {
        const long = this.poseDt > DEAD_NEAR[1];
        if (long && f.longPose > 0) {
          f.nearHorse = false;
          letGo = true;
        }
        f.longPose = long ? DEAD_LET_GO : Math.max(0, f.longPose - 1);
      }
      if (near && letGo) this.legsLeft(agent, f, s);
      // (each leg the horse has held falling no faster than under its own
      // weight (deadLegFall); the horse then keeps it out of itself as
      // before: deadLegOut)
      if (falls) {
        b.pelvis.updateWorldMatrix(true, false);
        for (let i = 0; i < 2; i++) if (FALL_LOW[i] < Infinity) this.deadLegFall(f, i, FALL_LOW[i]);
      }
      // (before he lands, the dying horse within his legs' reach: each leg
      // moved on no farther than keeps it out of the horse as the living
      // throw keeps his, or turned up out of it as the horse comes into it
      // (deadLegOut); its foot then let down no lower than the horse has
      // lifted it (footTop): a limp leg carried over the horse's back by his
      // body as it is thrown off, not let fall through it (568b0b8: his far
      // leg, from astride the barrel to how it lies, through it). The horse
      // as horseFrame has it at its own time (t0 + s); each leg's room in it
      // as the living throw's legs had it (thrownHeld.legs0), or as it was
      // as he died if he was never posed alive in this throw, and no more
      // of it once out. His poses near enough together as he died alone
      // (f.nearHorse, DEAD_NEAR[1]): farther apart, the horse rolls so far
      // into a leg between them that turning it up out of it flicked it to
      // and fro from pose to pose, as before there; its bones' world
      // matrices fresh as deadLegOut leaves them; whether it held each
      // (f.held))
      if (near && f.nearHorse) {
        const p = agent.fallPlan;
        const tt = p.t0 + Math.min(s, p.time);
        const H = this.thrownHeld;
        const legs0 = H && H.at === agent.throwPlan.at ? H.legs0 : f.legs0;
        const terrain = agent.battle.terrain;
        horseFrame(p, Math.min(s, p.time), terrain);
        b.pelvis.updateWorldMatrix(true, false);
        for (let i = 0; i < 2; i++) {
          const held = this.deadLegOut(f, i, p, tt, legs0[i], most);
          f.held[i] = held > 0;
          if (!held) continue;
          f.loose[i] = true;
          f.footTop[i] = Math.max(f.footTop[i], overGround(agent, b[FEET[i]]));
          // (held where it was or pushed out, or first caught by the
          // horse: it falls from here, from rest)
          if (held === DEAD_LEG_UP || f.heldS[i] !== f.heldS[i]) {
            f.heldS[i] = s;
            f.fallY[i] = NaN;
          }
        }
      } else if (f.held) f.held[0] = f.held[1] = false;
      // (and no deeper in the ground than THROWN_DEAD_DEEP[0] after it, as
      // far as their rate leaves room for (deeper a frame rather than a
      // snap), and than [1] whatever it takes; how high each foot is now,
      // footDown's next)
      this.deadLimbsFresh(f);
      const deep = -THROWN_DEAD_DEEP[0] * k;
      const hard = -THROWN_DEAD_DEEP[1] * k;
      // (his poses near enough together as he died, his feet then no lower
      // than [0] under how high they lie: f.nearFeet, DEAD_NEAR[0])
      const feet = !rise && f.nearFeet;
      const lying = (RIDE_FALL.foot - THROWN_DEAD_DEEP[0]) * k;
      const swing = -(THROWN_DEAD_DEEP[0] + DEAD_FEET_SWING) * k;
      for (let i = 0; i < 2; i++) {
        const j = LEGS + 4 * i;
        const u = TRUNK + 1 + 4 * i;
        for (let n = 0; n < 2; n++) {
          // (within their rate first; then whatever it takes)
          const clear = n ? hard : deep;
          if (this.liftOut(agent, b[THIGHS[i]], b[FEET[i]], clear, i, 1, true)) {
            if (!n) this.deadRate(f, j, most);
            refresh(b[CALVES[i]]);
            refresh(b[FEET[i]]);
          }
          if (this.liftOut(agent, b[UPPERARMS[i]], b[HANDS[i]], clear, i, RIDE_FALL.share, true)) {
            if (!n) this.deadRate(f, u, most);
            refresh(b[LOWERARMS[i]]);
            refresh(b[HANDS[i]]);
            if (this.liftOut(agent, b[LOWERARMS[i]], b[HANDS[i]], clear, i, 1, true)) {
              if (!n) this.deadRate(f, u + 1, most);
              refresh(b[HANDS[i]]);
            }
          }
        }
        // (let down again as far as their turn's limit leaves room for: a
        // foot no higher than it has been since, which a leg the horse let go
        // falling no faster than under its weight does not reach faster)
        this.footDown(agent, b[THIGHS[i]], b[CALVES[i]], b[FEET[i]], f.footTop[i], most - f.bones[j + 1].quaternion.angleTo(f.prevQ[j + 1]), most - f.bones[j].quaternion.angleTo(f.prevQ[j]));
        f.footTop[i] = Math.max(RIDE_FALL.foot * k, Math.min(f.footTop[i], FD_HIGH[0]));
        // (its foot down on the ground, as low as it lies: its fall is over,
        // the rest at their rate, as a leg the horse never held)
        if (f.heldS && FD_HIGH[0] <= RIDE_FALL.foot * k) f.heldS[i] = NaN;
        // (his knee out of the ground, ahead of his hip coming down onto it,
        // as far as their rate leaves room for, his ankle kept on its way
        // along the ground: deadKnee; not getting up: riseLegs keeps a knee
        // on the ground as he goes down over it)
        if (!rise) this.deadKnee(agent, f, i, j, most);
        // (his poses near enough together, his foot then as high as it lies,
        // but for THROWN_DEAD_DEEP[0], as far as his thigh's rate leaves room
        // for; not a foot swinging through the ground: DEAD_NEAR. And no lower
        // than it was before (LIFT_Q): a thigh the ground's last pass had
        // turned past its rate, the rate took it back towards as it was last
        // posed, and a leg pointing down from hips come down since took its
        // foot into the ground (8567cce on: posed 2 and 4 steps apart in turn,
        // 10.3 cm under it, and after 2, 2, 3, 4, 2, 3, 3, 2, 4 and 2 steps in
        // turn, 13.9 cm; 568b0b8 and here, 6.8 and 8.4; bfb06a3, posed every
        // step until he died and every 3rd since, 39.5 cm for a pose, its knee
        // over the ground).
        // A leg the dying horse has let go (f.loose, not held this pose) first
        // turned up about its hip as far as keeps its foot that high, whatever
        // the turn takes (looseFoot), as high as it lies once his poses have
        // come farther apart than DEAD_NEAR[1] (poseGap: its rate spent
        // swinging it on towards how it lies, the lift after it does not get
        // so high); then lifted, as far as its rate leaves room for, as high
        // as it lies. Its fall over as its foot first touched the ground
        // (FD_HIGH, f.heldS), his hips still 60 cm up and coming down onto
        // it, it was swung a long pose's turn on through the ground towards
        // how it lies, and the ground's passes, their rate spent and the hard
        // one's turn worked out for the ground under the foot where it was,
        // left it in it on a slope (bfb06a3, posed every step until he died
        // and every 3rd or 4th since: in 7 deaths of 2862 before te, 3.6 to
        // 6.7 cm (39.5 with the lift after them); 8567cce: those feet 5.3 to
        // 6.2 cm over it); and lifted only as high as THROWN_DEAD_DEEP[0]
        // under how it lies, as much as 3.4 cm lower than 8567cce's (94
        // deaths of the fine sweeps). Turned up so as high as it lies at 60 Hz
        // too (as first tried), a thigh turned faster than THROWN_DEAD_RATE in
        // 6 deaths more, up to 0.256 rad a 60 Hz frame (14 of 2916 for 8))
        if (feet) {
          const loose = f.loose !== null && f.loose[i] && !f.held[i];
          if (loose) this.looseFoot(agent, i, this.poseGap > DEAD_NEAR[1] ? RIDE_FALL.foot * k : lying);
          const was = overGround(agent, b[FEET[i]]);
          if (was >= swing) {
            LIFT_Q.copy(b[THIGHS[i]].quaternion);
            if (this.liftOut(agent, b[THIGHS[i]], b[FEET[i]], loose ? RIDE_FALL.foot * k : lying, i, 1, true)) {
              this.deadRate(f, j, most);
              refresh(b[CALVES[i]]);
              refresh(b[FEET[i]]);
              if (overGround(agent, b[FEET[i]]) < was) {
                b[THIGHS[i]].quaternion.copy(LIFT_Q);
                refresh(b[THIGHS[i]]);
                refresh(b[CALVES[i]]);
                refresh(b[FEET[i]]);
              }
            }
          }
        }
      }
      // (a leg the horse holds: its knee and ankle over the ground, as it is
      // posed now (legsLeft's); a falling leg's ankle over its hip and the hip
      // in the world, and the ankle's height when its fall began: legFloors')
      if (f.held) {
        for (let i = 0; i < 2; i++) {
          f.kneeOver[i] = f.held[i] ? overGround(agent, b[CALVES[i]]) : NaN;
          f.ankleOver[i] = f.held[i] ? overGround(agent, b[FEET[i]]) : NaN;
        }
      }
      if (f.heldS && (f.heldS[0] === f.heldS[0] || f.heldS[1] === f.heldS[1])) {
        b.pelvis.updateWorldMatrix(true, false);
        for (let i = 0; i < 2; i++) {
          if (!(f.heldS[i] === f.heldS[i])) {
            f.legY[i] = NaN;
            continue;
          }
          f.legY[i] = this.ankleOverHip(i);
          f.hipY[i] = FL.hy;
          if (!(f.fallY[i] === f.fallY[i])) f.fallY[i] = FL.hy + f.legY[i];
        }
      }
      for (let i = 0; i < f.bones.length; i++) f.prevQ[i].copy(f.bones[i].quaternion);
    } else this.fallLegs(agent, wl);
  }

  // His legs as he falls on foot (fall; `wl` of the way): the foot as it
  // stood on the ground (in the world), turning to how it lies; the ankle
  // from where it stood to where it lies, as high as keeps it and the toes
  // (as the foot turns) out of the ground; the knee between by the IK.
  fallLegs(agent, wl) {
    const f = this.fallen;
    const b = this.bones;
    const terrain = agent.battle.terrain;
    const toLocalQ = U.c.copy(U.q).invert();
    for (let k = 0; k < 2; k++) {
      const s = k ? 'r' : 'l';
      const footQ = U.d.copy(toLocalQ).multiply(f.feetQFrom[k]).slerp(f.feetQTo[k], wl);
      const toe = U.v4.copy(b[`ball_${s}`].position).multiplyScalar(this.k).applyQuaternion(footQ).applyQuaternion(U.q);
      const foot = U.v1.lerpVectors(f.feetFrom[k], f.feetTo[k], wl);
      foot.y = Math.max(foot.y, terrain.heightAt(foot.x, foot.z) + 0.06 * this.k, terrain.heightAt(foot.x + toe.x, foot.z + toe.z) + 0.02 - toe.y);
      foot.applyMatrix4(U.toLocal);
      const hip = b[`thigh_${s}`].getWorldPosition(U.v2);
      const pole = U.v3.lerpVectors(f.polesFrom[k], f.polesTo[k], wl).add(hip);
      solveLimb(b[`thigh_${s}`], b[`calf_${s}`], b[`foot_${s}`], this.limbs[`leg_${s}`], foot, pole);
      setWorldQuat(b[`foot_${s}`], footQ);
      const i = LEGS + 3 + 4 * k;
      f.bones[i].quaternion.slerpQuaternions(f.from[i], f.to[i], wl);
    }
  }

  // Dead on his hands and knees or getting up (Agent.riseRoot), his legs
  // (`wl` of the way: as far as his pelvis has come down): each ankle from
  // where it was to where it lies, no higher over the ground than it was or
  // will lie (a dead leg does not lift; and no more than RISE_FOOT_UP higher
  // than it was: a foot in the ground as he died lies a little lower) nor
  // lower than it was (if it was under 6 cm), within the leg's reach of the
  // hip (THROWN_REACH of its length); a knee on the ground (RISE_KNEE_DOWN)
  // bent towards where it was (it stays there as he goes down over it), any
  // knee then as it lies; the foot turning to how it lies.
  riseLegs(agent, wl) {
    const f = this.fallen;
    const b = this.bones;
    const terrain = agent.battle.terrain;
    const toLocalQ = U.c.copy(U.q).invert();
    // (the pelvis' world matrix and turn once for both legs; each thigh's
    // fresh from it: legIK's)
    b.pelvis.updateWorldMatrix(true, false);
    const P = worldQuat(b.pelvis, LK.p);
    for (let k = 0; k < 2; k++) {
      const info = this.limbs[LEG_LIMBS[k]];
      const from = f.feetFrom[k];
      const to = f.feetTo[k];
      const thigh = b[THIGHS[k]];
      refresh(thigh);
      const hip = U.v2.setFromMatrixPosition(thigh.matrixWorld);
      const H = U.v3.copy(hip).applyQuaternion(U.q).add(U.p);
      const foot = U.v1.lerpVectors(from, to, wl);
      const top = Math.min(Math.max(from.y, to.y), from.y + RISE_FOOT_UP * this.k);
      foot.y = Math.min(top, Math.max(foot.y, terrain.heightAt(foot.x, foot.z) + f.footLift[k]));
      const reach = (info.a + info.b) * THROWN_REACH;
      const dy = foot.y - H.y;
      const far = Math.hypot(foot.x - H.x, foot.z - H.z);
      if (far * far + dy * dy > reach * reach && far > 1e-6) {
        const most = Math.sqrt(Math.max(0, reach * reach - dy * dy)) / far;
        foot.x = H.x + (foot.x - H.x) * most;
        foot.z = H.z + (foot.z - H.z) * most;
      }
      // (and no nearer it than leaves the knee bent as f.bends has it: slid
      // back along the ground the way his feet will lie)
      const near = Math.sqrt(info.a * info.a + info.b * info.b + 2 * info.a * info.b * Math.cos(f.bends[k]));
      if (far * far + dy * dy < near * near) {
        const lie = agent.lie;
        const bx = -lie.dx;
        const bz = -lie.dz;
        // (how far back: the root of (rx + bx s)^2 + (rz + bz s)^2 = near^2 - dy^2)
        const rx = foot.x - H.x;
        const rz = foot.z - H.z;
        const pb = rx * bx + rz * bz;
        const w = near * near - dy * dy - (rx * rx + rz * rz) + pb * pb;
        if (w > 0) {
          const back = Math.sqrt(w) - pb;
          foot.x += bx * back;
          foot.z += bz * back;
          foot.y = Math.min(foot.y, top);
        }
      }
      foot.applyMatrix4(U.toLocal);
      const pole = f.kneesDown[k] ? U.v4.copy(f.kneesFrom[k]).applyMatrix4(U.toLocal).sub(hip).lerp(f.polesTo[k], wl).add(hip) : U.v4.lerpVectors(f.polesFrom[k], f.polesTo[k], wl).add(hip);
      legIK(P, thigh, b[CALVES[k]], b[FEET[k]], info, foot, pole, U.d.copy(toLocalQ).multiply(f.feetQFrom[k]).slerp(f.feetQTo[k], wl));
      const i = LEGS + 3 + 4 * k;
      f.bones[i].quaternion.slerpQuaternions(f.from[i], f.to[i], wl);
    }
  }

  // A rider's legs as he falls from the saddle (`tau` s into it; Agent's
  // fallPlan: falls.js): each turned about its hip from the saddle to its
  // key (layDown: round the horse, not through it; his feet out of the
  // stirrups at once) by RIDE_FALL's time: the near one (on the side he
  // falls to) down and out, the far one out and up over the horse; then to
  // how it lies (the near one from then, the far one from RIDE_FALL.down s
  // before he touches the ground) by the time he has slid RIDE_FALL.lie of
  // the way. His feet and hands kept out of the ground (liftOut).
  rideOff(agent, plan, tau) {
    const f = this.fallen;
    const b = this.bones;
    const end = plan.air + RIDE_FALL.lie * (plan.time - plan.air) + RIDE_FALL.into;
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const near = side === plan.side;
      const key = near ? RIDE_FALL.near : RIDE_FALL.far;
      // (the far leg at once as fast as his body leaves it: it is on the
      // horse's far side)
      const out = near ? smoothstep(0, key[3], tau) : Math.sin(HALF_PI * Math.min(1, tau / key[3]));
      const down = smoothstep(near ? key[3] : plan.air - RIDE_FALL.down, end, tau);
      for (let j = 0; j < 4; j++) {
        const n = LEGS + 4 * i + j;
        const q = f.bones[n].quaternion;
        if (j < 3) q.slerpQuaternions(f.from[n], f.keys[3 * i + j], out).slerp(f.to[n], down);
        else q.slerpQuaternions(f.from[n], f.to[n], down);
      }
    }
    // each leg no higher than RIDE_FALL.legUp over the level; his feet and
    // hands out of the ground: each leg turned up about its hip, each arm
    // about its shoulder, RIDE_FALL.share of the way, then about the knee
    // or the elbow the rest
    const k = this.k;
    if (tau < end) {
      horseFrame(plan, tau, agent.battle.terrain);
      // (the legs' world matrices from the pelvis' down: keepDown)
      b.pelvis.updateWorldMatrix(true, false);
      for (let i = 0; i < 2; i++) this.keepDown(b[THIGHS[i]], b[CALVES[i]], b[FEET[i]], RIDE_FALL.legUp, -plan.sx, -plan.sz, agent.lie.ride.air, plan);
      if (tau < plan.air) for (let i = 0; i < 2; i++) this.legOut(plan, tau, i, agent.lie.ride.legs0[i]);
    }
    for (let i = 0; i < 2; i++) {
      if (this.liftOut(agent, b[THIGHS[i]], b[FEET[i]], RIDE_FALL.foot * k, i, RIDE_FALL.share)) this.liftOut(agent, b[CALVES[i]], b[FEET[i]], RIDE_FALL.foot * k, i, 1);
      if (this.liftOut(agent, b[UPPERARMS[i]], b[HANDS[i]], RIDE_FALL.hand * k, i, RIDE_FALL.share)) this.liftOut(agent, b[LOWERARMS[i]], b[HANDS[i]], RIDE_FALL.hand * k, i, 1);
    }
    this.rideJoints(agent);
  }

  // (fallen from the saddle or dead in his throw: his trunk turned up about
  // his waist (spine_01's origin) and the level line across the way it
  // points from there, as far as lifts his skull (both ends of its capsule:
  // SKULL_CAPSULE) to TRUNK_UP[0] m under the ground at the deepest, the
  // turn (fallen.up) no more than TRUNK_UP[1] rad, changing no faster than
  // TRUNK_UP[2] rad/s; as he lies (his fall's last pose) let down, his lie
  // as it was. Rolled over from his side onto his face, his shoulder and
  // his head would go into the ground before his root has turned to lie
  // (Agent.rideRoot, thrownReplay): the broad of his shoulders under him,
  // his frame's long line dipping on the way, on a slope still level as
  // the ground rises to his head. His own space, U his root; his trunk's
  // world matrices fresh after.)
  trunkUp(agent) {
    const f = this.fallen;
    const b = this.bones;
    const bones = f.bones;
    b.pelvis.updateWorldMatrix(true, false);
    for (let i = 1; i <= FALL_HEAD; i++) refresh(bones[i]);
    const O = TU.o.setFromMatrixPosition(b.spine_01.matrixWorld);
    const N = TU.n.setFromMatrixPosition(b.neck_01.matrixWorld);
    const H = TU.h.setFromMatrixPosition(b.head.matrixWorld);
    // (the world's up in his own space; the level line across his trunk:
    // none, his trunk upright, and no turn)
    const up = TU.up.set(0, 1, 0).applyQuaternion(TU.q.copy(U.q).invert());
    const A = TU.a.subVectors(N, O).cross(up);
    const al = A.length();
    if (!(al > 1e-4)) {
      f.up = 0;
      return;
    }
    A.divideScalar(al);
    let th = 0;
    if (agent.fallT < 1) {
      const C = TU.c.subVectors(H, N).setLength(SKULL_CAPSULE[0]).add(H);
      const clear = SKULL_CAPSULE[1] - TRUNK_UP[0];
      th = Math.min(TRUNK_UP[1], Math.max(this.turnUp(agent, H, O, A, up, clear), this.turnUp(agent, C, O, A, up, clear)));
    }
    const dt = this.poseDt;
    if (dt > 0) th = f.up + clamp(th - f.up, -TRUNK_UP[2] * dt, TRUNK_UP[2] * dt);
    f.up = th;
    if (!(th > 0)) return;
    rotateWorld(b.spine_01, U.a.setFromAxisAngle(A, th));
    for (let i = 2; i <= FALL_HEAD; i++) refresh(bones[i]);
  }

  // (trunkUp's: the turn about A through O (his own space, `up` the world's
  // up in it) that lifts P to `clear` m over the ground under it; 0 if it
  // is that high already)
  turnUp(agent, P, O, A, up, clear) {
    const W = TU.w.copy(P).applyQuaternion(U.q).add(U.p);
    const lack = agent.battle.terrain.heightAt(W.x, W.z) + clear - W.y;
    if (!(lack > 0)) return 0;
    const w = TU.v.subVectors(P, O);
    w.addScaledVector(A, -w.dot(A));
    const wy = w.dot(up);
    const vy = TU.x.crossVectors(A, w).dot(up);
    const R = Math.hypot(wy, vy);
    if (R < 1e-4) return 0;
    return Math.max(0, Math.atan2(vy, wy) - Math.acos(clamp((wy + lack) / R, -1, 1)));
  }

  // (fallen from the saddle: his knees and elbows over the ground, jointLift)
  rideJoints(agent) {
    const b = this.bones;
    const k = this.k;
    for (let i = 0; i < 2; i++) {
      this.jointLift(agent, b[THIGHS[i]], b[CALVES[i]], b[FEET[i]], RIDE_FALL.foot * k, i, 2 + i);
      this.jointLift(agent, b[UPPERARMS[i]], b[LOWERARMS[i]], b[HANDS[i]], RIDE_FALL.hand * k, i, i);
    }
  }

  // (fallen from the saddle: a limb's middle joint (`lower`'s origin) kept
  // THROWN_JOINT m over the ground, as a thrown rider's (rolled onto, a limb
  // under him would go into it): the limb turned about its root (`upper`'s
  // origin) and his forward line, out from or in to his side, the nearer
  // way, as far as lifts the joint so, the turn (fallen.lift[slot]) no more
  // than RIDE_JOINT_MOST rad, changing no faster than RIDE_JOINT_RATE
  // rad/s (a limb hanging straight down would be flung up at once; about a
  // line of his own body, not of the limb's way, which swings round as it
  // nears the upright); its end (`end`) then `clear` m over the ground,
  // turned about the joint. His own space, U his root.)
  jointLift(agent, upper, lower, end, clear, i, slot) {
    const f = this.fallen;
    const last = f.lift[slot];
    const w = lower.getWorldPosition(JU.w).applyQuaternion(U.q).add(U.p);
    const need = agent.battle.terrain.heightAt(w.x, w.z) + THROWN_JOINT * this.k - w.y;
    if (need <= 0 && last === 0) return;
    const j = JU.j.setFromMatrixPosition(lower.matrixWorld);
    const u = JU.u.copy(j).sub(JU.a.setFromMatrixPosition(upper.matrixWorld));
    // (his forward line: the joint's way off it, u, and square to both, v)
    u.z = 0;
    const rho = u.length();
    let th = 0;
    if (need > 0 && rho > 1e-4) {
      u.divideScalar(rho);
      const v = JU.v.set(-u.y, u.x, 0);
      // (the world's up in his own space: how high the joint goes as it
      // turns)
      const up = JU.up.set(0, 1, 0).applyQuaternion(JU.q.copy(U.q).invert());
      const uy = u.dot(up);
      const vy = v.dot(up);
      // (not with his forward line near the upright: the turn would swing
      // the limb round over the ground, not up off it)
      const A = Math.hypot(uy, vy);
      if (A > RIDE_JOINT_LEVEL) {
        const best = Math.atan2(vy, uy);
        const alpha = Math.acos(clamp((uy + need / rho) / A, -1, 1));
        th = best >= 0 ? Math.max(0, best - alpha) : Math.min(0, best + alpha);
      }
    }
    th = clamp(th, -RIDE_JOINT_MOST, RIDE_JOINT_MOST);
    const dt = this.poseDt;
    if (dt > 0) th = last + clamp(th - last, -RIDE_JOINT_RATE * dt, RIDE_JOINT_RATE * dt);
    f.lift[slot] = th;
    if (th === 0) return;
    rotateWorld(upper, JU.r.setFromAxisAngle(Z, th));
    if (this.liftOut(agent, lower, end, clear, i, 1)) refresh(end);
  }

  // A limb (`upper` its root bone, `end` the bone at its end) turned up about
  // its root (in the world) so that its end is no lower than `clear` m over
  // the ground (or `share` of the turn that takes): about the level line
  // across the way it points (v x up), or, the nearer it points straight up
  // or down, about the body's own forward line, the way that turns it out to
  // its side (`i` 0: his left).
  // Whether it was turned (false: its end over the ground as it was).
  liftOut(agent, upper, end, clear, i, share, fresh = false) {
    const h = (fresh ? U.v1.setFromMatrixPosition(end.matrixWorld) : end.getWorldPosition(U.v1)).applyQuaternion(U.q).add(U.p);
    const floor = agent.battle.terrain.heightAt(h.x, h.z) + clear;
    if (h.y >= floor) return false;
    // (its root's world matrix as fresh as its end's: on the way to it)
    const v = U.v2.subVectors(h, U.v3.setFromMatrixPosition(upper.matrixWorld).applyQuaternion(U.q).add(U.p));
    const len = v.length();
    const turn = share * (Math.asin(clamp((v.y + floor - h.y) / len, -1, 1)) - Math.asin(clamp(v.y / len, -1, 1)));
    if (!(turn > 0)) return true;
    const axis = U.v3.set(-v.z / len, 0, v.x / len);
    const level = axis.length();
    if (level < LIFT_AXIS) {
      const fwd = U.v4.set(0, 0, i ? -1 : 1).applyQuaternion(U.q);
      fwd.y = 0;
      if (fwd.dot(axis) < 0) fwd.negate();
      axis.addScaledVector(fwd, LIFT_AXIS - level);
    }
    if (axis.lengthSq() < 1e-12) return true;
    rotateWorld(upper, U.a.setFromAxisAngle(axis.normalize().applyQuaternion(U.c.copy(U.q).invert()), turn));
    return true;
  }

  // (dead in his throw: the world matrices of his trunk's, arms' and legs'
  // bones (FALL_BONES, his fall's) fresh from the pelvis' parent down, once,
  // for the turns that keep his hands and feet out of the ground (fall))
  deadLimbsFresh(f) {
    this.bones.pelvis.updateWorldMatrix(true, false);
    const bones = f.bones;
    // (not the neck's and head's: nothing below them, no turn of theirs
    // asked for)
    for (let i = 1; i < bones.length; i++) if (i !== FALL_NECK && i !== FALL_HEAD) refresh(bones[i]);
  }

  // (dead in his throw, the dying horse he is thrown off as horseFrame
  // has it: his leg `i` (f.bones[j..j+3]) moved on from as it was last
  // posed (f.prevQ) towards as it is posed now no farther than keeps it out
  // of the horse as the living throw keeps his (THROWN_LEG_HORSE off, no
  // deeper than `at0` has it, its clock the throw's, `tt`: legOutOfHorse),
  // the share found in DEAD_LEG_HALVES halvings; with none at all out of it
  // (the horse came into it as it rolls over), turned up out of it about
  // the hip from as it was (legOut), no more than `most` rad
  // (THROWN_DEAD_RATE: deadRate), or, if that leaves it deeper in it than
  // as it is posed now (no way out found within the turn: a pose long after
  // the last, the horse rolled far between), as it is posed now. Its room
  // in the horse (`at0`) then no more than it has as it is left. Whether it
  // was held so (not as posed now): 0 not, DEAD_LEG_UP held where it was or
  // pushed out (it falls from here, from rest: deadLegFall), DEAD_LEG_ON
  // moved on; its bones' world matrices fresh from the thigh's parent's.)
  deadLegOut(f, i, p, tt, at0, most) {
    const b = this.bones;
    const chain = LEG_CHAIN[i];
    const j = LEGS + 4 * i;
    const prev = f.prevQ;
    if (!this.deadLegIn(chain, p, tt, at0, KEEP_OUT)) return 0;
    const past = LEG_PAST[0];
    for (let n = 0; n < 4; n++) DL[n].copy(f.bones[j + n].quaternion);
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < DEAD_LEG_HALVES; k++) {
      const m = 0.5 * (lo + hi);
      for (let n = 0; n < 4; n++) f.bones[j + n].quaternion.slerpQuaternions(prev[j + n], DL[n], m);
      if (this.deadLegIn(chain, p, tt, at0)) hi = m;
      else lo = m;
    }
    for (let n = 0; n < 4; n++) f.bones[j + n].quaternion.slerpQuaternions(prev[j + n], DL[n], lo);
    for (let n = 0; n < 4; n++) refresh(b[chain[n]]);
    let held = true;
    if (lo === 0) {
      this.legOut(p, tt, i, at0, true);
      this.deadRate(f, j, most);
      if (this.deadLegIn(chain, p, tt, at0) && LEG_PAST[0] > past) {
        for (let n = 0; n < 4; n++) f.bones[j + n].quaternion.copy(DL[n]);
        held = false;
      }
    }
    this.deadLegIn(chain, p, tt, at0, true);
    return !held ? 0 : lo === 0 ? DEAD_LEG_UP : DEAD_LEG_ON;
  }

  // (dead in his throw, before his legs' turns are limited to their rate:
  // for each leg the dying horse has held (f.heldS: when it last did), the
  // lowest its ankle may come over its hip in the world this frame, into
  // FALL_LOW (Infinity: none): as it was (f.legY) less as far as a limp leg
  // swinging down about a still hip from rest turns its ankle since it was
  // let go (fallTurn), no farther than a free fall from where it was let go
  // (f.fallY) takes it past his hip's own drop since (freeDrop, f.hipY), or
  // less its pose's own drop if more (f.poseY: held as posed, it falls as
  // posed); each hip's height in the world into HIP_Y (and the pose's ankle
  // for the others too, `look`: the horse may hold them this frame).
  // Whether any leg falls. The legs' world matrices fresh from the pelvis'.)
  legFloors(f, s, look) {
    this.bones.pelvis.updateWorldMatrix(true, false);
    let any = false;
    for (let i = 0; i < 2; i++) {
      const u = f.heldS[i];
      FALL_LOW[i] = Infinity;
      if (!(u === u) && !look) {
        f.poseY[i] = NaN;
        continue;
      }
      const y = this.ankleOverHip(i);
      HIP_Y[i] = FL.hy;
      if (u === u && f.legY[i] === f.legY[i]) {
        const pose = f.poseY[i] === f.poseY[i] ? Math.max(0, f.poseY[i] - y) : 0;
        const free = Math.max(0, freeDrop(f.fallY[i] - f.hipY[i] - f.legY[i], s - f.prevS) - (f.hipY[i] - FL.hy));
        FALL_LOW[i] = f.legY[i] - Math.max(pose, Math.min(free, FL.l * fallTurn(f.prevS - u, s - u)));
        any = true;
      }
      f.poseY[i] = y;
    }
    return any;
  }

  // (dead in his throw, his legs let go by the dying horse for good: each
  // leg it held at the pose before left where it was, as it was on his hip
  // (f.prevQ) and turned up out of the ground as far as keeps its knee and
  // its ankle as high over it as they were then (f.kneeOver, f.ankleOver:
  // liftOut, the thigh about the hip, then the shin about the knee), not
  // falling this pose (FALL_LOW none); from the next on falling from there,
  // from rest. The pelvis' world matrix fresh.)
  legsLeft(agent, f, s) {
    const b = this.bones;
    b.pelvis.updateWorldMatrix(true, false);
    for (let i = 0; i < 2; i++) {
      if (!f.held[i] || !(f.kneeOver[i] === f.kneeOver[i])) continue;
      const j = LEGS + 4 * i;
      for (let n = 0; n < 4; n++) f.bones[j + n].quaternion.copy(f.prevQ[j + n]);
      refresh(b[THIGHS[i]]);
      refresh(b[CALVES[i]]);
      refresh(b[FEET[i]]);
      if (this.liftOut(agent, b[THIGHS[i]], b[CALVES[i]], f.kneeOver[i], i, 1, true)) {
        refresh(b[CALVES[i]]);
        refresh(b[FEET[i]]);
      }
      if (this.liftOut(agent, b[CALVES[i]], b[FEET[i]], f.ankleOver[i], i, 1, true)) refresh(b[FEET[i]]);
      FALL_LOW[i] = Infinity;
      f.heldS[i] = s;
      f.fallY[i] = NaN;
    }
  }

  // (dead in his throw, his leg `i` the dying horse has held: moved on from
  // as it was last frame (f.prevQ) towards as it is posed now no farther
  // than keeps its ankle at least `low` m over its hip in the world, thigh,
  // calf, foot and ball by the same share of their way (the share found in
  // DEAD_LEG_HALVES halvings); as it was still lower (his trunk turned, his
  // body falling faster than the leg may), its thigh turned up about the
  // hip in the world as far as that takes, about the level line across the
  // leg's way (liftOut's): a limp leg is not swung round by his trunk. Its
  // bones' world matrices left to the caller's; the pelvis' fresh.)
  deadLegFall(f, i, low) {
    const j = LEGS + 4 * i;
    if (this.ankleOverHip(i) >= low) return;
    const T0 = f.bones[j].quaternion;
    const T1 = f.bones[j + 1].quaternion;
    FL.q[0].copy(T0);
    FL.q[1].copy(T1);
    T0.copy(f.prevQ[j]);
    T1.copy(f.prevQ[j + 1]);
    const y0 = this.ankleOverHip(i);
    let lo = 0;
    if (y0 >= low) {
      let hi = 1;
      for (let k = 0; k < DEAD_LEG_HALVES; k++) {
        const m = 0.5 * (lo + hi);
        T0.slerpQuaternions(f.prevQ[j], FL.q[0], m);
        T1.slerpQuaternions(f.prevQ[j + 1], FL.q[1], m);
        if (this.ankleOverHip(i) >= low) lo = m;
        else hi = m;
      }
      T0.slerpQuaternions(f.prevQ[j], FL.q[0], lo);
      T1.slerpQuaternions(f.prevQ[j + 1], FL.q[1], lo);
    } else {
      const v = FL.a;
      const len = FL.l;
      const turn = Math.asin(clamp((v.y + low - y0) / len, -1, 1)) - Math.asin(clamp(v.y / len, -1, 1));
      const axis = U.v3.set(-v.z / len, 0, v.x / len);
      if (turn > 0 && axis.lengthSq() > 1e-6) rotateWorld(this.bones[THIGHS[i]], U.a.setFromAxisAngle(axis.normalize().applyQuaternion(U.c.copy(U.q).invert()), turn));
    }
    for (let n = 2; n < 4; n++) {
      const q = f.bones[j + n].quaternion;
      q.slerpQuaternions(f.prevQ[j + n], U.a.copy(q), lo);
    }
  }

  // (dead in his throw, his leg `i` the dying horse has let go: its thigh
  // turned up about the hip in the world, about the level line across the
  // leg's way (the body's forward line mixed in near the upright, as
  // liftOut's), as far as puts its ankle `clear` m over the ground under
  // where the turn takes it, whatever the turn takes: worked out for the
  // ground under the ankle as it is, then for the ground under where that
  // turn takes it, LOOSE_TRIES times in all (liftOut's, for the ground under
  // it where it was, came short on a slope); as high as it turns if it
  // cannot get so high; not at all if it is that high. Its ankle's height
  // over the hip turned th: A cos th + B sin th (the line level, its own
  // height no part of it), the highest at th = top. The leg's world
  // matrices fresh as they were, and after (fall).)
  looseFoot(agent, i, clear) {
    const b = this.bones;
    const terrain = agent.battle.terrain;
    const h = LF.h.setFromMatrixPosition(b[FEET[i]].matrixWorld).applyQuaternion(U.q).add(U.p);
    let g = terrain.heightAt(h.x, h.z) + clear;
    if (h.y >= g) return;
    const o = LF.o.setFromMatrixPosition(b[THIGHS[i]].matrixWorld).applyQuaternion(U.q).add(U.p);
    const v = LF.v.subVectors(h, o);
    const len = v.length();
    if (len < 1e-6) return;
    const a = LF.a.set(-v.z / len, 0, v.x / len);
    const level = a.length();
    if (level < LIFT_AXIS) {
      const fwd = LF.f.set(0, 0, i ? -1 : 1).applyQuaternion(U.q);
      fwd.y = 0;
      if (fwd.dot(a) < 0) fwd.negate();
      a.addScaledVector(fwd, LIFT_AXIS - level);
    }
    if (a.lengthSq() < 1e-12) return;
    a.normalize();
    const A = v.y;
    const B = LF.w.crossVectors(a, v).y;
    const R = Math.hypot(A, B);
    if (R < 1e-6) return;
    const top = Math.atan2(B, A);
    if (!(top > 0)) return;
    let th = 0;
    for (let n = 1; ; n++) {
      th = Math.max(0, top - Math.acos(clamp((g - o.y) / R, -1, 1)));
      if (n === LOOSE_TRIES) break;
      const e = LF.w.copy(v).applyAxisAngle(a, th).add(o);
      g = terrain.heightAt(e.x, e.z) + clear;
    }
    if (!(th > 0)) return;
    rotateWorld(b[THIGHS[i]], LF.q.setFromAxisAngle(a.applyQuaternion(U.c.copy(U.q).invert()), th));
    refresh(b[CALVES[i]]);
    refresh(b[FEET[i]]);
  }

  // (deadLegFall's: his leg `i`'s ankle's height over its hip in the world
  // as it is posed, m; its length into FL.l, its way from the hip into FL.a
  // (in the world), the hip's height in the world into FL.hy. Its world
  // matrices made fresh from the pelvis'.)
  ankleOverHip(i) {
    const b = this.bones;
    refresh(b[THIGHS[i]]);
    refresh(b[CALVES[i]]);
    refresh(b[FEET[i]]);
    const h = FL.h.setFromMatrixPosition(b[THIGHS[i]].matrixWorld);
    const v = FL.a.setFromMatrixPosition(b[FEET[i]].matrixWorld).sub(h).applyQuaternion(U.q);
    FL.l = v.length();
    FL.hy = h.applyQuaternion(U.q).y + U.p.y;
    return v.y;
  }

  // (deadLegOut: whether the leg `chain` as posed (its bones' world matrices
  // made fresh; its points in the world into LEGP, its hip first) is in the
  // horse as horseFrame has it more than its rule lets it, and how far
  // (legOutOfHorse's look: LEG_PAST); none if its hip is out of the leg's
  // reach of it (legNearHorse); `keep`, its room in it (`at0`) kept to as it
  // is (KEEP_OUT: if it is out of it, in the same look))
  deadLegIn(chain, p, tt, at0, keep = false) {
    const b = this.bones;
    for (let n = 0; n < 4; n++) {
      refresh(b[chain[n]]);
      const v = U.v1.setFromMatrixPosition(b[chain[n]].matrixWorld).applyQuaternion(U.q).add(U.p);
      LEGP[3 * n] = v.x;
      LEGP[3 * n + 1] = v.y;
      LEGP[3 * n + 2] = v.z;
    }
    if (!legNearHorse(p, LEGP[0], LEGP[1], LEGP[2], true)) return false;
    return legOutOfHorse(p, tt, ITEM_HORSE, THROWN_LEG_HORSE, LEGP, 4, at0, keep, true);
  }

  // (dead in his throw: his knee (his calf's origin; `i` 0 his left, `j`
  // his thigh's place in f.bones) out of the ground under it (a dead body
  // going on down onto its knees, or let down to lie with them still under
  // it: its legs give way, sliding out straight behind him as he lies): his
  // ankle moved along the ground on its way from his hip (kneeAnkle; or that
  // way turned KNEE_TURN about the upright, the one that leaves the knee
  // highest, the way it was last moved on kept (f.kneeTurn): kneeWay), his
  // leg bent to it in its own plane as it was (solveLimb, its knee the
  // pole), its foot's turn kept, as far as lifts the knee THROWN_DEAD_KNEE[0]
  // m over the ground and as far again as his hip comes down in KNEE_LEAD s
  // (f.kneeHip, poseDt: the leg gives way ahead of the body coming down onto
  // it) (or the leg straight, or the ankle [1] m out), and no farther than
  // keeps its thigh, calf and foot within `most` rad of as they were last
  // frame and within f.kneeBack of how they lie (kneeFit, kneeTo: a dead leg
  // no faster than the rest, its ankle on its way along the ground, and
  // lying as his fall ends; none of it in his fall's last KNEE_END s, his
  // legs only let back to how they lie). His own space, U his root; his
  // leg's world matrices fresh, and fresh after.)
  deadKnee(agent, f, i, j, most) {
    const b = this.bones;
    const thigh = b[THIGHS[i]];
    const calf = b[CALVES[i]];
    const foot = b[FEET[i]];
    const terrain = agent.battle.terrain;
    const K = KN.k.setFromMatrixPosition(calf.matrixWorld).applyQuaternion(U.q).add(U.p);
    const H = KN.h.setFromMatrixPosition(thigh.matrixWorld).applyQuaternion(U.q).add(U.p);
    // (his hip over the ground, and how far it comes down in KNEE_LEAD s at
    // its speed since the pose before)
    const hip = H.y - terrain.heightAt(H.x, H.z);
    const was = f.kneeHip[i];
    f.kneeHip[i] = hip;
    if (!(f.kneeBack > 0)) return;
    const dt = this.poseDt;
    const floor = THROWN_DEAD_KNEE[0] * this.k + (was > hip && dt > 0 ? (was - hip) * (KNEE_LEAD / dt) : 0);
    if (!(terrain.heightAt(K.x, K.z) + floor > K.y)) return;
    const A = KN.a.setFromMatrixPosition(foot.matrixWorld).applyQuaternion(U.q).add(U.p);
    const info = this.limbs[LEG_LIMBS[i]];
    // (the ankle's way from the hip along the level)
    const wx = A.x - H.x;
    const wz = A.z - H.z;
    const wl = Math.hypot(wx, wz);
    if (wl < 1e-4) return;
    KN.q1.copy(thigh.quaternion);
    KN.q2.copy(calf.quaternion);
    KN.q3.copy(foot.quaternion);
    worldQuat(foot, KN.q);
    // (the way it was last moved on first (f.kneeTurn; the way as it is
    // before it has been moved), kept if it lifts the knee to its floor;
    // else the other two as well (the way as it is, then turned this way
    // and that), the one that leaves the knee highest, another than the
    // kept one only if by KNEE_KEEP m more (KNEE_TIE, the way as it is
    // kept))
    const kept = f.kneeTurn[i];
    const tie = kept ? KNEE_KEEP : KNEE_TIE;
    let best = -Infinity;
    let bestTurn = kept;
    let bestE = 0;
    let turn = kept;
    for (let n = 0; n < 3; n++) {
      if (n) turn = n === 1 ? (kept ? 0 : KNEE_TURN) : kept ? -kept : -KNEE_TURN;
      kneeWay(wx / wl, wz / wl, turn);
      const at = this.kneeAt(terrain, H, A, K, info, floor, this.kneeMost(terrain, H, A, info));
      // (the knee as high as its floor with the leg as it is, whatever the
      // way: not moved)
      if (!n && !(at > 0)) return;
      const e = this.kneeFit(terrain, f, i, j, A, info, most, at);
      const over = kneeHeight(terrain, calf);
      if (!n && over >= floor) return;
      const score = n ? over - tie : over;
      if (score > best) {
        best = score;
        bestTurn = turn;
        bestE = e;
      }
    }
    f.kneeTurn[i] = bestTurn;
    // (as the last way tried left it, or bent again on the best)
    if (bestTurn === turn) return;
    kneeWay(wx / wl, wz / wl, bestTurn);
    this.kneeTo(terrain, f, i, j, A, bestE, info, most);
  }

  // (deadKnee: his leg (`i`, `j`) bent to its ankle `A` moved `e` m on its
  // way (KN.w), or less, as far as keeps it within kneeTo's limits (`most`):
  // by halvings; the leg left so; how far it was moved, m)
  kneeFit(terrain, f, i, j, A, info, most, e) {
    if (!(e > 0)) {
      this.kneeTo(terrain, f, i, j, A, 0, info, most);
      return 0;
    }
    if (this.kneeTo(terrain, f, i, j, A, e, info, most)) return e;
    let lo = 0;
    let hi = e;
    for (let n = 0; n < KNEE_HALVES; n++) {
      const mid = (lo + hi) / 2;
      if (this.kneeTo(terrain, f, i, j, A, mid, info, most)) lo = mid;
      else hi = mid;
    }
    this.kneeTo(terrain, f, i, j, A, lo, info, most);
    return lo;
  }

  // (deadKnee: his leg (`i`; `j` his thigh's place in f.bones) from as it
  // was (KN.q1, q2, q3: his thigh's, calf's and foot's turns) bent to its
  // ankle `A` moved `e` m (kneeAnkle), its knee the pole, its foot's turn in
  // the world kept (KN.q); whether his thigh, calf and foot are each within
  // `most` rad of as they were last frame (f.prevQ) and within f.kneeBack
  // rad of how they lie (f.to))
  kneeTo(terrain, f, i, j, A, e, info, most) {
    const b = this.bones;
    const thigh = b[THIGHS[i]];
    const calf = b[CALVES[i]];
    const foot = b[FEET[i]];
    thigh.quaternion.copy(KN.q1);
    calf.quaternion.copy(KN.q2);
    foot.quaternion.copy(KN.q3);
    refresh(thigh);
    refresh(calf);
    refresh(foot);
    if (e > 0) {
      KN.p.setFromMatrixPosition(calf.matrixWorld);
      kneeAnkle(terrain, A, e, KN.t).applyMatrix4(U.toLocal);
      solveLimb(thigh, calf, foot, info, KN.t, KN.p, true);
      refresh(calf);
      setWorldQuat(foot, KN.q);
      refresh(foot);
    }
    const P = f.prevQ;
    const T = f.to;
    const back = f.kneeBack + 1e-9;
    return thigh.quaternion.angleTo(P[j]) <= most + 1e-9 && calf.quaternion.angleTo(P[j + 1]) <= most + 1e-9 && foot.quaternion.angleTo(P[j + 2]) <= most + 1e-9 && thigh.quaternion.angleTo(T[j]) <= back && calf.quaternion.angleTo(T[j + 1]) <= back && foot.quaternion.angleTo(T[j + 2]) <= back;
  }

  // (deadKnee: the most its ankle may be moved, m: THROWN_DEAD_KNEE[1], or
  // as far as leaves the leg (hip H to ankle A; the world) a little short
  // of straight)
  kneeMost(terrain, H, A, info) {
    let lo = 0;
    let hi = THROWN_DEAD_KNEE[1];
    const reach = (info.a + info.b) * KNEE_REACH;
    if (kneeAnkle(terrain, A, hi, KN.t).distanceTo(H) <= reach) return hi;
    for (let n = 0; n < KNEE_HALVES; n++) {
      const mid = (lo + hi) / 2;
      if (kneeAnkle(terrain, A, mid, KN.t).distanceTo(H) <= reach) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  // (deadKnee: the least the ankle is moved (up to `most`, m) for the knee
  // to be `clear` m over the ground, the leg bent to it in its own plane)
  kneeAt(terrain, H, A, K, info, clear, most) {
    if (kneeOver(terrain, H, A, K, info, 0) >= clear) return 0;
    if (!(kneeOver(terrain, H, A, K, info, most) < clear)) {
      let lo = 0;
      let hi = most;
      for (let n = 0; n < KNEE_HALVES; n++) {
        const mid = (lo + hi) / 2;
        if (kneeOver(terrain, H, A, K, info, mid) >= clear) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    return most;
  }

  // (dead in his throw: his fall's bone `n` (f.bones) turned back to no
  // more than `most` rad from as it was last frame (f.prevQ), its world
  // matrix fresh then (its parent's fresh))
  deadRate(f, n, most) {
    const o = f.bones[n];
    if (o.quaternion.angleTo(f.prevQ[n]) <= most) return;
    o.quaternion.copy(U.a.copy(f.prevQ[n]).rotateTowards(o.quaternion, most));
    refresh(o);
  }

  // A dead leg (`thigh`, `calf`, `foot`; their matrices fresh) whose ankle
  // is higher over the ground than `top` m let down to it: its shin first,
  // the knee straightened about its bend's axis (no farther than straight:
  // a dead shin falls), then the whole leg about the hip, about the level
  // line across the way it points (liftOut's, the other way); each turn
  // no more than `mostShin`, `mostHip` rad. How high over the ground the
  // ankle is then (m) into FD_HIGH[0].
  footDown(agent, thigh, calf, foot, top, mostShin, mostHip) {
    const terrain = agent.battle.terrain;
    const A = FD.a.setFromMatrixPosition(foot.matrixWorld).applyQuaternion(U.q).add(U.p);
    const ground = terrain.heightAt(A.x, A.z);
    let need = A.y - ground - top;
    if (!(need > 1e-5)) {
      FD_HIGH[0] = A.y - ground;
      return;
    }
    const inv = FD.q.copy(U.q).invert();
    const K = FD.k.setFromMatrixPosition(calf.matrixWorld).applyQuaternion(U.q).add(U.p);
    const H = FD.h.setFromMatrixPosition(thigh.matrixWorld).applyQuaternion(U.q).add(U.p);
    // (the shin about the knee: r its way, m the axis that straightens it;
    // turned phi, its end as high as r.y cos phi + w.y sin phi (m square to
    // r, w = m x r) = R cos(phi - delta): coming down from phi 0 to delta +
    // PI if it comes down at first (w.y < 0); as far as lets it down so, no
    // farther than straight, nor than `mostShin` rad; about the hip no more
    // than `mostHip` rad)
    const r = FD.r.subVectors(A, K);
    const m = FD.m.crossVectors(r, FD.d.subVectors(K, H));
    const ml = m.length();
    const rl = r.length();
    if (ml > 1e-6 * rl) {
      m.divideScalar(ml);
      const w = FD.w.crossVectors(m, r);
      if (w.y < 0) {
        const bend = Math.acos(clamp(r.dot(FD.d.normalize()) / rl, -1, 1));
        const R = Math.hypot(r.y, w.y);
        const phi = Math.min(bend, mostShin, Math.atan2(w.y, r.y) + Math.acos(clamp((r.y - need) / R, -1, 1)));
        if (phi > 0) {
          need -= r.y - R * Math.cos(phi - Math.atan2(w.y, r.y));
          rotateWorld(calf, FD.rq.setFromAxisAngle(m.applyQuaternion(inv), phi));
          refresh(foot);
        }
      }
    }
    if (need > 1e-5) {
      // (then about the hip)
      const a = FD.a.setFromMatrixPosition(foot.matrixWorld).applyQuaternion(U.q).add(U.p);
      const v = a.sub(H);
      const len = v.length();
      const turn = Math.max(-mostHip, Math.asin(clamp((v.y - need) / len, -1, 1)) - Math.asin(clamp(v.y / len, -1, 1)));
      const axis = FD.m.set(-v.z / len, 0, v.x / len);
      const level = axis.length();
      if (turn < 0 && level > 1e-6) {
        rotateWorld(thigh, FD.rq.setFromAxisAngle(axis.divideScalar(level).applyQuaternion(inv), turn));
        refresh(calf);
        refresh(foot);
      }
    }
    const e = FD.a.setFromMatrixPosition(foot.matrixWorld).applyQuaternion(U.q).add(U.p);
    FD_HIGH[0] = e.y - terrain.heightAt(e.x, e.z);
  }

  // A leg (`upper` its root bone, `mid` the next, `end` the bone at its end)
  // of a rider falling from the saddle turned down about its root, in the upright
  // plane across his horse's way, as far as keeps it, from its root to its
  // end, no higher in that plane than `most` (rad) over the level line
  // towards the horse (`ix`, `iz`: the way from the side he falls to back to
  // it) while the horse is within its reach, RIDE_FALL.legLow once out of it
  // (falls.js legReach, `plan`'s horse as horseFrame worked it out), in the
  // frame he falls in (`frame`: Agent.rideRoot's ride.air, before he turns
  // to the one he lies in: the leg turns with him as he does): the far leg
  // over the horse's back, as he rolls over onto his side, comes down
  // towards it, not straight up (nor on over to his other side).
  keepDown(upper, mid, end, most, ix, iz, frame, plan) {
    // (its parent's world matrix fresh: rideOff)
    refresh(upper);
    refresh(mid);
    refresh(end);
    const v = U.v2.setFromMatrixPosition(end.matrixWorld).sub(U.v3.setFromMatrixPosition(upper.matrixWorld)).applyQuaternion(frame);
    // (its hip in the world)
    const hip = U.v3.setFromMatrixPosition(upper.matrixWorld).applyQuaternion(U.q).add(U.p);
    const top = RIDE_FALL.legLow + (most - RIDE_FALL.legLow) * legReach(plan, hip.x, hip.y, hip.z);
    const turn = Math.atan2(v.y, v.x * ix + v.z * iz) - top;
    if (!(turn > 0)) return;
    // (from up towards the horse: about up x in)
    rotateWorld(upper, U.a.setFromAxisAngle(U.v3.set(iz, 0, -ix).applyQuaternion(U.c.copy(frame).invert()), turn));
  }

  // A leg (`i` 0: the left) of a rider falling from the saddle (`tau` s in)
  // out of the horse he fell from, RIDE_FALL.horse m off its body or no
  // deeper than as it first was (at0): turned up about the hip
  // (falls.js legOutOfHorse; horseFrame worked out for tau). (Or thrown
  // off his horse as it dies, `thrown`: thrown, THROWN_LEG_HORSE m off.)
  legOut(plan, tau, i, at0, thrown = false) {
    const b = this.bones;
    const chain = LEG_CHAIN[i];
    // (none if the horse is out of the leg's reach: its hip as keepDown left
    // it; else in the world: the chain's world matrices fresh from its hip,
    // keepDown's)
    const hip = U.v1.setFromMatrixPosition(b[chain[0]].matrixWorld).applyQuaternion(U.q).add(U.p);
    if (!legNearHorse(plan, hip.x, hip.y, hip.z, thrown)) return;
    for (let j = 1; j < 4; j++) refresh(b[chain[j]]);
    for (let j = 0; j < 4; j++) {
      const v = U.v1.setFromMatrixPosition(b[chain[j]].matrixWorld).applyQuaternion(U.q).add(U.p);
      LEGP[3 * j] = v.x;
      LEGP[3 * j + 1] = v.y;
      LEGP[3 * j + 2] = v.z;
    }
    const from = U.v2.set(LEGP[9] - LEGP[0], LEGP[10] - LEGP[1], LEGP[11] - LEGP[2]);
    if (!legOutOfHorse(plan, tau, ITEM_HORSE, thrown ? THROWN_LEG_HORSE : RIDE_FALL.horse, LEGP, 4, at0)) return;
    const to = U.v3.set(LEGP[9] - LEGP[0], LEGP[10] - LEGP[1], LEGP[11] - LEGP[2]);
    // (the turn in the world, in his own space)
    const R = U.a.setFromUnitVectors(from.normalize(), to.normalize());
    rotateWorld(b[chain[0]], R.premultiply(U.c.copy(U.q).invert()).multiply(U.q));
  }

  // A thrown rider's leg (`i` 0: the left; its hip's world matrix fresh)
  // swung round about the upright through its hip so that its shin (the
  // knee, its middle and the ankle) is THROWN_OFF_TREE[0] m off the trunks
  // `trunks` (its capsule's radius and a hair), as far as THROWN_OFF_TREE[2]
  // rad does that, a trunk at a time; his own space, U his root.
  legOffTrunks(i, trunks) {
    const b = this.bones;
    const chain = LEG_CHAIN[i];
    const thigh = b[chain[0]];
    for (let k = 0; k < trunks.length; k++) {
      const o = trunks[k];
      refresh(b[chain[1]]);
      refresh(b[chain[2]]);
      const hip = U.v1.setFromMatrixPosition(thigh.matrixWorld).applyQuaternion(U.q).add(U.p);
      const knee = U.v2.setFromMatrixPosition(b[chain[1]].matrixWorld).applyQuaternion(U.q).add(U.p);
      const ankle = U.v3.setFromMatrixPosition(b[chain[2]].matrixWorld).applyQuaternion(U.q).add(U.p);
      // (the deepest of the three in it, in the ground's plane)
      let pen = 0;
      let px = 0;
      let pz = 0;
      for (let j = 0; j < 3; j++) {
        const w = j * 0.5;
        const x = knee.x + (ankle.x - knee.x) * w;
        const z = knee.z + (ankle.z - knee.z) * w;
        const e = o.r + THROWN_OFF_TREE[0] - Math.hypot(x - o.x, z - o.z);
        if (e > pen) {
          pen = e;
          px = x;
          pz = z;
        }
      }
      if (!(pen > 0)) continue;
      // (a turn phi about the upright moves that point along (rz, -rx) per
      // rad, r off the hip; as far as takes it out along the way from the
      // trunk's middle)
      const rx = px - hip.x;
      const rz = pz - hip.z;
      const d = Math.hypot(px - o.x, pz - o.z);
      if (d < 1e-6) continue;
      const along = (rz * (px - o.x) - rx * (pz - o.z)) / d;
      if (Math.abs(along) < 0.05) continue;
      const phi = clamp(pen / along, -THROWN_OFF_TREE[2], THROWN_OFF_TREE[2]);
      U.v4.set(0, 1, 0).applyQuaternion(U.c.copy(U.q).invert());
      rotateWorld(thigh, U.a.setFromAxisAngle(U.v4, phi));
    }
    refresh(b[chain[1]]);
    refresh(b[chain[2]]);
  }

  // The pose he will lie in, once, as the fall begins: the rest pose bent to
  // agent.lie's (LIE), its wrists and ankles on the ground under them. Kept
  // as the bones' rotations, with those he falls from.
  layDown(agent) {
    const lie = agent.lie;
    const L = LIE[lie.variant];
    const m = lie.mirror;
    const b = this.bones;
    const t = this.t;
    // his hands let go (Agent.dropItems lets fall what they held)
    this.handPose.l = this.handPose.r = 'relaxed';
    const bones = FALL_BONES.map((n) => b[n]);
    const from = bones.map((o) => o.quaternion.clone());
    const pelvisFrom = b.pelvis.position.clone();
    // where his feet stood, and where his knees pointed
    const feetFrom = ['l', 'r'].map((s) => b[`foot_${s}`].getWorldPosition(new THREE.Vector3()).applyQuaternion(lie.q0).add(lie.r0));
    // (dead getting up, his knees too, and how far each knee is bent:
    // riseLegs)
    const kneesFrom = lie.rise ? ['l', 'r'].map((s) => b[`calf_${s}`].getWorldPosition(new THREE.Vector3()).applyQuaternion(lie.q0).add(lie.r0)) : null;
    const bends = lie.rise ? ['l', 'r'].map((s) => kneeBend(b[`thigh_${s}`], b[`calf_${s}`], b[`foot_${s}`])) : null;
    const feetQFrom = ['l', 'r'].map((s) => b[`foot_${s}`].getWorldQuaternion(new THREE.Quaternion()).premultiply(lie.q0));
    const polesFrom = [new THREE.Vector3(0.2, 0, 1), new THREE.Vector3(-0.2, 0, 1)];
    // (a rider's hips and feet in the stirrups, in his own space: his legs
    // turn about them, rideOff)
    const ride = !!lie.ride;
    const hipsFrom = ride ? ['l', 'r'].map((s) => b[`thigh_${s}`].getWorldPosition(new THREE.Vector3())) : null;
    const stirrupsQ = ride ? ['l', 'r'].map((s) => b[`foot_${s}`].getWorldQuaternion(new THREE.Quaternion())) : null;
    bones.forEach((o, i) => o.quaternion.copy(t.fallRest[i]));
    b.pelvis.position.copy(t.pelvisRest);
    this.space.updateMatrixWorld(true);
    // the trunk: over the spine, then the neck and the head
    const inc = (a, share) => U.a.setFromEuler(lieTurn(a, m * share, U.e));
    for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateWorld(b[n], inc(L.spine, 1 / 3));
    for (const n of ['neck_01', 'head']) rotateWorld(b[n], inc(L.head, 1 / 2));
    const terrain = agent.battle.terrain;
    const feetTo = [];
    const feetQTo = [];
    const polesTo = [];
    for (const s of ['l', 'r']) {
      for (const limb of ['arm', 'leg']) {
        const [upper, lower, end] = limb === 'arm' ? [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`] : [`thigh_${s}`, `calf_${s}`, `foot_${s}`];
        const target = new THREE.Vector3();
        const spec = lieTarget(lie, `${limb}_${s}`, terrain, target);
        const root = b[upper].getWorldPosition(new THREE.Vector3());
        const pole = new THREE.Vector3(spec.pole[0] * m, spec.pole[1], spec.pole[2]);
        solveLimb(b[upper], b[lower], b[end], this.limbs[`${limb}_${s}`], target, pole.clone().add(root));
        if (limb === 'arm') {
          if (spec.palm) this.handFlat(s, spec.palm, lie.sky);
          continue;
        }
        feetTo.push(target.clone().applyQuaternion(lie.q1).add(lie.r1));
        polesTo.push(pole);
        const foot = b[end];
        if (spec.flat) {
          // the sole on the ground, the toes away from the head
          aim(foot, b[`ball_${s}`].position, U.v1.copy(target).addScaledVector(Y, -0.13 * this.k).addScaledVector(lie.sky, -0.06 * this.k));
        } else {
          // pointed: turned towards the line of the shin
          const ankle = U.v1.setFromMatrixPosition(foot.matrixWorld);
          const shin = U.v2.copy(ankle).sub(U.v3.setFromMatrixPosition(b[lower].matrixWorld));
          const toes = U.v3.setFromMatrixPosition(b[`ball_${s}`].matrixWorld).sub(ankle);
          rotateWorld(foot, U.a.setFromAxisAngle(toes.cross(shin).normalize(), spec.point));
        }
        feetQTo.push(foot.getWorldQuaternion(new THREE.Quaternion()));
      }
    }
    const to = bones.map((o) => o.quaternion.clone());
    // where his bones will lie, in his own space
    this.space.updateMatrixWorld(true);
    const lying = CLEAR_BONES.map((n) => new THREE.Vector3().setFromMatrixPosition(b[n].matrixWorld));
    // (dead getting up: each knee bent no more than as he died or as he
    // lies, and a little: riseLegs)
    if (bends) for (let i = 0; i < 2; i++) bends[i] = Math.max(bends[i], kneeBend(b[THIGHS[i]], b[CALVES[i]], b[FEET[i]])) + RISE_BEND;
    bones.forEach((o, i) => o.quaternion.copy(from[i]));
    b.pelvis.position.copy(pelvisFrom);
    this.space.updateMatrixWorld(true);
    // (a rider's legs at their keys: each turned about its hip from the
    // saddle, the near one down and out, the far one out and up over the
    // horse, its foot as in the stirrup: rideOff)
    let keys = null;
    if (ride) {
      keys = [];
      for (let i = 0; i < 2; i++) {
        const s = SIDES[i];
        const side = i ? -1 : 1;
        const key = side === agent.fallPlan.side ? RIDE_FALL.near : RIDE_FALL.far;
        const limb = this.limbs[`leg_${s}`];
        const hip = hipsFrom[i];
        const foot = U.v1.set(side * key[0], key[1], key[2]).setLength(key[7] * (limb.a + limb.b)).add(hip);
        const pole = U.v3.set(side * key[4], key[5], key[6]).normalize().add(hip);
        const [thigh, calf, ankle] = [b[`thigh_${s}`], b[`calf_${s}`], b[`foot_${s}`]];
        solveLimb(thigh, calf, ankle, limb, foot, pole);
        setWorldQuat(ankle, stirrupsQ[i]);
        keys.push(thigh.quaternion.clone(), calf.quaternion.clone(), ankle.quaternion.clone());
        for (const o of [thigh, calf, ankle]) o.quaternion.copy(from[bones.indexOf(o)]);
      }
      this.space.updateMatrixWorld(true);
    }
    // (thrown and dead in his throw: his bones as last posed in his fall and
    // when (fall's turn limit), his feet no higher over the ground than this
    // (footDown))
    // (dead getting up: how far over the ground under it each foot may stay,
    // and whether each knee was on the ground: riseLegs)
    const footLift = lie.rise ? feetFrom.map((p) => Math.min(0.06 * this.k, p.y - terrain.heightAt(p.x, p.z))) : null;
    const kneesDown = lie.rise ? kneesFrom.map((p) => p.y - terrain.heightAt(p.x, p.z) < RISE_KNEE_DOWN * this.k) : null;
    // (fallen from the saddle: each elbow's and knee's turn up off the
    // ground, rad: jointLift; a rider's or a thrown man's trunk turned up
    // from his waist, rad: trunkUp; dead in his throw: each hip's height over
    // the ground as last posed (m, NaN before his first frame), the way each
    // leg was last moved on (its turn about the upright, rad) and how far
    // his legs may be from how they lie (rad): deadKnee; each leg's room in
    // the dying horse as he died, if never posed alive in this throw
    // (legOutOfHorse's at0, NaN until first looked at): deadLegOut; whether
    // his poses as he died came near enough together for his feet's lift and
    // for his legs kept out of the horse, for all his fall (his poses' time
    // apart so far; none yet, this one's), his legs let go for good as his
    // poses come farther apart (fall; the poses left within DEAD_LET_GO of a
    // long one: longPose), whether the horse held each leg at the pose before
    // (held: legsLeft) and its knee and ankle over the ground then: DEAD_NEAR;
    // the time into his fall the horse last held
    // each leg where it was or pushed it out (NaN: never, or its foot down
    // since), each one's ankle over its hip and the hip in the world as last
    // posed, its pose's ankle over its hip then, and the ankle's height when
    // its fall began: legFloors, deadLegFall; whether the horse has held each
    // leg at any pose, its foot then kept out of the ground once it is let
    // go: looseFoot)
    const gap = Number.isNaN(this.poseGap) ? this.poseDt : this.poseGap;
    this.fallen = { bones, from, to, pelvisFrom, feetFrom, feetQFrom, feetTo, feetQTo, polesFrom, polesTo, lying, keys, prevQ: null, prevS: 0, footTop: [Infinity, Infinity], kneesFrom, bends, footLift, kneesDown, lift: [0, 0, 0, 0], up: 0, kneeHip: [NaN, NaN], kneeTurn: [0, 0], kneeBack: 0, legs0: lie.thrown ? [new Float64Array(3 * ITEM_HORSE.length).fill(NaN), new Float64Array(3 * ITEM_HORSE.length).fill(NaN)] : null, nearFeet: gap <= DEAD_NEAR[0], nearHorse: gap <= DEAD_NEAR[1], longPose: 0, held: lie.thrown ? [false, false] : null, heldS: lie.thrown ? [NaN, NaN] : null, legY: lie.thrown ? [NaN, NaN] : null, hipY: lie.thrown ? [NaN, NaN] : null, poseY: lie.thrown ? [NaN, NaN] : null, fallY: lie.thrown ? [NaN, NaN] : null, kneeOver: lie.thrown ? [NaN, NaN] : null, ankleOver: lie.thrown ? [NaN, NaN] : null, loose: lie.thrown ? [false, false] : null };
  }

  // Where his body will lie on the ground (once layDown has worked it out),
  // `m` the world matrix of his space then: x, z of his feet (between them)
  // and his head, then of the rest of his bones, pushed onto `out`.
  lyingPoints(m, out) {
    const p = this.fallen.lying;
    U.v1.lerpVectors(p[0], p[1], 0.5).applyMatrix4(m);
    out.push(U.v1.x, U.v1.z);
    for (let i = 2; i < p.length; i++) {
      U.v1.copy(p[i]).applyMatrix4(m);
      out.push(U.v1.x, U.v1.z);
    }
    return out;
  }

  // A hand on the ground: along it the way the forearm points, the palm up
  // (1) or down (-1), or the other way if the forearm would have to turn
  // too far for it; `sky` the side of the soldier's space facing up. (The
  // forearm turns, not the wrist: the hand keeps its rest twist on it.)
  handFlat(s, palm, sky) {
    const b = this.bones;
    const hand = b[`hand_${s}`];
    const lower = b[`lowerarm_${s}`];
    const rest = this.t.fallRest;
    const iHand = FALL_BONES.indexOf(`hand_${s}`);
    const lowerQ = H.lower.copy(lower.quaternion);
    for (const p of [palm, -palm]) {
      lower.quaternion.copy(lowerQ);
      refresh(lower);
      // (the hand's own matrix is not brought up to date by the IK)
      const wrist = U.v1.copy(hand.position).applyMatrix4(lower.matrixWorld);
      const axis = U.v2.subVectors(wrist, U.v3.setFromMatrixPosition(lower.matrixWorld)).normalize();
      // (down a little with a forearm coming down to it: the knuckles still
      // clear of the ground)
      const tilt = Math.min(HAND_TILT, Math.max(0, -Math.asin(clamp(axis.dot(sky), -1, 1))));
      const len = U.v3.copy(axis).addScaledVector(sky, -axis.dot(sky)).normalize().multiplyScalar(Math.cos(tilt)).addScaledVector(sky, -Math.sin(tilt));
      // (the palm, len x knuck on the left hand and knuck x len on the right,
      // towards `up`)
      const up = H.palm.copy(sky).multiplyScalar(p);
      const knuck = (s === 'r' ? H.knuck.crossVectors(len, up) : H.knuck.crossVectors(up, len)).normalize();
      const q = H.q.setFromRotationMatrix(handBasis(len, knuck, H.m)).multiply(H.inv.copy(this.t.hands[s].basisQ).invert());
      setWorldQuat(hand, q);
      // its twist on the forearm, given to the forearm
      rotateWorld(lower, U.b.setFromAxisAngle(axis, twistY(U.a.copy(rest[iHand]).invert().multiply(hand.quaternion))));
      setWorldQuat(hand, q);
      // how far the forearm turned from its rest
      if (Math.abs(twistY(U.a.copy(rest[iHand - 1]).invert().multiply(lower.quaternion))) < FOREARM_TURN) return;
    }
  }
}

// ---------------------------------------------------------------------------
// Bone math (world space). Every function has its own scratch objects so
// that callers can pass theirs in safely.
// ---------------------------------------------------------------------------

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const HALF_PI = Math.PI / 2;
const scratch = (vs, qs, extra = {}) => {
  const o = { ...extra };
  for (const n of vs) o[n] = new THREE.Vector3();
  for (const n of qs) o[n] = new THREE.Quaternion();
  return o;
};
const U = scratch(['v1', 'v2', 'v3', 'v4', 'p'], ['rootQ', 'a', 'b', 'c', 'd', 'inc', 'q'], { toLocal: new THREE.Matrix4(), one: new THREE.Vector3(1, 1, 1), e: new THREE.Euler() });
const A = scratch(['wristP', 'pos', 'dir', 'hang', 'sway', 'd0', 'd1', 'butt', 'grip', 'held'], ['wristQ', 'q', 'q2', 'qp', 'qp2'], { m: new THREE.Matrix4(), m2: new THREE.Matrix4() });
const SH = scratch(['d', 'd2'], ['y', 'y2', 't', 'step']);
const SL2 = scratch(['t', 'hip', 'ball', 'pole', 'b', 'axis', 'v', 'p', 'w'], ['q', 'inv', 'r']);
// the legs' IK (standLegs): a foot farther from the hip than this share of
// the leg's length is raised on its ball; the knee goes this far out (m, a
// metre ahead along the foot)
const LEG_REACH = 0.985;
// (and the heel no higher than this turn of the foot about its ball, rad:
// farther, the leg reaches as far as it goes)
const HEEL_MOST = 0.7;
const KNEE_OUT = 0.15;
// His trunk as holdTrunk took it (`h`), turned about the upright to where
// his hips were then (hy): the first spine bone's place (p1), the ways on
// to the next two and to each shoulder (d12, d23, d3s, d3sl), and the turn
// back from the hips' (yi), kept on it for its `n` (shoulderAt).
function heldTurned(h) {
  const k = h.turned || (h.turned = { n: 0, yi: new THREE.Quaternion(), p1: new THREE.Vector3(), d12: new THREE.Vector3(), d23: new THREE.Vector3(), d3s: new THREE.Vector3(), d3sl: new THREE.Vector3() });
  const yq = SH.y.setFromAxisAngle(Y, h.hy);
  k.yi.setFromAxisAngle(Y, -h.hy);
  k.p1.copy(h.p1).sub(h.pel).applyQuaternion(yq).add(h.pel);
  k.d12.copy(h.p2).sub(h.p1).applyQuaternion(yq);
  k.d23.copy(h.p3).sub(h.p2).applyQuaternion(yq);
  k.d3s.copy(h.s0).sub(h.p3).applyQuaternion(yq);
  k.d3sl.copy(h.s0l).sub(h.p3).applyQuaternion(yq);
  k.n = h.n;
  return k;
}
const SA = { want: Array.from({ length: 3 }, () => new THREE.Quaternion()), p: new THREE.Quaternion() };
const S2 = scratch(['p', 'p2', 'dir', 'sh', 'w', 'pv', 'ax', 'g', 'd2', 'e'], ['q', 'q2', 'q3', 'q4'], { h: scratch(['grip', 'wrist', 'len', 'knuck', 'palm'], []), range: [0, 0, 0] });
// (secondRoll: the second hand turned round its handle no faster than this,
// rad/s)
const HAND_ROLL = 20;
const AR = scratch(['T', 'up', 'right', 'x', 'y', 'jaw', 'g', 'ro', 'v', 's', 'rest', 'grip', 'p', 'at', 'w', 'wh', 'pole', 'pole2', 'meet'],
  ['q', 'aimQ', 'bowQ', 'hq', 'hr', 'q2', 'qh'], { m: new THREE.Matrix4(), bm: new THREE.Matrix4() });
const H = scratch(['len', 'knuck', 'palm', 'wrist', 'shoulder', 'pole', 'd', 'pv', 'e', 'c'], ['q', 'inv', 'lower', 'ri'], { m: new THREE.Matrix4() });
// (placeWrist: an elbow turned round its arm no faster than this, rad/s:
// a swing's own turn of it is far slower but where the pole lies along
// the arm)
const ELBOW_TURN = 20;
const WR = scratch([], ['inv']);
const RW = scratch([], ['p', 'inv']);
const SQ = scratch([], ['p']);
const AI = scratch(['from', 'pos', 'to'], ['q', 'r']);
const SL = scratch(['S', 'dir', 'p', 'E', 'T', 'n', 'h', 'axis', 'tmp'], ['q', 'r']);
const OG = scratch(['w'], []);
const HB = scratch(['v'], []);
const SB = { m: new THREE.Matrix4() };

// ---------------------------------------------------------------------------
// A thrown rider's keys (SkinnedHuman.thrownRoot, thrown).
// ---------------------------------------------------------------------------

const JU = scratch(['j', 'w', 'a', 'n', 'u', 'v', 'up'], ['q', 'r']);
// (trunkUp's and turnUp's)
const TU = scratch(['o', 'n', 'h', 'up', 'a', 'c', 'w', 'v', 'x'], ['q']);
// (deadKnee's, kneeAnkle's and kneeOver's scratch)
const KN = scratch(['k', 'h', 'a', 'w', 't', 'p', 'd', 'u', 'g'], ['q', 'q1', 'q2', 'q3']);
// (deadKnee: its ankle `A` (the world) moved `e` m on its way from the hip
// (KN.w, level), as high over the ground there as it was, and not under it:
// into out)
function kneeAnkle(terrain, A, e, out) {
  out.set(A.x + KN.w.x * e, 0, A.z + KN.w.z * e);
  const g = terrain.heightAt(out.x, out.z);
  out.y = Math.max(g, A.y + g - terrain.heightAt(A.x, A.z));
  return out;
}
// (deadKnee: the ankle's way from the hip (wx, wz: level, of length 1)
// turned `a` rad about the upright: into KN.w)
function kneeWay(wx, wz, a) {
  if (!a) {
    KN.w.set(wx, 0, wz);
    return;
  }
  const c = Math.cos(a);
  const s = Math.sin(a);
  KN.w.set(wx * c - wz * s, 0, wx * s + wz * c);
}
// (deadKnee: how high the knee (the calf's origin, its world matrix fresh)
// is over the ground, m; U his root)
function kneeHeight(terrain, calf) {
  const K = KN.g.setFromMatrixPosition(calf.matrixWorld).applyQuaternion(U.q).add(U.p);
  return K.y - terrain.heightAt(K.x, K.z);
}
// (deadKnee: how high over the ground the knee is (m), the leg from its hip
// H to its ankle A moved `e` m (kneeAnkle) and bent in the plane it was in,
// through its knee K, its upper and lower lengths info.a, info.b; the world)
function kneeOver(terrain, H, A, K, info, e) {
  const D = KN.d.subVectors(kneeAnkle(terrain, A, e, KN.t), H);
  const a = info.a;
  const b = info.b;
  const L = clamp(D.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  D.normalize();
  const P = KN.u.subVectors(K, H);
  P.addScaledVector(D, -P.dot(D));
  if (P.lengthSq() < 1e-10) P.set(0, -1, 0).addScaledVector(D, -D.y);
  P.normalize();
  const x = (a * a + L * L - b * b) / (2 * L);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const kx = H.x + D.x * x + P.x * h;
  const kz = H.z + D.z * x + P.z * h;
  return H.y + D.y * x + P.y * h - terrain.heightAt(kx, kz);
}
const FD = scratch(['a', 'k', 'h', 'r', 'm', 'w', 'd'], ['q', 'rq']);
// (footDown's answer: how high over the ground the ankle is, m; kept here,
// not returned, so no number is boxed for it)
const FD_HIGH = new Float64Array(1);
// (fall's feet lift: the thigh's turn before it; looseFoot's)
const LIFT_Q = new THREE.Quaternion();
const LF = scratch(['h', 'o', 'v', 'a', 'w', 'f'], ['q']);
// (fall: how high over the ground bone `o`'s origin is, m; its world matrix
// fresh, in his own space, U his root)
function overGround(agent, o) {
  const e = FD.a.setFromMatrixPosition(o.matrixWorld).applyQuaternion(U.q).add(U.p);
  return e.y - agent.battle.terrain.heightAt(e.x, e.z);
}
const TH = scratch(['at', 'P', 'pivot', 'n', 'tgt', 'pole', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10', 'v11', 'v12'], ['q', 'q1', 'q2', 'q3', 'q4', 'kq', 'k'], { m: new THREE.Matrix4(), m2: new THREE.Matrix4(), e: new THREE.Euler(), bend: [0, 0, 0], head: [0, 0, 0] });

// (when a key of the throw is, s: its moment (its second last number: 0 the
// horse's death, 1 ts, 2 tl, 3 te, 4 the end), and s after it (its last);
// both bodies' keys, agent.js's too)
export function momentOf(p, key) {
  const m = key[key.length - 2];
  return (m === 0 ? 0 : m === 1 ? p.ts : m === 2 ? p.tl : m === 3 ? p.te : THROW.time) + key[key.length - 1];
}

// (a THROWN_HIGH key's height, m)
function highOf(key, k, kneel, stand, p) {
  const h = key[0];
  return h === -1 ? kneel : h === -2 ? stand : h === -3 ? (p.slow ? THROW.kneel : FALL.touch) : h * k;
}

// What a thrown rider holds kept out of the ground (SkinnedHuman
// thrownItems, Agent.lowLift): its box `box` placed by `M` in a space whose
// world is (sq, sp) (the realistic body's own space; the procedural one's,
// the world) turned about the point `g` (in that space) towards lying with
// a face on the ground (its thinnest side square to the ground's up there),
// as far as keeps its corners `clear` m over the ground (halved LIFT_STEPS
// times; all the way if that does not). Of its two faces the one whose turn
// is nearer the turn it has now (keep.q, on what holds it: its own frame),
// so that it does not snap over as its thinnest side passes level; about
// `axis` alone where given and that is enough (a strapped shield about its
// forearm, kept on it). Its turn eased from the last no faster than
// LIFT_RATE rad/s (`dt` s since; faster while it is deep: LIFT_BOOST);
// `fade` of it gone (a shield coming to be held as standing), none of it
// once the throw is over (`left` s on: over the last LIFT_END s the turn it
// needs then less and less of it, not the turn it had let go of, which
// swings it through the ground as the hand turns to how it lives). M
// turned so, the turn
// (that space, about g) into `out`; false: none.
export const LIFT_STEPS = 5;
// (the ground rising no steeper than LIFT_SLOPE under it, for a look at
// whether it is high over the ground: liftWant)
export const LIFT_SLOPE = 1.5;
// (its turn on what holds it changing no faster than LIFT_RATE rad/s; up
// to LIFT_BOOST times that while its box is LIFT_DEEP m under the ground
// and more)
export const LIFT_RATE = 18;
const LIFT_DEEP = 0.1;
const LIFT_BOOST = 2;
// (none of its turn left by the end of the throw: from LIFT_END s before it,
// eased evenly to none)
const LIFT_END = 0.06;
// (about its axis only while the ground's up is this far off along it)
const LIFT_ABOUT = 0.3;
const LB = scratch(['c', 'w', 'v', 'up', 'len', 'a', 'b', 'bc', 'bx', 'by', 'bz', 'gw', 'tc', 'tx', 'ty', 'tz'], ['r', 'inv', 'best', 'mq', 'l', 'l2', 'rw'], { m: new THREE.Matrix4(), t: new THREE.Matrix4(), tm: new THREE.Matrix4(), rm: new THREE.Matrix4() });
// (the lowest corner over the ground of the box whose middle is c and half
// sides x, y, z (the world's), m)
function boxLow(c, x, y, z, terrain) {
  let low = Infinity;
  for (let i = 0; i < 8; i++) {
    const sx = i & 1 ? 1 : -1;
    const sy = i & 2 ? 1 : -1;
    const sz = i & 4 ? 1 : -1;
    const wx = c.x + sx * x.x + sy * y.x + sz * z.x;
    const wy = c.y + sx * x.y + sy * y.y + sz * z.y;
    const wz = c.z + sx * x.z + sy * y.z + sz * z.z;
    const h = wy - terrain.heightAt(wx, wz);
    if (h < low) low = h;
  }
  return low;
}
// (the same of the box liftWant has (LB.bc, bx, by, bz) turned by R (its
// space's) about its grip (LB.gw, the world's))
function turnedLow(R, sq, terrain) {
  const Rw = LB.rw.copy(sq).multiply(R).multiply(LB.inv);
  const c = LB.tc.copy(LB.bc).sub(LB.gw).applyQuaternion(Rw).add(LB.gw);
  return boxLow(c, LB.tx.copy(LB.bx).applyQuaternion(Rw), LB.ty.copy(LB.by).applyQuaternion(Rw), LB.tz.copy(LB.bz).applyQuaternion(Rw), terrain);
}
function turnAbout(M, g, R, out) {
  LB.m.makeRotationFromQuaternion(R);
  LB.t.makeTranslation(-g.x, -g.y, -g.z);
  return out.copy(M).premultiply(LB.t).premultiply(LB.m).premultiply(LB.t.makeTranslation(g.x, g.y, g.z));
}
// (the turn wanted, into LB.best (identity: none); mq M's own turn)
function liftWant(M, box, g, terrain, clear, sq, sp, axis, keep, mq) {
  const flat = LB.best.identity();
  // (its box in the world: its middle and half sides; high over the ground
  // (its lowest corner over the ground under its middle, the ground rising
  // no steeper than LIFT_SLOPE as far out as the box reaches): over it, no
  // need to look at its corners)
  const e = M.elements;
  const c = LB.bc.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2).applyMatrix4(M).applyQuaternion(sq).add(sp);
  const sx = box.max.x - box.min.x;
  const sy = box.max.y - box.min.y;
  const sz = box.max.z - box.min.z;
  const x = LB.bx.set(e[0], e[1], e[2]).multiplyScalar(sx / 2).applyQuaternion(sq);
  const y = LB.by.set(e[4], e[5], e[6]).multiplyScalar(sy / 2).applyQuaternion(sq);
  const z = LB.bz.set(e[8], e[9], e[10]).multiplyScalar(sz / 2).applyQuaternion(sq);
  const down = Math.abs(x.y) + Math.abs(y.y) + Math.abs(z.y);
  const out = Math.hypot(x.x, x.z) + Math.hypot(y.x, y.z) + Math.hypot(z.x, z.z);
  LB.low = clear;
  if (c.y - down - terrain.heightAt(c.x, c.z) - out * LIFT_SLOPE >= clear) return flat;
  LB.low = boxLow(c, x, y, z, terrain);
  if (LB.low >= clear) return flat;
  // (its thinnest side's way; the ground's up at its grip, that space)
  const thin = LB.len.set(sx <= sy && sx <= sz ? 1 : 0, sy < sx && sy <= sz ? 1 : 0, sz < sx && sz < sy ? 1 : 0).transformDirection(M);
  const w = LB.gw.copy(g).applyQuaternion(sq).add(sp);
  const d = THROWN_TILT;
  LB.inv.copy(sq).invert();
  const up = LB.up.set((terrain.heightAt(w.x - d, w.z) - terrain.heightAt(w.x + d, w.z)) / (2 * d), 1, (terrain.heightAt(w.x, w.z - d) - terrain.heightAt(w.x, w.z + d)) / (2 * d)).normalize().applyQuaternion(LB.inv);
  // (the face whose turn is nearer the one it has: on its own frame)
  flat.setFromUnitVectors(thin, up);
  const near = LB.l.copy(mq).invert().multiply(flat).multiply(mq).angleTo(keep.q);
  thin.negate();
  const other = LB.r.setFromUnitVectors(thin, up);
  if (LB.l.copy(mq).invert().multiply(other).multiply(mq).angleTo(keep.q) < near) flat.copy(other);
  else thin.negate();
  if (axis) {
    // (about the axis, if that is enough: its thinnest side and the
    // ground's up square to it)
    const ua = LB.a.copy(up).addScaledVector(axis, -up.dot(axis));
    const ta = LB.b.copy(thin).addScaledVector(axis, -thin.dot(axis));
    if (ua.length() >= LIFT_ABOUT && ta.length() >= LIFT_ABOUT) {
      ua.normalize();
      ta.normalize();
      LB.r.setFromAxisAngle(axis, Math.atan2(LB.c.crossVectors(ta, ua).dot(axis), ta.dot(ua)));
      if (turnedLow(LB.r, sq, terrain) >= clear) flat.copy(LB.r);
    }
  }
  // (as little of the way as keeps it over the ground: halved in turn)
  let lo = 0;
  let hi = 1;
  if (turnedLow(flat, sq, terrain) >= clear) {
    for (let it = 0; it < LIFT_STEPS; it++) {
      const k = (lo + hi) / 2;
      LB.r.identity().slerp(flat, k);
      if (turnedLow(LB.r, sq, terrain) >= clear) hi = k;
      else lo = k;
    }
  }
  return flat.copy(LB.r.identity().slerp(flat, hi));
}
export function liftItem(M, box, g, terrain, clear, sq, sp, axis, keep, dt, out, fade = 0, left = Infinity) {
  const mq = LB.mq.setFromRotationMatrix(LB.rm.extractRotation(M));
  const want = liftWant(M, box, g, terrain, clear, sq, sp, axis, keep, mq);
  // (`fade` of the way gone; all of it by the end, `left` s on)
  if (left < LIFT_END) want.slerp(LB.r.identity(), Math.max(fade, 1 - Math.max(0, left) / LIFT_END));
  else if (fade > 0) want.slerp(LB.r.identity(), fade);
  // (on its own frame: eased from the last; by the end evenly to none)
  const local = LB.l2.copy(mq).invert().multiply(want).multiply(mq);
  if (dt > 0) {
    let step = LIFT_RATE * Math.min(LIFT_BOOST, 1 + Math.max(0, clear - LB.low) / LIFT_DEEP) * dt;
    if (left < LIFT_END) step = Math.max(step, (keep.q.angleTo(local) * dt) / Math.max(left, dt));
    keep.q.rotateTowards(local, step);
  } else keep.q.copy(local);
  if (keep.q.w > 1 - 1e-12) {
    out.identity();
    return false;
  }
  out.copy(mq).multiply(keep.q).multiply(LB.l.copy(mq).invert());
  M.copy(turnAbout(M, g, out, LB.tm));
  return true;
}
// (a new keep for liftItem: no turn)
export function liftKeep() {
  return { q: new THREE.Quaternion() };
}

// (a key of his frame, THROWN_FRAME (agent.js LOW_THROWN_FRAME): about the
// horse's way `yaw`, leant out to his side `n`, pitched forward, turned
// about his length to that side)
function thrownKey(out, yaw, n, key) {
  out.setFromAxisAngle(Y, yaw);
  out.multiply(TH.k.setFromAxisAngle(Z, -n * key[2]));
  out.multiply(TH.k.setFromAxisAngle(X, key[0]));
  return out.multiply(TH.k.setFromAxisAngle(Y, -n * key[1]));
}

// A thrown rider's frame `tt` s into his throw (into `out`; the realistic
// body's and the procedural one's, agent.js lowThrownFrame): from as shown
// as the throw began (S: Agent.throwStart) through the keys K (THROWN_FRAME,
// LOW_THROWN_FRAME) about his horse's way; on the ground (thrown fast: on
// his side and on his hands and knees, from G[0] s before the landing to as
// long after, gone from [1] to [2] s after te: THROWN_GROUND, the realistic
// body's THROWN_GROUND_HELD, kept while his hands are on the ground) tilted
// as the ground is at (x, z) (looked at THROWN_TILT m about).
export const THROWN_GROUND = [0.05, 0.02, 0.15];
const THROWN_GROUND_HELD = [0.05, 0.1, 0.25];
export function throwFrame(K, p, tt, S, out, terrain, x, z, G = THROWN_GROUND) {
  const yaw = Math.atan2(p.fx, p.fz);
  const n = p.side;
  const t0 = momentOf(p, K[0]);
  if (tt < t0) out.slerpQuaternions(S.q, thrownKey(TH.q1, yaw, n, K[0]), smoothstep(S.tc, t0, tt));
  else {
    let i = 0;
    while (i < K.length - 1 && tt >= momentOf(p, K[i + 1])) i++;
    if (i === K.length - 1) thrownKey(out, yaw, n, K[i]);
    else out.slerpQuaternions(thrownKey(TH.q1, yaw, n, K[i]), thrownKey(TH.q2, yaw, n, K[i + 1]), smoothstep(momentOf(p, K[i]), momentOf(p, K[i + 1]), tt));
  }
  if (!p.slow) {
    const wg = smoothstep(p.tl - G[0], p.tl + G[0], tt) * (1 - smoothstep(p.te + G[1], p.te + G[2], tt));
    if (wg > 0) {
      const d = THROWN_TILT;
      TH.n.set((terrain.heightAt(x - d, z) - terrain.heightAt(x + d, z)) / (2 * d), 1, (terrain.heightAt(x, z - d) - terrain.heightAt(x, z + d)) / (2 * d)).normalize();
      out.premultiply(TH.q3.identity().slerp(TH.q4.setFromUnitVectors(Y, TH.n), wg));
    }
  }
  return out;
}

// (a landing cushioned (both bodies' pelvis): from the height y0 falling at
// v0 m/s to y1 at rest over d s, x of the way; the fall's speed taken over
// THROWN_DV s)
export const THROWN_DV = 1e-3;
export function cushion(y0, v0, y1, d, x) {
  return (2 * x * x * x - 3 * x * x + 1) * y0 + (x * x * x - 2 * x * x + x) * v0 * d + (3 * x * x - 2 * x * x * x) * y1;
}

// (his trunk's `part` ('spine', 'head') `tt` s into the throw, its keys
// eased one to the next: into `out`)
function thrownMix(p, tt, part, out) {
  const K = THROWN_TRUNK[p.slow ? 1 : 0];
  let i = 0;
  while (i < K.length - 1 && tt >= momentOf(p, K[i + 1])) i++;
  const a = THROWN_POSE[K[i][0]][part];
  if (i === K.length - 1 || tt <= momentOf(p, K[0])) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return out;
  }
  const b = THROWN_POSE[K[i + 1][0]][part];
  const w = smoothstep(momentOf(p, K[i]), momentOf(p, K[i + 1]), tt);
  for (let j = 0; j < 3; j++) out[j] = a[j] + (b[j] - a[j]) * w;
  return out;
}

// (a thrown limb's wrist or ankle (`tgt`, his own space) and the way its
// elbow or knee bends (`pole`) `tt` s into the throw, by THROWN_POSE's
// keys braced, in the air and on his side; `key` 'arm_n' .. 'leg_f', for
// his side `n`, times his height `k`)
const TL = new Float64Array(6);
function thrownLimb(p, tt, key, n, k, tgt, pole) {
  const leg = key[0] === 'l';
  const a1 = leg ? smoothstep(p.ts + THROWN_WIDE, p.tl - THROWN_TRAIL, tt) : smoothstep(p.ts, p.tl - THROWN_SIDE[0], tt);
  const a2 = leg ? smoothstep(p.tl - THROWN_SIDE[3], p.tl + THROWN_SIDE[4], tt) : smoothstep(p.tl - THROWN_SIDE[0], p.tl + THROWN_SIDE[1], tt);
  // (the legs drawn up as he rolls onto his front: crawling)
  const a4 = leg ? smoothstep(p.tl + THROWN_CRAWL[0], p.te - THROWN_CRAWL[1], tt) : 0;
  const A = THROWN_POSE.brace[key];
  const B = THROWN_POSE.air[key];
  const C = THROWN_POSE.side[key];
  const D = leg ? THROWN_POSE.crawl[key] : C;
  const V = TL;
  for (let j = 0; j < 6; j++) {
    const x = A[j] + (B[j] - A[j]) * a1;
    const y = x + (C[j] - x) * a2;
    V[j] = y + (D[j] - y) * a4;
  }
  tgt.set(n * V[0] * k, V[1] * k, V[2] * k);
  pole.set(n * V[3], V[4], V[5]);
}

// A bone's inverse bind `m` followed by a scale by `f` along the unit axes
// `axes` (square to each other, in the bone's space): the skin bound to it
// scaled so about the bone. A new matrix.
function scaledBind(m, f, axes) {
  const s = SB.m.identity();
  const e = s.elements;
  for (const a of axes) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) e[c * 4 + r] += (f - 1) * a.getComponent(r) * a.getComponent(c);
  return s.multiply(m).clone();
}

// a rotation given in the frame `frameQ` (e.g. the soldier's root) as a world rotation
function worldRot(frameQ, local, out) {
  return out.copy(frameQ).multiply(local).multiply(WR.inv.copy(frameQ).invert());
}

// The world rotation of `o` (into `out`): its world matrix's, as three.js's
// Matrix4.decompose works it out (the scale's columns taken out, a negative
// determinant's from the first, then Quaternion.setFromRotationMatrix),
// step by step, the same to the last bit; without the place and the scale
// written out and the matrix copied, a dozen times for every man posed.
export function worldQuat(o, out) {
  const te = o.matrixWorld.elements;
  const n11 = te[0];
  const n12 = te[4];
  const n13 = te[8];
  const n21 = te[1];
  const n22 = te[5];
  const n23 = te[9];
  const n31 = te[2];
  const n32 = te[6];
  const n33 = te[10];
  const det = n11 * (n22 * n33 - n23 * n32) - n12 * (n21 * n33 - n23 * n31) + n13 * (n21 * n32 - n22 * n31);
  if (det === 0) return out.identity();
  let sx = Math.sqrt(n11 * n11 + n21 * n21 + n31 * n31);
  const sy = Math.sqrt(n12 * n12 + n22 * n22 + n32 * n32);
  const sz = Math.sqrt(n13 * n13 + n23 * n23 + n33 * n33);
  if (det < 0) sx = -sx;
  const ix = 1 / sx;
  const iy = 1 / sy;
  const iz = 1 / sz;
  const m11 = n11 * ix;
  const m21 = n21 * ix;
  const m31 = n31 * ix;
  const m12 = n12 * iy;
  const m22 = n22 * iy;
  const m32 = n32 * iy;
  const m13 = n13 * iz;
  const m23 = n23 * iz;
  const m33 = n33 * iz;
  const trace = m11 + m22 + m33;
  if (trace > 0) {
    const k = 0.5 / Math.sqrt(trace + 1.0);
    return out.set((m32 - m23) * k, (m13 - m31) * k, (m21 - m12) * k, 0.25 / k);
  }
  if (m11 > m22 && m11 > m33) {
    const k = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    return out.set(0.25 * k, (m12 + m21) / k, (m13 + m31) / k, (m32 - m23) / k);
  }
  if (m22 > m33) {
    const k = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    return out.set((m12 + m21) / k, 0.25 * k, (m23 + m32) / k, (m13 - m31) / k);
  }
  const k = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
  return out.set((m13 + m31) / k, (m23 + m32) / k, 0.25 * k, (m21 - m12) / k);
}

// (how far a body falls in `ds` s at the speed of one fallen `h` m from rest,
// m: legFloors, Agent.lieRig)
export function freeDrop(h, ds) {
  return Math.sqrt(2 * FREE_FALL * Math.max(0, h)) * ds + 0.5 * FREE_FALL * ds * ds;
}
// (the most a leg falling under its own weight from rest turns from u0 to u1
// s after it was let go, rad: DEAD_LEG_FALL, its speed growing at [0] up to
// [1]; fallAt, the turn by u)
export function fallTurn(u0, u1) {
  return fallAt(u1) - fallAt(u0);
}
function fallAt(u) {
  const a = DEAD_LEG_FALL[0];
  const w = DEAD_LEG_FALL[1];
  return u <= 0 ? 0 : u <= w / a ? 0.5 * a * u * u : w * (u - (0.5 * w) / a);
}
// Recompute a bone's world matrix from its (up to date) parent's, without
// touching its children: the pose code walks down each chain in order and
// the renderer updates everything once more before drawing.
function refresh(bone) {
  bone.updateMatrix();
  bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
}

// A hand's frame (its length and knuckle line, unit and square to each
// other) as a rotation: they and len x knuck, the palm's normal on the left
// hand and the back's on the right (the right hand is the left's mirror
// image: a frame with the palm on both would be a reflection, whose
// quaternion is no rotation and scales the hand and what it holds).
function handBasis(len, knuck, out) {
  return out.makeBasis(len, knuck, HB.v.crossVectors(len, knuck));
}

// the turn (rad, -PI..PI) of a rotation about its local y (a bone's length)
function twistY(q) {
  return 2 * Math.atan2(q.w < 0 ? -q.y : q.y, Math.abs(q.w));
}

// (a leg's knee bent from straight, rad: its hip, knee and ankle bones' world
// matrices as they are)
function kneeBend(thigh, calf, foot) {
  const u = KB.h.setFromMatrixPosition(thigh.matrixWorld);
  const k = KB.k.setFromMatrixPosition(calf.matrixWorld);
  const w = KB.a.setFromMatrixPosition(foot.matrixWorld).sub(k).normalize();
  u.subVectors(k, u).normalize();
  return Math.acos(clamp(u.dot(w), -1, 1));
}
const KB = { h: new THREE.Vector3(), k: new THREE.Vector3(), a: new THREE.Vector3() };

// rotate a bone by the world rotation R about its own pivot
function rotateWorld(bone, R) {
  worldQuat(bone.parent, RW.p);
  // local' = P^-1 * R * P * local
  RW.inv.copy(RW.p).invert();
  bone.quaternion.premultiply(RW.p).premultiply(R).premultiply(RW.inv);
  refresh(bone);
}

function setWorldQuat(bone, q) {
  worldQuat(bone.parent, SQ.p);
  bone.quaternion.copy(SQ.p.invert()).multiply(q);
  refresh(bone);
}

// rotate `bone` (minimally) so that its local direction `localDir` points at `target`
function aim(bone, localDir, target) {
  refresh(bone);
  const q = worldQuat(bone, AI.q);
  const from = AI.from.copy(localDir).applyQuaternion(q).normalize();
  const pos = AI.pos.setFromMatrixPosition(bone.matrixWorld);
  const to = AI.to.subVectors(target, pos).normalize();
  rotateWorld(bone, AI.r.setFromUnitVectors(from, to));
}

// (whether the ankle so turned, heelAt, is farther than sqrt(most2) from
// the hip: w = axis x v, kv = axis . v)
function heelFar(phi, B, v, w, axis, kv, hip, most2) {
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  const u = kv * (1 - c);
  const x = B.x + v.x * c + w.x * sn + axis.x * u - hip.x;
  const y = B.y + v.y * c + w.y * sn + axis.y * u - hip.y;
  const z = B.z + v.z * c + w.z * sn + axis.z * u - hip.z;
  return x * x + y * y + z * z > most2;
}
// (the ankle `v` from the ball B turned `phi` about `axis`, into `out`:
// SkinnedHuman.onBall)
function heelAt(v, axis, B, phi, out) {
  return out.copy(v).applyAxisAngle(axis, phi).add(B);
}
// (the weapon, its grip at `pos` and its axis `dir`, turned `th` about
// `axis` through P, into S2.g, S2.d2 and S2.q2: whether the second hand
// reaches its handle so, secondGrip; SkinnedHuman.pivotSecond)
function pivotAt(th, axis, P, pos, dir, shoulder, from, to, want, reach, hl) {
  const R = S2.q2.setFromAxisAngle(axis, th);
  const G = S2.g.subVectors(pos, P).applyQuaternion(R).add(P);
  const D = S2.d2.copy(dir).applyQuaternion(R);
  return !Number.isNaN(secondGrip(shoulder, G, D, from, to, want, reach, hl.back, hl.side));
}

// A leg's two bones on `target` (the ankle; `hip`: the thigh's place, its
// world matrix up to date), the knee in the plane through the pole: each
// bone turned the least from the clips' pose to point at the knee and the
// ankle (not rolled to its hinge as solveLimb: the leg's turn about its
// length goes on from the clips', the IK's weight coming and going).
function bendLeg(thigh, calf, info, hip, target, pole) {
  const { a, b } = info;
  const dir = SL.dir.subVectors(target, hip);
  let d = dir.length();
  if (d < 1e-4) return;
  dir.divideScalar(d);
  d = clamp(d, Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const p = SL.p.subVectors(pole, hip);
  p.addScaledVector(dir, -p.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1).addScaledVector(dir, -dir.z);
  p.normalize();
  const E = SL.E.copy(hip).addScaledVector(dir, a * cosA).addScaledVector(p, a * sinA);
  aim(thigh, info.lowerDir, E);
  aim(calf, info.endDir, SL.T.copy(hip).addScaledVector(dir, d));
}

// Two-bone IK: put the end of the limb at `target`, bending in the plane that
// contains `pole` and keeping the middle joint a hinge.
function solveLimb(upper, lower, end, info, target, pole, fresh = false) {
  // (`fresh`: the upper bone's world matrix is up to date)
  if (!fresh) upper.updateWorldMatrix(true, false);
  const S = SL.S.setFromMatrixPosition(upper.matrixWorld);
  const { a, b } = info;
  const dir = SL.dir.subVectors(target, S);
  let d = dir.length();
  if (d < 1e-4) return;
  dir.divideScalar(d);
  d = clamp(d, Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const p = SL.p.subVectors(pole, S);
  p.addScaledVector(dir, -p.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0).addScaledVector(dir, -dir.y);
  p.normalize();
  const E = SL.E.copy(S).addScaledVector(dir, a * cosA).addScaledVector(p, a * sinA);
  const T = SL.T.copy(S).addScaledVector(dir, d);
  // upper bone: aim at the elbow, then roll its hinge axis into the bend plane
  aim(upper, info.lowerDir, E);
  const n = SL.n.subVectors(E, S).cross(SL.tmp.subVectors(T, E));
  if (n.lengthSq() > 1e-10) {
    n.normalize();
    const h = SL.h.copy(info.hinge).applyQuaternion(worldQuat(upper, SL.q));
    const axis = SL.axis.subVectors(E, S).normalize();
    h.addScaledVector(axis, -h.dot(axis)).normalize();
    n.addScaledVector(axis, -n.dot(axis)).normalize();
    const ang = Math.atan2(SL.tmp.crossVectors(h, n).dot(axis), h.dot(n));
    rotateWorld(upper, SL.r.setFromAxisAngle(axis, ang));
  }
  aim(lower, info.endDir, T);
}

// solveLimb for a leg off a parent whose world turn is `P` (fresh, as the
// upper bone's world matrix is), and its end bone then turned to `endQ` in
// the world (setWorldQuat): the same turns, worked out from P and the bones'
// own turns, not read back from their world matrices after each (no scale
// in the leg: a dead body's legs, posed every frame it falls,
// SkinnedHuman.riseLegs); the end bone's world matrix left stale.
function legIK(P, upper, lower, end, info, target, pole, endQ) {
  const S = SL.S.setFromMatrixPosition(upper.matrixWorld);
  const { a, b } = info;
  const dir = SL.dir.subVectors(target, S);
  let d = dir.length();
  if (d < 1e-4) return;
  dir.divideScalar(d);
  d = clamp(d, Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const p = SL.p.subVectors(pole, S);
  p.addScaledVector(dir, -p.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0).addScaledVector(dir, -dir.y);
  p.normalize();
  const E = SL.E.copy(S).addScaledVector(dir, a * cosA).addScaledVector(p, a * sinA);
  const T = SL.T.copy(S).addScaledVector(dir, d);
  // (the upper bone aimed at the knee, then rolled about its length until
  // its hinge is square to the bend's plane)
  const Wu = LK.wu.copy(P).multiply(upper.quaternion);
  const axis = SL.axis.subVectors(E, S).normalize();
  Wu.premultiply(LK.r.setFromUnitVectors(LK.from.copy(info.lowerDir).applyQuaternion(Wu).normalize(), axis));
  const n = SL.n.subVectors(E, S).cross(SL.tmp.subVectors(T, E));
  if (n.lengthSq() > 1e-10) {
    n.normalize();
    const h = SL.h.copy(info.hinge).applyQuaternion(Wu);
    h.addScaledVector(axis, -h.dot(axis)).normalize();
    n.addScaledVector(axis, -n.dot(axis)).normalize();
    const ang = Math.atan2(SL.tmp.crossVectors(h, n).dot(axis), h.dot(n));
    Wu.premultiply(LK.r.setFromAxisAngle(axis, ang));
  }
  upper.quaternion.copy(LK.inv.copy(P).invert()).multiply(Wu);
  refresh(upper);
  // (the lower one from where the upper puts it, aimed at the end)
  const Wl = LK.wl.copy(Wu).multiply(lower.quaternion);
  const at = LK.pos.copy(lower.position).applyMatrix4(upper.matrixWorld);
  Wl.premultiply(LK.r.setFromUnitVectors(LK.from.copy(info.endDir).applyQuaternion(Wl).normalize(), LK.to.subVectors(T, at).normalize()));
  lower.quaternion.copy(LK.inv.copy(Wu).invert()).multiply(Wl);
  refresh(lower);
  end.quaternion.copy(Wl.invert()).multiply(endQ);
}
const LK = { p: new THREE.Quaternion(), wu: new THREE.Quaternion(), wl: new THREE.Quaternion(), inv: new THREE.Quaternion(), r: new THREE.Quaternion(), from: new THREE.Vector3(), to: new THREE.Vector3(), pos: new THREE.Vector3() };

// How far a hand or foot on the ground follows the ground below and above
// the plane the body lies on, at most (m): onGround.
export const GROUND_FOLLOW = [-0.15, 0.25];

// Put a point of the soldier's space (lying as `lie`) `clear` m above the
// ground: on the plane he lies on, then by as much as the ground under it is
// above or below that plane (a little: GROUND_FOLLOW).
export function onGround(p, clear, lie, terrain) {
  const sky = lie.sky;
  p.addScaledVector(sky, lie.c + clear - sky.dot(p));
  const w = OG.w.copy(p).applyQuaternion(lie.q1).add(lie.r1);
  const n = lie.n;
  const plane = lie.g.y - (n.x * (w.x - lie.g.x) + n.z * (w.z - lie.g.z)) / n.y;
  const d = clamp(terrain.heightAt(w.x, w.z) - plane, GROUND_FOLLOW[0], GROUND_FOLLOW[1]);
  p.addScaledVector(sky, d * n.y);
}
