// The fall of a rider killed in the saddle (stage 4.6, step 4,
// docs/soldiers-plan.md "Убитий вершник падає з сідла"): where his body goes
// and where it lies, worked out once as he dies from the simulation's state
// alone (his horse's place, heading and speed, where the blow came from, his
// id, the ground, the trees and rocks, the dead horses, where the bodies
// lying there were worked out to lie: never a pose), the
// same on every preset, at every frame rate and whatever is posed; and the
// points of his path at any time of it. Plain numbers: no three.js objects,
// no random numbers, nothing made in a frame.
//
// - the path (shape, finish, pathAt): his pelvis leaves the saddle
//   (FALL.saddle over the ground) with the speed the blow leaves him: of his
//   horse's forward FALL.front when it came from ahead, FALL.side from the
//   side or behind, at most FALL.fwdMost; away from the blow FALL.across (by
//   his id); up FALL.up. It flies at that speed under gravity until it is
//   FALL.touch over the ground, then slides on along the ground slowing by
//   FALL.decel to where it lies (at least FALL.settle s on the ground);
// - the landing (searchLanding): the side away from the blow, then the
//   other, then shorter paths (less of the forward speed, FALL.shorter m
//   along the horse's way at a time) on either side (off a horse killed
//   under him, only the side it does not fall to); else he slides off the
//   horse almost where it was (FALL.slideOff, a little on along its way:
//   FALL.slideOn), where there is room (off a dead one, over it if there is
//   none on that side: FALL.overDead); with room nowhere, never into a tree
//   or rock while a way clear of them is left; with none on ground he could
//   walk on all the way (a map's corner), the one taken cut where he can
//   walk to (cutSlide).
//   A path is taken when it keeps to FALL's limits, crosses ground he could
//   walk on (no map edge, no bank, the fort's levels: terrain.walkable),
//   keeps clear of trees and rocks and of dead horses lying, has room to lie
//   at its end, off the bodies lying there (bodyRoom), and keeps his pelvis
//   out of the horse that runs on (as he sat in its saddle pitched to the
//   slope, lifted over its back as he is drawn: PLAN_LIFT) or falls under
//   him (horseClear);
// - the horse: a loose one goes on as Battle.updateHorses moves it
//   (horseWay). (A horse killed under a living rider throws him off it,
//   Agent.killHorse, planThrow below, and slides to where it lies:
//   planHorseSlide. The saddle fall off a dead horse (planSaddleFall's
//   `dead`: it falls onto its side where it was and lies there,
//   inDeadHorse) is only reached from tests now: Agent.die hands
//   planSaddleFall a living horse.)
//
// - over the horse (overHorse, overLift: a pose's matter, the path stays as
//   planned): a body thrown up over the back of the horse that runs on from
//   under him as it is drawn, as fast as keeps his pelvis, elbows and hands
//   (and the procedural body's far knee) out of it; his legs turned up out
//   of it as they go over its back (legOutOfHorse), and level again once it
//   is out of their reach (legReach); the things he let fall kept out of
//   the horse's body as they fall with him (outOfHorse), the long ones'
//   whole length out of it and its legs (itemOutOfHorse).
//
// Agent.die plans the fall (planSaddleFall), Agent.integrate moves his pos
// along it (groundAt: the ground under his pelvis), the pose follows it
// (Agent.fallRoot, pathAt).
//
// A rider whose horse is killed under him (step 5, at the end of the file):
// the horse slides on and lies where its slide ends (planHorseSlide); he is
// thrown off it over its shoulder, or slides off it slower, helpless
// THROW.time s (planThrow: the path, its phases, where he lands and gets
// up, from the simulation's state alone, with the same checks as the
// landing's above); dead in his throw, he goes on along it to lie
// (planThrownFall).

export const FALL = {
  // the pelvis over the ground under the horse, in the saddle (horse.glb's
  // seat 1.56 m up, agent.js SEAT_PELVIS over it)
  saddle: 1.66,
  // the pelvis on the ground: this high over it (m; benchmodes.js
  // PELVIS_DOWN)
  touch: 0.25,
  g: 9.8,
  // knocked up out of the saddle (m/s: the croup of a horse running on from
  // under him passes under his pelvis)
  up: 0.5,
  // the share of the horse's forward speed he keeps: a blow from within
  // frontAngle[0] of ahead, from beyond frontAngle[1] (the side, behind),
  // eased between; at most fwdMost (m/s)
  front: 0.4,
  side: 0.7,
  frontAngle: [0.7, 1.05],
  fwdMost: 6,
  // sideways away from the blow (m/s), by his id
  across: [2.5, 3],
  // on the ground (m/s^2), and at least this long there (s)
  decel: 8,
  settle: 0.3,
  // the whole fall (s), along the horse's way at most and to its side at
  // least and at most (m)
  most: 1.5,
  along: 6,
  aside: [0.8, 3],
  // the landing's search: shorter along the horse's way in these steps (m);
  // the path checked every `sample` m (and the horse every `horseStep` s in
  // the air); its pelvis this far (m) from a tree's or rock's trunk, from a
  // dead horse's body while it is lower than `lowOver` over the ground; the
  // body lying at its end: these points round it (lieR m), each this far
  // from them
  shorter: 0.5,
  sample: 0.35,
  horseStep: 0.025,
  clear: 0.35,
  lowOver: 0.9,
  lieR: 0.75,
  lieClear: 0.25,
  // a bump in the way: the pelvis in the air lower over the ground than
  // FALL.touch less this (m)
  bump: 0.03,
  // slid off the horse: this far to its side (m, the farther tried too),
  // eased out over `slideOver` s
  slideOff: [0.8, 1],
  slideOver: 0.5,
  // (off a horse killed under him, past its legs as it lies: inDeadHorse;
  // planSaddleFall's `dead`, only tests take it)
  slideOffDead: [1.3, 1.6],
  // (on along the horse's way as he slides off, m/s: tried in turn)
  slideOn: [0, 1.5, -1, 3, -2],
  // (off a horse killed under him with no room on the side it does not fall
  // to, thrown over it as it goes down: this far to its other side, m, past
  // where it lies and his lying points' clearance: DEAD_ACROSS, lieR,
  // lieClear; planSaddleFall's `dead`, only tests take it)
  overDead: [2.7, 2.95],
  // trees, rocks and dead horses within this of the horse looked at (m)
  near: 9,
  // his head as he lies: this much (rad) farther back than straight out to
  // the side he falls to the more of his horse's speed he keeps (headOf)
  headBack: 0.5,
};

// how the landing was found (plan.kind); a rider thrown as his horse dies
// under him (planThrow): over its shoulder at its speed, shorter, slid off
// it (slow, or no room for a throw), the last way left
export const KIND = { none: 0, away: 1, other: 2, shorter: 3, slide: 4, thrown: 5, thrownShorter: 6, thrownSlow: 7, thrownOff: 8, thrownLast: 9 };

// A horse's body in its own frame (x its left, y up, z ahead; horse.glb:
// gauge.js HORSE_PARTS without the legs), as the pelvis keeps out of it: a
// segment from a to b and its radius; the pelvis a ball of PELVIS_R. Its
// depth in the horse may not grow from where it was in the saddle and is
// gone by HORSE_OUT s (horseClear).
const HORSE_BODY = [
  [0, 1.2, -0.75, 0, 1.2, 0.7, 0.33],
  [0, 1.3, -0.75, 0, 1.3, -1.2, 0.28],
  [0, 1.3, 0.55, 0, 1.6, 0.85, 0.17],
  [0, 1.6, 0.85, 0, 1.15, 1.05, 0.12],
];
const PELVIS_R = 0.15;
// (a ball round all of HORSE_BODY and the pelvis' radius: its middle, its
// radius (m), worked out once: a pelvis outside it is out of the horse)
const BODY_BALL = (() => {
  const c = [0, 1.35, -0.075];
  let r = 0;
  for (const b of HORSE_BODY) for (const k of [0, 3]) r = Math.max(r, Math.hypot(b[k] - c[0], b[k + 1] - c[1], b[k + 2] - c[2]) + b[6]);
  return [c[0], c[1], c[2], r + PELVIS_R + 0.01];
})();
// (his head in the air: HEAD[0] m from his pelvis, over to the side he falls
// to by the time he touches the ground; HEAD[1] m off a trunk)
const HEAD = [0.75, 0.2];
// (his far foot in the air: out FOOT[0] m from his pelvis to the far side by
// FOOT[1] s; FOOT[2] m off a trunk: character.js RIDE_FALL.far; on the
// ground his head HEAD[0] m from his pelvis the way it lies (headOf), his
// feet FOOT[3] m the other way)
const FOOT = [0.8, 0.22, 0.25, 0.85];
const HALF_PI = Math.PI / 2;
// (his knees, in the saddle: KNEES[0] m ahead of his pelvis, [1] below it,
// as a ball of radius [2], for [3] s)
const KNEES = [0.4, 0.2, 0.1, 0.25];
// (a living horse pitched to the ground PITCH[0] m ahead of it and [1]
// behind, about its hips (HIPS: up and ahead in its frame, m), looked at
// every PITCH[2]th frame)
const PITCH = [0.1, 0.95, 4];
const HIPS = [1.31, -1.01];
// (the plan's rule, gauge.js horseRule: its own numbers there, as an
// instrument that measures this and the drawn horse stands on its own)
const HORSE_OUT = 0.15;
const HORSE_DEEPER = 0.005;
// (thrown up over the back of a living horse running on from under him as
// he is drawn, the pose's lift (overHorse: as fast as the drawn horse's back
// asks, at most LIFT[2]): this much of it counted on, m/s)
const PLAN_LIFT = 1.5;
// a loose horse (Battle.updateHorses): its speed falls by e^-HORSE_DECAY t,
// it stops below HORSE_STOP m/s or where its next step is not walkable
// (looked for every HORSE_LOOK m)
const HORSE_DECAY = 0.8;
const HORSE_STOP = 0.2;
const HORSE_LOOK = 0.5;
// a dead horse falls onto its side as Battle.updateHorses and horse.js fall
// have it: fallT up by FALL_RATE a second, eased; its root up by DEAD_UP
// as it lies on its barrel
const FALL_RATE = 1.8;
const DEAD_UP = 0.34;
// (the procedural one: its root up LOW_DEAD[0] m on its barrel as it rolls
// over (models.js: the barrel 0.29 m thick), its body sunk [1] m: none,
// Battle.updateHorses)
const LOW_DEAD = [-0.3, 0];
// (the one killed under him counts as lying from this time into his fall
// on (s): 0.72 of its fall's time (FALL_RATE), 81 % of the way down)
const OWN_DOWN = 0.4;
// A dead horse lying on its side (fallDir: horse.js fall turns it about its
// way, its back to -fallDir): its body on the ground in its frame, across
// (its left) DEAD_ACROSS[0] +- [1], along (ahead) DEAD_ALONG[0] +- [1] (m)
const DEAD_ACROSS = [-0.65, 0.95];
const DEAD_ALONG = [-0.1, 1.4];
// (the farthest that body reaches from its place, m)
export const DEAD_REACH = Math.hypot(Math.abs(DEAD_ACROSS[0]) + DEAD_ACROSS[1], Math.abs(DEAD_ALONG[0]) + DEAD_ALONG[1]);
// A body lying (Agent.lieAt: x, z of Agent.lieSketch's points, his trunk's
// first): the one at his pelvis (SKETCH_TRUNK's 0.95 of his height), and
// how far the rest reach from it at most (m: a tall man's feet, or his
// hands flung out; character.js LIE)
const BODY_PELVIS = 2;
const BODY_REACH = 2;

// (core/util.js smoothstep, a == b let be: overHorse eases over p.air, and
// falls.js imports nothing)
const smooth = (a, b, x) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};
const hashOf = (id) => Math.imul(id, 2654435761) >>> 0;

// A plan of a fall: every field a number, made once for each soldier
// (Agent's constructor) and filled as he dies.
export function fallPlan() {
  return {
    // planned, and not over yet (Agent.integrate); how its landing was
    // found (KIND), after how many paths tried
    on: false,
    kind: 0,
    tries: 0,
    // where the pelvis starts (over the horse's place, x0, z0; y0 up), the
    // horse's way (fx, fz), the side he falls to (n: 1 the horse's left) and
    // its way (sx, sz)
    x0: 0,
    z0: 0,
    y0: 0,
    fx: 0,
    fz: 1,
    n: 1,
    sx: 1,
    sz: 0,
    // the speeds the blow leaves him (the share of the horse's forward f,
    // forward vf0, sideways u0) and those of the path taken (vf, u; eased:
    // `ease` > 0, he slides off: u m to the side over `ease` s), its
    // horizontal velocity (vx, vz, hv)
    f: 0,
    vf0: 0,
    u0: 0,
    vf: 0,
    u: 0,
    side: 1,
    ease: 0,
    vx: 0,
    vz: 0,
    hv: 0,
    // in the air, sliding, in all (s); where the pelvis touches the ground
    // (lx, lz) and where it lies (ex, ez); how far that is along the horse's
    // way and to its side (m)
    air: 0,
    slide: 0,
    time: 0,
    lx: 0,
    lz: 0,
    ex: 0,
    ez: 0,
    along: 0,
    aside: 0,
    // the horse he fell from: its place and speed as he died, until when it
    // runs on (hStop, s), whether it is dead (dead 1: it falls to fallDir
    // where it is)
    hx: 0,
    hz: 0,
    hv0: 0,
    hStop: Infinity,
    dead: 0,
    fallDir: 1,
    // his lying (Agent.die): on his back (1) or face (0), and the heading
    // his head goes to (rad)
    back: 0,
    head: 0,
    // a rider thrown as his horse dies under him (planThrow; 1), or dead
    // from such a throw (planThrownFall): the battle's time as it died (at),
    // the throw's time as he died (t0: his fall's goes on from there; 0 for
    // the throw itself); slid off it (slow 1); the 5 hit points taken (hit);
    // the time he has been thrown, his pos put at it (now: Agent.integrate,
    // a step's time at a time);
    // when he leaves the saddle, lands (slow: on his knee), is on his hands
    // and knees (slow: begins to rise) (ts, tl, te, s); the horse's slide
    // along its way (hd m, signed: back for a horse backing) and its time
    // (ht s), its swing round as it falls (hturn rad: slideTurn), its nose
    // down (pitch, 0..1); where he leaves the saddle (px,
    // pz), his launch up (vy, from ys over the ground there, to yl at the
    // landing), his slide's speed at the landing and its braking (w0, wd,
    // along vx, vz: hv), the way he faces and goes on as he rises (gx, gz,
    // rise m); slid off: to the side uo m, forward at vo m/s braking to
    // rest by tl; whether the landing keeps off the living (living 1); the
    // horse's side flipped for room (flip 1)
    thrown: 0,
    at: 0,
    t0: 0,
    now: 0,
    slow: 0,
    hit: 0,
    ts: 0,
    tl: 0,
    te: 0,
    hd: 0,
    ht: 0,
    hturn: 0,
    pitch: 0,
    px: 0,
    pz: 0,
    vy: 0,
    ys: 0,
    yl: 0,
    w0: 0,
    wd: 0,
    gx: 0,
    gz: 1,
    rise: 0,
    uo: 0,
    vo: 0,
    living: 0,
    flip: 0,
  };
}

// The horse's way (m along its heading) t s after he left it: dead, none; a
// loose one slowing as Battle.updateHorses slows it, stopped at hStop.
export function horseWay(p, t) {
  const v = p.hv0;
  if (p.dead || Math.abs(v) < HORSE_STOP) return 0;
  const own = Math.log(Math.abs(v) / HORSE_STOP) / HORSE_DECAY;
  const tt = Math.min(t, own, p.hStop);
  return (v * (1 - Math.exp(-HORSE_DECAY * tt))) / HORSE_DECAY;
}

// (when a loose horse comes to ground it cannot step on, or to the map's
// edge: the time it gets to its last walkable point, looked for every
// HORSE_LOOK m up to where it stops by itself; one already past the
// walkable limit runs on while it comes back in, as Battle.updateHorses
// has it: terrain.js walkable's `back`)
function horseStop(p, terrain) {
  p.hStop = Infinity;
  const v = p.hv0;
  if (p.dead || Math.abs(v) < HORSE_STOP) return;
  const total = (Math.abs(v) - HORSE_STOP) / HORSE_DECAY;
  const dir = v > 0 ? 1 : -1;
  let px = p.hx;
  let pz = p.hz;
  for (let d = HORSE_LOOK; d < total + HORSE_LOOK; d += HORSE_LOOK) {
    const dd = Math.min(d, total);
    const nx = p.hx + p.fx * dd * dir;
    const nz = p.hz + p.fz * dd * dir;
    if (!terrain.walkable(px, pz, nx, nz, true)) {
      const back = Math.max(0, dd - HORSE_LOOK);
      p.hStop = -Math.log(Math.max(1e-6, 1 - (back * HORSE_DECAY) / Math.abs(v))) / HORSE_DECAY;
      return;
    }
    px = nx;
    pz = nz;
  }
}

// A path: forward vf, sideways u on side `side` (eased: `ease` s, u the
// whole way to the side, m), from the plan's start.
export function shape(p, vf, u, side, ease = 0) {
  p.vf = vf;
  p.u = u;
  p.side = side;
  p.ease = ease;
  const sx = p.fz * side;
  const sz = -p.fx * side;
  p.sx = sx;
  p.sz = sz;
  if (ease > 0) {
    p.vx = p.fx * vf;
    p.vz = p.fz * vf;
  } else {
    p.vx = p.fx * vf + sx * u;
    p.vz = p.fz * vf + sz * u;
  }
  p.hv = Math.hypot(p.vx, p.vz);
}

// (the pelvis' place over the ground in the air, t s in: x, z into out)
function airXZ(p, t, out) {
  if (p.ease > 0) {
    const s = Math.min(1, t / p.ease);
    const side = p.u * (1 - (1 - s) * (1 - s));
    out.x = p.x0 + p.vx * t + p.sx * side;
    out.z = p.z0 + p.vz * t + p.sz * side;
  } else {
    out.x = p.x0 + p.vx * t;
    out.z = p.z0 + p.vz * t;
  }
  return out;
}

const AT = { x: 0, y: 0, z: 0 };
const NONE = [];

// Its time in the air, where it touches down and where it lies, how long it
// all takes and how far it goes along the horse's way and to its side. (The
// air's time: until the pelvis is FALL.touch over the ground where it comes
// down, found in four rounds.)
export function finish(p, terrain) {
  const g = FALL.g;
  // (from about the time from the saddle to the ground: 0.59 s on level
  // ground)
  let t = 0.57;
  for (let k = 0; k < 4; k++) {
    airXZ(p, t, AT);
    const drop = p.y0 - terrain.heightAt(AT.x, AT.z) - FALL.touch;
    t = drop <= 0 ? 0.05 : (FALL.up + Math.sqrt(FALL.up * FALL.up + 2 * g * drop)) / g;
  }
  p.air = t;
  airXZ(p, t, AT);
  p.lx = AT.x;
  p.lz = AT.z;
  // (eased out to the side: no speed left as it touches down)
  const hv = p.ease > 0 && p.ease <= t ? 0 : p.hv;
  const slide = hv / FALL.decel;
  p.slide = slide;
  p.time = t + Math.max(slide, FALL.settle);
  const d = (hv * hv) / (2 * FALL.decel);
  p.ex = p.lx + (hv > 1e-9 ? (p.vx / p.hv) * d : 0);
  p.ez = p.lz + (hv > 1e-9 ? (p.vz / p.hv) * d : 0);
  const rx = p.ex - p.x0;
  const rz = p.ez - p.z0;
  p.along = rx * p.fx + rz * p.fz;
  p.aside = Math.abs(rx * p.fz - rz * p.fx);
}

// The pelvis' horizontal place t s into the fall (x, z into out): in the
// air as the blow left it, then along the ground slowing to where it lies.
// (Agent.integrate: his pos on the ground under it.)
export function groundAt(p, t, out) {
  // (a rider thrown as his horse died under him, dead in the throw: along
  // the rest of it, planThrownFall)
  if (p.thrown) return throwAt(p, Math.min(p.t0 + t, p.te), out);
  if (t <= p.air) return airXZ(p, t, out);
  const hv = p.ease > 0 && p.ease <= p.air ? 0 : p.hv;
  if (hv <= 1e-9) {
    out.x = p.lx;
    out.z = p.lz;
    return out;
  }
  const tau = Math.min(t - p.air, p.slide);
  const k = (hv * tau - 0.5 * FALL.decel * tau * tau) / p.hv;
  out.x = p.lx + p.vx * k;
  out.z = p.lz + p.vz * k;
  return out;
}

// The pelvis t s into the fall (x, y, z into out): its height in the air
// under gravity, then FALL.touch over the ground.
export function pathAt(p, t, terrain, out) {
  if (p.thrown) {
    const tt = Math.min(p.t0 + t, p.te);
    throwAt(p, tt, out);
    out.y = throwY(p, tt, terrain, out.x, out.z);
    return out;
  }
  groundAt(p, t, out);
  out.y = t <= p.air ? p.y0 + FALL.up * t - 0.5 * FALL.g * t * t : terrain.heightAt(out.x, out.z) + FALL.touch;
  return out;
}

// Whether (x, z) is within `pad` m of where the dead horse `h` lies
// (horse.js fall: on its side, its back to -fallDir; its place and heading
// as it died, the side it falls to drawn then: Battle.addCorpseHorse).
export function inDeadHorse(h, x, z, pad) {
  return deadDepth(h, x, z, pad) >= 0;
}

// How far (x, z) is within `pad` m of where the dead horse `h` lies (m; <= 0:
// not: inDeadHorse)
// (its yaw's sine and cosine kept for the next asking of the same horse
// lying the same way: DD)
const DD = { h: null, yaw: NaN, s: 0, c: 1 };
export function deadDepth(h, x, z, pad) {
  const rx = x - h.pos.x;
  const rz = z - h.pos.z;
  if (DD.h !== h || DD.yaw !== h.yaw) {
    DD.h = h;
    DD.yaw = h.yaw;
    DD.s = Math.sin(h.yaw);
    DD.c = Math.cos(h.yaw);
  }
  const s = DD.s;
  const c = DD.c;
  const dx = Math.max(0, Math.abs(rx * c - rz * s - (h.fallDir || 1) * DEAD_ACROSS[0]) - DEAD_ACROSS[1]);
  const dz = Math.max(0, Math.abs(rx * s + rz * c - DEAD_ALONG[0]) - DEAD_ALONG[1]);
  if (dx > 0 || dz > 0) return pad - Math.hypot(dx, dz);
  // (inside: as deep as to its nearer edge)
  return pad + Math.min(DEAD_ACROSS[1] - Math.abs(rx * c - rz * s - (h.fallDir || 1) * DEAD_ACROSS[0]), DEAD_ALONG[1] - Math.abs(rx * s + rz * c - DEAD_ALONG[0]));
}

// (the trees and rocks, the dead horses and the bodies lying, by the horse:
// planSaddleFall)
// (trunks: whether his pelvis, head or feet go into a tree or rock, nothing
// else counted: searchLanding's last slide-offs)
const NEAR = { obstacles: [], dead: [], own: null, bodies: [], path: [], trunks: false };

// (those of them near enough to the path tried to matter: within PATH_REACH
// m (and their radius) of the box round its start and end, and of its side
// eased out for a slide; the farthest of his points looked at from his
// pelvis and its clearance, or the lying ring's. Only a matter of speed:
// SEARCH.prefilter false looks at all of them, the same plans,
// tests/falls.test.js)
const PATH_REACH = Math.max(HEAD[0], FOOT[0], FOOT[3]) + Math.max(FALL.clear, HEAD[1], FOOT[2], 0) + 0.05;
// (a path looked at in this many points at least (a slide's: it barely
// moves), at most (the longest within FALL's limits is 38 of FALL.sample))
const SAMPLES = [4, 40];
export const SEARCH = { prefilter: true };
function nearPath(p) {
  if (!SEARCH.prefilter) return NEAR.obstacles;
  const out = NEAR.path;
  out.length = 0;
  const reach = Math.max(PATH_REACH, FALL.lieR + FALL.lieClear) + (p.ease > 0 ? p.u : 0);
  const xa = Math.min(p.x0, p.ex) - reach;
  const xb = Math.max(p.x0, p.ex) + reach;
  const za = Math.min(p.z0, p.ez) - reach;
  const zb = Math.max(p.z0, p.ez) + reach;
  const obs = NEAR.obstacles;
  for (let j = 0; j < obs.length; j++) {
    const o = obs[j];
    if (o.x > xa - o.r && o.x < xb + o.r && o.z > za - o.r && o.z < zb + o.r) out.push(o);
  }
  return out;
}

// How much room the path has (m): its pelvis' least distance from a tree's
// or rock's trunk less FALL.clear (his head's and far foot's less theirs:
// HEAD, FOOT), from a dead horse lying (while low) less FALL.clear, and its
// lying points' from them less FALL.lieClear, his body's as it lies from
// the bodies lying there less FALL.lieClear (bodyRoom); < 0: it has none.
// NaN: a step of it not walkable or a bump in its way. `need`: only whether
// it has room (-1 at the first point without); `below`: no need to know it
// exactly once it is less than that (returned as soon as it is).
export function pathRoom(p, terrain, need = false, below = -Infinity) {
  const obs = nearPath(p);
  const stop = need ? 0 : below;
  // (the trees and rocks alone, NEAR.trunks: his pelvis, head and feet in
  // one, not the ring round where he lies)
  let room = NEAR.trunks ? Infinity : lieRoom(p.ex, p.ez, need, obs, stop);
  if (room < stop) return need ? -1 : room;
  if (NEAR.bodies.length && !NEAR.trunks) {
    room = Math.min(room, bodyRoom(p, need ? 0 : room));
    if (room < stop) return need ? -1 : room;
  }
  const n = Math.max(SAMPLES[0], Math.min(SAMPLES[1], Math.ceil((p.hv * p.time + p.u) / FALL.sample)));
  let px = p.x0;
  let pz = p.z0;
  const dead = NEAR.trunks ? NONE : NEAR.dead;
  const hd = headOf(p);
  const hdx = Math.sin(hd);
  const hdz = Math.cos(hd);
  for (let i = 1; i <= n; i++) {
    const t = (p.time * i) / n;
    pathAt(p, t, terrain, AT);
    if (!terrain.walkable(px, pz, AT.x, AT.z)) return NaN;
    const ground = terrain.heightAt(AT.x, AT.z);
    if (t < p.air && AT.y < ground + FALL.touch - FALL.bump) return NaN;
    if (obs.length) {
      // (and his head, rolled over to the side he falls to, and his far
      // foot out to the other side in the air; on the ground his head and
      // feet the way he lies)
      let hx;
      let hz;
      let fx;
      let fz;
      if (t < p.air) {
        const roll = Math.sin(Math.min(1, t / p.air) * HALF_PI);
        hx = AT.x + p.sx * HEAD[0] * roll;
        hz = AT.z + p.sz * HEAD[0] * roll;
        const out = FOOT[0] * Math.sin(Math.min(1, t / FOOT[1]) * HALF_PI);
        fx = AT.x - p.sx * out;
        fz = AT.z - p.sz * out;
      } else {
        hx = AT.x + hdx * HEAD[0];
        hz = AT.z + hdz * HEAD[0];
        fx = AT.x - hdx * FOOT[3];
        fz = AT.z - hdz * FOOT[3];
      }
      for (let j = 0; j < obs.length; j++) {
        const o = obs[j];
        const than = need ? 0 : room;
        const d = Math.min(dist(AT.x - o.x, AT.z - o.z, o.r + FALL.clear, than), dist(hx - o.x, hz - o.z, o.r + HEAD[1], than), dist(fx - o.x, fz - o.z, o.r + FOOT[2], than));
        if (d < room) {
          room = d;
          if (room < stop) return need ? -1 : room;
        }
      }
    }
    if (AT.y - ground < FALL.lowOver) {
      for (let j = 0; j < dead.length; j++) {
        const h = dead[j];
        // (his own, falling under him: once it is most of the way down)
        if (h === NEAR.own && t < OWN_DOWN) continue;
        room = Math.min(room, -deadDepth(h, AT.x, AT.z, FALL.clear));
        if (room < stop) return need ? -1 : room;
      }
    }
    px = AT.x;
    pz = AT.z;
  }
  return room;
}

// The way his head goes as he lies (rad, as a yaw): to the side he falls
// to, and FALL.headBack farther back the more of his horse's speed he keeps
// (his feet swing on ahead as he slides). Agent.die.
export function headOf(p) {
  return Math.atan2(p.fx, p.fz) + p.side * (HALF_PI + FALL.headBack * Math.min(1, p.vf / FALL.fwdMost));
}

// (how far (dx, dz) is beyond r, m; `than`: no need to know it exactly if
// it is farther than that)
function dist(dx, dz, r, than) {
  const d2 = dx * dx + dz * dz;
  const far = than + r;
  if (than !== Infinity && d2 >= far * far) return than;
  return Math.sqrt(d2) - r;
}

// (the room round where the body lies: LIE_POINTS points lieR m round its
// pelvis, against trees, rocks and dead horses; the pelvis itself is the
// path's last point, kept farther from them: pathRoom)
const LIE_POINTS = 8;
const LIE_SIN = Array.from({ length: LIE_POINTS }, (_, a) => Math.sin((a * 2 * Math.PI) / LIE_POINTS));
const LIE_COS = Array.from({ length: LIE_POINTS }, (_, a) => Math.cos((a * 2 * Math.PI) / LIE_POINTS));
function lieRoom(x, z, need = false, obs = NEAR.obstacles, stop = need ? 0 : -Infinity) {
  let room = Infinity;
  const dead = NEAR.trunks ? NONE : NEAR.dead;
  for (let a = 0; a < LIE_POINTS; a++) {
    const qx = x + LIE_SIN[a] * FALL.lieR;
    const qz = z + LIE_COS[a] * FALL.lieR;
    for (let j = 0; j < obs.length; j++) {
      const o = obs[j];
      const d = dist(qx - o.x, qz - o.z, o.r + FALL.lieClear, need ? 0 : room);
      if (d < room) {
        room = d;
        if (room < stop) return need ? -1 : room;
      }
    }
    for (let j = 0; j < dead.length; j++) {
      room = Math.min(room, -deadDepth(dead[j], qx, qz, FALL.lieClear));
      if (room < stop) return need ? -1 : room;
    }
  }
  return room;
}

// (the room his body has as it lies at the path's end from the bodies lying
// there (NEAR.bodies: their points, Agent.lieSketch, as they were worked out
// as each died): points along him the way he lies (headOf), BODY_ALONG m
// from his pelvis toward his head, each FALL.lieClear from theirs; `than`:
// no need to know it exactly if it is more than that)
const BODY_ALONG = [HEAD[0], 0.4, 0, -0.45, -FOOT[3]];
function bodyRoom(p, than, hd = headOf(p), bodies = NEAR.bodies) {
  const hx = Math.sin(hd);
  const hz = Math.cos(hd);
  let room = Infinity;
  for (let a = 0; a < BODY_ALONG.length; a++) {
    const qx = p.ex + hx * BODY_ALONG[a];
    const qz = p.ez + hz * BODY_ALONG[a];
    for (let b = 0; b < bodies.length; b++) {
      const pts = bodies[b];
      for (let j = 0; j < pts.length; j += 2) {
        const d = dist(qx - pts[j], qz - pts[j + 1], FALL.lieClear, Math.min(room, than));
        if (d < room) {
          room = d;
          if (room < 0 && than <= 0) return room;
        }
      }
    }
  }
  return room;
}

// The pelvis (a ball of PELVIS_R) against the horse he fell from (HORSE_BODY),
// every FALL.horseStep s while in the air: running on along its way
// (horseWay), or dead, falling onto its side where it was. Its depth in the
// horse may not grow from the saddle's (by more than HORSE_DEEPER) and is
// gone by HORSE_OUT s. Returns the worst depth over that (m; <= 0: clear;
// `need`: only whether it is clear, the first depth that breaks it).
// (A living horse pitched to the slope: he starts in its saddle as it is
// pitched, his path measured from there, so that a horse standing still
// never has him deeper than he sat; over its back lifted as he is drawn,
// at PLAN_LIFT m/s: overLift)
export function horseClear(p, terrain, need = false) {
  let worst = -Infinity;
  let start = 0;
  const H = HF.f;
  const lift = p.dead ? 0 : PLAN_LIFT;
  let seatY = 0;
  let seatZ = 0;
  for (let i = 0; i < HF.n; i++) {
    const k = i * HF_STRIDE;
    const t = H[k];
    if (t > p.air + 1e-9) break;
    pathAt(p, t, terrain, AT);
    // (his pelvis in the horse's frame at t: its left, up and ahead; turned
    // back about its way as it falls, or a living one's pitch)
    const rx = AT.x - H[k + 1];
    const ry = AT.y + (lift > 0 && t > 0 ? overLift(p, lift, t) : 0) - H[k + 2];
    const rz = AT.z - H[k + 3];
    const bx = H[k + 8];
    const bz = H[k + 9];
    const x1 = rx * bz - rz * bx;
    let z = rx * bx + rz * bz;
    const ca = H[k + 4];
    const sa = H[k + 5];
    const x = x1 * ca + ry * sa;
    let y = -x1 * sa + ry * ca;
    if (!p.dead) {
      const c = H[k + 6];
      const sn = H[k + 7];
      const yy = y - HIPS[0];
      const zz = z - HIPS[1];
      y = HIPS[0] + yy * c + zz * sn;
      z = HIPS[1] - yy * sn + zz * c;
      if (i === 0) {
        seatY = FALL.saddle - y;
        seatZ = -z;
      }
      y += seatY;
      z += seatZ;
    }
    let depth = -Infinity;
    for (let j = 0; j < HORSE_BODY.length; j++) {
      const c = HORSE_BODY[j];
      const d = PELVIS_R + c[6] - segDist(x, y, z, c);
      if (d > depth) depth = d;
      // (a dead horse stops under him: his knees, ahead of his pelvis as he
      // sat, keep off its neck and head while they are there)
      if (p.dead && j >= 2 && t < KNEES[3]) {
        const kd = KNEES[2] + c[6] - segDist(x, y - KNEES[1], z + KNEES[0], c);
        if (kd > depth) depth = kd;
      }
    }
    if (i === 0) start = Math.max(0, depth);
    else if (depth > start + HORSE_DEEPER || (t >= HORSE_OUT && depth > 0)) {
      worst = Math.max(worst, depth);
      if (need) return worst;
    }
  }
  return worst === -Infinity ? 0 : worst;
}

// The horse's frame every FALL.horseStep s while he may be in the air (the
// same for every path tried: once a death; up to `most` s): its place (x,
// y, z), its turn about its way as it falls (cos, sin), its pitch (cos,
// sin), the way its body points (x, z: its way, a dead one's swung round as
// it falls, slideTurn).
const HF_STRIDE = 10;
const HF_MOST = 0.8;
const HF = { n: 0, f: new Float64Array(HF_STRIDE * (Math.ceil(HF_MOST / FALL.horseStep) + 1)) };
function horseFrames(p, terrain, most = HF_MOST) {
  const H = HF.f;
  HF.n = Math.ceil(most / FALL.horseStep) + 1;
  for (let i = 0; i < HF.n; i++) {
    const k = i * HF_STRIDE;
    const t = i * FALL.horseStep;
    let ox = p.hx;
    let oz = p.hz;
    let oy;
    let ca = 1;
    let sa = 0;
    let cp = 1;
    let sp = 0;
    let bx = p.fx;
    let bz = p.fz;
    if (p.dead) {
      // (sliding on along its way as it falls, a horse killed at speed under
      // a living rider: planHorseSlide; swung round as it falls)
      if (p.hd) {
        const w = slideAt(p.hd, p.ht, t);
        ox += p.fx * w;
        oz += p.fz * w;
      }
      if (p.hturn) {
        const g = slideTurn(p.hturn, t);
        if (g !== 0) {
          if (g !== OWN_TURN.g) {
            OWN_TURN.g = g;
            OWN_TURN.c = Math.cos(g);
            OWN_TURN.s = Math.sin(g);
          }
          bx = p.fx * OWN_TURN.c + p.fz * OWN_TURN.s;
          bz = p.fz * OWN_TURN.c - p.fx * OWN_TURN.s;
        }
      }
      const e = smooth(0, 1, Math.min(1, FALL_RATE * t));
      const a = (p.fallDir * Math.PI * e) / 2;
      ca = Math.cos(a);
      sa = Math.sin(a);
      oy = terrain.heightAt(ox, oz) + DEAD_UP * e;
    } else {
      const w = horseWay(p, t);
      ox += p.fx * w;
      oz += p.fz * w;
      oy = terrain.heightAt(ox, oz);
      // (its pitch every PITCH[2]th frame, kept between)
      if (i % PITCH[2] === 0) {
        const pitch = Math.atan2(terrain.heightAt(ox - p.fx * PITCH[1], oz - p.fz * PITCH[1]) - terrain.heightAt(ox + p.fx * PITCH[0], oz + p.fz * PITCH[0]), PITCH[0] + PITCH[1]);
        cp = Math.cos(pitch);
        sp = Math.sin(pitch);
      } else {
        cp = H[k - HF_STRIDE + 6];
        sp = H[k - HF_STRIDE + 7];
      }
    }
    H[k] = t;
    H[k + 1] = ox;
    H[k + 2] = oy;
    H[k + 3] = oz;
    H[k + 4] = ca;
    H[k + 5] = sa;
    H[k + 6] = cp;
    H[k + 7] = sp;
    H[k + 8] = bx;
    H[k + 9] = bz;
  }
}

// (the distance from (x, y, z) to the segment c: [ax, ay, az, bx, by, bz];
// its nearest point into HV)
function segDist(x, y, z, c) {
  const dx = c[3] - c[0];
  const dy = c[4] - c[1];
  const dz = c[5] - c[2];
  const l2 = dx * dx + dy * dy + dz * dz;
  let s = ((x - c[0]) * dx + (y - c[1]) * dy + (z - c[2]) * dz) / l2;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  HV.x = c[0] + dx * s;
  HV.y = c[1] + dy * s;
  HV.z = c[2] + dz * s;
  const ex = x - HV.x;
  const ey = y - HV.y;
  const ez = z - HV.z;
  return Math.sqrt(ex * ex + ey * ey + ez * ez);
}

// Whether the path keeps within FALL's limits
function withinLimits(p) {
  return p.along <= FALL.along + 1e-9 && p.aside >= FALL.aside[0] - 1e-9 && p.aside <= FALL.aside[1] + 1e-9 && p.time <= FALL.most + 1e-9;
}

// (a path tried: shaped, finished, within the limits, with room on the
// ground and clear of the horse)
// (a dead horse's first: his knees against its neck turn most away, and
// soonest)
function tryPath(p, terrain, vf, u, side, ease = 0) {
  p.tries++;
  shape(p, vf, u, side, ease);
  finish(p, terrain);
  if (!ease && !withinLimits(p)) return false;
  if (p.dead) return horseClear(p, terrain, true) <= 0 && pathRoom(p, terrain, true) >= 0;
  return pathRoom(p, terrain, true) >= 0 && horseClear(p, terrain, true) <= 0;
}

const ALONG_UNDER = 0.02;
// (the forward speed whose path goes `along` m along the horse's way with
// sideways u, about: the air's time as at full speed)
function forwardFor(along, u, air) {
  let vf = along / (air + 0.1);
  for (let k = 0; k < 4; k++) vf = along / (air + Math.hypot(vf, u) / (2 * FALL.decel));
  return Math.max(0, vf);
}

// The landing (see the head of the file): the side away from the blow at
// the speed it leaves him, the other side; then shorter on either, by
// FALL.shorter m at a time down to no forward speed; else slid off the
// horse, on the side (and as far, FALL.slideOff) with the most room (off a
// horse killed under him, the side it does not fall to). Fills
// the plan's path; its kind.
export function searchLanding(p, terrain) {
  p.tries = 0;
  const n = p.n;
  const u = p.u0;
  // (off a horse killed under him, only the side it does not fall to: on the
  // other it lies, falling onto that side as he would come down)
  const sides = p.dead ? 1 : 2;
  for (let s = 0; s < sides; s++) {
    if (tryPath(p, terrain, p.vf0, u, s ? -n : n)) {
      p.kind = s ? KIND.other : KIND.away;
      return p;
    }
  }
  if (p.vf0 > 0) {
    shape(p, p.vf0, u, n);
    finish(p, terrain);
    // (a path too long only by FALL.along: as long as that first, a little
    // under it, ALONG_UNDER m: forwardFor is about)
    const over = p.along > FALL.along;
    const air = p.air;
    let along = over ? FALL.along - ALONG_UNDER : p.along - FALL.shorter;
    for (;;) {
      const vf = along <= 1e-9 ? 0 : Math.min(p.vf0, forwardFor(along, u, air));
      for (let s = 0; s < sides; s++) {
        if (tryPath(p, terrain, vf, u, s ? -n : n)) {
          p.kind = KIND.shorter;
          return p;
        }
      }
      if (vf === 0) break;
      along = over && along > FALL.along - FALL.shorter ? FALL.along - FALL.shorter : along - FALL.shorter;
    }
  }
  // slid off: the side and the distance with room (off a dead horse, the
  // side it does not fall to), on along its way a little if there is none
  // (FALL.slideOn); off a dead one with none there, thrown over it as it
  // goes down, past where it lies (FALL.overDead); with room nowhere, of
  // those clear of the trees and rocks the one with the most, else the one
  // nearest clear of them (never into a trunk when one is clear)
  const S = SLIDE;
  S.best = -Infinity;
  S.side = n;
  S.u = p.dead ? FALL.slideOffDead[0] : FALL.slideOff[0];
  S.v = 0;
  S.nan = false;
  slides(p, terrain, false, false);
  if (S.best < 0 && p.dead) slides(p, terrain, true, false);
  // (with nothing there but trees and rocks, the best of those is it)
  if (S.best < 0 && (NEAR.dead.length || NEAR.bodies.length)) {
    S.best = -Infinity;
    S.nan = false;
    slides(p, terrain, false, true);
    if (p.dead) slides(p, terrain, true, true);
  }
  // (none of them on ground he could walk on all the way, a map's corner:
  // the one taken cut where he can walk to)
  if (S.nan) cutSlide(p, terrain);
  shape(p, S.v, S.u, S.side, FALL.slideOver);
  finish(p, terrain);
  p.kind = KIND.slide;
  return p;
}

// (the slide-offs tried, the best so far: searchLanding; nan: a step of it
// not walkable)
const SLIDE = { best: -Infinity, side: 1, u: 0, v: 0, nan: false };
// (a way with a step not walkable cut where he can walk to (cutSlide,
// cutThrow): the most of it that is, found in this many halvings)
const CUT_HALVES = 6;

// (the slide-off taken with a step of it not walkable (slides: none of them
// walkable all the way, a map's corner), cut where he can walk to: its
// sideways and forward speeds scaled down to the most of it, by CUT_HALVES
// halvings, that is walkable all the way; none of it at the least (he lies
// where his horse was))
function cutSlide(p, terrain) {
  const S = SLIDE;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < CUT_HALVES; i++) {
    const mid = (lo + hi) / 2;
    p.tries++;
    shape(p, S.v * mid, S.u * mid, S.side, FALL.slideOver);
    finish(p, terrain);
    if (Number.isNaN(pathRoom(p, terrain))) hi = mid;
    else lo = mid;
  }
  S.u *= lo;
  S.v *= lo;
}
// (anything clear of trees and rocks scores over anything that is not, by
// this, m)
const TRUNK_FIRST = 100;
const SLIDE_FAR = 3;
// (slid off his horse every way FALL.slideOn and FALL.slideOff have, on
// either side (a dead one's: the side it does not fall to), the first with
// room taken; or `over` a dead one, past where it lies, kept out of it as
// it goes down (horseClear); `trunks`: scored by the room from the trees
// and rocks first, all of them)
function slides(p, terrain, over, trunks) {
  const S = SLIDE;
  const n = p.n;
  const off = over ? FALL.overDead : p.dead ? FALL.slideOffDead : FALL.slideOff;
  const sides = over || p.dead ? 1 : 2;
  for (let v = 0; v < FALL.slideOn.length && (trunks || S.best < 0); v++) {
    for (let s = 0; s < sides && (trunks || S.best < 0); s++) {
      for (let k = 0; k < off.length; k++) {
        p.tries++;
        const side = over || s ? -n : n;
        shape(p, FALL.slideOn[v], off[k], side, FALL.slideOver);
        finish(p, terrain);
        let score;
        let nan = false;
        if (over && horseClear(p, terrain, true) > 0) score = -1e9;
        else if (!trunks) {
          // (the ways farther along, FALL.slideOn's from SLIDE_FAR on, only
          // where there is room: no need to know how little there is)
          const far = v >= SLIDE_FAR;
          const room = far ? pathRoom(p, terrain, true) : pathRoom(p, terrain, false, S.best);
          nan = Number.isNaN(room);
          score = nan ? -1e9 : far && room < 0 ? -Infinity : room;
        } else {
          // (once one is clear of them, only whether this one is too)
          NEAR.trunks = true;
          const t = S.best > -TRUNK_FIRST / 2 ? pathRoom(p, terrain, true) : pathRoom(p, terrain, false, S.best + TRUNK_FIRST);
          NEAR.trunks = false;
          nan = Number.isNaN(t);
          score = nan ? -1e9 : t >= 0 ? pathRoom(p, terrain, false, S.best) : t - TRUNK_FIRST;
        }
        if (score > S.best + 1e-9) {
          S.best = score;
          S.side = side;
          S.u = off[k];
          S.v = FALL.slideOn[v];
          S.nan = nan;
        }
        if (!trunks && score >= 0) break;
      }
    }
  }
}

// The backs of the horses a body goes over as it falls from the saddle
// (overHorse): parts lying along the horse in its frame, [height, from, to
// (ahead, m), radius]. The realistic horse's (horse.glb: HORSE_BODY's
// barrel and croup) and the procedural one's (models.js horseBodyGeo: its
// barrel, chest, hindquarters and withers; the instrument gauge.js has its
// own copy, LOW_HORSE_PARTS' first four, to change with these).
export const HORSE_BACK = HORSE_BODY.slice(0, 2).map((c) => [c[1], Math.min(c[2], c[5]), Math.max(c[2], c[5]), c[6]]);
export const LOW_HORSE_BACK = [
  [1.3, -0.5, 0.46, 0.29],
  [1.32, 0.56, 0.64, 0.3],
  [1.38, -0.58, -0.54, 0.33],
  [1.5, 0.44, 0.56, 0.18],
];
// (the lift over it: LIFT[0] s long, or LIFT[3] of his time in the air if
// that is shorter; looked at every LIFT[1] s; its speed up at most LIFT[2]
// m/s)
export const LIFT = [0.4, 1 / 60, 6, 0.8];

// How fast (m/s) a body falling from the saddle is thrown up over the back
// of the horse that runs on from under him, as it is drawn (a pose's
// matter: the path stays as planned): lifted over his path (overLift) so
// that no ball of his (`balls`: [x, y, z, radius, parts, ...], m off his
// pelvis in the horse's frame as he died: his left, up and ahead; his
// pelvis, his elbows and hands as they were, his far knee as it comes over
// its back; `parts`, the bits of the parts of `back` it keeps out of; his
// pelvis `ox`, `oy`, `oz` m off his path's start, oy eased out by the time
// he touches the ground) goes deeper into the horse's back (`back`:
// HORSE_BACK) than it was in the saddle. 0: no need (a slow or dead horse).
export function overHorse(p, terrain, back, balls, ox, oy, oz) {
  if (p.dead) return 0;
  const lx = p.fz;
  const lz = -p.fx;
  const nb = Math.min(Math.floor(balls.length / BALL), BALLS_MOST);
  let v = 0;
  const T = Math.min(LIFT[0], LIFT[3] * p.air);
  for (let i = 0; i * LIFT[1] < T; i++) {
    const t = i * LIFT[1];
    pathAt(p, t, terrain, AT);
    const w = horseWay(p, t);
    const hx = p.hx + p.fx * w;
    const hz = p.hz + p.fz * w;
    const rx = AT.x + ox - hx;
    const rz = AT.z + oz - hz;
    const x0 = rx * lx + rz * lz;
    const z0 = rx * p.fx + rz * p.fz;
    const y0 = AT.y + oy * (1 - smooth(0, p.air, t)) - terrain.heightAt(hx, hz);
    let need = 0;
    for (let b = 0; b < nb; b++) {
      const at = BALL * b;
      const x = x0 + balls[at];
      const y = y0 + balls[at + 1];
      const z = z0 + balls[at + 2];
      for (let j = 0; j < back.length; j++) {
        if (!(balls[at + 4] & (1 << j))) continue;
        const k = b * BACK_MOST + j;
        const n = overPart(back[j], balls[at + 3], x, y, z) - (i ? BACK0[k] : 0);
        if (i === 0) BACK0[k] = n;
        else if (n > need) need = n;
      }
    }
    if (i > 0) v = Math.max(v, need / overLift(p, 1, t));
  }
  return Math.min(v, LIFT[2]);
}
export const BALL = 5;
const BACK_MOST = 8;
const BALLS_MOST = 8;
const BACK0 = new Float64Array(BACK_MOST * BALLS_MOST);

// (how high a ball of radius r at (x, y, z) has to go to be clear of the
// part c lying along the horse: none if it is below the part's middle)
function overPart(c, r, x, y, z) {
  if (y < c[0]) return 0;
  const dz = z < c[1] ? c[1] - z : z > c[2] ? z - c[2] : 0;
  const rr = c[3] + r;
  const q = rr * rr - x * x - dz * dz;
  return q > 0 ? Math.max(0, c[0] + Math.sqrt(q) - y) : 0;
}

// The lift over the horse's back t s into the fall (overHorse's v): up at
// v at once, then easing (no faster at first: x - 3 x^3 + 2 x^4 of the
// lift's time, x its share) back to the path by the end of it.
export function overLift(p, v, t) {
  const T = Math.min(LIFT[0], LIFT[3] * p.air);
  if (t >= T) return 0;
  const x = t / T;
  return v * T * x * (1 - 3 * x * x + 2 * x * x * x);
}

// The horses' bodies the things he let fall keep out of as they fall with
// him (outOfHorse): segments in the horse's frame as HORSE_BODY's [ax, ay,
// az, bx, by, bz, radius]; the realistic horse's (HORSE_BODY, and its hind
// thighs as they stand: gauge.js HORSE_PARTS), the procedural one's
// (LOW_HORSE_BACK, and its thighs: models.js buildHorse's legs, gauge.js
// LOW_HORSE_PARTS).
export const ITEM_HORSE = [...HORSE_BODY, [0.17, 1.2, -1.0, 0.18, 0.6, -1.02, 0.14], [-0.19, 1.2, -1.0, -0.2, 0.6, -1.02, 0.14]];
export const LOW_ITEM_HORSE = [
  ...LOW_HORSE_BACK.map((c) => [0, c[0], c[1], 0, c[0], c[2], c[3]]),
  [0.18, 1.2, -0.6, 0.18, 0.62, -0.68, 0.11],
  [-0.18, 1.2, -0.6, -0.18, 0.62, -0.68, 0.11],
  [0.18, 1.2, 0.63, 0.18, 0.6, 0.6, 0.09],
  [-0.18, 1.2, 0.63, -0.18, 0.6, 0.6, 0.09],
];
// (and, for a long thing's length, where their legs go at a gallop: a
// capsule along the horse under its body, as wide as its legs swing out;
// and the procedural horse's neck and head, gauge.js LOW_HORSE_PARTS)
export const ITEM_LEGS = [[0, 0.5, -1.3, 0, 0.5, 0.9, 0.5]];
export const LOW_ITEM_LEGS = [[0, 0.5, -1.2, 0, 0.5, 1.0, 0.5], [0, 1.42, 0.68, 0, 1.72, 0.9, 0.17], [0, 1.72, 0.9, 0, 2.02, 1.12, 0.12], [0, 2.07, 1.16, 0, 1.9, 1.58, 0.09]];
const HV = { x: 0, y: 0, z: 0 };

// Where a thing he let fall is kept, t s into his fall, out of the horse he
// fell from (a pose's matter: Agent.rideItems): the point `v` (x, y, z: its
// middle, moved in place) pushed out of each of `parts` (ITEM_HORSE) to
// `clear` m off it, or as near as it was as he let go (`at0`: its distance
// from each as he died, m), the horse running on (horseWay, pitched to the
// ground as horseClear has it) or falling onto its side where it was. Its
// distance from them now into `at0` when `first`. (`low`: the procedural
// horse, Battle.updateHorses: never pitched; falling over at FALL_RATE a
// second, its root down LOW_DEAD[0] m and its body [1] m in it.)
export function outOfHorse(p, t, terrain, parts, clear, v, at0, first = false, low = false) {
  horseFrame(p, t, terrain, low);
  toHorse(p, v.x, v.y, v.z, HP);
  let x = HP.x;
  let y = HP.y;
  let z = HP.z;
  let moved = false;
  for (let j = 0; j < parts.length; j++) {
    const c = parts[j];
    const d = segDist(x, y, z, c);
    if (first) at0[j] = d;
    const r = Math.min(c[6] + clear, at0[j]);
    if (d >= r || d < 1e-9) continue;
    // (out along the way from its axis)
    const k = r / d;
    const px = x - HV.x;
    const py = y - HV.y;
    const pz = z - HV.z;
    x = HV.x + px * k;
    y = HV.y + py * k;
    z = HV.z + pz * k;
    moved = true;
  }
  if (!moved) return v;
  return fromHorse(p, x, y, z, v);
}

// A thing he let fall, t s into his fall, its whole shape kept out of the
// horse he fell from as horseFrame left it: its `n` segments (`pts`: each
// one's two ends, x, y, z each, the world's: a long thing's length, a flat
// one's edges, Agent.dropItems) moved together out of each of `parts` to
// `clear` m off it, or no deeper in it than as he let go (`at0`: each
// segment's distance from each part then, filled when `first`): straight
// out from the axis of the part it is deepest in, a flat one's through its
// middle, as outOfHorse moves the middle (the way out from its deepest edge
// would turn over from one edge to the next), a long one's (one segment)
// through the nearest point of its length; but at least ITEM_ROLL of the
// way to the side his path takes him to: off the horse's back to that
// side, as he goes, not carried along on it, and never pushed back over to
// its far side as its middle passes over an axis; and so out of the room
// under the horse where its legs go too (ITEM_LEGS, among `parts`:
// Agent.dropItems; a push only to the side out of it was a shove of half a
// metre at once for a thing coming down on it from above, behind the
// croup).
// Into `out` the way it was moved (the world's); whether it was.
// (outOfHorse keeps only a thing's middle out of the horse: a lance's ends
// would go through its legs, a shield's edge into its croup.)
const IP = new Float64Array(6 * 4);
export function itemOutOfHorse(p, t, terrain, parts, clear, pts, n, at0, out, first = false, low = false) {
  horseFrame(p, t, terrain, low);
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < 2 * n; i++) {
    toHorse(p, pts[3 * i], pts[3 * i + 1], pts[3 * i + 2], HP);
    IP[3 * i] = HP.x;
    IP[3 * i + 1] = HP.y;
    IP[3 * i + 2] = HP.z;
    x0 = Math.min(x0, HP.x);
    x1 = Math.max(x1, HP.x);
    z0 = Math.min(z0, HP.z);
    z1 = Math.max(z1, HP.z);
  }
  const np = parts.length;
  if (first) {
    for (let i = 0; i < n; i++) for (let j = 0; j < np; j++) at0[np * i + j] = segSegDist(IP[6 * i], IP[6 * i + 1], IP[6 * i + 2], IP[6 * i + 3], IP[6 * i + 4], IP[6 * i + 5], parts[j]);
    return false;
  }
  // (none if the whole of it is far off the horse: ITEM_FAR m to its side,
  // behind or ahead of its middle)
  if (x0 > ITEM_FAR[0] || x1 < -ITEM_FAR[0] || z1 < -ITEM_FAR[1] || z0 > ITEM_FAR[2]) return false;
  // (in a few steps; its middle)
  const side = p.side;
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < 2 * n; i++) {
    mx += IP[3 * i];
    my += IP[3 * i + 1];
    mz += IP[3 * i + 2];
  }
  mx /= 2 * n;
  my /= 2 * n;
  mz /= 2 * n;
  // (how far its farthest end or corner is from its middle: a part farther
  // than that, its radius and `clear` from the middle is off all of it)
  let reach = 0;
  for (let i = 0; i < 2 * n; i++) reach = Math.max(reach, Math.hypot(IP[3 * i] - mx, IP[3 * i + 1] - my, IP[3 * i + 2] - mz));
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let it = 0; it < ITEM_STEPS; it++) {
    let need = 0;
    let deep = -1;
    // (a long one's way out: from the part's axis through the nearest point
    // of its length, not its middle, a metre or two off along it)
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < np; j++) {
      const c = parts[j];
      if (segDist(mx + sx, my + sy, mz + sz, c) >= c[6] + clear + reach) continue;
      for (let i = 0; i < n; i++) {
        const a = 6 * i;
        const d = segSegDist(IP[a] + sx, IP[a + 1] + sy, IP[a + 2] + sz, IP[a + 3] + sx, IP[a + 4] + sy, IP[a + 5] + sz, c);
        const r = Math.min(c[6] + clear, at0[np * i + j]);
        if (r - d > need) {
          need = r - d;
          deep = j;
          const e = n === 1 && d > 1e-6 ? 1 / d : 0;
          cx = (SG.px - SG.qx) * e;
          cy = (SG.py - SG.qy) * e;
          cz = (SG.pz - SG.qz) * e;
        }
      }
    }
    if (need <= ITEM_DEEP) break;
    const l = segDist(mx + sx, my + sy, mz + sz, parts[deep]);
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (cx || cy || cz) {
      nx = cx;
      ny = cy;
      nz = cz;
    } else if (l > 1e-9) {
      nx = (mx + sx - HV.x) / l;
      ny = (my + sy - HV.y) / l;
      nz = (mz + sz - HV.z) / l;
    }
    // (at least ITEM_ROLL of it to his side, the rest as it was)
    if (side * nx < ITEM_ROLL) {
      const q = Math.hypot(ny, nz);
      const w = Math.sqrt(1 - ITEM_ROLL * ITEM_ROLL);
      nx = side * ITEM_ROLL;
      if (q > 1e-9) {
        ny = (ny / q) * w;
        nz = (nz / q) * w;
      } else {
        ny = w;
        nz = 0;
      }
    }
    const step = Math.min(need, ITEM_STEP_MOST);
    sx += nx * step;
    sy += ny * step;
    sz += nz * step;
  }
  if (!sx && !sy && !sz) return false;
  fromHorse(p, sx, sy, sz, out);
  fromHorse(p, 0, 0, 0, HP);
  out.x -= HP.x;
  out.y -= HP.y;
  out.z -= HP.z;
  return true;
}
// (itemOutOfHorse: moved out in up to ITEM_STEPS steps of at most
// ITEM_STEP_MOST m, none for less than ITEM_DEEP m; at least ITEM_ROLL of
// each step to his side (the sine of its least angle off the upright plane
// along the horse: 30°); up to 4 segments a thing, IP)
const ITEM_STEPS = 4;
const ITEM_FAR = [1.2, 2.1, 1.9];
const ITEM_STEP_MOST = 0.3;
const ITEM_ROLL = 0.5;
const ITEM_DEEP = 1e-4;

// The horse he fell from t s into his fall, as outOfHorse has it (into HT:
// its place, its roll onto its side as it falls dead, its pitch to the
// ground as it runs on, how far its body has sunk).
// (worked out once for a plan, a time and a horse: the same again at once
// for his legs and each thing he let fall. Keyed by the plan alone, every
// field of it a number and one to a soldier, so on one battle's ground: no
// terrain kept here past its battle)
const HT = { ox: 0, oy: 0, oz: 0, ca: 1, sa: 0, cp: 1, sp: 0, fx: 0, fz: 1, hy: 0, hz: 0, sunk: 0, p: null, t: NaN, low: false };
const HP = { x: 0, y: 0, z: 0 };
export function horseFrame(p, t, terrain, low = false) {
  if (HT.p === p && HT.t === t && HT.low === low) return;
  HT.p = p;
  HT.t = t;
  HT.low = low;
  let ox = p.hx;
  let oz = p.hz;
  let oy;
  let ca = 1;
  let sa = 0;
  let cp = 1;
  let sp = 0;
  let sunk = 0;
  let bx = p.fx;
  let bz = p.fz;
  if (p.dead) {
    // (a thrown rider's dead in his throw: the horse's time from its death,
    // its slide along its way, swung round as it falls: planThrownFall,
    // planHorseSlide)
    const th = p.thrown ? p.t0 + t : t;
    if (p.hd) {
      const w = slideAt(p.hd, p.ht, th);
      ox += p.fx * w;
      oz += p.fz * w;
    }
    if (p.hturn) {
      const g = slideTurn(p.hturn, th);
      const c = Math.cos(g);
      const sn = Math.sin(g);
      bx = p.fx * c + p.fz * sn;
      bz = p.fz * c - p.fx * sn;
    }
    const f = Math.min(1, FALL_RATE * th);
    const e = low ? f : smooth(0, 1, f);
    const a = (p.fallDir * Math.PI * e) / 2;
    ca = Math.cos(a);
    sa = Math.sin(a);
    oy = terrain.heightAt(ox, oz) + (low ? -LOW_DEAD[0] : DEAD_UP) * e;
    if (low) sunk = LOW_DEAD[1] * e;
    // (the procedural one killed under a rider who is thrown: its head
    // dropped, its body up off a slope, as Battle.updateHorses has it)
    if (low && p.hd) {
      const pitch = deadPitch(p.hv0, th);
      cp = Math.cos(pitch);
      sp = Math.sin(pitch);
      oy += lowDeadLift(terrain, ox, oz, bx, bz, p.fallDir, e);
    }
  } else {
    const w = horseWay(p, t);
    ox += p.fx * w;
    oz += p.fz * w;
    oy = terrain.heightAt(ox, oz);
    if (!low) {
      const pitch = Math.atan2(terrain.heightAt(ox - p.fx * PITCH[1], oz - p.fz * PITCH[1]) - terrain.heightAt(ox + p.fx * PITCH[0], oz + p.fz * PITCH[0]), PITCH[0] + PITCH[1]);
      cp = Math.cos(pitch);
      sp = Math.sin(pitch);
    }
  }
  HT.ox = ox;
  HT.oy = oy;
  HT.oz = oz;
  HT.ca = ca;
  HT.sa = sa;
  HT.cp = cp;
  HT.sp = sp;
  HT.fx = bx;
  HT.fz = bz;
  HT.hy = p.dead ? DEAD.lowHips[0] : HIPS[0];
  HT.hz = p.dead ? DEAD.lowHips[1] : HIPS[1];
  HT.sunk = sunk;
}

// (a point of the world into the horse's frame as horseFrame left it, as
// horseClear has it: its left, up and ahead; and back)
function toHorse(p, vx, vy, vz, out) {
  const rx = vx - HT.ox;
  const ry = vy - HT.oy;
  const rz = vz - HT.oz;
  const x1 = rx * HT.fz - rz * HT.fx;
  const z1 = rx * HT.fx + rz * HT.fz;
  out.x = x1 * HT.ca + ry * HT.sa;
  out.y = -x1 * HT.sa + ry * HT.ca + HT.sunk;
  out.z = z1;
  if (!p.dead || HT.sp !== 0) {
    const yy = out.y - HT.hy;
    const zz = out.z - HT.hz;
    out.y = HT.hy + yy * HT.cp + zz * HT.sp;
    out.z = HT.hz - yy * HT.sp + zz * HT.cp;
  }
  return out;
}
function fromHorse(p, x, y, z, out) {
  if (!p.dead || HT.sp !== 0) {
    const yy = y - HT.hy;
    const zz = z - HT.hz;
    y = HT.hy + yy * HT.cp - zz * HT.sp;
    z = HT.hz + yy * HT.sp + zz * HT.cp;
  }
  y -= HT.sunk;
  const bx = x * HT.ca - y * HT.sa;
  const by = x * HT.sa + y * HT.ca;
  out.x = HT.ox + HT.fz * bx + HT.fx * z;
  out.y = HT.oy + by;
  out.z = HT.oz - HT.fx * bx + HT.fz * z;
  return out;
}

// (the nearest points of the segment a-b (x, y, z each) and the segment c
// ([ax, ay, az, bx, by, bz]): into SG, and their distance)
const SG = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0 };
function segSegDist(ax, ay, az, bx, by, bz, c) {
  const d1x = bx - ax;
  const d1y = by - ay;
  const d1z = bz - az;
  const d2x = c[3] - c[0];
  const d2y = c[4] - c[1];
  const d2z = c[5] - c[2];
  const rx = ax - c[0];
  const ry = ay - c[1];
  const rz = az - c[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s;
  let u;
  if (a < 1e-12) {
    s = 0;
    u = e < 1e-12 ? 0 : Math.min(1, Math.max(0, f / e));
  } else {
    const cc = d1x * rx + d1y * ry + d1z * rz;
    if (e < 1e-12) {
      u = 0;
      s = Math.min(1, Math.max(0, -cc / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - cc * e) / den)) : 0;
      u = (b * s + f) / e;
      if (u < 0) {
        u = 0;
        s = Math.min(1, Math.max(0, -cc / a));
      } else if (u > 1) {
        u = 1;
        s = Math.min(1, Math.max(0, (b - cc) / a));
      }
    }
  }
  SG.px = ax + d1x * s;
  SG.py = ay + d1y * s;
  SG.pz = az + d1z * s;
  SG.qx = c[0] + d2x * u;
  SG.qy = c[1] + d2y * u;
  SG.qz = c[2] + d2z * u;
  const ex = SG.px - SG.qx;
  const ey = SG.py - SG.qy;
  const ez = SG.pz - SG.qz;
  return Math.sqrt(ex * ex + ey * ey + ez * ez);
}

// A leg of a body falling from the saddle, t s into his fall, kept out of
// the horse he fell from as horseFrame left it (a pose's matter: the
// realistic body's SkinnedHuman.rideOff, the procedural one's
// Agent.lowRideLegs): `pts` its hip, then the points along it (x, y, z each,
// the world's: `n` of them), turned about the hip (in place) as far as
// keeps each piece of it between them `clear` m off each of `parts`
// (ITEM_HORSE, LOW_ITEM_HORSE), or no deeper in it than it was the first
// time it was looked at (`at0`, NaN until then: as he left the saddle) for
// HORSE_OUT s (by then the leg has gone round the horse as he left it),
// that allowance gone by twice that. Whether it was turned. Only for a hip
// within the leg's reach of the horse (legNearHorse, the caller's: never
// off a horse killed under him, which falls away from him from under his
// legs; a thrown rider's legs are posed apart, SkinnedHuman.thrown). (The leg
// turns up out of the horse: he rolls over to his side with it level, not
// straight up as it would go over the horse's back unless the horse is
// there: Agent.rideRoot.) `keep`: `at0` kept, too, as the least deep each
// piece has been in each part since, as `pts` has it now (a dead leg once
// out of the horse is not let back into it: SkinnedHuman.deadLegOut,
// Agent.lowDeadLegOut); KEEP_OUT, so only if it is out of the horse (`look`:
// in one look, the dead leg's as posed, not looked at twice). `look`: none
// turned, only whether any piece is in a part more than that lets it, and
// how far (m, LEG_PAST[0]; LEG_DEEP if none): a leg in it whose turn out the
// way above finds no way (along the leg, or about the hip) is in it all the
// same.
const LP = new Float64Array(3 * 4);
export const LEG_PAST = new Float64Array(1);
export const KEEP_OUT = 2;
// (KEEP_OUT's: each piece's place in at0 and its room, kept once the look is
// done; the dead legs' at most 22: 3 pieces against ITEM_HORSE's 6 parts, 2
// against the procedural horse's 11)
const KEPT = new Float64Array(2 * 32);
export function legOutOfHorse(p, t, parts, clear, pts, n, at0, keep = false, look = false) {
  for (let i = 0; i < n; i++) {
    toHorse(p, pts[3 * i], pts[3 * i + 1], pts[3 * i + 2], HP);
    LP[3 * i] = HP.x;
    LP[3 * i + 1] = HP.y;
    LP[3 * i + 2] = HP.z;
  }
  const hx = LP[0];
  const hy = LP[1];
  const hz = LP[2];
  // (the leg's length: a part farther from its hip than that is out of it)
  let reach = 0;
  for (let i = 1; i < n; i++) reach += Math.hypot(LP[3 * i] - LP[3 * i - 3], LP[3 * i + 1] - LP[3 * i - 2], LP[3 * i + 2] - LP[3 * i - 1]);
  const grow = smooth(HORSE_OUT, 2 * HORSE_OUT, t);
  let moved = false;
  let kept = 0;
  for (let it = 0; it < LEG_STEPS; it++) {
    let worst = LEG_DEEP;
    let wx = 0;
    let wy = 0;
    let wz = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let j = 0; j < parts.length; j++) {
      const c = parts[j];
      if (it === 0 && segDist(hx, hy, hz, c) - c[6] - clear > reach) {
        // (out of the leg's reach: as far from it as when first looked at)
        for (let i = 1; i < n; i++) if (Number.isNaN(at0[(n - 1) * j + i - 1])) at0[(n - 1) * j + i - 1] = Infinity;
        continue;
      }
      for (let i = 1; i < n; i++) {
        const a = 3 * (i - 1);
        const b = 3 * i;
        const d = segSegDist(LP[a], LP[a + 1], LP[a + 2], LP[b], LP[b + 1], LP[b + 2], c);
        const k = (n - 1) * j + i - 1;
        if (Number.isNaN(at0[k])) at0[k] = d;
        else if (keep && it === 0 && d > at0[k]) {
          if (keep !== KEEP_OUT) at0[k] = d;
          else {
            KEPT[kept++] = k;
            KEPT[kept++] = d;
          }
        }
        const full = c[6] + clear;
        const r = at0[k] >= full ? full : at0[k] + (full - at0[k]) * grow;
        if (r - d > worst) {
          worst = r - d;
          wx = SG.px;
          wy = SG.py;
          wz = SG.pz;
          // (out along the way from its axis, or up)
          const ex = SG.px - SG.qx;
          const ey = SG.py - SG.qy;
          const ez = SG.pz - SG.qz;
          const l = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (l > 1e-6) {
            nx = ex / l;
            ny = ey / l;
            nz = ez / l;
          } else {
            nx = 0;
            ny = 1;
            nz = 0;
          }
        }
      }
    }
    if (look) {
      LEG_PAST[0] = worst;
      if (worst <= LEG_DEEP) for (let m = 0; m < kept; m += 2) at0[KEPT[m]] = KEPT[m + 1];
      return worst > LEG_DEEP;
    }
    if (worst <= LEG_DEEP) break;
    // (the point nearest the part moved out by turning the leg about the
    // hip: square to the leg)
    const vx = wx - hx;
    const vy = wy - hy;
    const vz = wz - hz;
    const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vl < LEG_NEAR_HIP) break;
    const dot = (nx * vx + ny * vy + nz * vz) / vl;
    let ux = nx - (dot * vx) / vl;
    let uy = ny - (dot * vy) / vl;
    let uz = nz - (dot * vz) / vl;
    let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    // (as far as moves it that far out of the part; or, where the way out
    // runs along the leg, its point in the part as far to the horse's side,
    // the hip's or the side he falls to, square to the leg)
    let angle = worst / (vl * ul);
    if (ul < LEG_SQUARE) {
      const sx = Math.sign(hx) || p.side;
      const k = (sx * vx) / vl;
      ux = sx - (k * vx) / vl;
      uy = (-k * vy) / vl;
      uz = (-k * vz) / vl;
      ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (ul < LEG_SQUARE) break;
      angle = worst / vl;
    }
    ux /= ul;
    uy /= ul;
    uz /= ul;
    angle = Math.min(LEG_STEP_MOST, angle);
    // (about the axis v x u, by Rodrigues)
    let ax = (vy * uz - vz * uy) / vl;
    let ay = (vz * ux - vx * uz) / vl;
    let az = (vx * uy - vy * ux) / vl;
    const al = Math.sqrt(ax * ax + ay * ay + az * az);
    ax /= al;
    ay /= al;
    az /= al;
    const cs = Math.cos(angle);
    const sn = Math.sin(angle);
    for (let i = 1; i < n; i++) {
      const x = LP[3 * i] - hx;
      const y = LP[3 * i + 1] - hy;
      const z = LP[3 * i + 2] - hz;
      const kd = ax * x + ay * y + az * z;
      LP[3 * i] = hx + x * cs + (ay * z - az * y) * sn + ax * kd * (1 - cs);
      LP[3 * i + 1] = hy + y * cs + (az * x - ax * z) * sn + ay * kd * (1 - cs);
      LP[3 * i + 2] = hz + z * cs + (ax * y - ay * x) * sn + az * kd * (1 - cs);
    }
    moved = true;
  }
  if (!moved) return false;
  for (let i = 1; i < n; i++) {
    fromHorse(p, LP[3 * i], LP[3 * i + 1], LP[3 * i + 2], HP);
    pts[3 * i] = HP.x;
    pts[3 * i + 1] = HP.y;
    pts[3 * i + 2] = HP.z;
  }
  return true;
}
// Whether a leg whose hip is at (x, y, z) (the world's) may reach the
// horse he fell from as horseFrame left it (legOutOfHorse: a horse killed
// under him, never; but one he is thrown off, `thrown`: character.js
// SkinnedHuman.thrown, its rig no longer jumping as it dies).
export function legNearHorse(p, x, y, z, thrown = false) {
  if (p.dead && !thrown) return false;
  toHorse(p, x, y, z, HP);
  return Math.abs(HP.x) <= LEG_REACH[0] && HP.z >= -LEG_REACH[1] && HP.z <= LEG_REACH[2];
}
// How near (1: within a leg's reach, 0: well out of it, smoothly between)
// the horse he fell from as horseFrame left it is to a hip at (x, y, z)
// (the world's): a leg of his need go up over it only that much (Agent's
// lowLevel, SkinnedHuman.keepDown). A horse killed under him none: it falls
// away from under his legs (legNearHorse), they come down as he does.
export function legReach(p, x, y, z) {
  if (p.dead) return 0;
  toHorse(p, x, y, z, HP);
  const out = Math.hypot(Math.max(0, Math.abs(HP.x) - LEG_NEAR[0]) / LEG_NEAR[3], Math.max(0, -LEG_NEAR[1] - HP.z, HP.z - LEG_NEAR[2]) / LEG_NEAR[4]);
  return 1 - smooth(0, 1, out);
}
// (legReach: a hip within [0] m to the horse's side and from [1] behind its
// middle to [2] ahead of it is within a leg's reach of it; [3] m farther to
// its side, or [4] m farther along it, out of it: the horse running on
// leaves him faster than he leaves it sideways, and a leg comes down no
// faster than he flies off it)
const LEG_NEAR = [1, 1.9, 1.7, 0.6, 2.4];
// (legOutOfHorse: a hip farther than [0] m to the horse's side, [1] behind
// its middle or [2] ahead of it is out of a leg's reach of it; the turn in
// up to LEG_STEPS steps of at most LEG_STEP_MOST rad, none for a piece less
// than LEG_DEEP m in a part; none either where the point of the leg in it
// is within LEG_NEAR_HIP m of the hip (turning the leg moves it hardly at
// all); where the way out of the part runs along the leg (its sine to the
// leg under LEG_SQUARE: a turn that way would hardly move it), to the
// horse's side instead)
const LEG_REACH = [1.5, 2.4, 2.3];
const LEG_STEPS = 4;
const LEG_STEP_MOST = 0.5;
const LEG_DEEP = 1e-4;
const LEG_NEAR_HIP = 0.05;
const LEG_SQUARE = 0.2;

// The fall of a rider killed in the saddle, planned (into the plan `p`):
// `r` { x, z: his horse's place as he dies; yaw, speed: its heading and
// speed; id: his; fromX, fromZ: where the blow came from (NaN: from
// nowhere); dead: 1 if the horse died under him (it falls to fallDir: only
// tests ask it now; a horse killed under a living rider throws him,
// Agent.killHorse, planThrow, so Agent.die hands this a living one) }; the
// battle's terrain and its trees, rocks (obstaclesNear), dead horses
// (deadHorses) and bodies lying (corpses: their lieAt, as each was worked
// out to lie as he died). Returns p.
export function planSaddleFall(p, r, terrain, battle) {
  const fx = Math.sin(r.yaw);
  const fz = Math.cos(r.yaw);
  const hash = hashOf(r.id);
  const ax = r.x - r.fromX;
  const az = r.z - r.fromZ;
  const al = Math.hypot(ax, az);
  const away = Number.isFinite(al) && al > 1e-3;
  let n;
  let f;
  if (away) {
    // away from the blow; it came from ahead (its way against the horse's
    // within frontAngle[0]) .. from the side or behind
    n = ax * fz - az * fx >= 0 ? 1 : -1;
    const ahead = Math.acos(Math.max(-1, Math.min(1, -(ax * fx + az * fz) / al)));
    f = FALL.front + (FALL.side - FALL.front) * smooth(FALL.frontAngle[0], FALL.frontAngle[1], ahead);
  } else {
    n = hash & 1 ? 1 : -1;
    f = FALL.side;
  }
  // (a horse killed under him falls to its fallDir side: he goes the other
  // way first, off its back as it goes down)
  if (r.dead) n = r.fallDir || 1;
  p.on = true;
  p.thrown = 0;
  p.t0 = 0;
  p.hd = 0;
  p.ht = 0;
  p.hturn = 0;
  p.n = n;
  p.f = f;
  p.u0 = FALL.across[0] + (((hash >>> 16) & 255) / 255) * (FALL.across[1] - FALL.across[0]);
  p.vf0 = Math.min(f * Math.max(0, r.speed), FALL.fwdMost);
  p.x0 = r.x;
  p.z0 = r.z;
  p.y0 = terrain.heightAt(r.x, r.z) + FALL.saddle;
  p.fx = fx;
  p.fz = fz;
  p.hx = r.x;
  p.hz = r.z;
  p.hv0 = r.speed;
  p.dead = r.dead ? 1 : 0;
  p.fallDir = r.fallDir || 1;
  horseStop(p, terrain);
  horseFrames(p, terrain);
  // what is near (once)
  const obs = NEAR.obstacles;
  obs.length = 0;
  if (battle.obstaclesNear) {
    const list = battle.obstaclesNear(r.x, r.z, FALL.near);
    for (let i = 0; i < list.length; i++) obs.push(list[i]);
  }
  const dead = NEAR.dead;
  dead.length = 0;
  NEAR.own = r.horse || null;
  const all = battle.deadHorses || [];
  for (let i = 0; i < all.length; i++) {
    const h = all[i];
    if (Math.hypot(h.pos.x - r.x, h.pos.z - r.z) < FALL.near + DEAD_REACH) dead.push(h);
  }
  // (the bodies lying: their points as each will lie, Agent.lieAt; near by
  // the one at their pelvis, BODY_PELVIS, and their reach from it)
  const bodies = NEAR.bodies;
  bodies.length = 0;
  const corpses = battle.corpses || [];
  for (let i = 0; i < corpses.length; i++) {
    const c = corpses[i];
    const pts = c.lieAt;
    if (c.disposed || !pts || pts.length < 2 * BODY_PELVIS + 2) continue;
    if (Math.hypot(pts[2 * BODY_PELVIS] - r.x, pts[2 * BODY_PELVIS + 1] - r.z) < FALL.near + BODY_REACH) bodies.push(pts);
  }
  searchLanding(p, terrain);
  obs.length = 0;
  dead.length = 0;
  bodies.length = 0;
  NEAR.own = null;
  return p;
}

// ---- a horse killed under a living rider, and the rider thrown (step 5,
// docs/soldiers-plan.md "Кінь гине під живим вершником") ----

// A horse killed under a living rider (Battle.addCorpseHorse,
// planHorseSlide): at speed it slides on along its way (back, a horse
// backing) braking evenly from its speed to rest (slideAt), DEAD.per m for
// each m/s of it, at most DEAD.most m; shorter, as far as keeps its body as
// it will lie (DEAD_ACROSS, DEAD_ALONG, on the side it falls to) DEAD.clear m
// off every tree's and rock's trunk and on ground he could walk on (no map
// edge or bank under its corners), looked at every DEAD.step m. Never a stop
// dead: a slide cut short brakes harder, but over DEAD.least s at the least
// (|v| DEAD.least / 2 m), on as far as that over ground it could walk on
// even where a trunk is in its way (it runs into the tree and lies against
// it: a horse at speed is not stopped by a tree in a frame, and he is
// thrown on at its speed then). Where that leaves its body as it will lie in
// less room among the trunks than where it died (in a trunk where it died
// clear of them; corners over ground it could not walk on), it swings round
// as it falls onto its side, from DEAD.turnAt[0] s (he has left its saddle)
// to [1] s (it is down), eased (slideTurn): by the least turn of turnStep
// rad at a time, up to turnMost, that lies it in as much room as where it
// died, or else in the most room (h.slideTurn; h.yaw is then the way it
// lies, h.slideYaw the way it slides). It lies where its slide ends from
// its death on (h.pos: the place the falls of others look at). Its rig eased
// from as it was last shown over DEAD.blend s (horse.js fall,
// Battle.updateHorses: the procedural one up DEAD.lowUp m on its barrel as
// it rolls over, LOW_DEAD).
// At speed it drops its head as it slides (deadPitch): DEAD.pitch rad, all
// of it from DEAD.pitchSpeed[1] m/s, none under [0]; from pitchAt[0] to [1]
// s (as he leaves its saddle, out of his legs' way), gone again from [2] to
// [3] s (the realistic horse its neck, horse.js fall; the
// procedural one its body pitched nose down about its hind hips (lowHips:
// up and along its body, m), its forelegs folded back as far again
// (lowFold of it): Battle.updateHorses). The procedural one is up on the
// ground under its barrel (its middle lowBarrel m out from its root as it
// lies: lowDeadLift).
export const DEAD = { per: 0.4, most: 6, step: 0.25, least: 0.25, clear: 0.1, turnAt: [0.15, 0.55], turnStep: 0.1, turnMost: 1.4, blend: 0.2, rate: FALL_RATE, up: DEAD_UP, lowUp: -LOW_DEAD[0], pitch: 0.25, pitchSpeed: [2, 8], pitchAt: [0.12, 0.4, 0.5, 0.9], lowHips: [1.1, -0.58], lowFold: 2.2, lowBarrel: 1.3 };

// (the turns tried, turnStep at a time up to turnMost: their size, cos, sin)
const TURNS = (() => {
  const th = [];
  for (let a = DEAD.turnStep; a <= DEAD.turnMost + 1e-9; a += DEAD.turnStep) th.push(a);
  return { n: th.length, th, c: th.map(Math.cos), s: th.map(Math.sin) };
})();

// How far (rad) a horse killed under a living rider has swung round from
// the way it slides (`turn`: its h.slideTurn) `t` s after it died.
export function slideTurn(turn, t) {
  return turn ? turn * smooth(DEAD.turnAt[0], DEAD.turnAt[1], t) : 0;
}

// How long after it died a horse killed under a living rider (`h`) has
// done all it does as it falls (s): its slide, its rig eased from its last
// living pose (DEAD.blend), its head up again (dropped at speed:
// DEAD.pitchAt[3]) and its swing round (DEAD.turnAt[1]): Battle.updateHorses,
// horse.js poses it no more after.
export function deadSettledAt(h) {
  return Math.max(h.slideT, DEAD.blend, Math.abs(h.speed0) > DEAD.pitchSpeed[0] ? DEAD.pitchAt[3] : 0, h.slideTurn ? DEAD.turnAt[1] : 0);
}

// How far (rad) a horse killed at `v` m/s has its head dropped `t` s after
// (DEAD.pitch: the pose's; horseFrame's for the procedural one).
export function deadPitch(v, t) {
  const P = DEAD.pitchAt;
  return DEAD.pitch * smooth(DEAD.pitchSpeed[0], DEAD.pitchSpeed[1], Math.abs(v)) * smooth(P[0], P[1], t) * (1 - smooth(P[2], P[3], t));
}

// How far (m) the procedural dead horse whose root is at (x, z) on the
// ground, its way (fx, fz), falling to `fallDir`, `e` of the way over,
// is lifted so that its barrel is no lower over the ground under it than
// over the ground under its root: on a slope it lies up on the higher side.
export function lowDeadLift(terrain, x, z, fx, fz, fallDir, e) {
  if (e <= 0) return 0;
  const bx = -Math.sin((fallDir * Math.PI * e) / 2) * DEAD.lowBarrel;
  return Math.max(0, terrain.heightAt(x + fz * bx, z - fx * bx) - terrain.heightAt(x, z)) * e;
}

// How far (m, signed as d) a slide of d m braking evenly to rest in T s has
// gone t s into it.
export function slideAt(d, T, t) {
  if (!d || !(T > 0)) return 0;
  const x = t >= T ? 1 : t <= 0 ? 0 : t / T;
  return d * x * (2 - x);
}

// (trees and rocks within reach of a horse's slide, m past its length: its
// body's reach as it lies, DEAD.clear, and a big rock's radius)
const SLIDE_NEAR = DEAD_REACH + 3;

// Where a horse killed under a living rider slides to and lies (into it:
// h.x0, h.z0 where it died, h.speed0 its speed then, h.slideYaw its way
// then, all set by the caller; its fallDir): h.slideD (m along its way,
// signed), h.slideT (s), h.slideCrush (m of it past where it would stop
// clear of the trunks: into a tree, DEAD.least), h.slideTurn (rad: swung
// round as it falls, slideTurn), h.slideShort (m of room it lies in less
// than where it died, the turn taken: 0 none), h.yaw (the way it lies),
// h.pos (where it lies, y on the ground), h.speed 0. The same again with
// its fallDir flipped (planThrow): it reads nothing it writes.
export function planHorseSlide(h, terrain, battle, walked = false) {
  const v = h.speed0;
  const W = walked ? SLIDE_WALK : slideWalk(h, h.fallDir || 1, terrain, battle);
  const { fx, fz, dir, least, obs } = W;
  const fd = h.fallDir || 1;
  const d = W.d;
  const clear = W.clear;
  const px = W.px;
  const pz = W.pz;
  let turn = 0;
  let short = 0;
  // driven on past where it stops clear: swung round as it falls, by the
  // least turn that lies it in as much room as where it died (the side
  // with more room first), else the one with the most room
  if (d > clear + 1e-9) {
    let best = deadRoom(px, pz, fx, fz, fd, terrain, obs);
    if (!(best >= least - 1e-9)) {
      const best0 = best;
      let most = 0;
      const n = turnNear(px, pz, obs);
      for (let k = 0; k < TURNS.n && !(best >= least - 1e-9); k++) {
        const th = TURNS.th[k];
        const c = TURNS.c[k];
        const sn = TURNS.s[k];
        for (let sg = -1; sg <= 1; sg += 2) {
          // (its room from the trunks first, as far as it could be more
          // than the best yet: its corners looked at only where it is)
          const tx = fx * c + sg * fz * sn;
          const tz = fz * c - sg * fx * sn;
          const r = turnRoom(px, pz, tx, tz, fd, n, best + 1e-9);
          if (r > best + 1e-9 && deadCorners(px, pz, tx, tz, fd, terrain)) {
            best = r;
            most = sg * th;
          }
        }
      }
      // (no turn for no more room)
      if (best > best0 + 1e-9) turn = most;
      else best = best0;
    }
    short = best >= least - 1e-9 ? 0 : best === -Infinity ? Infinity : least - best;
  }
  W.obs = NONE;
  h.slideD = dir * d;
  h.slideT = d > 0 ? (2 * d) / Math.abs(v) : 0;
  h.slideCrush = d - clear;
  h.slideTurn = turn;
  h.slideShort = short;
  h.yaw = h.slideYaw + turn;
  h.pos.x = h.x0 + fx * h.slideD;
  h.pos.z = h.z0 + fz * h.slideD;
  h.pos.y = terrain.heightAt(h.pos.x, h.pos.z);
  h.speed = 0;
  return h;
}

// (how far that slide falling to `fd` goes, into SLIDE_WALK (nothing of
// `h` written): as far along its way as leaves its body in as much room
// among the trunks as where it died (least: no more than 0) and on ground
// it could walk on (clear, m), then on to its least braking over ground it
// could walk on (d, m; px, pz where it ends); its way (fx, fz, dir), the
// trunks near (obs))
const SLIDE_WALK = { d: 0, clear: 0, px: 0, pz: 0, least: 0, fx: 0, fz: 0, dir: 1, obs: NONE };
function slideWalk(h, fd, terrain, battle) {
  const W = SLIDE_WALK;
  const v = h.speed0;
  const fx = Math.sin(h.slideYaw);
  const fz = Math.cos(h.slideYaw);
  const dir = v < 0 ? -1 : 1;
  const want = Math.min(DEAD.per * Math.abs(v), DEAD.most);
  let d = 0;
  let clear = 0;
  let least = 0;
  let obs = NONE;
  let px = h.x0;
  let pz = h.z0;
  if (want > 0) {
    const cx = h.x0 + (fx * dir * want) / 2;
    const cz = h.z0 + (fz * dir * want) / 2;
    obs = battle && battle.obstaclesNear ? battle.obstaclesNear(cx, cz, want / 2 + SLIDE_NEAR) : NONE;
    // (no nearer a trunk than where it died, if that is too near already)
    least = Math.min(0, deadRoom(h.x0, h.z0, fx, fz, fd, terrain, obs));
    const n = Math.ceil(want / DEAD.step - 1e-9);
    for (let i = 1; i <= n; i++) {
      const dd = Math.min(want, i * DEAD.step);
      const x = h.x0 + fx * dir * dd;
      const z = h.z0 + fz * dir * dd;
      if (!terrain.walkable(px, pz, x, z) || !(deadRoom(x, z, fx, fz, fd, terrain, obs) >= least - 1e-9)) break;
      d = dd;
      px = x;
      pz = z;
    }
    // (braking over DEAD.least s at the least: on over ground it could walk
    // on, trunks or not)
    const brake = Math.min(want, (Math.abs(v) * DEAD.least) / 2);
    clear = d;
    while (d < brake - 1e-9) {
      const dd = Math.min(brake, d + DEAD.step);
      const x = h.x0 + fx * dir * dd;
      const z = h.z0 + fz * dir * dd;
      if (!terrain.walkable(px, pz, x, z)) break;
      d = dd;
      px = x;
      pz = z;
    }
  }
  W.d = d;
  W.clear = clear;
  W.px = px;
  W.pz = pz;
  W.least = least;
  W.fx = fx;
  W.fz = fz;
  W.dir = dir;
  W.obs = obs;
  return W;
}

// (how far past where it stops clear that slide falling to `fd` is driven
// into a tree (m: planHorseSlide's slideCrush), nothing of `h` written; its
// walk kept in SLIDE_WALK for planHorseSlide `walked`)
function slideCrushOf(h, fd, terrain, battle) {
  const W = slideWalk(h, fd, terrain, battle);
  return W.d - W.clear;
}

// (the room a dead horse lying at (x, z), its way (fx, fz), on its fallDir
// side `fd`, has from the trunks `obs`: its body's least distance from them
// less their radius and DEAD.clear (m); -Infinity: a corner of it not on
// ground he could walk on from its middle)
function deadRoom(x, z, fx, fz, fd, terrain, obs) {
  return deadCorners(x, z, fx, fz, fd, terrain) ? trunkRoom(x, z, fx, fz, fd, obs) : -Infinity;
}
// (whether all four corners of that body are on ground he could walk on from
// its middle)
function deadCorners(x, z, fx, fz, fd, terrain) {
  const ca = fd * DEAD_ACROSS[0];
  for (let k = 0; k < 4; k++) {
    const lat = ca + (k & 1 ? DEAD_ACROSS[1] : -DEAD_ACROSS[1]);
    const alg = DEAD_ALONG[0] + (k & 2 ? DEAD_ALONG[1] : -DEAD_ALONG[1]);
    if (!terrain.walkable(x, z, x + lat * fz + alg * fx, z - lat * fx + alg * fz)) return false;
  }
  return true;
}
// (the trunks `obs` by the least room each could leave that body lying at
// (x, z) whichever way it points (its box reaches DEAD_REACH m from its
// place at most, and a trunk inside it is no deeper than DEAD_ACROSS[1]),
// nearest first: into TURN_OBS, TURN_LB; how many. As last time where
// that was the same place among the same trunks (TURN_AT, TURN_SRC: the
// other side of the same slide, planThrow))
const TURN_OBS = [];
const TURN_SRC = [];
const TURN_AT = { x: NaN, z: NaN };
let TURN_LB = new Float64Array(16);
function turnNear(x, z, obs) {
  const n = obs.length;
  if (x === TURN_AT.x && z === TURN_AT.z && n === TURN_SRC.length) {
    let same = true;
    for (let i = 0; i < n && same; i++) same = obs[i] === TURN_SRC[i];
    if (same) return n;
  }
  TURN_AT.x = x;
  TURN_AT.z = z;
  TURN_SRC.length = n;
  for (let i = 0; i < n; i++) TURN_SRC[i] = obs[i];
  if (TURN_LB.length < n) TURN_LB = new Float64Array(2 * n);
  TURN_OBS.length = n;
  for (let i = 0; i < n; i++) {
    const o = obs[i];
    const lb = Math.max(Math.hypot(o.x - x, o.z - z) - DEAD_REACH, -DEAD_ACROSS[1]) - o.r - DEAD.clear - 1e-9;
    let j = i;
    while (j > 0 && TURN_LB[j - 1] > lb) {
      TURN_LB[j] = TURN_LB[j - 1];
      TURN_OBS[j] = TURN_OBS[j - 1];
      j--;
    }
    TURN_LB[j] = lb;
    TURN_OBS[j] = o;
  }
  return n;
}
// (trunkRoom over those, nearest first: done once the rest could leave no
// less, or once it is no more than `floor`, when it is no matter how much
// less)
function turnRoom(x, z, fx, fz, fd, n, floor) {
  const ca = fd * DEAD_ACROSS[0];
  let room = Infinity;
  for (let j = 0; j < n && TURN_LB[j] < room; j++) {
    room = Math.min(room, trunkGap(TURN_OBS[j], x, z, fx, fz, ca));
    if (room <= floor) return room;
  }
  return room;
}
// (and its room from the trunks alone)
function trunkRoom(x, z, fx, fz, fd, obs) {
  const ca = fd * DEAD_ACROSS[0];
  let room = Infinity;
  for (let j = 0; j < obs.length; j++) room = Math.min(room, trunkGap(obs[j], x, z, fx, fz, ca));
  return room;
}
// (the room the trunk `o` leaves that body (its middle `ca` m across from
// its place): from it to the body's box less its radius and DEAD.clear;
// inside it, as deep as to its nearer edge)
function trunkGap(o, x, z, fx, fz, ca) {
  const rx = o.x - x;
  const rz = o.z - z;
  const lat = Math.abs(rx * fz - rz * fx - ca) - DEAD_ACROSS[1];
  const alg = Math.abs(rx * fx + rz * fz - DEAD_ALONG[0]) - DEAD_ALONG[1];
  const d = lat > 0 || alg > 0 ? Math.hypot(Math.max(0, lat), Math.max(0, alg)) : Math.max(lat, alg);
  return d - o.r - DEAD.clear;
}

// A rider whose horse dies under him (Agent.killHorse; the plan's rule,
// "Скинутий вершник"): helpless THROW.time s at any speed, ended by nothing.
// From THROW.least m/s of the horse (and its speed as he leaves the saddle
// at least slowLeast): in the saddle `saddle` s while it brakes, then over
// its shoulder forward (at its speed then, vf: no more than keeps his path
// within pathMost m) and to the side away from the one it falls to
// (across m/s, by his id) for `air` s, onto his shoulder and side; a roll
// and slide braking hard to rest on his hands and knees by `roll` s more
// (at most slideMost m); up, on `rise` m the way the horse went, by the
// end. Slower (slow: its times): in the saddle slow[0] s, slid off to the
// side onto a knee over slow[1] s (slideOff m: the farther tried after the
// nearer, for room; the horse's forward speed then braking to rest), on it
// for slow[2] s, up by the end. The 5
// hit points of his fall are taken as he lands (tl). His landing (planThrow)
// keeps `aside` m from the horse's way, his body deadClear m off the dead
// horse (his pelvis body m more) as it slides and lies, his rise place
// `trunk` m (past their radius) off trees and rocks, and, where it can, the
// landing, the slide's end and the rise place `living` m off the living
// (past their radius) where they will be then. Once he is up, separation
// (Battle.separate) moves him no more than sepStep m a step for at least
// sepBack s and while he overlaps anyone, at most sepMost s.
export const THROW = {
  time: 1.3,
  least: 4,
  slowLeast: 3.5,
  saddle: 0.1,
  air: 0.4,
  roll: 0.4,
  slow: [0.15, 0.45, 0.3],
  across: [2.6, 2.9],
  slideOff: [1.3, 1.6, 2],
  slideMost: 2.5,
  pathMost: 9,
  aside: 1,
  rise: 0.15,
  kneel: 0.5,
  deadClear: 0.3,
  body: 0.25,
  living: 0.5,
  trunk: 0.41,
  shorter: 0.5,
  sepBack: 0.3,
  sepStep: 0.03,
  sepMost: 1.5,
};
// (the living looked at round where he dies, m: those within it and their
// way over the throw's time)
const LIVING_NEAR = 14;
// (his path looked at in this many points at least and at most from
// leaving the saddle to his hands and knees: FALL.sample m apart where he
// goes fastest)
const THROW_SAMPLES = [6, 32];
// (at most this many ways tried before the last way left)
const THROW_TRIES = 48;
// (the rise place off a trunk: THROW.trunk past its radius)
const THROW_RISE_REACH = 0.41;

// The pelvis' horizontal place (x, z into out) t s into a throw (Agent's
// pos while he is thrown): with the horse in the saddle, in the air, on the
// ground sliding to rest, still on his hands and knees (slow: slid off onto
// his knee), on along `rise` as he gets up; where he is up past the end.
export function throwAt(p, t, out) {
  if (t <= p.ts) {
    const w = slideAt(p.hd, p.ht, t);
    out.x = p.x0 + p.fx * w;
    out.z = p.z0 + p.fz * w;
    return out;
  }
  if (t <= p.tl) {
    const tau = t - p.ts;
    if (p.slow) {
      const T = p.tl - p.ts;
      const x = tau / T;
      const fwd = p.vo * T * x * (1 - x / 2);
      const side = p.uo * x * (2 - x);
      out.x = p.px + p.fx * fwd + p.sx * side;
      out.z = p.pz + p.fz * fwd + p.sz * side;
    } else {
      out.x = p.px + p.vx * tau;
      out.z = p.pz + p.vz * tau;
    }
    return out;
  }
  if (t <= p.te) {
    if (!p.slow && p.hv > 1e-9) {
      const tau = t - p.tl;
      const k = (p.w0 * tau - 0.5 * p.wd * tau * tau) / p.hv;
      out.x = p.lx + p.vx * k;
      out.z = p.lz + p.vz * k;
    } else {
      out.x = p.lx;
      out.z = p.lz;
    }
    return out;
  }
  const s = smooth(p.te, THROW.time, t);
  out.x = p.ex + p.gx * p.rise * s;
  out.z = p.ez + p.gz * p.rise * s;
  return out;
}

// The pelvis' planned height t s into a throw at (x, z) on it (m): in the
// saddle; in the air from the saddle's height as he leaves it, up or down
// at vy, under gravity, to FALL.touch over the ground where he lands, in
// exactly the air's time; on the ground that high (slid off: down to
// THROW.kneel over it as on a knee). The rest of how high it is (on his
// hands and knees, getting up) is the pose's.
export function throwY(p, t, terrain, x, z) {
  if (t <= p.ts) return terrain.heightAt(x, z) + FALL.saddle;
  if (t <= p.tl) {
    const tau = t - p.ts;
    if (p.slow) {
      const k = tau / (p.tl - p.ts);
      return p.ys + (p.yl - p.ys) * k * k;
    }
    return p.ys + p.vy * tau - 0.5 * FALL.g * tau * tau;
  }
  return terrain.heightAt(x, z) + (p.slow ? THROW.kneel : FALL.touch);
}

// (the horse's speed along its way t s after it died: braking evenly over
// its slide)
function horseSpeedAt(p, v0, t) {
  if (!(p.ht > 0) || t >= p.ht) return 0;
  return v0 * (1 - t / p.ht);
}

// (a throw's way shaped into the plan: fast (vf forward, u sideways) or
// slid off (uo sideways, vo forward), to side n; its places and times)
const PT = { x: 0, z: 0 };
function shapeThrow(p, terrain, slow, n, vf, u, uo, vo) {
  p.slow = slow ? 1 : 0;
  p.n = n;
  p.side = n;
  p.sx = p.fz * n;
  p.sz = -p.fx * n;
  if (slow) {
    p.ts = THROW.slow[0];
    p.tl = THROW.slow[0] + THROW.slow[1];
    p.te = p.tl + THROW.slow[2];
  } else {
    p.ts = THROW.saddle;
    p.tl = THROW.saddle + THROW.air;
    p.te = p.tl + THROW.roll;
  }
  const w = slideAt(p.hd, p.ht, p.ts);
  p.px = p.x0 + p.fx * w;
  p.pz = p.z0 + p.fz * w;
  p.ys = terrain.heightAt(p.px, p.pz) + FALL.saddle;
  p.uo = slow ? uo : 0;
  p.vo = slow ? vo : 0;
  p.vf = slow ? vo : vf;
  p.u = slow ? uo : u;
  if (slow) {
    p.vx = 0;
    p.vz = 0;
    p.hv = 0;
    p.w0 = 0;
    p.wd = 0;
    throwAt(p, p.tl, PT);
    p.lx = PT.x;
    p.lz = PT.z;
    p.ex = PT.x;
    p.ez = PT.z;
    p.yl = terrain.heightAt(p.lx, p.lz) + THROW.kneel;
    p.vy = 0;
  } else {
    p.vx = p.fx * vf + p.sx * u;
    p.vz = p.fz * vf + p.sz * u;
    p.hv = Math.hypot(p.vx, p.vz);
    const air = p.tl - p.ts;
    const roll = p.te - p.tl;
    p.lx = p.px + p.vx * air;
    p.lz = p.pz + p.vz * air;
    p.w0 = Math.min(p.hv, (2 * THROW.slideMost) / roll);
    p.wd = p.w0 / roll;
    const d = p.hv > 1e-9 ? (0.5 * p.w0 * roll) / p.hv : 0;
    p.ex = p.lx + p.vx * d;
    p.ez = p.lz + p.vz * d;
    p.yl = terrain.heightAt(p.lx, p.lz) + FALL.touch;
    p.vy = (p.yl - p.ys + 0.5 * FALL.g * air * air) / air;
  }
  p.air = p.tl;
  p.slide = p.te - p.tl;
  p.time = THROW.time;
  const rx = p.ex - p.x0;
  const rz = p.ez - p.z0;
  p.along = rx * p.fx + rz * p.fz;
  p.aside = Math.abs(rx * p.fz - rz * p.fx);
}

// (how long his path is, m: with the horse, in the air or slid off, on the
// ground, getting up)
function throwLength(p) {
  const saddle = Math.abs(slideAt(p.hd, p.ht, p.ts));
  if (p.slow) return saddle + Math.hypot(p.lx - p.px, p.lz - p.pz) + p.rise;
  return saddle + p.hv * (p.tl - p.ts) + Math.hypot(p.ex - p.lx, p.ez - p.lz) + p.rise;
}

// (the speed through the air whose path is `len` m long: saddle, air and
// slide as shapeThrow has them)
function throwSpeedFor(p, len) {
  const saddle = Math.abs(slideAt(p.hd, p.ht, THROW.saddle));
  const rest = len - saddle - THROW.rise;
  const most = (2 * THROW.slideMost) / THROW.roll;
  const k = THROW.air + THROW.roll / 2;
  if (rest <= k * most) return Math.max(0, rest / k);
  return (rest - THROW.slideMost) / THROW.air;
}

// (the trees and rocks, dead horses and bodies lying near, and the living:
// each one's place where it will be at the landing, the slide's end and the
// rise (x, z each), its radius; LIVING_STRIDE numbers each)
const LIVING_STRIDE = 7;
const NEAR_LIVING = [];
const NEAR_AGENTS = [];
const NEAR_BODIES = [];
const LIVING_AT = [THROW.saddle + THROW.air, THROW.saddle + THROW.air + THROW.roll, THROW.time];
const TA = { x: 0, z: 0 };

// (how far a point is from the own horse's body as it lies, sliding to its
// place: its depth with `pad` (m; <= 0 not in it) t s after it died)
const OWN_TURN = { g: 0, c: 1, s: 0 };
function ownDepth(p, x, z, pad, t) {
  const w = slideAt(p.hd, p.ht, t);
  const rx = x - (p.hx + p.fx * w);
  const rz = z - (p.hz + p.fz * w);
  let bx = p.fx;
  let bz = p.fz;
  if (p.hturn) {
    // (its swing's cos and sin kept from the last: the same once it is
    // down, DEAD.turnAt[1])
    const g = slideTurn(p.hturn, t);
    if (g !== OWN_TURN.g) {
      OWN_TURN.g = g;
      OWN_TURN.c = Math.cos(g);
      OWN_TURN.s = Math.sin(g);
    }
    bx = p.fx * OWN_TURN.c + p.fz * OWN_TURN.s;
    bz = p.fz * OWN_TURN.c - p.fx * OWN_TURN.s;
  }
  const ca = p.fallDir * DEAD_ACROSS[0];
  const lat = rx * bz - rz * bx - ca;
  const alg = rx * bx + rz * bz - DEAD_ALONG[0];
  const dx = Math.max(0, Math.abs(lat) - DEAD_ACROSS[1]);
  const dz = Math.max(0, Math.abs(alg) - DEAD_ALONG[1]);
  if (dx > 0 || dz > 0) return pad - Math.hypot(dx, dz);
  return pad + Math.min(DEAD_ACROSS[1] - Math.abs(lat), DEAD_ALONG[1] - Math.abs(alg));
}

// Whether the pelvis keeps out of the dead horse sliding under him, from as
// he leaves the saddle until he lands (horseFrames: the plan's frames): no
// deeper in it than as he left (by HORSE_DEEPER), out of it by HORSE_OUT s
// after. Returns the worst depth that breaks it (m; 0: clear).
function throwClear(p, terrain) {
  const H = HF.f;
  let start = -Infinity;
  for (let i = 0; i < HF.n; i++) {
    const k = i * HF_STRIDE;
    const t = H[k];
    if (t < p.ts - 1e-9) continue;
    if (t > p.tl + 1e-9) break;
    throwAt(p, t, AT);
    const ry = throwY(p, t, terrain, AT.x, AT.z) - H[k + 2];
    const rx = AT.x - H[k + 1];
    const rz = AT.z - H[k + 3];
    const bx = H[k + 8];
    const bz = H[k + 9];
    const x1 = rx * bz - rz * bx;
    const z = rx * bx + rz * bz;
    const ca = H[k + 4];
    const sa = H[k + 5];
    const x = x1 * ca + ry * sa;
    const y = -x1 * sa + ry * ca;
    // (farther from the horse's body than any of it reaches: out of it, as
    // deep as at least BODY_BALL[3] m out, which breaks nothing once he has
    // left the saddle)
    if (start !== -Infinity) {
      const bx = x - BODY_BALL[0];
      const by = y - BODY_BALL[1];
      const bz = z - BODY_BALL[2];
      if (bx * bx + by * by + bz * bz > BODY_BALL[3] * BODY_BALL[3]) continue;
    }
    let depth = -Infinity;
    for (let j = 0; j < HORSE_BODY.length; j++) {
      const c = HORSE_BODY[j];
      const d = PELVIS_R + c[6] - segDist(x, y, z, c);
      if (d > depth) depth = d;
    }
    if (start === -Infinity) start = Math.max(0, depth);
    else if (depth > start + HORSE_DEEPER || (t >= p.ts + HORSE_OUT - 1e-9 && depth > 0)) return depth;
  }
  return 0;
}

// The room a throw shaped has (m; < 0 none; NaN: a step of it not walkable
// or a bump in the air): its limits; the rise place off trees and rocks; room
// to lie at the slide's end (if the fall kills him: lieRoom, bodyRoom);
// at points from the saddle on (THROW_SAMPLES) walkable, the pelvis off trees and
// rocks, off the dead horses lying once on the ground, off his own as it
// slides and lies from the landing on; clear of it in the air (throwClear).
// The rise from the slide's end to where he is up walkable too (no map edge
// or bank on it). `trunks`: the room from trees and rocks alone (the last
// way left; a rise not walkable there is none: p.rise 0).
function throwRoom(p, terrain, trunks = false) {
  if (!trunks) {
    if (throwLength(p) > THROW.pathMost + 1e-9) return -1;
    if (p.slow ? p.aside < THROW.aside - 1e-9 : Math.abs((p.lx - p.x0) * p.fz - (p.lz - p.z0) * p.fx) < THROW.aside - 1e-9) return -1;
  }
  if (p.rise > 0 && !terrain.walkable(p.ex, p.ez, p.ex + p.gx * p.rise, p.ez + p.gz * p.rise)) {
    if (!trunks) return NaN;
    p.rise = 0;
  }
  const obs = throwNear(p);
  let room = Infinity;
  const rx = p.ex + p.gx * p.rise;
  const rz = p.ez + p.gz * p.rise;
  for (let j = 0; j < obs.length; j++) {
    const o = obs[j];
    room = Math.min(room, Math.hypot(rx - o.x, rz - o.z) - o.r - THROW.trunk);
  }
  if (room < 0 && !trunks) return room;
  if (!trunks) {
    room = Math.min(room, lieRoom(p.ex, p.ez, true, obs, 0));
    if (room < 0) return room;
    if (NEAR.bodies.length) {
      // (those lying within reach of where he would lie: their pelvis
      // within his length and theirs, BODY_REACH)
      const near = NEAR_BODIES;
      near.length = 0;
      const all = NEAR.bodies;
      const r = Math.max(HEAD[0], FOOT[3]) + BODY_REACH + FALL.lieClear;
      for (let i = 0; i < all.length; i++) {
        const pts = all[i];
        if (!SEARCH.prefilter || (pts[2 * BODY_PELVIS] - p.ex) ** 2 + (pts[2 * BODY_PELVIS + 1] - p.ez) ** 2 < r * r) near.push(pts);
      }
      if (near.length) {
        const hd = p.slow ? Math.atan2(p.sx, p.sz) : Math.atan2(p.vx, p.vz);
        room = Math.min(room, bodyRoom(p, 0, hd, near));
        if (room < 0) return room;
      }
    }
  }
  let px = p.px;
  let pz = p.pz;
  const dead = NEAR.dead;
  // (as many points as keep them FALL.sample m apart where he goes fastest)
  const fast = p.slow ? Math.hypot(p.lx - p.px, p.lz - p.pz) * 2 : p.hv * (p.te - p.ts);
  const n = Math.max(THROW_SAMPLES[0], Math.min(THROW_SAMPLES[1], Math.ceil(fast / FALL.sample)));
  for (let i = 1; i <= n; i++) {
    const t = p.ts + ((p.te - p.ts) * i) / n;
    throwAt(p, t, AT);
    if (!terrain.walkable(px, pz, AT.x, AT.z)) return NaN;
    const ground = terrain.heightAt(AT.x, AT.z);
    const air = t < p.tl;
    if (air && !p.slow && throwY(p, t, terrain, AT.x, AT.z) < ground + FALL.touch - FALL.bump) return NaN;
    for (let j = 0; j < obs.length; j++) {
      const o = obs[j];
      const d = dist(AT.x - o.x, AT.z - o.z, o.r + FALL.clear, room);
      if (d < room) {
        room = d;
        if (room < 0 && !trunks) return room;
      }
    }
    if (!trunks && !air) {
      for (let j = 0; j < dead.length; j++) {
        const h = dead[j];
        if (h === NEAR.own) continue;
        room = Math.min(room, -deadDepth(h, AT.x, AT.z, FALL.clear));
        if (room < 0) return room;
      }
      room = Math.min(room, -ownDepth(p, AT.x, AT.z, THROW.deadClear + THROW.body, t));
      if (room < 0) return room;
    }
    px = AT.x;
    pz = AT.z;
  }
  if (!trunks && throwClear(p, terrain) > 0) return -1;
  return room;
}

// (the trees and rocks near enough to a throw tried to matter: within its
// box from leaving the saddle to getting up, and the lying ring's reach
// round its end, and their radius (SEARCH.prefilter false: all of them,
// the same plans))
const THROW_REACH = Math.max(FALL.clear, THROW_RISE_REACH, FALL.lieR + FALL.lieClear) + 0.05;
function throwNear(p) {
  if (!SEARCH.prefilter) return NEAR.obstacles;
  const out = NEAR.path;
  out.length = 0;
  const rx = p.ex + p.gx * p.rise;
  const rz = p.ez + p.gz * p.rise;
  const xa = Math.min(p.px, p.lx, p.ex, rx) - THROW_REACH;
  const xb = Math.max(p.px, p.lx, p.ex, rx) + THROW_REACH;
  const za = Math.min(p.pz, p.lz, p.ez, rz) - THROW_REACH;
  const zb = Math.max(p.pz, p.lz, p.ez, rz) + THROW_REACH;
  const obs = NEAR.obstacles;
  for (let j = 0; j < obs.length; j++) {
    const o = obs[j];
    if (o.x > xa - o.r && o.x < xb + o.r && o.z > za - o.r && o.z < zb + o.r) out.push(o);
  }
  return out;
}

// (whether the landing, the slide's end and the rise place each keep
// THROW.living m off the living (past their radius) where they will be)
function livingClear(p) {
  const L = NEAR_LIVING;
  const rx = p.ex + p.gx * p.rise;
  const rz = p.ez + p.gz * p.rise;
  for (let i = 0; i < L.length; i += LIVING_STRIDE) {
    const r = L[i + 6] + THROW.living;
    const r2 = r * r;
    if ((p.lx - L[i]) ** 2 + (p.lz - L[i + 1]) ** 2 < r2) return false;
    if ((p.ex - L[i + 2]) ** 2 + (p.ez - L[i + 3]) ** 2 < r2) return false;
    if ((rx - L[i + 4]) ** 2 + (rz - L[i + 5]) ** 2 < r2) return false;
  }
  return true;
}

// (the way taken, or the first with room but by the living: planThrow)
const TW = { found: 0, side: 0, slow: 0, vf: 0, uo: 0, vo: 0, kind: 0, living: 0, best: -Infinity, rise: THROW.rise };
const TW_FIRST = { found: 0, side: 0, slow: 0, vf: 0, uo: 0, vo: 0, kind: 0 };

// (the horse he is thrown from into the plan: its slide and side)
// (each side's frames worked out once in a planThrow and kept: SLIDES.h
// the horse they are for, HF_SIDE[0] fallDir 1, [1] -1)
const HF_SIDE = [{ on: false, f: new Float64Array(HF.f.length) }, { on: false, f: new Float64Array(HF.f.length) }];
function horseOf(p, h, terrain) {
  p.hd = h.slideD;
  p.ht = h.slideT;
  p.hturn = h.slideTurn || 0;
  p.fallDir = h.fallDir || 1;
  const S = HF_SIDE[p.fallDir > 0 ? 0 : 1];
  if (SLIDES.h === h && S.on) {
    HF.n = Math.ceil(THROW_AIR_MOST / FALL.horseStep) + 1;
    HF.f.set(S.f);
    return;
  }
  horseFrames(p, terrain, THROW_AIR_MOST);
  if (SLIDES.h !== h) return;
  S.f.set(HF.f);
  S.on = true;
}
// The search (planHorseSlide, planThrow; and planSaddleFall and overHorse,
// a rider's death in the saddle) run WARM_TIMES times as a battle
// begins (Battle's constructor, once its ground and its trees' grid are
// built): the browser compiles it then, on the battle's own ground and trees
// (its terrain, obstaclesNear: what the search calls in the battle), not at
// the first horse killed under a living rider (or the first rider killed in
// the saddle), where a search not yet
// compiled takes some 0.1-0.3 ms (the first 3 ms). A made-up horse by the
// battle's first tree or rock (or at its middle), a dead horse, a body lying
// and a man of its own about it: it reads the battle's ground and trees and
// writes nothing of it (its own horse, plan and lists; no random number,
// nothing of three.js), once a page.
const WARM_TIMES = 120;
let warmed = false;
export function warmThrow(battle, times = WARM_TIMES) {
  if (warmed) return;
  warmed = true;
  const terrain = battle.terrain;
  const obs = terrain.obstacles;
  const cx = obs && obs.length ? obs[0].x - 3 : 0;
  const cz = obs && obs.length ? obs[0].z - 5 : 0;
  const dead = [{ pos: { x: cx + 3.5, y: 0, z: cz + 3 }, yaw: 1, fallDir: 1 }];
  const pts = new Float64Array(2 * BODY_PELVIS + 12);
  for (let i = 0; i < pts.length; i += 2) {
    pts[i] = cx - 3 + 0.1 * i;
    pts[i + 1] = cz + 5 + 0.05 * i;
  }
  const corpses = [{ lieAt: pts, disposed: false }];
  const living = [{ alive: true, id: -2, pos: { x: cx + 1.2, y: 0, z: cz + 7 }, vel: { x: 0.5, y: 0, z: 0 }, radius: 0.36, throwPlan: null }];
  // (the battle seen through: its trees as it has them, the rest its own)
  const view = Object.create(battle);
  view.deadHorses = dead;
  view.corpses = corpses;
  view.nearby = (x, z, r, out) => {
    out.length = 0;
    out.push(living[0]);
    return out;
  };
  const p = fallPlan();
  const h = { pos: { x: cx, y: 0, z: cz }, yaw: 0, speed: 0, fallDir: 1, x0: cx, z0: cz, speed0: 0, slideYaw: 0, slideD: 0, slideT: 0, slideCrush: 0, slideTurn: 0, slideShort: 0 };
  for (let i = 0; i < times; i++) {
    const v = WARM_SPEEDS[i % WARM_SPEEDS.length];
    h.slideYaw = 0.3 * (i % 7) - 0.9;
    h.yaw = h.slideYaw;
    h.fallDir = i & 1 ? 1 : -1;
    h.speed0 = v;
    // (every third one dying WARM_AHEAD m short of the tree, its slide
    // driven into it: the swing round looked for too)
    const near = i % 3 === 0 && obs && obs.length;
    const x = near ? obs[0].x - Math.sin(h.slideYaw) * WARM_AHEAD : cx;
    const z = near ? obs[0].z - Math.cos(h.slideYaw) * WARM_AHEAD : cz;
    h.x0 = x;
    h.z0 = z;
    h.pos.x = x;
    h.pos.z = z;
    planHorseSlide(h, terrain, view);
    planThrow(p, { x, z, yaw: h.slideYaw, speed: v, id: -1 - i, horse: h, at: 0 }, terrain, view);
  }
  // (and the fall of a rider killed in the saddle, Agent.die: its path and
  // place, struck from either side, and how fast he is thrown up over the
  // horse's back as his body is drawn, the realistic horse's and the
  // procedural one's: Agent.lieLayout)
  const balls = new Float64Array(BALL * 6);
  for (let k = 0; k < 6; k++) {
    balls[BALL * k] = 0.1 * (k - 2);
    balls[BALL * k + 1] = 0.05 * k;
    balls[BALL * k + 3] = 0.12;
    balls[BALL * k + 4] = 0xff;
  }
  for (let i = 0; i < times; i++) {
    const v = WARM_SPEEDS[i % WARM_SPEEDS.length];
    const yaw = 0.3 * (i % 7) - 0.9;
    const near = i % 3 === 0 && obs && obs.length;
    const x = near ? obs[0].x - Math.sin(yaw) * WARM_AHEAD : cx;
    const z = near ? obs[0].z - Math.cos(yaw) * WARM_AHEAD : cz;
    const side = i & 1 ? 1 : -1;
    h.pos.x = x;
    h.pos.z = z;
    h.yaw = yaw;
    h.speed = v;
    planSaddleFall(p, { x, z, yaw, speed: v, id: -1 - i, fromX: x + side * Math.cos(yaw), fromZ: z - side * Math.sin(yaw), dead: 0, fallDir: 1, horse: h }, terrain, view);
    overHorse(p, terrain, i & 1 ? LOW_HORSE_BACK : HORSE_BACK, balls, 0.1, 0.9, 0.2);
  }
}
const WARM_AHEAD = 2.4;
const WARM_SPEEDS = [12, 6, 3, 14, 9, 0];

// (the latest a thrown rider lands, s: throwClear looks no further)
const THROW_AIR_MOST = Math.max(THROW.saddle + THROW.air, THROW.slow[0] + THROW.slow[1]);

// (a way tried: shaped, with room, off the living; TW, TW_FIRST)
function tryThrow(p, terrain, h, side, slow, vf, u, uo, vo, kind) {
  p.tries++;
  shapeThrow(p, terrain, slow, h.fallDir || 1, vf, u, uo, vo);
  // (the living first: cheap, and once a way with room is found, one by
  // them is no better)
  const living = livingClear(p);
  if (!living && TW_FIRST.found) return false;
  const room = throwRoom(p, terrain);
  if (!(room >= 0)) return false;
  const W = living ? TW : TW_FIRST;
  W.found = 1;
  W.side = side;
  W.slow = slow;
  W.vf = vf;
  W.uo = uo;
  W.vo = vo;
  W.kind = kind;
  return living;
}

// (the last way left cut (planThrow, cutThrow): of those cut the one kept,
// its room from trees and rocks (none past 0), how far it ends to the side
// of the horse's way (aside), its share of the slide (uo, vo) and its rise)
const TW_CUT = { room: -Infinity, aside: -Infinity, side: 0, uo: 0, vo: 0, rise: 0 };

// (a way slid off (uo to the side, vo forward, to side n) with a step of it
// not walkable (throwRoom NaN: a map's corner or edge, a bank), cut where he
// can walk to: its forward slide (vo) cut first, by halvings, to the most of
// it that is walkable all the way, the sideways one kept whole (off the
// horse's way, and off his dead horse, as far as it goes: the horse slides
// on ahead); with none of that walkable even with no forward slide (a map's
// corner), the sideways one cut so too, none of it at the least (slid off
// where he leaves the saddle, on his horse's slide: walkable); his rise none
// where it is not walkable (throwRoom's `trunks`). Kept in TW_CUT where it
// has more room from trees and rocks than the one kept, none past 0 (its
// rise place clear of them: Battle.collideObstacles pushes him out of one,
// over the edge from a rock by it), or as much and ends farther to the side
// of the horse's way (off his dead horse: it lies to the other side))
function cutThrow(p, terrain, side, n, uo, vo) {
  // (the sideways slide whole with none forward walkable: the forward one
  // cut; else the sideways one, with none forward)
  const whole = cutWalks(p, terrain, n, uo, 0);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < CUT_HALVES; i++) {
    const mid = (lo + hi) / 2;
    if (whole ? cutWalks(p, terrain, n, uo, vo * mid) : cutWalks(p, terrain, n, uo * mid, 0)) lo = mid;
    else hi = mid;
  }
  const cu = whole ? uo : uo * lo;
  const cv = whole ? vo * lo : 0;
  // (the way cut, and its rise)
  p.tries++;
  p.rise = THROW.rise;
  shapeThrow(p, terrain, 1, n, 0, 0, cu, cv);
  const r = throwRoom(p, terrain, true);
  // (none past 0; not walkable even cut to nothing (where he left the saddle
  // off it already): the least)
  const room = r >= 0 ? 0 : r < 0 ? r : -Infinity;
  const C = TW_CUT;
  if (room > C.room + 1e-9 || (room >= C.room - 1e-9 && p.aside > C.aside + 1e-9)) {
    C.room = room;
    C.aside = p.aside;
    C.side = side;
    C.uo = cu;
    C.vo = cv;
    C.rise = p.rise;
  }
}

// (cutThrow: whether the way slid off uo to the side and vo forward, to side
// n, is walkable all the way: shaped, a try)
function cutWalks(p, terrain, n, uo, vo) {
  p.tries++;
  p.rise = THROW.rise;
  shapeThrow(p, terrain, 1, n, 0, 0, uo, vo);
  return !Number.isNaN(throwRoom(p, terrain, true));
}

// A rider thrown as his horse dies under him, planned (into the plan `p`):
// `r` { x, z: his horse's place as it dies (his own); yaw, speed: its heading
// and speed; id: his; horse: it (its slide planned, Battle.addCorpseHorse:
// its fallDir the side he goes to; flipped, its slide planned again, when
// only the other side has room for him); at: the battle's time }; the
// battle's terrain and its trees, rocks, dead horses, bodies lying and the
// living (nearby). The ways tried in turn: over its shoulder at full speed,
// shorter (THROW.shorter m at a time, down to slowLeast m/s), slid off
// (THROW.slideOff, FALL.slideOn); the same on the other side; the first
// with room taken, off the living where one is; else, of those slid off,
// the one with most room from trees and rocks; with none of them on ground
// he could walk on all the way (a map's corner or edge), cut where he can
// walk to (cutThrow). From the simulation's state alone, no random number.
// Returns p.
export function planThrow(p, r, terrain, battle) {
  const h = r.horse;
  const v0 = r.speed;
  p.on = true;
  p.thrown = 1;
  p.at = r.at || 0;
  p.t0 = 0;
  p.now = 0;
  p.hit = 0;
  p.tries = 0;
  p.flip = 0;
  p.living = 0;
  p.kind = KIND.thrownLast;
  p.dead = 1;
  p.hx = r.x;
  p.hz = r.z;
  p.hv0 = v0;
  p.hStop = Infinity;
  p.x0 = r.x;
  p.z0 = r.z;
  p.y0 = terrain.heightAt(r.x, r.z) + FALL.saddle;
  p.fx = Math.sin(r.yaw);
  p.fz = Math.cos(r.yaw);
  p.gx = p.fx;
  p.gz = p.fz;
  p.rise = THROW.rise;
  p.back = 0;
  p.head = 0;
  p.f = 1;
  p.vf0 = 0;
  p.u0 = 0;
  p.ease = 0;
  p.pitch = smooth(2, 8, Math.abs(v0));
  const hash = hashOf(r.id);
  const u = THROW.across[0] + (((hash >>> 16) & 255) / 255) * (THROW.across[1] - THROW.across[0]);
  // what is near (once): trees and rocks, dead horses (his own too: its
  // place as it will lie), bodies lying, the living where they will be
  const reach = Math.min(DEAD.most, Math.abs(v0)) + THROW.pathMost;
  const obs = NEAR.obstacles;
  obs.length = 0;
  if (battle.obstaclesNear) {
    const list = battle.obstaclesNear(r.x + p.fx * reach * 0.5, r.z + p.fz * reach * 0.5, reach * 0.5 + 4);
    for (let i = 0; i < list.length; i++) obs.push(list[i]);
  }
  const dead = NEAR.dead;
  dead.length = 0;
  NEAR.own = h;
  const all = battle.deadHorses || [];
  for (let i = 0; i < all.length; i++) {
    const d = all[i];
    if (Math.hypot(d.pos.x - r.x, d.pos.z - r.z) < reach + DEAD_REACH + 2) dead.push(d);
  }
  const bodies = NEAR.bodies;
  bodies.length = 0;
  const corpses = battle.corpses || [];
  for (let i = 0; i < corpses.length; i++) {
    const c = corpses[i];
    const pts = c.lieAt;
    if (c.disposed || !pts || pts.length < 2 * BODY_PELVIS + 2) continue;
    if (Math.hypot(pts[2 * BODY_PELVIS] - r.x, pts[2 * BODY_PELVIS + 1] - r.z) < reach + BODY_REACH + 2) bodies.push(pts);
  }
  const L = NEAR_LIVING;
  L.length = 0;
  if (battle.nearby) {
    const near = battle.nearby(r.x, r.z, LIVING_NEAR, NEAR_AGENTS);
    for (let i = 0; i < near.length; i++) {
      const a = near[i];
      if (!a.alive || a.id === r.id) continue;
      const tp = a.throwPlan;
      if (tp && tp.on) {
        // (another thrown: where his throw has him then)
        const t = tp.now;
        for (let k = 0; k < 3; k++) {
          throwAt(tp, Math.min(THROW.time, t + LIVING_AT[k]), TA);
          L.push(TA.x, TA.z);
        }
      } else {
        const vx = a.vel ? a.vel.x : 0;
        const vz = a.vel ? a.vel.z : 0;
        for (let k = 0; k < 3; k++) L.push(a.pos.x + vx * LIVING_AT[k], a.pos.z + vz * LIVING_AT[k]);
      }
      L.push(a.radius || 0.36);
    }
    near.length = 0;
  }
  TW.found = 0;
  TW.rise = THROW.rise;
  TW_FIRST.found = 0;
  // (the side drawn first; the other first where the horse lies in more
  // room there, or as much and is driven less far into a tree (DEAD.least);
  // each side's slide planned once: slideFor)
  const drawn = h.fallDir || 1;
  slideKeep(h, drawn);
  let n0 = drawn;
  // (the other side's swing looked for only where it could win: with its
  // drawn side lying in as much room as where it died already, only by
  // being driven less far)
  if (h.slideCrush > 0) {
    const crush = h.slideCrush;
    const short = h.slideShort;
    const other = slideCrushOf(h, -drawn, terrain, battle);
    if (short > 0 || other < crush - 1e-9) {
      slideFor(h, -drawn, terrain, battle, true);
      if (h.slideShort < short - 1e-9 || (!(h.slideShort > short + 1e-9) && h.slideCrush < crush - 1e-9)) n0 = -drawn;
      else slideFor(h, drawn, terrain, battle);
    }
    SLIDE_WALK.obs = NONE;
  }
  for (let side = 0; side < 2 && !TW.found && p.tries < THROW_TRIES; side++) {
    if (side) slideFor(h, -n0, terrain, battle);
    horseOf(p, h, terrain);
    const vh = horseSpeedAt(p, v0, THROW.saddle);
    if (Math.abs(v0) >= THROW.least && vh >= THROW.slowLeast) {
      // over its shoulder: at its speed then, within pathMost; shorter
      const most = throwSpeedFor(p, THROW.pathMost);
      let V = Math.min(Math.hypot(vh, u), most);
      let vf = Math.sqrt(Math.max(0, V * V - u * u));
      let kind = KIND.thrown;
      let len = 0;
      while (vf >= THROW.slowLeast - 1e-9 && !TW.found && p.tries < THROW_TRIES) {
        if (tryThrow(p, terrain, h, side, 0, vf, u, 0, 0, kind)) break;
        if (!len) len = throwLength(p);
        len -= THROW.shorter;
        V = throwSpeedFor(p, len);
        vf = Math.sqrt(Math.max(0, V * V - u * u));
        kind = KIND.thrownShorter;
      }
    }
    // slid off it onto a knee
    const vs = horseSpeedAt(p, v0, THROW.slow[0]);
    const kind = Math.abs(v0) >= THROW.least ? KIND.thrownOff : KIND.thrownSlow;
    for (let v = 0; v < FALL.slideOn.length && !TW.found && p.tries < THROW_TRIES; v++) {
      for (let k = 0; k < THROW.slideOff.length && !TW.found; k++) {
        if (tryThrow(p, terrain, h, side, 1, 0, 0, THROW.slideOff[k], vs + FALL.slideOn[v], kind)) break;
      }
    }
  }
  let W = TW.found ? TW : TW_FIRST.found ? TW_FIRST : null;
  if (!W) {
    // the last way left: of those slid off on either side, the one with the
    // most room from trees and rocks; with none of them on ground he could
    // walk on all the way (a map's corner, its edge just ahead), each cut
    // where he can walk to (its forward slide first), and of those the one
    // clear of trees and rocks (or with most room from them) that ends
    // farthest to the side of the horse's way (cutThrow)
    W = TW;
    W.best = -Infinity;
    for (let side = 0; side < 2; side++) {
      slideFor(h, side ? -n0 : n0, terrain, battle);
      horseOf(p, h, terrain);
      const vs = horseSpeedAt(p, v0, THROW.slow[0]);
      for (let k = 0; k < THROW.slideOff.length; k++) {
        p.tries++;
        p.rise = THROW.rise;
        shapeThrow(p, terrain, 1, h.fallDir, 0, 0, THROW.slideOff[k], vs);
        const room = throwRoom(p, terrain, true);
        // (a step of it not walkable: never taken while one is; cut below
        // where none is)
        if (Number.isNaN(room)) continue;
        if (room > W.best + 1e-9) {
          W.best = room;
          W.side = side;
          W.slow = 1;
          W.vf = 0;
          W.uo = THROW.slideOff[k];
          W.vo = vs;
          W.kind = KIND.thrownLast;
          W.rise = p.rise;
        }
      }
    }
    if (W.best === -Infinity) {
      const C = TW_CUT;
      C.room = -Infinity;
      C.aside = -Infinity;
      for (let side = 0; side < 2; side++) {
        slideFor(h, side ? -n0 : n0, terrain, battle);
        horseOf(p, h, terrain);
        const vs = horseSpeedAt(p, v0, THROW.slow[0]);
        for (let k = 0; k < THROW.slideOff.length; k++) cutThrow(p, terrain, side, h.fallDir, THROW.slideOff[k], vs);
      }
      W.side = C.side;
      W.slow = 1;
      W.vf = 0;
      W.uo = C.uo;
      W.vo = C.vo;
      W.kind = KIND.thrownLast;
      W.rise = C.rise;
    }
    W.found = 1;
  }
  // the way taken, the horse on its side for it
  const fd = W.side ? -n0 : n0;
  if ((h.fallDir || 1) !== fd) slideFor(h, fd, terrain, battle);
  horseOf(p, h, terrain);
  p.rise = W === TW ? TW.rise : THROW.rise;
  shapeThrow(p, terrain, W.slow, fd, W.vf, u, W.uo, W.vo);
  p.kind = W.kind;
  p.living = W === TW && W.kind !== KIND.thrownLast ? 1 : 0;
  p.flip = fd !== drawn ? 1 : 0;
  obs.length = 0;
  dead.length = 0;
  bodies.length = 0;
  L.length = 0;
  NEAR.own = null;
  SLIDES.h = null;
  return p;
}

// (a horse's slide planned for each side it may fall to, once in a
// planThrow (planHorseSlide reads nothing it writes, so a slide kept is the
// one it would plan again): SLIDES[0] fallDir 1, [1] -1)
const SLIDES = { h: null, side: [slideSlot(), slideSlot()] };
function slideSlot() {
  return { on: false, d: 0, t: 0, crush: 0, turn: 0, short: 0, yaw: 0, x: 0, y: 0, z: 0 };
}
// (the slide `h` has, planned for its fallDir `fd`, kept: the first of a
// planThrow)
function slideKeep(h, fd) {
  SLIDES.h = h;
  SLIDES.side[0].on = false;
  SLIDES.side[1].on = false;
  HF_SIDE[0].on = false;
  HF_SIDE[1].on = false;
  slideStore(SLIDES.side[fd > 0 ? 0 : 1], h);
}
// (the horse `h` falling to `fd`: its slide as kept, or planned and kept;
// `walked`: its walk in SLIDE_WALK already, slideCrushOf)
function slideFor(h, fd, terrain, battle, walked = false) {
  h.fallDir = fd;
  const S = SLIDES.side[fd > 0 ? 0 : 1];
  if (SLIDES.h === h && S.on) {
    slideLoad(h, S);
    return;
  }
  planHorseSlide(h, terrain, battle, walked);
  if (SLIDES.h === h) slideStore(S, h);
}
// (every field of `h` planHorseSlide writes, into a slide's slot `S` and
// back: the slot then is the slide it would plan again)
function slideStore(S, h) {
  S.on = true;
  S.d = h.slideD;
  S.t = h.slideT;
  S.crush = h.slideCrush;
  S.turn = h.slideTurn;
  S.short = h.slideShort;
  S.yaw = h.yaw;
  S.x = h.pos.x;
  S.y = h.pos.y;
  S.z = h.pos.z;
}
function slideLoad(h, S) {
  h.slideD = S.d;
  h.slideT = S.t;
  h.slideCrush = S.crush;
  h.slideTurn = S.turn;
  h.slideShort = S.short;
  h.yaw = S.yaw;
  h.pos.x = S.x;
  h.pos.y = S.y;
  h.pos.z = S.z;
  h.speed = 0;
}

// A rider dead in his throw, tt s into it (Agent.die): his fall planned
// (into `d`) as the rest of the throw's path to the end of its slide, where
// he lies (no getting up), on his face, his head the way he slid (slid off:
// to the side he went); its time from now. (A death on his hands and knees
// or getting up is a fall on foot: Agent.die.)
export function planThrownFall(d, p, tt) {
  for (const k in p) d[k] = p[k];
  d.on = true;
  d.thrown = 1;
  d.t0 = tt;
  d.time = Math.max(p.te - tt, 0) + FALL.settle;
  d.air = Math.max(p.tl - tt, 0.05);
  d.back = 0;
  d.head = p.slow ? Math.atan2(p.sx, p.sz) : Math.atan2(p.vx, p.vz);
  return d;
}
