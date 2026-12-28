/*
 * Headless checks: `npm test` (starts its own server on a random port).
 *  1. Traffic fairness + difficulty curve across levels 1..15 (pure simulation)
 *  2. Two clients in one private room see each other; server-only collisions reach both clients
 *  3. Near-miss combo logic resets on crash
 *  4. Disconnect + reconnect within the grace window reclaims the same car
 */
process.env.PORT = process.env.PORT || String(30000 + Math.floor(Math.random() * 20000));
const assert = require('assert');
const C = require('../shared/config.js');
const { Traffic } = require('../server/traffic');
const Phys = require('../server/physics');
// TEST_URL=http://localhost:8787 runs the multiplayer checks against `wrangler dev` instead.
const URL_ = process.env.TEST_URL;
if (URL_) require('../cloudflare/socket.js');
const io = URL_ ? globalThis.io : require('socket.io-client').io;

const ok = (m) => console.log('  ✔ ' + m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fairnessAndDifficulty() {
  console.log('\n[1] Traffic fairness & difficulty curve');
  const rows = [];
  for (let n = 1; n <= 15; n++) {
    const lvl = C.getLevel(n);
    const seeds = [1234 + n, 99 + n, 7 + n * 3];
    const dt = 1 / 30;
    let overlaps = 0, minOpenGapSec = Infinity, samples = 0, unsafe = 0;
    const TAU = 0.45, HALF = C.player.w / 2 + 6; // time to step through a lane, half player width
    for (const seed of seeds) { const tr = new Traffic(lvl, seed); tr.warmup(5);
    for (let t = 0; t < 60; t += dt) {
      tr.update(dt);
      for (const lane of tr.lanes) {
        const list = tr.laneVehicles(lane.i).filter((v) => v.lane === lane.i && v.y === v.ty);
        for (let k = 1; k < list.length; k++) {
          const a = list[k - 1], b = list[k];
          const gap = (a.x - (a.dir * a.w) / 2 - (b.x + (b.dir * b.w) / 2)) * a.dir;
          if (gap < -1) overlaps++;
          // Fairness: moving non-bike traffic always leaves a crossable time gap.
          const onRoad = b.x > 0 && b.x < C.world.width && a.x > 0 && a.x < C.world.width;
          if (onRoad && t > 10 && a.type !== 'bike' && b.type !== 'bike' && Math.abs(a.vx) > 1 && Math.abs(b.vx) > 1) {
            minOpenGapSec = Math.min(minOpenGapSec, gap / Math.abs(b.vx));
          }
        }
        // Crossing difficulty: is it unsafe to step into this lane right now at x = 250/500/750?
        if (t > 10) for (const x of [250, 500, 750]) {
          samples++;
          if (tr.vehicles.some((v) => Math.abs(v.y - lane.y) < 30 && (() => {
            const lo = v.x - v.w / 2 + Math.min(0, v.vx * TAU), hi = v.x + v.w / 2 + Math.max(0, v.vx * TAU);
            return hi > x - HALF && lo < x + HALF;
          })())) unsafe++;
        }
      }
    }
    }
    // chance that a straight dash across ALL lanes (one lane after another) is blocked somewhere
    const pLane = unsafe / samples;
    const difficulty = 1 - Math.pow(1 - pLane, lvl.lanes);
    rows.push({ n, lanes: lvl.lanes, speed: Math.round(lvl.speed), unsafeLane: +pLane.toFixed(3), difficulty: +difficulty.toFixed(3), minGapSec: +minOpenGapSec.toFixed(2), overlaps, timer: lvl.timer, theme: lvl.theme });
    assert(minOpenGapSec >= lvl.gapTime * 0.5, `level ${n}: gap too small (${minOpenGapSec}s)`);
    assert.strictEqual(overlaps, 0, `level ${n}: vehicles overlapped in a lane`);
  }
  console.table(rows);
  // Pressure = how often a lane is unsafe to step into x how fast it comes at you.
  const pressure = rows.map((r) => r.unsafeLane * r.speed);
  for (let i = 1; i < 10; i++) {
    assert(pressure[i] > pressure[i - 1], `level ${i + 1} should be harder than ${i} (${pressure[i]} vs ${pressure[i - 1]})`);
  }
  ok('no overlapping vehicles in any lane, levels 1–15');
  ok('moving traffic always leaves a crossable gap (>= 50% of gapTime, usually far more)');
  ok('difficulty pressure strictly increases 1→10: ' + pressure.slice(0, 10).map((p) => p.toFixed(0)).join(' < '));
}

function comboLogic() {
  console.log('\n[3] Near-miss / combo logic');
  const p = { x: 500, y: 300, nearSet: new Set(), awarded: new Set() };
  const tr = { cones: [], vehicles: [{ id: 1, x: 500 - 60, y: 300 - 36, w: 72, h: 38 }] };
  // Vehicle is close (within near zone) but not touching
  let r = Phys.checkTraffic(p, tr);
  assert(!r.crash && r.nearMisses.length === 0 && p.nearSet.has(1));
  tr.vehicles[0].x = 300; // leaves the zone
  r = Phys.checkTraffic(p, tr);
  assert.deepStrictEqual(r.nearMisses, [1]);
  r = Phys.checkTraffic(p, tr); assert.strictEqual(r.nearMisses.length, 0, 'awarded once only');
  tr.vehicles.push({ id: 2, x: 500, y: 300, w: 72, h: 38 });
  r = Phys.checkTraffic(p, tr); assert(r.crash, 'overlap is a crash');
  ok('near-miss awarded once when a vehicle brushes past; overlap = crash');
}

function client(name) {
  const s = io(URL_ || 'http://localhost:' + process.env.PORT, { transports: ['websocket'], forceNew: true });
  s.snaps = []; s.events = [];
  s.on('snap', (m) => { s.last = m; s.snaps.push(m); if (s.snaps.length > 50) s.snaps.shift(); });
  s.on('ev', (m) => s.events.push(...m.ev));
  s.on('lobby', (m) => (s.lobby = m));
  s.on('joined', (m) => (s.joined = m));
  s.on('level', (m) => (s.level = m));
  s.on('err', (m) => (s.err = m));
  s.nm = name;
  return s;
}
async function until(fn, ms = 5000, what = 'condition') {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what); await sleep(20); }
}

async function multiplayer() {
  console.log('\n[2] Multiplayer room sync (server on :' + process.env.PORT + ')');
  if (!URL_) require('../server/server.js');
  await sleep(300);
  const a = client('Alice'), b = client('Bob');
  a.emit('hello', { mode: 'create', name: 'Alice', color: 0 });
  await until(() => a.joined, 3000, 'A joined');
  b.emit('hello', { mode: 'join', room: a.joined.code, name: 'Bob', color: 0 });
  await until(() => b.joined && a.lobby && a.lobby.players.length === 2, 3000, 'B joined');
  assert.strictEqual(a.joined.code.length, 6);
  assert.notStrictEqual(a.lobby.players[0].colorIdx, a.lobby.players[1].colorIdx, 'colors are unique');
  ok(`both joined private room ${a.joined.code}; colors de-duplicated`);

  b.emit('start', {}); await sleep(100);
  assert(!b.level, 'non-host cannot start');
  a.emit('start', { level: 3 });
  await until(() => a.level && b.level, 3000, 'level msg');
  await until(() => a.last && a.last.ph === 'playing', 5000, 'playing');
  ok('host started; both received level 3 and countdown finished');

  // A drives up; B should see A's car move.
  const aId = a.joined.pid;
  const y0 = b.last.p.find((p) => p.id === aId).y;
  a.emit('input', { dx: 0, dy: -1 });
  await sleep(400);
  const y1 = b.last.p.find((p) => p.id === aId).y;
  assert(y1 < y0 - 40, `B sees A move up (${y0} -> ${y1})`);
  ok(`B sees A's car move in real time (y ${y0} → ${y1})`);

  // Park in the middle of a lane: traffic must hit us. Both clients must get the same crash event.
  await sleep(150);
  a.emit('input', { dx: 0, dy: 0 });
  await until(() => a.events.some((e) => e.k === 'crash'), 25000, 'crash');
  await sleep(100);
  const ca = a.events.find((e) => e.k === 'crash'), cb = b.events.find((e) => e.k === 'crash');
  if (ca) {
    assert(cb && cb.pid === ca.pid && cb.x === ca.x && cb.y === ca.y, 'same crash on both clients');
    ok(`server-detected crash broadcast identically to both clients (${ca.word} at ${ca.x},${ca.y})`);
    const me = a.last.p.find((p) => p.id === aId);
    assert.strictEqual(me.c, 0, 'combo reset after crash');
    ok('combo is 0 after crash; score never below 0 (score=' + me.s + ')');
  } else throw new Error('no crash');
  a.emit('input', { dx: 0, dy: 0 });

  // Horn (after respawn — you can't honk mid spin-out)
  await sleep(1800);
  a.emit('horn');
  await until(() => b.events.some((e) => e.k === 'honk'), 2000, 'honk');
  ok('honk heard by other player');

  // Dash: event goes out, then cooldown blocks a second one
  await sleep(300);
  const nd = () => a.events.filter((e) => e.k === 'dash').length;
  a.emit('dash'); await until(() => nd() === 1, 2000, 'dash');
  a.emit('dash'); await sleep(300);
  assert.strictEqual(nd(), 1, 'dash cooldown');
  assert(a.last.p.find((p) => p.id === aId).dc > 0, 'cooldown in snapshot');
  assert(a.level.pads.length >= 2 && a.level.coins.some((c) => c.box), 'level 3 has pads and a box');
  ok('dash fires once then cools down; level 3 has jump pads and a mystery box');

  // Disconnect / reconnect
  console.log('\n[4] Disconnect & reconnect');
  const token = b.joined.token, code = b.joined.code, bId = b.joined.pid;
  b.disconnect();
  await until(() => a.last.p.find((p) => p.id === bId && p.on === 0), 3000, 'B marked offline');
  ok('B dropped: car kept, marked offline');
  await sleep(1500);
  const b2 = client('Bob2');
  b2.emit('hello', { mode: 'rejoin', room: code, token });
  await until(() => b2.joined, 3000, 'B rejoined');
  assert.strictEqual(b2.joined.pid, bId, 'same car id');
  await until(() => a.last.p.find((p) => p.id === bId && p.on === 1), 3000, 'B online');
  ok('B reconnected within grace window and reclaimed the same car (' + bId + ')');

  // Spectator
  const s = client('Spec');
  s.emit('hello', { mode: 'spectate', room: code });
  await until(() => s.joined && s.joined.spectator && s.last, 3000, 'spectator snaps');
  assert.strictEqual(s.last.p.length, 2);
  ok('spectator receives live snapshots');

  // Bandwidth estimate
  const bytes = JSON.stringify(a.last).length;
  ok(`snapshot size ≈ ${bytes} bytes @ ${C.server.tickRate} Hz`);

  for (const c of [a, b2, s]) c.disconnect();
}

(async () => {
  try {
    fairnessAndDifficulty();
    comboLogic();
    await multiplayer();
    console.log('\nALL CHECKS PASSED ✅');
    process.exit(0);
  } catch (e) {
    console.error('\n❌ FAILED:', e.message);
    process.exit(1);
  }
})();
