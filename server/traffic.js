/*
 * Seeded traffic spawner + simulation. The server owns it; every client sees the same road.
 *
 * Fairness rules (never an unavoidable collision):
 *  1. A vehicle only spawns if the gap to the vehicle ahead in its lane is >= gapTime seconds of
 *     driving + a car's width, AND it is not faster than the one ahead enough to close that gap
 *     before the leader leaves the road. So every lane always has crossable holes.
 *  2. Vehicles spawn off-screen, never on top of a player.
 *  3. Car-following: nothing ever overlaps the vehicle in front (horn stuns create queues, not pile-ups).
 *  4. Bikes blink their indicator before weaving, and only into a lane with free space.
 *  5. Cones only appear in a lane that has been emptied first (spawning is paused for it).
 *  6. Nothing ever drives on the island row (lvl.island): it is a safe place to stop.
 */
const C = require('../shared/config.js');
const S = require('../shared/sim.js');

function makeRng(seed) {
  let a = seed >>> 0;
  return function () { // mulberry32
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashSeed = (a, b) => (Math.imul(a ^ 0x9e3779b9, 2654435761) + Math.imul(b, 40503)) >>> 0;

const TYPES = Object.keys(C.vehicles);
const WW = C.world.width;

/** A random row that isn't the island. */
function pickLane(lvl, rng, from = 0) {
  const hasIsland = lvl.island >= from, i = from + Math.floor(rng() * (lvl.lanes - from - (hasIsland ? 1 : 0)));
  return hasIsland && i >= lvl.island ? i + 1 : i;
}

class Traffic {
  constructor(lvl, seed) {
    this.lvl = lvl;
    this.rng = makeRng(seed);
    this.vehicles = [];
    this.nextId = 1;
    this.cones = [];          // {lane, x, y}
    this.coneTimer = this.randRange(C.cones.everyMs) / 1000;
    this.conePlan = null;     // {lane, wait} lane being emptied for roadworks
    this.lanes = [];
    for (let i = 0; i < lvl.lanes; i++) {
      this.lanes.push({
        i, y: S.laneY(i), dir: S.laneDir(i, lvl.lanes),
        speed: lvl.speed * (0.88 + 0.24 * this.rng()),
        timer: this.rng() * lvl.spawn, blocked: i === lvl.island, island: i === lvl.island, coneT: 0,
      });
    }
    // Light cycle (from the crossers' point of view): go = cars drive, walk = cars stop.
    this.light = { state: 'go', t: C.lights.goMs / 1000 };
  }

  /** Any lane with traffic, at random. */
  driveLane() { return pickLane(this.lvl, this.rng); }

  randRange([a, b]) { return a + (b - a) * this.rng(); }

  pickType() {
    const w = this.lvl.types; let total = 0;
    for (const k in w) total += w[k];
    let r = this.rng() * total;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'car';
  }

  /** Vehicles in a lane ordered front-most first (along travel direction). */
  laneVehicles(li) {
    const dir = this.lanes[li].dir;
    return this.vehicles.filter((v) => v.lane === li).sort((a, b) => (b.x - a.x) * dir);
  }

  minGapPx(lane) {
    return lane.speed * this.lvl.gapTime + C.player.w + C.nearMiss.distance * 2;
  }

  trySpawn(lane) {
    if (lane.blocked) return false;
    const type = this.pickType();
    const spec = C.vehicles[type];
    const speed = lane.speed * spec.speedMul;
    const dir = lane.dir;
    const x = dir > 0 ? -spec.w / 2 - 30 : WW + spec.w / 2 + 30;
    // Last vehicle in lane = closest to the spawn edge.
    const inLane = this.laneVehicles(lane.i);
    const last = inLane[inLane.length - 1];
    if (last) {
      const lastBack = last.x - (dir * last.w) / 2;
      const myFront = x + (dir * spec.w) / 2;
      const space = (lastBack - myFront) * dir;
      let need = this.minGapPx(lane);
      if (type !== 'bike' && speed > last.speed) {
        const lastExitDist = dir > 0 ? WW + last.w / 2 - last.x : last.x + last.w / 2;
        need += (speed - last.speed) * (lastExitDist / Math.max(1, last.speed));
      }
      if (space < need) return false;
    }
    this.vehicles.push({
      id: this.nextId++, type, ti: TYPES.indexOf(type), lane: lane.i, x, y: lane.y, ty: lane.y,
      w: spec.w, h: spec.h, dir, speed, vx: speed * dir, stun: 0, signal: 0, sigLane: -1,
      weaveCd: 1 + this.rng() * 2, phase: this.rng() * 6.28,
    });
    return true;
  }

  stunNear(x, y, r, ms) {
    let n = 0;
    for (const v of this.vehicles) {
      if (Math.hypot(v.x - x, v.y - y) < r + v.w / 2) { v.stun = ms / 1000; n++; }
    }
    return n;
  }

  laneFree(li, x, clearance) {
    if (this.lanes[li].blocked) return false;
    return !this.vehicles.some((v) => (v.lane === li || v.sigLane === li) && Math.abs(v.x - x) < clearance + v.w / 2);
  }

  updateLights(dt) {
    if (!this.lvl.lights) return;
    const L = this.light, T = C.lights;
    L.t -= dt;
    if (L.t > 0) return;
    const next = { go: ['slow', T.slowMs], slow: ['walk', T.walkMs], walk: ['hurry', T.hurryMs], hurry: ['go', T.goMs] }[L.state];
    L.state = next[0]; L.t = next[1] / 1000;
  }

  updateCones(dt) {
    if (!this.lvl.cones) return;
    this.cones = this.cones.filter((c) => (c.t -= dt) > 0);
    for (const lane of this.lanes) {
      if (lane.blocked && lane.coneT > 0) { lane.coneT -= dt; if (lane.coneT <= 0) lane.blocked = false; }
    }
    if (this.conePlan) {
      const lane = this.lanes[this.conePlan.lane];
      // Wait until the lane is empty (vehicles already in it drive away), then drop cones.
      if (!this.vehicles.some((v) => v.lane === lane.i || v.sigLane === lane.i)) {
        const n = C.cones.count, sp = C.cones.spacing;
        const x0 = 150 + this.rng() * (WW - 300 - n * sp);
        const dur = C.cones.durationMs / 1000;
        for (let k = 0; k < n; k++) this.cones.push({ lane: lane.i, x: x0 + k * sp, y: lane.y, t: dur });
        lane.coneT = dur;
        this.conePlan = null;
      }
      return;
    }
    this.coneTimer -= dt;
    if (this.coneTimer <= 0 && !this.lanes.some((l) => l.blocked && !l.island)) {
      const li = this.driveLane();
      this.lanes[li].blocked = true;
      this.conePlan = { lane: li };
      this.coneTimer = this.randRange(C.cones.everyMs) / 1000 + C.cones.durationMs / 1000;
    }
  }

  update(dt) {
    this.updateLights(dt);
    this.updateCones(dt);

    for (const lane of this.lanes) {
      if (lane.island) continue;
      lane.timer -= dt;
      if (lane.timer <= 0) {
        if (this.trySpawn(lane)) lane.timer = this.lvl.spawn * (0.6 + 0.8 * this.rng());
        else lane.timer = 0.15;
      }
    }

    const cw = C.lights, stopping = this.lvl.lights && this.light.state !== 'go';
    for (const lane of this.lanes) {
      const list = this.laneVehicles(lane.i);
      for (let k = 0; k < list.length; k++) {
        const v = list[k], dir = v.dir;
        v.stun = Math.max(0, v.stun - dt);
        let want = v.stun > 0 ? 0 : v.speed * dt;
        const front = v.x + (dir * v.w) / 2;
        // Never touch the vehicle directly ahead. Additionally, non-bike vehicles keep a crossable gap
        // behind the nearest MOVING non-bike vehicle ahead: queues (lights, horn stuns) bunch up while
        // stopped, then re-spread as they pull away, so the road never becomes a solid wall.
        // (Bikes may tailgate and weave; they're small and blink before changing lanes.)
        for (let j = k - 1; j >= 0; j--) {
          const lead = list[j];
          const gap = (lead.x - (dir * lead.w) / 2 - front) * dir;
          if (j === k - 1) want = Math.min(want, Math.max(0, gap - 10));
          if (v.type === 'bike') break;
          if (lead.type !== 'bike') {
            if (Math.abs(lead.vx) > 1) want = Math.min(want, Math.max(0, gap - this.minGapPx(lane) * 0.8));
            break;
          }
        }
        if (stopping) {
          const stopX = cw.crosswalkX - (dir * cw.crosswalkW) / 2 - dir * 10;
          const toStop = (stopX - front) * dir;
          if (toStop >= -2) want = Math.min(want, Math.max(0, toStop));
        }
        v.x += want * dir;
        v.vx = (want / dt) * dir;
      }
    }

    // Motorbike weaving within same-direction lanes, telegraphed by a blinker.
    for (const v of this.vehicles) {
      v.phase += dt;
      if (v.y !== v.ty) {
        const d = v.ty - v.y, step = 110 * dt;
        v.y = Math.abs(d) <= step ? v.ty : v.y + Math.sign(d) * step;
      }
      if (v.type !== 'bike' || !this.lvl.weave) continue;
      if (v.signal > 0) {
        v.signal -= dt;
        if (v.signal <= 0) {
          // Re-check free space (ignoring our own reservation) before actually moving over.
          const ok = !this.vehicles.some((o) => o !== v && (o.lane === v.sigLane || o.sigLane === v.sigLane) && Math.abs(o.x - v.x) < 70 + o.w / 2);
          if (ok && !this.lanes[v.sigLane].blocked) { v.lane = v.sigLane; v.ty = this.lanes[v.lane].y; }
          v.sigLane = -1; v.signal = 0;
        }
        continue;
      }
      v.weaveCd -= dt;
      if (v.weaveCd > 0) continue;
      v.weaveCd = 0.8 + this.rng() * 1.5;
      if (this.rng() > this.lvl.weave) continue;
      const cand = [v.lane - 1, v.lane + 1].filter((li) => li >= 0 && li < this.lanes.length && !this.lanes[li].island && this.lanes[li].dir === v.dir);
      if (!cand.length) continue;
      const target = cand[Math.floor(this.rng() * cand.length)];
      if (this.laneFree(target, v.x, 90)) { v.sigLane = target; v.signal = 0.6; }
    }

    this.vehicles = this.vehicles.filter((v) => v.x > -260 && v.x < WW + 260);
  }

  warmup(seconds) {
    const dt = 1 / C.server.tickRate;
    for (let t = 0; t < seconds; t += dt) this.update(dt);
  }
}

/** Coins + star layout for a level (seeded). */
function generateCoins(lvl, rng) {
  const coins = [];
  const W = C.world.width;
  if (lvl.coins === 'scattered') {
    for (let i = 0; i < lvl.coinCount; i++) {
      coins.push({ x: 80 + rng() * (W - 160), y: S.laneY(pickLane(lvl, rng)), star: false });
    }
  } else {
    while (coins.length < lvl.coinCount) {
      if (rng() < 0.5) { // horizontal trail along a lane
        const y = S.laneY(pickLane(lvl, rng)), x0 = 80 + rng() * (W - 360);
        for (let k = 0; k < 5; k++) coins.push({ x: x0 + k * 48, y, star: false });
      } else { // vertical column straight across the road
        const x = 80 + rng() * (W - 160);
        for (let i = 0; i < lvl.lanes; i++) coins.push({ x, y: S.laneY(i), star: false });
      }
    }
    coins.length = lvl.coinCount;
  }
  if (lvl.star) coins.push({ x: 200 + rng() * (W - 400), y: S.laneY(lvl.island > 0 ? lvl.island - 1 : Math.floor(lvl.lanes / 2)), star: true }); // just past the island
  // ? mystery boxes from level 3 (two from level 6)
  if (!(lvl.n < C.boxes.fromLevel)) {
    const nb = lvl.n >= 6 || lvl.n === undefined ? 2 : 1;
    for (let i = 0; i < nb; i++) coins.push({ x: 150 + rng() * (W - 300), y: S.laneY(pickLane(lvl, rng)), star: false, box: true });
  }
  return coins.map((c, i) => ({ id: i, x: Math.round(c.x), y: Math.round(c.y), star: c.star, box: !!c.box, alive: true }));
}

/** Jump pads (seeded): sit in lane centres, spread across the road. */
function generatePads(lvl, rng) {
  if (lvl.n < C.pads.fromLevel && lvl.n !== undefined) return [];
  const W = C.world.width, count = lvl.lanes >= 9 ? 4 : lvl.lanes >= 5 ? 3 : 2, pads = [];
  for (let i = 0; i < count; i++) {
    const lane = pickLane(lvl, rng, 1); // never the last lane: the hop would carry you straight over the line
    pads.push({ id: i, x: Math.round(120 + (i + rng() * 0.6 + 0.2) * (W - 240) / count), y: Math.round(S.laneY(lane)) });
  }
  return pads;
}

module.exports = { Traffic, makeRng, hashSeed, generateCoins, generatePads, TYPES };
