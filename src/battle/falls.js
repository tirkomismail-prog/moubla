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
//   or rock while a way clear of them is left.
//   A path is taken when it keeps to FALL's limits, crosses ground he could
//   walk on (no map edge, no bank, the fort's levels: terrain.walkable),
//   keeps clear of trees and rocks and of dead horses lying, has room to lie
//   at its end, off the bodies lying there (bodyRoom), and keeps his pelvis
//   out of the horse that runs on (as he sat in its saddle pitched to the
//   slope, lifted over its back as he is drawn: PLAN_LIFT) or falls under
//   him (horseClear);
// - the horse: a loose one goes on as Battle.updateHorses moves it
//   (horseWay); a dead one (his horse killed under him, Agent.killHorse)
//   falls onto its side where it was (horse.js fall), and lies there
//   (inDeadHorse).
//
// - over the horse (overHorse, overLift: a pose's matter, the path stays as
//   planned): a body thrown up over the back of the horse that runs on from
//   under him as it is drawn, as fast as keeps his pelvis, elbows and hands
//   (and the procedural body's far knee) out of it; the things he let fall
//   kept out of the horse's body as they fall with him (outOfHorse).
//
// Agent.die plans the fall (planSaddleFall), Agent.integrate moves his pos
// along it (groundAt: the ground under his pelvis), the pose follows it
// (Agent.fallRoot, pathAt). A rider thrown (step 5) is to reuse the path's
// parts, the landing's checks and the horses.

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
  // (off a horse killed under him, past its legs as it lies: inDeadHorse)
  slideOffDead: [1.3, 1.6],
  // (on along the horse's way as he slides off, m/s: tried in turn)
  slideOn: [0, 1.5, -1, 3, -2],
  // (off a horse killed under him with no room on the side it does not fall
  // to, thrown over it as it goes down: this far to its other side, m, past
  // where it lies and his lying points' clearance: DEAD_ACROSS, lieR,
  // lieClear)
  overDead: [2.7, 2.95],
  // trees, rocks and dead horses within this of the horse looked at (m)
  near: 9,
  // his head as he lies: this much (rad) farther back than straight out to
  // the side he falls to the more of his horse's speed he keeps (headOf)
  headBack: 0.5,
};

// how the landing was found (plan.kind)
export const KIND = { none: 0, away: 1, other: 2, shorter: 3, slide: 4 };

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
const LOW_DEAD = [0.35, 0.15];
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
// HORSE_LOOK m up to where it stops by itself)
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
    if (!terrain.walkable(px, pz, nx, nz)) {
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
export function deadDepth(h, x, z, pad) {
  const rx = x - h.pos.x;
  const rz = z - h.pos.z;
  const s = Math.sin(h.yaw);
  const c = Math.cos(h.yaw);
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
function bodyRoom(p, than) {
  const hd = headOf(p);
  const hx = Math.sin(hd);
  const hz = Math.cos(hd);
  const bodies = NEAR.bodies;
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
  const lx = p.fz;
  const lz = -p.fx;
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
    const x1 = rx * lx + rz * lz;
    let z = rx * p.fx + rz * p.fz;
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
// same for every path tried: once a death): its place (x, y, z), its turn
// about its way as it falls (cos, sin), its pitch (cos, sin).
const HF_STRIDE = 8;
const HF_MOST = 0.8;
const HF = { n: 0, f: new Float64Array(HF_STRIDE * (Math.ceil(HF_MOST / FALL.horseStep) + 1)) };
function horseFrames(p, terrain) {
  const H = HF.f;
  HF.n = Math.ceil(HF_MOST / FALL.horseStep) + 1;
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
    if (p.dead) {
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
  slides(p, terrain, false, false);
  if (S.best < 0 && p.dead) slides(p, terrain, true, false);
  // (with nothing there but trees and rocks, the best of those is it)
  if (S.best < 0 && (NEAR.dead.length || NEAR.bodies.length)) {
    S.best = -Infinity;
    slides(p, terrain, false, true);
    if (p.dead) slides(p, terrain, true, true);
  }
  shape(p, S.v, S.u, S.side, FALL.slideOver);
  finish(p, terrain);
  p.kind = KIND.slide;
  return p;
}

// (the slide-offs tried, the best so far: searchLanding)
const SLIDE = { best: -Infinity, side: 1, u: 0, v: 0 };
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
        if (over && horseClear(p, terrain, true) > 0) score = -1e9;
        else if (!trunks) {
          // (the ways farther along, FALL.slideOn's from SLIDE_FAR on, only
          // where there is room: no need to know how little there is)
          const far = v >= SLIDE_FAR;
          const room = far ? pathRoom(p, terrain, true) : pathRoom(p, terrain, false, S.best);
          score = Number.isNaN(room) ? -1e9 : far && room < 0 ? -Infinity : room;
        } else {
          // (once one is clear of them, only whether this one is too)
          NEAR.trunks = true;
          const t = S.best > -TRUNK_FIRST / 2 ? pathRoom(p, terrain, true) : pathRoom(p, terrain, false, S.best + TRUNK_FIRST);
          NEAR.trunks = false;
          score = Number.isNaN(t) ? -1e9 : t >= 0 ? pathRoom(p, terrain, false, S.best) : t - TRUNK_FIRST;
        }
        if (score > S.best + 1e-9) {
          S.best = score;
          S.side = side;
          S.u = off[k];
          S.v = FALL.slideOn[v];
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
  const lx = p.fz;
  const lz = -p.fx;
  let ox = p.hx;
  let oz = p.hz;
  let oy;
  let ca = 1;
  let sa = 0;
  let cp = 1;
  let sp = 0;
  let sunk = 0;
  if (p.dead) {
    const f = Math.min(1, FALL_RATE * t);
    const e = low ? f : smooth(0, 1, f);
    const a = (p.fallDir * Math.PI * e) / 2;
    ca = Math.cos(a);
    sa = Math.sin(a);
    oy = terrain.heightAt(ox, oz) + (low ? -LOW_DEAD[0] : DEAD_UP) * e;
    if (low) sunk = LOW_DEAD[1] * e;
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
  // (into its frame as horseClear: its left, up and ahead)
  const rx = v.x - ox;
  const ry = v.y - oy;
  const rz = v.z - oz;
  const x1 = rx * lx + rz * lz;
  const z1 = rx * p.fx + rz * p.fz;
  let x = x1 * ca + ry * sa;
  let y = -x1 * sa + ry * ca + sunk;
  let z = z1;
  if (!p.dead) {
    const yy = y - HIPS[0];
    const zz = z - HIPS[1];
    y = HIPS[0] + yy * cp + zz * sp;
    z = HIPS[1] - yy * sp + zz * cp;
  }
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
  // (back to the world)
  if (!p.dead) {
    const yy = y - HIPS[0];
    const zz = z - HIPS[1];
    y = HIPS[0] + yy * cp - zz * sp;
    z = HIPS[1] + yy * sp + zz * cp;
  }
  y -= sunk;
  const bx = x * ca - y * sa;
  const by = x * sa + y * ca;
  v.x = ox + lx * bx + p.fx * z;
  v.y = oy + by;
  v.z = oz + lz * bx + p.fz * z;
  return v;
}

// The fall of a rider killed in the saddle, planned (into the plan `p`):
// `r` { x, z: his horse's place as he dies; yaw, speed: its heading and
// speed; id: his; fromX, fromZ: where the blow came from (NaN: from
// nowhere); dead: 1 if the horse died under him (it falls to fallDir) }; the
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
