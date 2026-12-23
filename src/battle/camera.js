// The player's camera (docs/soldiers-plan.md, stage 4.6 "Камера гравця"):
// whom it follows and the point it follows (the pivot), the pivot's height
// over the ground and the camera's distance behind it. Battle.updateCamera
// puts the camera from them as it always did (behind the pivot along the
// mouse's yaw and pitch, the shoulder's offset, over the ground, closing in
// at 25/s).
//
// Each of these goes after what it follows through a critically damped
// filter of the third order (camFilter: a step of what it follows comes as
// an S curve, its speed and acceleration continuous), on the simulation's
// clock: still while the game is paused, and the same at any frame rate (a
// change the simulation made within a frame is taken from when it made
// it). The camera reads the simulation's state and nothing in the
// simulation reads the camera's but the living player's aim
// (Battle.cameraAimPoint), which is bit for bit as before whenever all of
// this is still (on his pos, the height and distance on theirs).
//
// The pivot:
// - on the living man (mode 0) it is his pos (plus an offset dying away:
//   the jump of his pos as he mounts or dismounts, Battle.toggleMount; where
//   it was as he got up from his throw);
// - thrown off his dying horse (mode 1, Agent.killHorse) it follows his
//   throw's path as the simulation planned it (falls.js throwAt: his pos,
//   the pelvis on the ground), and killed (mode 2, Agent.die) his fall's
//   (groundAt; fallen where he stood, his pelvis on its way to where it
//   lies: lie.g), taken 3 / w s ahead, the filter's own delay: on a steady
//   way it is where he is, and every turn of it is spread over the
//   filter's time. It starts from where his pos was and as it went (his
//   velocity the simulation's, Agent.vel, and what moved him that is not in
//   it, as it lasted: cameraVel). Its rate w is chosen as the throw or the
//   fall begins (cameraRate): the most, up to CAM.follow, at which the
//   pivot (its height and the ground under it with it) and the camera (with
//   its distance) accelerate no more than CAM.followAcc and CAM.camAcc
//   m/s^2, and the pivot's acceleration changes no faster than
//   CAM.followJerk m/s^3, over the next CAM.predict s, followed ahead
//   (cameraPeak: the plan is known; the forecast kept);
// - following a body, the camera goes farther behind the pivot as far as his
//   body needs to stay in the picture CAM.look s on (cameraNeed: the pivot
//   cannot change its velocity at once as a rider killed at a gallop does);
//   killed, it first turns down to him (cameraTilt, a turn only: his aim is
//   no more).
//
// Rates (1/s) and distances (m):
// - height: the height and distance as his horse dies or he is killed
//   (2.85 -> 1.65 m: at most 0.271 * w * 1.2 m/s, 0.2306 * w^2 * 1.2
//   m/s^2; 5.4 -> 3.1 m: 10 to 90 % in 4.22 / w s); mount: as he mounts or
//   dismounts, at most (slower as the camera's way with them both is
//   longer for the mouse's pitch, or it was on its way back: its
//   acceleration within mountAcc m/s^2);
// - back: the offset off his pos dying away once he is up; on mounting or
//   dismounting at most backMount, slower for a long jump of his pos or a
//   quick one (its acceleration within backAcc m/s^2, its change within
//   backJerk m/s^3);
// - thrownDist: the distance while he is thrown until his slide is over
//   (on foot's 3.1 from then); holdDist: while the camera stays on his body
//   once he is killed (to see it lie: on foot's 3.1 m at a man's height
//   would leave the ground at the pivot under the picture);
// - follow, followLeast: the pivot's rate following a body, the most and
//   the least; followAcc, followJerk, camAcc: the budgets of its choice;
//   predict, predictStep: its forecast's time and step; look: the distance
//   goes for what is needed so far on (its own delay, 3 / height);
// - uneasy: s over which what moved his pos that his velocity has not in
//   it counts (a push of one frame, little; held against a trunk, all);
// - frame: his pelvis (pelvis m over the ground) no lower in the picture
//   than so far from its middle to its edge, nor nearer its sides; tilt:
//   the rate of the turn down once he is killed, going for the most it needs
//   over the next tiltSpan s to keep him tiltFrame of the way down, tiltMost
//   rad at most; the distance counts on tiltSure of it;
// - hold: the most s the camera stays on the player's body once he is
//   killed, until it lies (Agent.fallT, the simulation's: the same on every
//   preset and however often he is posed);
// - ease: the rate at which, once the camera follows his body (thrown or
//   killed), the ground's edge under it softens over edge m either side
//   (Battle.updateCamera), and goes back once he is up (the channel E: on
//   his pos, still, none of it, as before);
// - lift: the rate at which the camera, following his body, rises over a
//   dead horse lying where it is to go: deadTop m over the ground's edge
//   there, eased on over deadNear m outside its box (cameraDeadTop), the
//   most it needs at liftSteps + 1 places of the forecast over the next
//   liftAhead s (cameraLiftAhead: a filter cannot rise in time for what it
//   meets at speed, nor a raised edge be met without a corner; the channel
//   L, added to the camera's height); back to none once he is up;
// - the camera's place as Battle.updateCamera puts it (the forecast puts it
//   the same: cameraAt): shoulder m to the right of the pivot, rise m over
//   the line from it, clear m over the ground at least; steep (rad): where
//   his pelvis may lie this far or farther under the level (CAM.frame of
//   the way down the picture, less the mouse's pitch: looking down that
//   steeply), any distance keeps it in the picture (cameraNeed; the bound
//   it uses for the distance turns over past a right angle);
// - needSoft: m over which the distance takes in what more is needed (a
//   smooth max); snap: within so much (m, m/s, m/s^2) of what it follows,
//   still: on it.
import * as THREE from 'three';
import { smoothstep } from '../core/util.js';
import { THROW, throwAt, groundAt, deadDepth, slideAt, slideTurn } from './falls.js';

export const CAM = {
  height: 6,
  mount: 6.5,
  mountAcc: 24,
  back: 6,
  backMount: 7,
  backAcc: 20,
  backJerk: 360,
  thrownDist: 5.4,
  holdDist: 5.4,
  follow: 6,
  followLeast: 2.5,
  followAcc: 23,
  followJerk: 360,
  camAcc: 27,
  predict: 1.5,
  predictStep: 1 / 30,
  look: 0.5,
  uneasy: 0.02,
  frame: 0.85,
  pelvis: 0.2,
  tilt: 12,
  tiltSpan: 0.4,
  tiltFrame: 0.75,
  tiltMost: 0.6,
  tiltSure: 0.4,
  hold: 1.5,
  ease: 8,
  edge: 0.3,
  lift: 8,
  liftAhead: 0.8,
  liftSteps: 6,
  deadTop: 0.7,
  deadNear: 3,
  shoulder: 0.45,
  rise: 0.35,
  clear: 0.4,
  steep: 1.4,
  needSoft: 0.3,
  snap: [1e-4, 1e-3, 1e-2],
};

// Battle.frame runs two steps of the simulation in a frame longer than this
// (s), one in a shorter (and benchmodes.js simFrame the same); cameraVel
// counts on it
export const FRAME_SPLIT = 0.025;

// the forecast's steps: CAM.predict s, and CAM.look s past it for the
// distance (cameraPeak)
const NP = Math.round(CAM.predict / CAM.predictStep);
const NL = Math.round(CAM.look / CAM.predictStep);
const NT = NP + NL;

// One channel of the critically damped third-order filter (its poles all at
// -w, its delay 3 / w): the state s[o], s[o + 1], s[o + 2] (value, speed,
// acceleration) over h s, the input going linearly from r0 to r1 (exact for
// that: what it settles to on the input's slope is r0 + k (t - 3 / w), the
// rest dies as (c0 + c1 t + c2 t^2) e^(-w t)). Its impulse response is
// never below 0: a step comes without overshoot, peak speed 0.271 w and
// acceleration 0.2306 w^2 a metre, 10 to 90 % in 4.22 / w s.
export function camFilter(s, o, w, h, r0, r1) {
  const k = (r1 - r0) / h;
  const lag = 3 / w;
  const c0 = s[o] - r0 + k * lag;
  const c1 = s[o + 1] - k + w * c0;
  const c2 = (s[o + 2] + 2 * w * c1 - w * w * c0) / 2;
  const E = Math.exp(-w * h);
  const p = c0 + (c1 + c2 * h) * h;
  const dp = c1 + 2 * c2 * h;
  s[o] = r1 - k * lag + p * E;
  s[o + 1] = k + (dp - w * p) * E;
  s[o + 2] = (2 * c2 - 2 * w * dp + w * w * p) * E;
}

// (a channel within CAM.snap of `r`, still: put on it)
function camSnap(s, o, r) {
  const n = CAM.snap;
  if (Math.abs(s[o] - r) < n[0] && Math.abs(s[o + 1]) < n[1] && Math.abs(s[o + 2]) < n[2]) {
    s[o] = r;
    s[o + 1] = 0;
    s[o + 2] = 0;
  }
}

// The camera's state (Battle.cam, made once).
// - s: the channels, each its value, speed and acceleration: the pivot over
//   the ground while it follows a body (x: X, z: Z), its offset off his pos
//   (EX, EZ), the height (H), the distance (D), the turn down once he is
//   killed (K), how far the ground's softer edge has come in (E: 0 to 1,
//   CAM.ease), the lift over dead horses (L, m: CAM.lift).
// - What the pivot does (mode: 0 his pos, 1 his throw, 2 his fall; -1 none
//   yet); the follow filter's rate (w); what it follows ahead (fx, fz) and
//   the distance (d), height (h), turn (k) and lift (l) it goes for, the
//   frame before; the rate of the height and distance (wh) and of the
//   offset (wb).
// - His velocity (vx, vz: Agent.vel, the simulation's: what pushes him
//   aside is not in it), its change (ax, az), what moved him that is not in
//   it (ux, uz; smoothed by uk for a frame of uh s), the simulation's step
//   (hs) the frame before, his pos then (px, py, pz).
// - The time of the last frame (t) and when his throw began (t1).
// - The forecast (cameraPeak): its scratch q, the pivot's way from when the
//   follow began (tab, at CAM.predictStep, from tt), his body's (body), the
//   pivot's accelerations (acc); the picture's half height over the
//   distance (half) and the angles under its middle that CAM.frame and
//   CAM.tiltFrame of the way down are at (down, tiltDown), for the camera's
//   field of view then (fov: cameraLens).
// - Whom it follows (focus), whether he is mounted, the spectate key
//   pressed while it stays on his body (holdOff), all still on his pos
//   (still).
// - Made here once: the pivot, the camera's target, the point it looks at,
//   a place of the forecast's camera (at: cameraAt) and the mouse's yaw's
//   and pitch's sines and cosines for it (trig), a dead horse's box
//   (cameraDeadTop).
export const CS = { X: 0, Z: 3, EX: 6, EZ: 9, H: 12, D: 15, K: 18, E: 21, L: 24 };
export function camState() {
  return {
    s: new Float64Array(27),
    q: new Float64Array(9),
    tab: new Float64Array(5 * (NT + 1)),
    body: new Float64Array(3 * (NT + 1)),
    acc: new Float64Array(3 * (NP + 1)),
    tt: 0,
    focus: null,
    mode: -1,
    w: CAM.follow,
    wh: CAM.height,
    wb: CAM.back,
    t: 0,
    t1: 0,
    fx: 0,
    fz: 0,
    vx: 0,
    vz: 0,
    ax: 0,
    az: 0,
    hs: 0,
    ux: 0,
    uz: 0,
    uh: 0,
    uk: 0,
    px: 0,
    py: 0,
    pz: 0,
    h: 0,
    d: 0,
    k: 0,
    l: 0,
    fov: NaN,
    half: 0,
    down: 0,
    tiltDown: 0,
    mounted: false,
    holdOff: false,
    still: false,
    pivot: new THREE.Vector3(),
    target: new THREE.Vector3(),
    look: new THREE.Vector3(),
    ahead: { x: 0, z: 0 },
    at: { x: 0, y: 0, z: 0, bx: 0, bz: 0, gb: 0 },
    trig: { sy: 0, cy: 1, sp: 0, cp: 1 },
    box: { pos: { x: 0, z: 0 }, yaw: 0, fallDir: 1 },
  };
}

// The camera's field of view (Battle's camera, 64 degrees; looked at as
// a forecast begins): the picture's half height over the distance, and the
// angles under its middle that CAM.frame and CAM.tiltFrame of the way down
// are at.
function cameraLens(C, camera) {
  if (camera.fov === C.fov) return;
  C.fov = camera.fov;
  C.half = Math.tan((camera.fov * Math.PI) / 360);
  C.down = Math.atan(CAM.frame * C.half);
  C.tiltDown = Math.atan(CAM.tiltFrame * C.half);
}

// Whom the camera follows: the player; killed, his body until it lies
// (fallT, the simulation's), CAM.hold s at most, unless the spectate key was
// pressed meanwhile (holdOff: Battle.cycleSpectate); then an ally of his
// (camTarget), as before.
export function cameraFocus(b) {
  const p = b.player;
  if (p && p.alive) {
    b.cam.holdOff = false;
    return p;
  }
  if (p && !b.cam.holdOff && p.fallT < 1 && p.fallS < CAM.hold) return p;
  if (!b.camTarget || !b.camTarget.alive) {
    b.camTarget = b.agents.find((a) => a.alive && a.team === 0) || b.agents.find((a) => a.alive) || b.player;
  }
  return b.camTarget;
}

// The frame's camera state (b.cam) for whom it follows (returned; null: no
// one): the pivot into cam.pivot, the distance in cam.s[CS.D].
export function followCamera(b) {
  const C = b.cam;
  const focus = cameraFocus(b);
  if (!focus) return null;
  const s = C.s;
  const pos = focus.pos;
  const mounted = !!focus.horse;
  // (above his head, as tall as he is: Agent.bodyY)
  const hT = focus.bodyY(mounted ? 2.85 : 1.65);
  const mode = !focus.alive ? 2 : focus.action.s === 'thrown' ? 1 : 0;
  const now = b.time;
  if (!b.camInit || focus !== C.focus) {
    // the first frame, or someone else followed: there at once (the camera
    // itself goes to him as before)
    C.focus = focus;
    C.mode = -1;
    s.fill(0);
    s[CS.X] = pos.x;
    s[CS.Z] = pos.z;
    s[CS.H] = hT;
    C.h = hT;
    C.wh = CAM.height;
    C.wb = CAM.back;
    C.vx = focus.vel.x;
    C.vz = focus.vel.z;
    C.ax = C.az = C.ux = C.uz = 0;
    C.px = pos.x;
    C.py = pos.y;
    C.pz = pos.z;
    C.l = 0;
    if (mode !== 0) cameraSwitch(b, focus, mode, 0, hT);
    C.mode = mode;
    s[CS.D] = C.d = cameraDist(b, focus, mode, 0);
    C.still = mode === 0;
    s[CS.E] = mode === 0 ? 0 : 1;
  } else if (now > C.t) {
    if (mode !== C.mode) {
      // what the pivot does changed: as before up to when the simulation
      // changed it (the frame's steps may go on after it), then the new way
      // (up from his throw: THROW.time after it began, C.t1)
      const te = Math.min(now, Math.max(C.t, mode === 1 ? now - focus.throwPlan.now : mode === 2 ? now - focus.fallS : C.t1 + THROW.time));
      // (a part of a frame too small to matter: none)
      const was = te - C.t > 1e-9 ? te - C.t : 0;
      const later = now - te > 1e-9 ? now - te : 0;
      if (was > 0) {
        // (his velocity as the frame before had it: the simulation's may
        // already be the new way's, Agent.killHorse)
        cameraRun(b, focus, C.mode, was, later, C.h, false);
        camFilter(s, CS.D, C.wh, was, C.d, C.d);
        cameraEase(b, C.mode, was, later);
      }
      cameraSwitch(b, focus, mode, later, hT);
      C.mode = mode;
      // (the distance it goes for from then on)
      C.d = cameraDist(b, focus, mode, later);
      if (later > 0) {
        cameraRun(b, focus, mode, later, 0, hT, true);
        cameraDistRun(b, focus, mode, later, 0);
        cameraEase(b, mode, later, 0);
      }
      C.still = false;
    } else if (mode === 0 && C.still && mounted === C.mounted && hT === C.h) {
      // (on his pos, everything where it goes and still: nothing moves but
      // his velocity, for the follow filter to start from should he be
      // thrown or killed)
      cameraVel(C, focus, now - C.t);
    } else {
      if (mode === 0 && mounted !== C.mounted) cameraJump(b, focus, now - C.t, hT);
      cameraRun(b, focus, mode, now - C.t, 0, hT, true);
      cameraDistRun(b, focus, mode, now - C.t, 0);
      cameraEase(b, mode, now - C.t, 0);
      // (still: on his pos, no offset, the height and distance on theirs,
      // the ground's edge as before, no lift)
      C.still = mode === 0 && s[CS.EX] === 0 && s[CS.EZ] === 0 && s[CS.EX + 1] === 0 && s[CS.EZ + 1] === 0 && s[CS.EX + 2] === 0 && s[CS.EZ + 2] === 0 && s[CS.H] === hT && s[CS.H + 1] === 0 && s[CS.H + 2] === 0 && s[CS.D] === C.d && s[CS.D + 1] === 0 && s[CS.D + 2] === 0 && s[CS.E] === 0 && s[CS.E + 1] === 0 && s[CS.E + 2] === 0 && s[CS.L] === 0 && s[CS.L + 1] === 0 && s[CS.L + 2] === 0;
    }
  }
  C.t = now;
  C.h = hT;
  // (when his throw began, on the simulation's clock: its own stops with it)
  if (mode === 1) C.t1 = now - focus.throwPlan.now;
  C.mounted = mounted;
  C.px = pos.x;
  C.py = pos.y;
  C.pz = pos.z;
  // the pivot over the ground under it, as high as the filter has it (on
  // his pos, his pos's height there: his own when on it, as before)
  const out = C.pivot;
  const tr = b.terrain;
  if (C.mode > 0) {
    out.set(s[CS.X], 0, s[CS.Z]);
    out.y = tr.heightAt(out.x, out.z) + s[CS.H];
  } else {
    out.set(pos.x + s[CS.EX], 0, pos.z + s[CS.EZ]);
    out.y = (out.x !== pos.x || out.z !== pos.z ? pos.y + tr.heightAt(out.x, out.z) - tr.heightAt(pos.x, pos.z) : pos.y) + s[CS.H];
  }
  return focus;
}

// (the channels E and L over h s, the simulation `later` s farther on:
// following his body, E to 1 and L to the lift it will need, cameraLiftAhead;
// on his pos both to 0)
function cameraEase(b, mode, h, later) {
  const C = b.cam;
  const s = C.s;
  const r = mode > 0 ? 1 : 0;
  camFilter(s, CS.E, CAM.ease, h, r, r);
  camSnap(s, CS.E, r);
  const l = mode > 0 ? cameraLiftAhead(b, later) : 0;
  camFilter(s, CS.L, CAM.lift, h, C.l, l);
  C.l = l;
  if (mode <= 0) camSnap(s, CS.L, 0);
}

// His velocity (the simulation's, Agent.vel: a push of separation, a
// blow's, is not in it) and its change over the frame (h s; at most
// CAM.followAcc m/s^2), kept on his pos for the follow filter to start
// from; and what moved his pos that is not in it, as it lasts (u: smoothed
// over CAM.uneasy s, so that a push of one frame counts little and his
// being held against a trunk, his horse running on, all).
function cameraVel(C, focus, h) {
  const v = focus.vel;
  let ax = (v.x - C.vx) / h;
  let az = (v.z - C.vz) / h;
  const m = ax * ax + az * az;
  if (m > CAM.followAcc * CAM.followAcc) {
    const f = CAM.followAcc / Math.sqrt(m);
    ax *= f;
    az *= f;
  }
  // (his pos moved at each step's velocity: one step, the one it left; two
  // steps over FRAME_SPLIT s, Battle.frame's, the first about halfway
  // between)
  const two = h > FRAME_SPLIT;
  const ux = (focus.pos.x - C.px) / h - (two ? (C.vx + 3 * v.x) / 4 : v.x);
  const uz = (focus.pos.z - C.pz) / h - (two ? (C.vz + 3 * v.z) / 4 : v.z);
  // (its weight for a frame of h s, the same frame after frame)
  if (h !== C.uh) {
    C.uh = h;
    C.uk = 1 - Math.exp(-h / CAM.uneasy);
  }
  const k = C.uk;
  C.ux += (ux - C.ux) * k;
  C.uz += (uz - C.uz) * k;
  C.ax = ax;
  C.az = az;
  C.vx = v.x;
  C.vz = v.z;
  // (the simulation's step then: its pos moved at the velocity its last
  // step left, half a step behind the smooth way through its places)
  C.hs = two ? h / 2 : h;
}

// How far behind the pivot the camera wants to be `t` s on: the player's,
// 5.4 m mounted, 3.1 on foot, CAM.thrownDist thrown until his slide is over
// (falls.js te: still on his hands and knees, then up, on foot's),
// CAM.holdDist killed; another's, 6.
function cameraBase(b, focus, mode, t) {
  if (focus !== b.player) return 6;
  if (!focus.alive) return CAM.holdDist;
  if (focus.horse) return 5.4;
  return mode === 1 && focus.throwPlan.now + t < focus.throwPlan.te ? CAM.thrownDist : 3.1;
}

// How far behind the pivot the camera wants to be (cameraBase), following
// a body farther as far as it needs to stay in the picture CAM.look s on
// (cameraNeed: killed, turned down as far as it may; now `later` s back).
function cameraDist(b, focus, mode, later) {
  if (mode <= 0) return cameraBase(b, focus, mode, 0);
  const C = b.cam;
  return cameraNeed(b, (b.time - later - C.tt + CAM.look) / CAM.predictStep, cameraBase(b, focus, mode, CAM.look - later), mode === 2, C.s[CS.L]);
}

// The distance `d` or, smoothly (over CAM.needSoft m), as much more as
// his body needs to stay in the picture at step `at` of the forecast
// (linear between its steps), the mouse's yaw and pitch now: his pelvis
// lying CAM.pelvis m over the ground under it at most CAM.frame of the way
// down from the picture's middle (turned down CAM.tiltMost more: `tilted`,
// killed, cameraTilt), and no nearer its side than CAM.frame of the way
// out; the pivot as far ahead of it and to its side and as high as the
// forecast has it. (The turn takes its time: the distance counts on
// CAM.tiltSure of it.)
function cameraNeed(b, at, d, tilted, up = 0) {
  const C = b.cam;
  const k = Math.min(NT - 1, Math.max(0, Math.floor(at)));
  const f = Math.min(1, Math.max(0, at - k));
  const T = C.tab;
  const B = C.body;
  const i = 5 * k;
  const j = 3 * k;
  const sy = Math.sin(b.camYaw);
  const cy = Math.cos(b.camYaw);
  const ox = T[i] - B[j] + (T[i + 5] - B[j + 3] - T[i] + B[j]) * f;
  const oz = T[i + 1] - B[j + 1] + (T[i + 6] - B[j + 4] - T[i + 1] + B[j + 1]) * f;
  // (the pivot ahead of his body along the way the camera looks; his body
  // to the right of the camera, itself CAM.shoulder m right of the pivot)
  const e = ox * sy + oz * cy;
  const side = ox * cy - oz * sy - CAM.shoulder;
  // (the camera over his pelvis: the pivot's height and its ground's over
  // his, less his pelvis', CAM.rise more, less the pitch's drop over the
  // distance; the pelvis down by its angle under the middle and the pitch)
  const hh = T[i + 2] + T[i + 3] + (T[i + 7] + T[i + 8] - T[i + 2] - T[i + 3]) * f + CAM.rise - CAM.pelvis + up;
  const p = b.camPitch;
  const down = tilted ? C.down + CAM.tiltSure : C.down;
  const room = down - p;
  // (his pelvis may lie CAM.steep and more under the level: in the picture
  // at any distance)
  let need = room > CAM.steep ? -Infinity : (hh * Math.cos(room) + Math.sin(room) * e) / Math.sin(down);
  // (in from the sides: as deep as that takes)
  const aside = (Math.abs(side) / (CAM.frame * C.half * b.camera.aspect) + e) / Math.cos(p);
  if (aside > need) need = aside;
  const x = need - d;
  return d + (x + Math.sqrt(x * x + CAM.needSoft * CAM.needSoft) - CAM.needSoft) / 2;
}

// (the mouse's yaw's and pitch's sines and cosines now, for cameraAt)
function cameraTrig(b) {
  const t = b.cam.trig;
  t.sy = Math.sin(b.camYaw);
  t.cy = Math.cos(b.camYaw);
  t.sp = Math.sin(b.camPitch);
  t.cp = Math.cos(b.camPitch);
}

// Where the camera goes (before the ground's edge, out: x, z, y) and his
// body (bx, bz, its ground gb) at step `at` of the forecast (linear between
// its steps), the mouse's yaw and pitch now (cameraTrig): as
// Battle.updateCamera puts it from the pivot and the distance, the
// forecast's (and `dd` m farther: cameraOff).
function cameraAt(b, at, out, dd) {
  const C = b.cam;
  const k = Math.min(NT - 1, Math.max(0, Math.floor(at)));
  const f = Math.min(1, Math.max(0, at - k));
  const T = C.tab;
  const B = C.body;
  const i = 5 * k;
  const j = 3 * k;
  const t = C.trig;
  const sy = t.sy;
  const cy = t.cy;
  const fx = sy * t.cp;
  const fz = cy * t.cp;
  const d = T[i + 4] + (T[i + 9] - T[i + 4]) * f + dd;
  out.bx = B[j] + (B[j + 3] - B[j]) * f;
  out.bz = B[j + 1] + (B[j + 4] - B[j + 1]) * f;
  out.gb = B[j + 2] + (B[j + 5] - B[j + 2]) * f;
  out.x = T[i] + (T[i + 5] - T[i]) * f - fx * d - cy * CAM.shoulder;
  out.z = T[i + 1] + (T[i + 6] - T[i + 1]) * f - fz * d + sy * CAM.shoulder;
  // (the pivot's ground is his body's and its own over it)
  out.y = out.gb + T[i + 3] + (T[i + 8] - T[i + 3]) * f + T[i + 2] + (T[i + 7] - T[i + 2]) * f - t.sp * d + CAM.rise;
  return out;
}

// How much farther the camera is than the forecast has it (m), the
// distance as it stands (`back` s before now less `later`: where its filter
// is in the frame): the distance takes in what the camera's lift and the
// mouse do since (cameraNeed), and goes on so.
function cameraOff(b, later, back) {
  const C = b.cam;
  const at = (b.time - later - back - C.tt) / CAM.predictStep;
  const k = Math.min(NT - 1, Math.max(0, Math.floor(at)));
  const f = Math.min(1, Math.max(0, at - k));
  const T = C.tab;
  return C.s[CS.D] - (T[5 * k + 4] + (T[5 * k + 9] - T[5 * k + 4]) * f);
}

// How far down the camera turns (rad, under the mouse's pitch) to keep his
// body CAM.tiltFrame of the way down the picture at step `at` of the
// forecast (linear between its steps): the camera where the pivot, its
// height and the distance put it (cameraAt: over the ground's edge, and as
// much higher as it is lifted now), his pelvis lying CAM.pelvis m over the
// ground under it; CAM.tiltMost at most. (Killed: the pivot cannot change
// its velocity as his body does at once, nor the camera, without going
// past their limits; it turns instead.)
function cameraTilt(b, at, dd) {
  const C = b.cam;
  const q = cameraAt(b, at, C.at, dd);
  const by = q.gb + CAM.pelvis;
  let ch = q.y;
  const gh = b.terrain.heightAt(q.x, q.z) + CAM.clear;
  if (ch < gh) ch = gh;
  ch += C.s[CS.L];
  const g = (q.bx - q.x) * C.trig.sy + (q.bz - q.z) * C.trig.cy;
  const a = Math.atan2(ch - by, g);
  const t = a + b.camPitch - C.tiltDown;
  return t <= 0 ? 0 : t < CAM.tiltMost ? t : CAM.tiltMost;
}

// What the turn goes for (now `later` s back; the distance `back` s before
// that: cameraOff): the most cameraTilt wants over the next CAM.tiltSpan s
// from 3 / CAM.tilt s on (the filter's delay: turned down by the time his
// body needs it, the filter's S curve, which takes its time from rest, and
// all).
function cameraTiltAhead(b, later, back) {
  const C = b.cam;
  const at = (b.time - later - C.tt + 3 / CAM.tilt) / CAM.predictStep;
  const n = Math.round(CAM.tiltSpan / CAM.predictStep / 4);
  const dd = cameraOff(b, later, back);
  cameraTrig(b);
  let most = 0;
  for (let i = 0; i <= 4; i++) {
    const k = cameraTilt(b, at + i * n, dd);
    if (k > most) most = k;
  }
  return most;
}

// The distance over h s of the frame (the simulation `later` s farther on),
// going for cameraDist.
function cameraDistRun(b, focus, mode, h, later) {
  const C = b.cam;
  const dT = cameraDist(b, focus, mode, later);
  camFilter(C.s, CS.D, C.wh, h, C.d, dT);
  C.d = dT;
  if (mode <= 0) camSnap(C.s, CS.D, dT);
}

// The filters over h s doing what `mode` has the pivot do (the simulation
// `later` s farther on than that: what is followed ahead is taken from now
// that much back), the height going for hT; on his pos his velocity kept
// (`keep`) for the follow filter to start from.
function cameraRun(b, focus, mode, h, later, hT, keep) {
  const C = b.cam;
  const s = C.s;
  camFilter(s, CS.H, C.wh, h, hT, hT);
  camSnap(s, CS.H, hT);
  if (mode > 0) {
    const a = cameraAhead(focus, 3 / C.w - later, mode, C.ahead);
    camFilter(s, CS.X, C.w, h, C.fx, a.x);
    camFilter(s, CS.Z, C.w, h, C.fz, a.z);
    C.fx = a.x;
    C.fz = a.z;
    if (mode === 2) {
      // (his body kept in the picture, 3 / CAM.tilt s on: the filter's
      // delay)
      const k = cameraTiltAhead(b, later, h);
      camFilter(s, CS.K, CAM.tilt, h, C.k, k);
      C.k = k;
    }
    return;
  }
  // on his pos: his velocity kept, the offset dying away
  if (keep) cameraVel(C, focus, h);
  camFilter(s, CS.EX, C.wb, h, 0, 0);
  camSnap(s, CS.EX, 0);
  camFilter(s, CS.EZ, C.wb, h, 0, 0);
  camSnap(s, CS.EZ, 0);
}

// What the pivot does changes to `mode`, `later` s ago: from his pos onto
// his throw's or his fall's path (the follow filter's rate for it:
// cameraRate), or back onto his pos from where it is (the offset then
// dying away).
function cameraSwitch(b, focus, mode, later, hT) {
  const C = b.cam;
  const s = C.s;
  if (mode === 0) {
    const pos = focus.pos;
    for (let i = 0; i < 3; i++) {
      s[CS.EX + i] = s[CS.X + i] - (i === 0 ? pos.x : 0);
      s[CS.EZ + i] = s[CS.Z + i] - (i === 0 ? pos.z : 0);
    }
    C.wb = CAM.back;
    C.vx = focus.vel.x;
    C.vz = focus.vel.z;
    C.ax = C.az = C.ux = C.uz = 0;
    return;
  }
  if (C.mode <= 0) {
    // (from his pos as it went, its velocity the simulation's, there as the
    // simulation changed it: where his path begins)
    const a = cameraAhead(focus, -later, mode, C.ahead);
    s[CS.X] = a.x + s[CS.EX];
    s[CS.X + 1] = C.vx + C.ux + (C.ax * C.hs) / 2 + s[CS.EX + 1];
    s[CS.X + 2] = C.ax + s[CS.EX + 2];
    s[CS.Z] = a.z + s[CS.EZ];
    s[CS.Z + 1] = C.vz + C.uz + (C.az * C.hs) / 2 + s[CS.EZ + 1];
    s[CS.Z + 2] = C.az + s[CS.EZ + 2];
    s.fill(0, CS.EX, CS.EZ + 3);
    // (over the ground under it from now on: his pos as high over it as it
    // was, the height taking that in)
    s[CS.H] += C.py - b.terrain.heightAt(C.px, C.pz);
  }
  C.wh = CAM.height;
  C.w = cameraRate(b, focus, mode, later, hT);
  const a = cameraAhead(focus, 3 / C.w - later, mode, C.ahead);
  C.fx = a.x;
  C.fz = a.z;
  if (mode === 2) C.k = cameraTiltAhead(b, later, 0);
}

// His pos jumped as he mounted or dismounted (Battle.toggleMount, between
// frames): the pivot goes on as it went, its offset off his pos dying away
// (the faster the shorter the jump), the height and distance going for hT
// and his new one at CAM.mount, or slower as the mouse's pitch has the
// camera go farther with them.
function cameraJump(b, focus, h, hT) {
  const C = b.cam;
  const s = C.s;
  // (from where his pos was, as the frame began after the jump, and as it
  // went: at its velocity then, the simulation's, and its change)
  const v = focus.vel;
  s[CS.EX] += C.px - (focus.pos.x - v.x * h);
  s[CS.EZ] += C.pz - (focus.pos.z - v.z * h);
  s[CS.EX + 1] += C.vx + C.ux - v.x;
  s[CS.EZ + 1] += C.vz + C.uz - v.z;
  s[CS.EX + 2] += C.ax;
  s[CS.EZ + 2] += C.az;
  // (dying away from a step of j m at rate w: its acceleration at most
  // 0.2306 w^2 j, its change w^3 j; from a speed of u m/s, 0.80 w u and
  // 3 w^2 u: the most w within CAM.backAcc and CAM.backJerk with both)
  const j = Math.hypot(s[CS.EX], s[CS.EZ]);
  const u = Math.hypot(s[CS.EX + 1], s[CS.EZ + 1]);
  let w = CAM.backMount;
  while (w > 1 && (0.2306 * w * w * j + 0.8 * w * u > CAM.backAcc || w * w * w * j + 3 * w * w * u > CAM.backJerk)) w -= 0.25;
  C.wb = w;
  // (the camera's step and speed with the height and distance: the
  // distance's along the way it looks, the height's less the pitch's share
  // of the distance's up; as the offset's above, within CAM.mountAcc)
  const dD = cameraBase(b, focus, 0, 0) - s[CS.D];
  const dH = hT - s[CS.H];
  const cp = Math.cos(b.camPitch);
  const sp = Math.sin(b.camPitch);
  const step = Math.hypot(dD * cp, dH - dD * sp);
  const speed = Math.hypot(s[CS.D + 1] * cp, s[CS.H + 1] - s[CS.D + 1] * sp);
  w = CAM.mount;
  while (w > 1 && 0.2306 * w * w * step + 0.8 * w * speed > CAM.mountAcc) w -= 0.25;
  C.wh = w;
  C.vx = v.x;
  C.vz = v.z;
  C.ax = C.az = C.ux = C.uz = 0;
  // (his pos as the frame began, for his velocity's keeping: cameraVel)
  C.px = focus.pos.x - v.x * h;
  C.pz = focus.pos.z - v.z * h;
}

// The follow filter's rate for `mode` (the change `later` s ago): the most,
// CAM.follow at most and CAM.followLeast at least, within the budgets of
// cameraPeak; the forecast at it kept (C.tab).
function cameraRate(b, focus, mode, later, hT) {
  const C = b.cam;
  cameraLens(C, b.camera);
  C.tt = b.time - later;
  // (his body's way, the same at any rate)
  const B = C.body;
  for (let k = 0; k <= NT; k++) {
    const a = cameraAhead(focus, k * CAM.predictStep - later, mode, C.ahead);
    B[3 * k] = a.x;
    B[3 * k + 1] = a.z;
    B[3 * k + 2] = b.terrain.heightAt(a.x, a.z);
  }
  let w = CAM.follow;
  let peak = cameraPeak(b, focus, mode, later, w, hT);
  if (peak <= 1) return w;
  // (the peak goes at least as w for what it follows changing its
  // velocity, as w^2 for a step: within at w / peak, as a rule; then halving
  // between the last too fast and the last within)
  let hi = w;
  let lo = Math.max(CAM.followLeast, w / peak);
  w = lo;
  if (cameraPeak(b, focus, mode, later, w, hT) > 1 && lo > CAM.followLeast) {
    hi = lo;
    lo = w = CAM.followLeast;
    // (none within: the least)
    if (cameraPeak(b, focus, mode, later, w, hT) > 1) return w;
  }
  for (let i = 0; i < 3 && hi - lo > 0.1; i++) {
    w = (lo + hi) / 2;
    if (cameraPeak(b, focus, mode, later, w, hT) <= 1) lo = w;
    else hi = w;
  }
  // (the forecast kept at the rate taken)
  if (w !== lo) cameraPeak(b, focus, mode, later, lo, hT);
  return lo;
}

// The pivot (its height and the ground under it with it) and the camera
// (with its distance) as the filters at rate w would follow `mode` from
// where they are (`later` s back from now), in steps of CAM.predictStep s
// over CAM.predict s: the most of their accelerations over their budgets
// (CAM.followAcc, CAM.camAcc). The forecast kept (C.tab: the pivot, its
// height, its ground over his body's, a step; CAM.look s farther for the
// distance).
function cameraPeak(b, focus, mode, later, w, hT) {
  const C = b.cam;
  const s = C.s;
  const q = C.q;
  const T = C.tab;
  const B = C.body;
  const A = C.acc;
  const tr = b.terrain;
  for (let i = 0; i < 3; i++) {
    q[i] = s[CS.X + i];
    q[3 + i] = s[CS.Z + i];
    q[6 + i] = s[CS.H + i];
  }
  const dt = CAM.predictStep;
  const lag = 3 / w;
  let a = cameraAhead(focus, lag - later, mode, C.ahead);
  let rx = a.x;
  let rz = a.z;
  let g0 = tr.heightAt(q[0], q[3]);
  let g1 = g0;
  T[0] = q[0];
  T[1] = q[3];
  T[2] = q[6];
  T[3] = g0 - B[2];
  T[4] = s[CS.D];
  let peak = 0;
  const wh = C.wh;
  for (let k = 1; k <= NT; k++) {
    // (the pivot's jerk as the filters have it, at the step's start: the
    // most at the follow's start)
    if (k <= NP) {
      const jx = w * w * w * (rx - q[0]) - 3 * w * w * q[1] - 3 * w * q[2];
      const jz = w * w * w * (rz - q[3]) - 3 * w * w * q[4] - 3 * w * q[5];
      const jy = wh * wh * wh * (hT - q[6]) - 3 * wh * wh * q[7] - 3 * wh * q[8];
      const jerk = Math.sqrt(jx * jx + jz * jz + jy * jy) / CAM.followJerk;
      if (jerk > peak) peak = jerk;
    }
    a = cameraAhead(focus, k * dt + lag - later, mode, C.ahead);
    camFilter(q, 0, w, dt, rx, a.x);
    camFilter(q, 3, w, dt, rz, a.z);
    camFilter(q, 6, C.wh, dt, hT, hT);
    rx = a.x;
    rz = a.z;
    const g2 = tr.heightAt(q[0], q[3]);
    T[5 * k] = q[0];
    T[5 * k + 1] = q[3];
    T[5 * k + 2] = q[6];
    T[5 * k + 3] = g2 - B[3 * k + 2];
    if (k <= NP) {
      const ay = q[8] + (k > 1 ? (g2 - 2 * g1 + g0) / (dt * dt) : 0);
      A[3 * k] = q[2];
      A[3 * k + 1] = q[5];
      A[3 * k + 2] = ay;
      const acc = Math.sqrt(q[2] * q[2] + q[5] * q[5] + ay * ay) / CAM.followAcc;
      if (acc > peak) peak = acc;
    }
    g0 = g1;
    g1 = g2;
  }
  // the distance (cameraNeed CAM.look s on) and the camera's acceleration
  // with it (the yaw and pitch as now)
  const sy = Math.sin(b.camYaw);
  const cy = Math.cos(b.camYaw);
  const cp = Math.cos(b.camPitch);
  const fy = Math.sin(b.camPitch);
  q[0] = s[CS.D];
  q[1] = s[CS.D + 1];
  q[2] = s[CS.D + 2];
  // (farther as his body needs, cameraNeed: killed, the camera turns down
  // first, cameraTilt; past the forecast's end as at it)
  const tilted = mode === 2;
  let r0 = cameraNeed(b, NL, cameraBase(b, focus, mode, CAM.look - later), tilted);
  for (let k = 1; k <= NT; k++) {
    const r1 = cameraNeed(b, k + NL, cameraBase(b, focus, mode, (k + NL) * dt - later), tilted);
    camFilter(q, 0, C.wh, dt, r0, r1);
    r0 = r1;
    T[5 * k + 4] = q[0];
    if (k > NP) continue;
    const dd = q[2];
    const ax = A[3 * k] - sy * cp * dd;
    const az = A[3 * k + 1] - cy * cp * dd;
    const ay = A[3 * k + 2] - fy * dd;
    const acc = Math.sqrt(ax * ax + az * az + ay * ay) / CAM.camAcc;
    if (acc > peak) peak = acc;
  }
  return peak;
}

// How much higher than the ground's edge the camera is to be at (x, z), `t`
// s on: over a dead horse lying there CAM.deadTop, eased on over
// CAM.deadNear m outside its box (falls.js deadDepth, where it is drawn then:
// along its slide, swung round as it falls, as Battle.updateHorses has it).
export function cameraDeadTop(b, x, z, t) {
  const box = b.cam.box;
  let lift = 0;
  for (const h of b.deadHorses) {
    // (none that far: its box, its slide and the easing within 12 m)
    const reach = 12 + (h.slideD ? Math.abs(h.slideD) : 0);
    if (Math.abs(h.pos.x - x) > reach || Math.abs(h.pos.z - z) > reach) continue;
    if (h.slideYaw !== undefined) {
      const w = slideAt(h.slideD, h.slideT, h.deadT + t);
      box.pos.x = h.x0 + Math.sin(h.slideYaw) * w;
      box.pos.z = h.z0 + Math.cos(h.slideYaw) * w;
      box.yaw = h.slideYaw + slideTurn(h.slideTurn, h.deadT + t);
    } else {
      box.pos.x = h.pos.x;
      box.pos.z = h.pos.z;
      box.yaw = h.yaw;
    }
    box.fallDir = h.fallDir;
    const d = deadDepth(box, x, z, CAM.deadNear);
    if (d > lift) lift = d;
  }
  if (lift <= 0) return 0;
  const f = lift < CAM.deadNear ? lift / CAM.deadNear : 1;
  return CAM.deadTop * f * f * f * (f * (6 * f - 15) + 10);
}

// What the lift goes for (now `later` s back): the most the camera will
// need over the next CAM.liftAhead s (from now: the filter's delay and its
// S curve's slow start ahead of what it meets), at CAM.liftSteps + 1 places
// of the forecast (cameraAt), the mouse's yaw and pitch now: how far the
// dead horses there (cameraDeadTop) have the camera higher than where the
// ground's edge puts it (softened as far as it is now, the channel E, as
// Battle.updateCamera has it).
function cameraLiftAhead(b, later) {
  const C = b.cam;
  if (!b.deadHorses.length) return 0;
  const n = CAM.liftAhead / CAM.liftSteps;
  const at = (b.time - later - C.tt) / CAM.predictStep;
  const dd = cameraOff(b, later, 0);
  cameraTrig(b);
  const k = C.s[CS.E] < 1 ? C.s[CS.E] : 1;
  const w = CAM.edge * k;
  let most = 0;
  for (let i = 0; i <= CAM.liftSteps; i++) {
    const q = cameraAt(b, at + (i * n) / CAM.predictStep, C.at, dd);
    const top = cameraDeadTop(b, q.x, q.z, i * n);
    if (top <= most) continue;
    const e = b.terrain.heightAt(q.x, q.z) + CAM.clear;
    let y = q.y;
    if (k > 0) {
      if (y < e + w) y = y <= e - w ? e : e + ((y - e + w) * (y - e + w)) / (4 * w);
    } else if (y < e) y = e;
    const need = e + top - y;
    if (need > most) most = need;
  }
  return most;
}

// Where `a`'s body is `t` s on (back if less than 0), over the ground
// (x, z into out), from the simulation alone: `mode` 1, on his throw's path
// (falls.js throwAt: its clock stops as he dies); 2, dead, on his fall's
// path (groundAt), or, fallen where he stood, his pelvis on its way from
// his feet to where it lies (lie.g) as far as his fall will be.
export function cameraAhead(a, t, mode, out) {
  if (mode === 1) {
    // (its clock stopped as he died, fallS ago)
    const p = a.throwPlan;
    return throwAt(p, Math.max(0, Math.min(p.now + t + (a.alive ? 0 : a.fallS), THROW.time)), out);
  }
  const p = a.fallPlan;
  if (p.kind) {
    const at = Math.max(0, a.fallS + t);
    if (at >= p.time) {
      out.x = p.ex;
      out.z = p.ez;
      return out;
    }
    return groundAt(p, at, out);
  }
  const g = a.lie && a.lie.g;
  const k = g ? smoothstep(0, 1, Math.min(1, Math.max(0, a.fallT + t / a.fallTime))) : 0;
  out.x = a.pos.x + (g ? (g.x - a.pos.x) * k : 0);
  out.z = a.pos.z + (g ? (g.z - a.pos.z) * k : 0);
  return out;
}
