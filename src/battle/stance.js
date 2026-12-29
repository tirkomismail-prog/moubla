// The stance of a man on foot in a blow (docs/soldiers-plan.md, stage 4.6,
// "Тіло в ударі"): his feet planted on the ground where they stood as he
// began it, held there by the legs' IK while his body moves over them; the
// foot of the blow's side stepping out with it (strike.js planStep) and back
// in the recovery; a foot stepping again where his body moved or turned too
// far off it. Only the pose reads any of it (character.js SkinnedHuman), and
// it moves on only in a pose that moves time on (dt > 0): the simulation
// never sees it.
//
// - it begins in his windup or hold if he stands (STANCE.start m/s); the IK
//   is on only nearer the camera than IK_DIST, decided then for the whole
//   stance;
// - his weight on the IK changes over STANCE.ramp s, never at once;
// - his body moved STANCE.moved m off where the feet were planted for, or
//   turned STANCE.turned rad: the foot farther from its place steps there,
//   then the other (STANCE.replant s each, a little lifted); not in the
//   swing before the hit (the IK takes up to STANCE.hold m: a push);
// - the foot that stepped with the blow steps back to its place by the
//   time Agent.footBack (STANCE.back s before it), of the simulation's
//   time; a blow begun before then takes it back at once;
// - it ends as he walks off (faster than STANCE.walk[0] m/s for longer than
//   [1] s, meaning to: Agent.move), his legs into the walk with the foot
//   that stepped ahead (`setOff`); or as he turns away (STANCE.away rad) or
//   fast (STANCE.spin rad/s), or once the blow is over (footBack): then each
//   foot that is off its place steps there first, one at a time.
import * as THREE from 'three';
import { BLOW, STEP, stepLands } from './strike.js';
import { wrapAngle } from '../core/util.js';

export const STANCE = {
  start: 0.35,
  walk: [0.5, 0.15],
  moved: 0.15,
  turned: 0.35,
  hold: 0.2,
  away: 0.6,
  spin: 3,
  ramp: 0.15,
  replant: 0.22,
  back: 0.2,
  near: 0.03,
  // how high a foot is lifted as it steps (m, of the model's height); a
  // blow's step, a full one (strike.js STEP[1]), a shorter one less: this
  // share of it and as much more as it is of a full one
  lift: 0.05,
  blowLift: 0.06,
  blowLiftLeast: 0.4,
  // (and as he walks off, a foot on its way back to the clips' at most,
  // as the IK's weight goes)
  walkLift: 0.1,
};
// the legs' IK only for a man nearer the camera than this (m: the plan's
// cut line; its first, 45, character.js POSE_DIST[1], cost too much in a
// dense melee); on the low graphics' rig (Agent.lowBody) only nearer than
// IK_DIST_LOW: there the stance cost a fifth more of the posing of a whole
// army at 20 m, on the lowest preset, the weakest machines'
export const IK_DIST = 20;
export const IK_DIST_LOW = 12;
// the spine turned no farther than this from the pelvis in a blow (rad):
// the pelvis follows the chest beyond it (character.js legsAndHips; the
// low graphics' hips after the torso, Agent.lowBody; and the body a blow
// is worked out for, Agent.hitShoulder)
export const SPINE_MOST = 1.1;

const FLY_NONE = 0;
const FLY_HOME = 1;
const foot = () => ({
  // where it stands (the world: its ankle; its turn on level ground, q0,
  // and along the ground there, q)
  x: 0, y: 0, z: 0, q0: new THREE.Quaternion(), q: new THREE.Quaternion(),
  // a step in flight to there: from where, when (the battle's time)
  fly: FLY_NONE, fx: 0, fy: 0, fz: 0, fq: new THREE.Quaternion(), t0: 0, t1: 0,
  // where it is shown this pose (the world: ankle, turn)
  sx: 0, sy: 0, sz: 0, sq: new THREE.Quaternion(),
});

export function stanceState() {
  return {
    on: false,
    ik: false,
    // 0: on; 1: walking off (its weight going); 2: stepping back to the
    // clips' places, then its weight going
    ending: 0,
    w: 0,
    wFrom: 0,
    wTo: 0,
    wAt: -Infinity,
    // the ankle's height over the ground (m: the pose sets it)
    ankle: 0.07,
    // where his body stood and faced as the feet were planted for it
    ax: 0,
    az: 0,
    ayaw: 0,
    // his turn and the time as last seen (how fast he turns), since when he
    // walks off
    yaw: 0,
    time: -Infinity,
    walkSince: -1,
    // the blow whose step the stance follows: its attack, the foot (0 his
    // left, 1 his right), its way and length (m), how far it is out (0..1,
    // as last shown), the ankle's height where it lands (over the ground
    // there: a slope's); out: 0 not yet, 1 stepping out or out, 2 on its
    // way back or back
    blowId: -1,
    blowFoot: 1,
    dx: 0,
    dz: 1,
    len: 0,
    u: 0,
    landY: 0,
    out: 0,
    landed: false,
    // walked off with this foot ahead (1 his left, 2 his right; the pose
    // takes it and puts it back to 0)
    setOff: 0,
    feet: [foot(), foot()],
  };
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// (stanceUpdate's `fresh`, until it has been called)
const CLIP = { fresh: null };
function clipNow() {
  if (CLIP.fresh) {
    const f = CLIP.fresh;
    CLIP.fresh = null;
    f();
  }
}
const Q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const N = new THREE.Vector3();
// (the ground under a foot: its height and normal, the pose's ground())
const G = { y: 0, nx: 0, ny: 1, nz: 0 };

// The stance `S` of `agent` this pose, the clips' feet `clip` (two of { x,
// y, z, q, flat }: ankles and turns in the world, as the clips and his body
// place them now, and their turns flat on level ground), `now` the battle's time, `dt` on from the last pose (0: as it
// is, nothing moved on), `near`: within IK_DIST of the camera,
// `ground(x, z, out)`: the ground's height there and its normal (into out).
// Leaves where each foot is to be shown (feet[i].sx.., sq) and the IK's
// weight (w). `fresh`: if given, what brings `clip` up to date, called the
// first time this pose needs it (the low graphics' rig works its feet out
// only then: Agent.lowFeet).
export function stanceUpdate(S, agent, clip, now, dt, near, ground, fresh = null) {
  CLIP.fresh = fresh;
  const a = agent.action;
  const s = a.s;
  const blow = s === 'windup' || s === 'hold' || s === 'swing';
  if (dt > 0) {
    const yaw = agent.bodyYaw;
    const spin = S.time < now ? Math.abs(wrapAngle(yaw - S.yaw)) / (now - S.time) : 0;
    S.yaw = yaw;
    S.time = now;
    const speed = Math.sqrt(agent.vel.x * agent.vel.x + agent.vel.z * agent.vel.z);
    if (!S.on) {
      if (blow && speed < STANCE.start && !agent.horse) {
        // begins: both feet planted where the clips have them, on the ground
        S.on = true;
        S.ik = near;
        S.ending = 0;
        S.setOff = 0;
        S.walkSince = -1;
        S.blowId = -1;
        S.out = 0;
        S.ax = agent.pos.x;
        S.az = agent.pos.z;
        S.ayaw = yaw;
        for (let i = 0; i < 2; i++) {
          const f = S.feet[i];
          f.fly = FLY_NONE;
          plant(S, f, clip[i], ground);
        }
        ramp(S, 1, now);
      }
    } else {
      // walking off (meaning to: a push is no walk), turning away or round
      // fast
      const moves = agent.move.x * agent.move.x + agent.move.z * agent.move.z > 1e-4;
      if (moves && speed > STANCE.walk[0]) {
        if (S.walkSince < 0) S.walkSince = now;
      } else S.walkSince = -1;
      if (S.ending !== 1 && S.walkSince >= 0 && now - S.walkSince > STANCE.walk[1]) {
        S.ending = 1;
        S.setOff = S.out === 1 && S.landed ? (S.blowFoot ? 2 : 1) : 0;
        ramp(S, 0, now);
      }
      // (not while a foot steps again: turned past STANCE.turned a foot does
      // at once, so that a turn past STANCE.away ends it only in a frame or
      // two; turning fast, STANCE.spin, ends it first)
      if (S.ending === 0 && !flying(S) && (spin > STANCE.spin || Math.abs(wrapAngle(yaw - S.ayaw)) > STANCE.away)) S.ending = 2;
      if (S.ending !== 1) stanceStep(S, agent, clip, now, ground);
      // (its weight gone: over)
      if (S.ending && S.wTo === 0 && now - S.wAt >= STANCE.ramp) S.on = false;
    }
  }
  S.w = S.on ? weight(S, now) : 0;
  if (S.on) shown(S, agent, now);
  return S;
}

// Where the foot of the blow `id` will step out from as its swing begins
// (stanceStep: the foot where it stands, or where a step in flight has got
// to), into `out` ({ x, z }); false if the stance does not hold it (not
// on, walking off, its windup not posed yet, or its step out already).
// (strike.js planStep, asked for as his pose begins, blowStep: nothing of
// the stance changed)
export function blowFootAt(S, id, out) {
  if (!S || !S.on || S.ending === 1 || S.blowId !== id || S.out !== 0) return false;
  const f = S.feet[S.blowFoot];
  const fly = f.fly !== FLY_NONE;
  out.x = fly ? f.sx : f.x;
  out.z = fly ? f.sz : f.z;
  return true;
}

// The feet stepping this pose (dt > 0): the blow's step out and back, a
// foot stepping again where the body moved or turned off it, or back to the
// clips' places as the stance ends.
function stanceStep(S, agent, clip, now, ground) {
  const a = agent.action;
  const s = a.s;
  const st = agent.strike.step;
  const blow = s === 'windup' || s === 'hold' || s === 'swing';
  // a new blow: its foot (a foot still out from the blow before steps back
  // first)
  if (blow && a.id !== undefined && a.id !== S.blowId) {
    if (S.out === 1) stepHome(S, S.blowFoot, clip, now, now + STANCE.replant, ground);
    S.blowId = a.id;
    S.out = 0;
    S.u = 0;
    S.blowFoot = st.side > 0 ? 1 : 0;
  }
  const mine = s === 'swing' && a.id === S.blowId;
  // the blow's step out: from the swing's start (strike.js blowStep, fixed
  // from then), landing BLOW.lag after the hit (strike.js stepLands), or
  // where it got to if the swing is cut short
  if (S.out === 0 && mine) {
    const f = S.feet[S.blowFoot];
    S.out = 1;
    S.landed = false;
    S.u = 0;
    S.len = st.id === a.id ? st.len * (agent.body && agent.body.longSkirt ? BLOW.skirtStep : 1) : 0;
    S.dx = st.dx;
    S.dz = st.dz;
    if (f.fly !== FLY_NONE) {
      // (a step in flight: from where it is)
      f.fly = FLY_NONE;
      f.x = f.sx;
      f.z = f.sz;
      settle(S, f, ground);
    }
    // (its height where it lands: on its way the foot goes from the
    // ground it leaves to that, not into a slope's or above it)
    S.landY = ground(f.x + S.dx * S.len, f.z + S.dz * S.len, G).y + S.ankle;
  }
  if (S.out === 1) {
    const f = S.feet[S.blowFoot];
    if (!S.landed && (!mine || a.t >= stepLands(agent))) {
      const k = mine ? 1 : S.u;
      f.x += S.dx * S.len * k;
      f.z += S.dz * S.len * k;
      settle(S, f, ground);
      S.landed = true;
    }
    // back by footBack (the simulation's), the step STANCE.back long
    const back = agent.footBack;
    if (S.landed && back < Infinity && now >= back - STANCE.back) {
      stepHome(S, S.blowFoot, clip, now, Math.max(back, now + STANCE.back / 2), ground);
      S.out = 2;
    }
  }
  // flights landing
  for (let i = 0; i < 2; i++) {
    const f = S.feet[i];
    if (f.fly === FLY_HOME && now >= f.t1) f.fly = FLY_NONE;
  }
  if (flying(S)) return;
  const inSwing = s === 'swing' && a.t < stepLands(agent);
  const mx = agent.pos.x - S.ax;
  const mz = agent.pos.z - S.az;
  const moved = Math.sqrt(mx * mx + mz * mz);
  const turned = Math.abs(wrapAngle(agent.bodyYaw - S.ayaw));
  const over = S.ending === 2 || (agent.footBack <= now && !blow);
  const off = moved > STANCE.moved || turned > STANCE.turned;
  // (in the swing before the hit only beyond what the IK takes up)
  if (!over && !(off && (!inSwing || moved > STANCE.hold))) return;
  clipNow();
  // the foot farther off its place steps there (the blow's while it is out
  // only as the stance ends: it steps back by footBack)
  let i = -1;
  let most = STANCE.near;
  for (let j = 0; j < 2; j++) {
    if (S.out === 1 && j === S.blowFoot && !over) continue;
    const f = S.feet[j];
    const dx = f.x - clip[j].x;
    const dz = f.z - clip[j].z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > most) {
      most = d;
      i = j;
    }
  }
  if (i >= 0) {
    stepHome(S, i, clip, now, now + STANCE.replant, ground);
    if (S.out === 1 && i === S.blowFoot) S.out = 2;
    return;
  }
  // (both where they belong: planted for here; the blow over, its weight
  // going)
  S.ax = agent.pos.x;
  S.az = agent.pos.z;
  S.ayaw = agent.bodyYaw;
  if (over && S.wTo !== 0) {
    S.ending = 2;
    ramp(S, 0, now);
  }
}

// Where each foot is shown (feet[].sx.., sq): where it stands, or on its
// way (out with the blow's step, by the swing's time, as a pose at any
// moment of it sees it; or to where it lands), lifted on the way.
function shown(S, agent, now) {
  const k = agent.body ? agent.body.k : 1;
  const a = agent.action;
  for (let i = 0; i < 2; i++) {
    const f = S.feet[i];
    f.sx = f.x;
    f.sy = f.y;
    f.sz = f.z;
    f.sq.copy(f.q);
    if (S.out === 1 && !S.landed && i === S.blowFoot) {
      if (a.s === 'swing' && a.id === S.blowId) S.u = smooth(a.t / stepLands(agent));
      const u = S.u;
      f.sx += S.dx * S.len * u;
      f.sz += S.dz * S.len * u;
      f.sy += (S.landY - f.y) * u + STANCE.blowLift * k * Math.min(1, Math.abs(S.len) / STEP[1] + STANCE.blowLiftLeast) * Math.sin(Math.PI * u);
    } else if (f.fly === FLY_HOME) {
      const u = smooth((now - f.t0) / Math.max(1e-3, f.t1 - f.t0));
      f.sx = f.fx + (f.x - f.fx) * u;
      f.sy = f.fy + (f.y - f.fy) * u + STANCE.lift * k * Math.sin(Math.PI * u);
      f.sz = f.fz + (f.z - f.fz) * u;
      f.sq.copy(f.fq).slerp(f.q, u);
    }
  }
}

// A foot planted where the clips have it (`c`), on the ground under it.
function plant(S, f, c, ground) {
  clipNow();
  f.x = c.x;
  f.z = c.z;
  f.q0.copy(c.flat);
  settle(S, f, ground);
}
// (onto the ground under it: the ankle as high over it as over the clips'
// soles on level ground, the clips' turn of it tilted along the ground)
function settle(S, f, ground) {
  ground(f.x, f.z, G);
  f.y = G.y + S.ankle;
  f.q.copy(f.q0).premultiply(Q.setFromUnitVectors(UP, N.set(G.nx, G.ny, G.nz)));
}

// Foot `i` stepping to its place (`clip[i]`, where it lands, its turn),
// from where it is shown, over [t0, t1] of the battle's time; nowhere if it
// is there already.
function stepHome(S, i, clip, t0, t1, ground) {
  clipNow();
  const f = S.feet[i];
  const c = clip[i];
  const dx = f.sx - c.x;
  const dz = f.sz - c.z;
  if (dx * dx + dz * dz <= STANCE.near * STANCE.near && f.fly === FLY_NONE) return;
  f.fx = f.sx;
  f.fy = f.sy;
  f.fz = f.sz;
  f.fq.copy(f.sq);
  f.fly = FLY_HOME;
  f.t0 = t0;
  f.t1 = t1;
  plant(S, f, c, ground);
}

// The ground's height at (x, z) of `terrain` and its normal there, into
// `out` (stance.js: under a planted foot).
const GROUND_STEP = 0.15;
export function groundOf(terrain) {
  return (x, z, out) => {
    const h = terrain.heightAt(x, z);
    const dx = terrain.heightAt(x + GROUND_STEP, z) - terrain.heightAt(x - GROUND_STEP, z);
    const dz = terrain.heightAt(x, z + GROUND_STEP) - terrain.heightAt(x, z - GROUND_STEP);
    const l = Math.sqrt(dx * dx + 4 * GROUND_STEP * GROUND_STEP + dz * dz);
    out.y = h;
    out.nx = -dx / l;
    out.ny = (2 * GROUND_STEP) / l;
    out.nz = -dz / l;
    return out;
  };
}

// How far each foot is from the clips' to the stance's (0..1) as the legs'
// IK has it (its weight), and lifted (m of the model's height): as he
// walks off, a step: its weight going faster as the foot is up
// (STANCE.walkLift), not at once off the ground.
export function footShare(S) {
  return S.ending === 1 ? smooth(S.w) : S.w;
}
export function footLift(S) {
  return S.ending === 1 ? STANCE.walkLift * Math.sin(Math.PI * S.w) : 0;
}

// How the stance `S` holds the body in a blow as it lands (Agent.hitBody):
// 'stand' (the legs' IK on), 'far' (beyond IK_DIST of the camera, `near`
// false as last posed: the spine alone turns), 'walk' (on the move, or not
// standing for it yet).
export function stanceKind(S, near) {
  if (S && S.on) return S.ik ? (S.ending ? 'walk' : 'stand') : 'far';
  return near === false ? 'far' : 'walk';
}

const flying = (S) => S.feet[0].fly !== FLY_NONE || S.feet[1].fly !== FLY_NONE;

// The IK's weight towards `to` from what it is now, over STANCE.ramp s
function ramp(S, to, now) {
  S.wFrom = weight(S, now);
  S.wTo = to;
  S.wAt = now;
}
function weight(S, now) {
  const k = Math.min(1, Math.max(0, (now - S.wAt) / STANCE.ramp));
  return S.wFrom + (S.wTo - S.wFrom) * k;
}
