/*
 * Rooms, lobby, levels and the authoritative game loop.
 * Phases: lobby -> countdown -> playing -> levelend -> (countdown ... ) -> gameover -> lobby
 */
const crypto = require('crypto');
const C = require('../shared/config.js');
const S = require('../shared/sim.js');
const { Traffic, makeRng, hashSeed, generateCoins, generatePads } = require('./traffic');
const Phys = require('./physics');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
const CRASH_WORDS = require('../shared/memes.js').crash;
const DT = 1 / C.server.tickRate;
let pidCounter = 1;

const r1 = (n) => Math.round(n * 10) / 10;
const unit = (v) => Math.max(-1, Math.min(1, +v || 0));
const BUF = C.input.bufferMs / 1000;
const STILL = { dx: 0, dy: 0 };
let runCounter = 1;
// Customisation: validate what a client sends; fall back to safe defaults.
function custom(m = {}, cur = {}) {
  const car = C.playerCars.find((c) => c.id === m.car) || C.carById(cur.car);
  const acc = C.accessories.find((a) => a.id === m.acc) || C.accessories.find((a) => a.id === cur.acc) || C.accessories[0];
  const horn = C.hornStyles.find((h) => h.id === m.horn) || C.hornStyles.find((h) => h.id === cur.horn) || C.hornStyles[0];
  const decal = C.decals.find((d) => d.id === m.decal) || C.decals.find((d) => d.id === cur.decal) || C.decals[0];
  const trail = C.trails.find((d) => d.id === m.trail) || C.trails.find((d) => d.id === cur.trail) || C.trails[0];
  return { car: car.id, acc: acc.id, horn: horn.id, decal: decal.id, trail: trail.id };
}
function cleanName(n) {
  n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, C.server.maxNameLength);
  return n || 'Driver' + Math.floor(10 + Math.random() * 90);
}

class Room {
  constructor(mgr, code, opts) {
    this.mgr = mgr; this.io = mgr.io; this.code = code;
    this.isPublic = !!opts.isPublic; this.solo = !!opts.solo;
    this.players = new Map();   // pid -> player
    this.spectators = new Set(); // socket ids
    this.phase = 'lobby'; this.hostId = null;
    this.level = 0; this.startLevel = 1; this.paused = false;
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.events = []; this.phaseT = 0; this.timer = 0; this.hurry = -1;
    this.traffic = null; this.coins = []; this.lvl = null; this.results = null;
    this.anyFinished = false; this.emptySince = 0;
  }

  // ---------- membership ----------
  addPlayer(socket, name, colorIdx, cust) {
    const used = new Set([...this.players.values()].map((p) => p.colorIdx));
    let ci = Number.isInteger(colorIdx) && colorIdx >= 0 && colorIdx < C.colors.length ? colorIdx : 0;
    if (used.has(ci)) ci = C.colors.findIndex((_, i) => !used.has(i));
    const slots = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0; while (slots.has(slot)) slot++;
    const p = {
      id: 'p' + (pidCounter++).toString(36), token: crypto.randomBytes(12).toString('hex'),
      name: cleanName(name), colorIdx: ci, slot, socketId: socket.id, connected: true, ready: this.solo, discAt: 0,
      ...custom(cust),
      x: 0, y: 0, vx: 0, vy: 0, crashT: 0,
      input: STILL, queue: [], ack: 0, ackAge: 0, wantDash: null, wantHorn: 0, // see drainInput()
      invulnT: 0, boostT: 0, hornCd: 0, bumpCd: 0,
      dashT: 0, dashCd: 0, phaseT: 0, airT: 0, shieldT: 0, magnetT: 0, tinyT: 0, padCd: 0, half: false,
      score: 0, combo: 0, bestCombo: 0, crashes: 0, coins: 0, nearMisses: 0, finishes: 0, finished: false,
      nearSet: new Set(), awarded: new Set(),
    };
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    if (this.phase !== 'lobby' && this.phase !== 'gameover') this.placeAtStart(p);
    return p;
  }

  removePlayer(pid) {
    const p = this.players.get(pid);
    if (!p) return;
    this.players.delete(pid);
    this.events.push({ k: 'leave', pid, name: p.name });
    if (this.hostId === pid) this.pickHost();
    this.broadcastLobby();
  }

  pickHost() {
    const next = [...this.players.values()].find((p) => p.connected) || [...this.players.values()][0];
    this.hostId = next ? next.id : null;
  }

  connectedCount() { return [...this.players.values()].filter((p) => p.connected).length; }

  lobbyState() {
    return {
      code: this.code, phase: this.phase, hostId: this.hostId, isPublic: this.isPublic, solo: this.solo,
      startLevel: this.startLevel, spectators: this.spectators.size,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, colorIdx: p.colorIdx, slot: p.slot, ready: p.ready, connected: p.connected, score: p.score,
        car: p.car, acc: p.acc, horn: p.horn, decal: p.decal, trail: p.trail,
      })),
    };
  }
  broadcastLobby() { this.io.to(this.code).emit('lobby', this.lobbyState()); }

  // ---------- game flow ----------
  startGame() {
    for (const p of this.players.values()) {
      Object.assign(p, { score: 0, combo: 0, bestCombo: 0, crashes: 0, coins: 0, nearMisses: 0, finishes: 0 });
    }
    this.results = null;
    this.runId = this.code + '-' + Date.now().toString(36) + (runCounter++).toString(36); // lets a client bank its coins once per run
    this.beginLevel(this.startLevel);
  }

  /** Back to the start, or to the island for a car that had already made it that far. */
  placeAtStart(p) {
    p.x = S.startX(p.slot); p.y = p.half ? S.laneY(this.lvl.island) : S.startY(this.lvl ? this.lvl.lanes : 2);
    p.vx = p.vy = 0; p.crashT = 0; p.finished = false;
    p.dashT = 0; p.phaseT = 0; p.airT = 0; p.padCd = 0; p.wantDash = null;
    p.nearSet = new Set();
  }

  beginLevel(n) {
    this.level = n;
    this.lvl = C.getLevel(n);
    const seed = hashSeed(this.seed, n);
    this.traffic = new Traffic(this.lvl, seed);
    this.traffic.warmup(C.server.warmupSeconds);
    this.coins = generateCoins(this.lvl, makeRng(seed ^ 0xabcdef));
    this.pads = generatePads(this.lvl, makeRng(seed ^ 0x5eed));
    for (const p of this.players.values()) {
      p.half = false; this.placeAtStart(p);
      p.combo = 0; p.boostT = 0; p.invulnT = 0; p.awarded = new Set();
      p.dashCd = 0; p.shieldT = 0; p.magnetT = 0; p.tinyT = 0;
    }
    this.phase = 'countdown';
    this.phaseT = C.timing.countdownMs / 1000;
    this.timer = this.lvl.timer;
    this.hurry = -1; this.anyFinished = false;
    this.io.to(this.code).emit('level', this.levelMsg());
    this.broadcastLobby();
  }

  levelMsg() {
    return { n: this.level, lvl: this.lvl, coins: this.coins.map(({ id, x, y, star, box }) => ({ id, x, y, star, box })), pads: this.pads || [] };
  }

  endLevel(reason) {
    this.phase = 'levelend';
    this.phaseT = C.timing.levelEndMs / 1000;
    this.events.push({ k: 'levelend', reason, cleared: this.anyFinished });
  }

  gameOver() {
    this.phase = 'gameover';
    const list = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, colorIdx: p.colorIdx, slot: p.slot, score: p.score, crashes: p.crashes, coins: p.coins,
      nearMisses: p.nearMisses, finishes: p.finishes, bestCombo: p.bestCombo,
    })).sort((a, b) => b.score - a.score);
    const top = (key) => { const s = [...list].sort((a, b) => b[key] - a[key])[0]; return s && s[key] > 0 ? s : null; };
    const awards = [];
    if (list[0]) awards.push({ title: 'MVP', icon: '👑', id: list[0].id, name: list[0].name, value: list[0].score + ' pts' });
    const crashes = top('crashes'); if (crashes) awards.push({ title: 'Most Crashes', icon: '💥', id: crashes.id, name: crashes.name, value: crashes.crashes + ' crashes' });
    const coins = top('coins'); if (coins) awards.push({ title: 'Coin Hoarder', icon: '🪙', id: coins.id, name: coins.name, value: coins.coins + ' coins' });
    const nm = top('nearMisses'); if (nm) awards.push({ title: 'Near-Miss King', icon: '😎', id: nm.id, name: nm.name, value: nm.nearMisses + ' sweet!' });
    this.results = { run: this.runId, level: this.level, list, awards };
    this.io.to(this.code).emit('results', this.results);
    this.broadcastLobby();
  }

  backToLobby() {
    this.phase = 'lobby';
    this.traffic = null;
    for (const p of this.players.values()) p.ready = this.solo;
    this.broadcastLobby();
  }

  // ---------- inputs ----------
  horn(p) {
    if (p.crashT > 0) return;
    if (p.hornCd > 0) { if (p.hornCd <= BUF) p.wantHorn = 1; return; } // a touch early: fires as soon as it is ready
    p.wantHorn = 0;
    p.hornCd = C.horn.cooldownMs / 1000;
    if (this.traffic && this.phase === 'playing') this.traffic.stunNear(p.x, p.y, C.horn.radius, C.horn.stunMs);
    this.events.push({ k: 'honk', pid: p.id, x: r1(p.x), y: r1(p.y) });
  }

  dash(p, dir) {
    if (this.phase !== 'playing' || p.crashT > 0 || p.finished || !p.connected) return;
    if (p.dashCd > 0) { if (p.dashCd <= BUF) p.wantDash = dir; return; }
    p.wantDash = null;
    S.applyDash(p, dir);
    p.dashCd = C.dash.cooldownMs / 1000; p.phaseT = C.dash.phaseMs / 1000;
    this.events.push({ k: 'dash', pid: p.id, x: r1(p.x), y: r1(p.y), vx: r1(p.vx), vy: r1(p.vy) });
  }

  /**
   * Steering and dashes wait here with their arrival time, so the next tick can apply each one at the
   * moment it landed instead of rounding it to a tick. m.s numbers the client's messages; the snapshot
   * reports the last one used, which lets the client line its prediction up with ours exactly.
   */
  queueInput(p, m, dash) {
    if (p.queue.length > 15) p.queue.shift(); // nobody presses 16 things in 33 ms
    const dir = m && (m.dx !== undefined || m.dy !== undefined) ? { dx: unit(m.dx), dy: unit(m.dy) } : null;
    p.queue.push({ at: Date.now(), dash, dir, s: m && Number.isInteger(m.s) ? m.s : 0 });
  }

  /** Move a player through this tick, using up the queued input. simulate = false only keeps the books. */
  drainInput(p, now, simulate) {
    const span = Math.max(1, now - (this.tickAt || now - DT * 1000)), lvl = this.lvl;
    const step = (dt) => { p.ackAge += dt * 1000; if (simulate && dt > 0) S.stepPlayer(p, p.input, dt, lvl.lanes, lvl.rain); };
    let from = 0;
    for (const m of p.queue) {
      const f = Math.max(from, Math.min(1, 1 - (now - m.at) / span));
      step((f - from) * DT); from = f;
      if (m.s) { p.ack = m.s; p.ackAge = 0; }
      if (m.dash) { if (simulate) this.dash(p, m.dir || p.input); } else p.input = m.dir || STILL;
    }
    p.queue.length = 0;
    step((1 - from) * DT);
  }

  addScore(p, n) { p.score = Math.max(0, p.score + n); }

  // ---------- simulation ----------
  tick(now) {
    // Drop players who have been gone longer than the reconnect grace window.
    for (const p of [...this.players.values()]) {
      if (!p.connected && now - p.discAt > C.server.reconnectGraceMs) this.removePlayer(p.id);
    }
    if (this.phase === 'lobby' || this.phase === 'gameover' || this.paused) {
      for (const p of this.players.values()) { const m = p.queue.pop(); if (m && !m.dash) p.input = m.dir || STILL; p.queue.length = 0; }
      this.events = []; return;
    }

    this.traffic.update(DT);
    this.now = now;
    if (this.phase !== 'playing') for (const p of this.players.values()) { this.drainInput(p, now, false); this.coolDown(p); }
    if (this.phase === 'countdown') {
      this.phaseT -= DT;
      if (this.phaseT <= 0) { this.phase = 'playing'; this.events.push({ k: 'go' }); }
    } else if (this.phase === 'playing') {
      this.simPlaying();
    } else if (this.phase === 'levelend') {
      this.phaseT -= DT;
      if (this.phaseT <= 0) {
        if (this.anyFinished && (!C.maxLevel || this.level < C.maxLevel)) this.beginLevel(this.level + 1);
        else return this.gameOver();
      }
    }
    this.tickAt = now;
    this.broadcastSnapshot(now);
  }

  coolDown(p) {
    const down = (k) => { if (p[k] > 0) p[k] = Math.max(0, p[k] - DT); };
    down('hornCd'); down('dashCd'); down('bumpCd'); down('padCd');
    if (p.wantHorn && p.hornCd <= 0) this.horn(p);
  }

  simPlaying() {
    const lvl = this.lvl, Sc = C.scoring;
    this.timer -= DT;
    const active = [];
    for (const p of this.players.values()) {
      this.coolDown(p);
      p.boostT = Math.max(0, p.boostT - DT);
      p.invulnT = Math.max(0, p.invulnT - DT);
      p.phaseT = Math.max(0, p.phaseT - DT);
      p.shieldT = Math.max(0, p.shieldT - DT); p.magnetT = Math.max(0, p.magnetT - DT); p.tinyT = Math.max(0, p.tinyT - DT);
      if (!p.connected || p.finished) { this.drainInput(p, this.now, false); continue; }
      if (p.crashT > 0) {
        this.drainInput(p, this.now, false);
        p.crashT -= DT;
        if (p.crashT <= 0) {
          this.placeAtStart(p);
          p.invulnT = C.player.invulnMs / 1000;
          this.events.push({ k: 'respawn', pid: p.id });
        }
        continue;
      }
      const wasAir = p.airT > 0;
      if (p.wantDash && p.dashCd <= 0) this.dash(p, p.wantDash);
      this.drainInput(p, this.now, true);
      if (wasAir && p.airT <= 0) this.events.push({ k: 'land', pid: p.id, x: r1(p.x), y: r1(p.y) });
      active.push(p);
    }

    for (const [a, b] of Phys.bumpPlayers(active)) {
      this.events.push({ k: 'bump', a: a.id, b: b.id, x: r1((a.x + b.x) / 2), y: r1((a.y + b.y) / 2) });
    }

    for (const p of active) {
      // Jump pads
      if (p.airT <= 0 && p.padCd <= 0) for (const pad of this.pads || []) {
        if (Math.hypot(pad.x - p.x, pad.y - p.y) > C.pads.radius) continue;
        p.airT = C.pads.airMs / 1000; p.padCd = C.pads.cooldownMs / 1000; p.dashT = 0;
        p.vy = -C.pads.launch; p.vx *= 0.5;
        this.addScore(p, Sc.pad);
        this.events.push({ k: 'jump', pid: p.id, id: pad.id, x: pad.x, y: pad.y });
        break;
      }

      // Coins, star and mystery boxes (a magnet pulls coins in from further away)
      for (const c of this.coins) {
        const reach = c.star || c.box ? 32 : p.magnetT > 0 ? C.powerups.magnetRadius : 26;
        if (!c.alive || Math.hypot(c.x - p.x, c.y - p.y) > reach) continue;
        c.alive = false;
        if (c.box) {
          const kinds = ['shield', 'magnet', 'tiny', 'star'], kind = kinds[(Math.random() * kinds.length) | 0], PU = C.powerups;
          if (kind === 'shield') p.shieldT = PU.shieldMs / 1000;
          else if (kind === 'magnet') p.magnetT = PU.magnetMs / 1000;
          else if (kind === 'tiny') p.tinyT = PU.tinyMs / 1000;
          else p.boostT = C.player.boostMs / 1000;
          this.addScore(p, Sc.box);
          this.events.push({ k: 'box', pid: p.id, id: c.id, x: c.x, y: c.y, kind, pts: Sc.box });
        } else if (c.star) {
          this.addScore(p, Sc.star); p.boostT = C.player.boostMs / 1000;
          this.events.push({ k: 'star', pid: p.id, id: c.id, x: c.x, y: c.y, pts: Sc.star });
        } else {
          this.addScore(p, Sc.coin); p.coins++;
          this.events.push({ k: 'coin', pid: p.id, id: c.id, x: c.x, y: c.y, pts: Sc.coin });
        }
      }

      if (p.invulnT <= 0 && p.airT <= 0) {
        const res = Phys.checkTraffic(p, this.traffic);
        if (res.crash && p.phaseT > 0) { // dashed straight through it: bonus!
          const key = 'g' + (res.crash.x | 0) + (res.crash.kind === 'cone' ? 'c' : res.crash.type);
          if (!p.awarded.has(key)) { p.awarded.add(key); this.addScore(p, Sc.ghost); this.events.push({ k: 'ghost', pid: p.id, x: r1(p.x), y: r1(p.y), pts: Sc.ghost }); }
          res.crash = null;
        }
        if (res.crash && p.shieldT > 0) { // the shield pops instead of you
          p.shieldT = 0; p.invulnT = 1; p.vy = Math.abs(p.vy) * 0.6 + 200; p.dashT = 0; p.combo = 0;
          this.events.push({ k: 'shield', pid: p.id, x: r1(p.x), y: r1(p.y) });
          res.crash = null;
        }
        if (res.crash) {
          p.crashT = C.player.respawnMs / 1000; p.crashes++; p.combo = 0;
          p.nearSet = new Set(); p.boostT = 0; p.dashT = 0; p.wantDash = null; p.wantHorn = 0;
          this.addScore(p, -Sc.crashPenalty);
          this.events.push({ k: 'crash', pid: p.id, x: r1(p.x), y: r1(p.y), word: CRASH_WORDS[(Math.random() * CRASH_WORDS.length) | 0], pts: -Sc.crashPenalty, cone: res.crash.kind === 'cone' });
          continue;
        }
        for (let i = 0; i < res.nearMisses.length; i++) {
          p.combo = Math.min(Sc.comboMax, p.combo + 1);
          p.bestCombo = Math.max(p.bestCombo, p.combo);
          p.nearMisses++;
          const pts = Sc.nearMiss * p.combo;
          this.addScore(p, pts);
          this.events.push({ k: 'near', pid: p.id, x: r1(p.x), y: r1(p.y), pts, combo: p.combo });
        }
      }

      // The island: from now on a crash only costs the second half of the road
      if (!p.half && p.y < S.laneY(lvl.island) + C.world.laneHeight / 2) {
        p.half = true; this.addScore(p, Sc.island);
        this.events.push({ k: 'island', pid: p.id, x: r1(p.x), y: r1(p.y), pts: Sc.island });
      }

      // Finish line
      if (p.y < S.roadTop() - 12) {
        p.finished = true; p.finishes++; p.vx = p.vy = 0;
        const first = !this.anyFinished;
        const pts = (first ? Sc.finishFirst : Sc.finishLate) + Math.max(0, Math.ceil(this.timer)) * Sc.timeBonusPerSec;
        this.addScore(p, pts);
        this.events.push({ k: 'finish', pid: p.id, first, pts, x: r1(p.x), y: r1(p.y) });
        if (first) { this.anyFinished = true; this.hurry = C.timing.hurryMs / 1000; }
      }
    }

    if (this.hurry > 0) this.hurry -= DT;
    const live = [...this.players.values()].filter((p) => p.connected);
    const allDone = live.length > 0 && live.every((p) => p.finished);
    if (allDone || (this.anyFinished && this.hurry <= 0)) this.endLevel('finish');
    else if (this.timer <= 0) this.endLevel('time');
  }

  broadcastSnapshot(now) {
    const t = this.traffic;
    const snap = {
      t: now, ph: this.phase, lv: this.level, tm: r1(Math.max(0, this.timer)), hu: r1(this.hurry),
      cd: r1(this.phaseT),
      li: t && this.lvl.lights ? [t.light.state, r1(t.light.t)] : null,
      p: [...this.players.values()].map((p) => ({
        id: p.id, x: r1(p.x), y: r1(p.y), vx: r1(p.vx), vy: r1(p.vy), s: p.score, c: p.combo,
        cr: p.crashT > 0 ? 1 : 0, iv: p.invulnT > 0 ? 1 : 0, b: p.boostT > 0 ? 1 : 0, f: p.finished ? 1 : 0,
        on: p.connected ? 1 : 0, hc: r1(p.hornCd),
        dc: r1(p.dashCd), ds: p.phaseT > 0 ? 1 : 0, a: r1(p.airT), sh: p.shieldT > 0 ? 1 : 0, mg: p.magnetT > 0 ? 1 : 0, ti: p.tinyT > 0 ? 1 : 0,
        q: p.ack, qa: Math.round(p.ackAge), dh: p.dashT > 0 ? Math.round(p.dashT * 1000) : 0,
      })),
      v: t ? t.vehicles.map((v) => [v.id, v.ti, r1(v.x), r1(v.y), r1(v.vx), v.stun > 0 ? 1 : 0, v.signal > 0 ? (v.sigLane > v.lane ? 1 : -1) : 0]) : [],
      cn: t ? t.cones.map((c) => [r1(c.x), r1(c.y)]) : [],
      cg: this.coins.map((c) => (c.alive ? 1 : 0)).join(''),
    };
    // Snapshots are volatile (a late one is useless); events go on a reliable channel so none are lost.
    this.io.to(this.code).volatile.emit('snap', snap);
    if (this.events.length) this.io.to(this.code).emit('ev', { t: now, ev: this.events });
    this.events = [];
  }
}

class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.sockets = new Map(); // socket.id -> {room, pid | null(spectator)}
    this.timer = null; // the loop only runs while a room exists, so an idle server can sleep
  }

  newCode() {
    let code;
    do {
      code = '';
      for (let i = 0; i < C.server.roomCodeLength; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(opts) {
    const room = new Room(this, this.newCode(), opts);
    this.rooms.set(room.code, room);
    if (!this.timer) this.timer = setInterval(() => this.tickAll(), 1000 / C.server.tickRate);
    return room;
  }

  tickAll() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      try { room.tick(now); } catch (e) { console.error('room tick error', room.code, e); }
      // Garbage-collect empty rooms.
      if (room.players.size === 0 && room.spectators.size === 0) {
        if (!room.emptySince) room.emptySince = now;
        else if (now - room.emptySince > 5000) this.rooms.delete(room.code);
      } else room.emptySince = 0;
    }
    if (!this.rooms.size) { clearInterval(this.timer); this.timer = null; }
  }

  ctx(socket) {
    const c = this.sockets.get(socket.id);
    if (!c) return {};
    const room = this.rooms.get(c.code);
    return { room, p: room && c.pid ? room.players.get(c.pid) : null, c };
  }

  join(socket, room, p, spectator) {
    socket.join(room.code);
    this.sockets.set(socket.id, { code: room.code, pid: p ? p.id : null });
    socket.emit('joined', { code: room.code, pid: p ? p.id : null, token: p ? p.token : null, spectator: !!spectator, solo: room.solo });
    if (room.phase !== 'lobby') {
      if (room.phase === 'gameover' && room.results) socket.emit('results', room.results);
      else if (room.lvl) socket.emit('level', room.levelMsg());
    }
    room.broadcastLobby();
  }

  leave(socket) {
    const { room, c } = this.ctx(socket);
    this.sockets.delete(socket.id);
    if (!room) return;
    socket.leave(room.code);
    if (c.pid) room.removePlayer(c.pid);
    else { room.spectators.delete(socket.id); room.broadcastLobby(); }
  }

  handle(socket) {
    socket.on('hello', (msg = {}) => {
      if (this.sockets.has(socket.id)) this.leave(socket);
      const code = String(msg.room || '').toUpperCase().slice(0, 12);
      // 1) Reconnect: same token within the grace window reclaims the same car.
      if (msg.token && this.rooms.has(code)) {
        const room = this.rooms.get(code);
        const p = [...room.players.values()].find((x) => x.token === msg.token);
        if (p) {
          const old = this.io.sockets.sockets.get(p.socketId);
          if (old && old.id !== socket.id) { this.sockets.delete(old.id); old.leave(room.code); }
          p.socketId = socket.id; p.connected = true; p.discAt = 0;
          if (!room.hostId || !room.players.get(room.hostId)?.connected) room.hostId = p.id;
          if (room.solo) room.paused = false;
          room.events.push({ k: 'rejoin', pid: p.id, name: p.name });
          return this.join(socket, room, p);
        }
      }
      const mode = msg.mode;
      if (mode === 'rejoin') return socket.emit('err', { msg: 'That game has ended — start a new one!' });
      if (mode === 'spectate') {
        const room = this.rooms.get(code) || [...this.rooms.values()].find((r) => r.isPublic && r.phase !== 'lobby');
        if (!room) return socket.emit('err', { msg: 'No room to spectate right now.' });
        room.spectators.add(socket.id);
        return this.join(socket, room, null, true);
      }
      let room;
      if (mode === 'solo') room = this.createRoom({ solo: true });
      else if (mode === 'create') room = this.createRoom({ isPublic: false });
      else if (mode === 'join') {
        room = this.rooms.get(code);
        if (!room || room.solo) return socket.emit('err', { msg: 'Room ' + code + ' not found.' });
      } else { // quick match: prefer rooms in the lobby, then games in progress
        const open = [...this.rooms.values()].filter((r) => r.isPublic && r.players.size < C.server.maxPlayers);
        room = open.find((r) => r.phase === 'lobby') || open[0] || this.createRoom({ isPublic: true });
      }
      if (room.players.size >= C.server.maxPlayers) return socket.emit('err', { msg: 'Room is full (8 max). Try spectating!' });
      const p = room.addPlayer(socket, msg.name, msg.color, { car: msg.car, acc: msg.acc, horn: msg.horn, decal: msg.decal, trail: msg.trail });
      this.join(socket, room, p);
      if (room.solo) room.startGame();
    });

    socket.on('ready', (v) => { const { room, p } = this.ctx(socket); if (p) { p.ready = !!v; room.broadcastLobby(); } });

    socket.on('profile', (m = {}) => {
      const { room, p } = this.ctx(socket);
      if (!p) return;
      if (m.name) p.name = cleanName(m.name);
      const ci = m.color | 0;
      if (ci >= 0 && ci < C.colors.length && ![...room.players.values()].some((o) => o !== p && o.colorIdx === ci)) p.colorIdx = ci;
      Object.assign(p, custom(m, p));   // car, accessory and horn can change in the lobby
      room.broadcastLobby();
    });

    socket.on('start', (m = {}) => {
      const { room, p } = this.ctx(socket);
      if (!p || room.hostId !== p.id || room.phase !== 'lobby') return;
      room.startLevel = Math.max(1, Math.min(50, m.level | 0 || 1));
      room.startGame();
    });

    socket.on('again', () => {
      const { room, p } = this.ctx(socket);
      if (!p || room.phase !== 'gameover') return;
      if (room.solo) room.startGame();
      else if (room.hostId === p.id) room.backToLobby();
    });

    socket.on('endgame', () => {
      const { room, p } = this.ctx(socket);
      if (p && (room.hostId === p.id || room.solo) && room.phase !== 'lobby' && room.phase !== 'gameover') room.gameOver();
    });

    socket.on('input', (m) => {
      const { room, p } = this.ctx(socket);
      if (p && m) room.queueInput(p, m, false);
    });

    socket.on('dash', (m) => { const { room, p } = this.ctx(socket); if (p) room.queueInput(p, m, true); });
    socket.on('horn', () => { const { room, p } = this.ctx(socket); if (p && room.phase !== 'lobby') room.horn(p); });

    socket.on('emoji', (i) => {
      const { room, p } = this.ctx(socket);
      i = i | 0;
      if (!p || i < 0 || i >= C.emojis.length) return;
      const now = Date.now();
      if (p.lastEmoji && now - p.lastEmoji < 600) return; // spam limit
      p.lastEmoji = now;
      if (room.phase === 'lobby' || room.phase === 'gameover') room.io.to(room.code).emit('ev', { t: now, ev: [{ k: 'emoji', pid: p.id, e: i }] });
      else room.events.push({ k: 'emoji', pid: p.id, e: i });
    });

    socket.on('pause', (v) => { const { room } = this.ctx(socket); if (room && room.solo) room.paused = !!v; });

    socket.on('ping2', (t, ack) => { if (typeof ack === 'function') ack(Date.now()); });

    socket.on('leave', () => this.leave(socket));

    socket.on('disconnect', () => {
      const { room, p, c } = this.ctx(socket);
      this.sockets.delete(socket.id);
      if (!room) return;
      if (!c.pid) { room.spectators.delete(socket.id); room.broadcastLobby(); return; }
      if (p && p.socketId === socket.id) {
        p.connected = false; p.discAt = Date.now(); p.input = STILL; p.queue.length = 0;
        if (room.solo) room.paused = true; // solo game freezes while you're gone
        if (room.hostId === p.id) room.pickHost();
        room.events.push({ k: 'drop', pid: p.id, name: p.name });
        room.broadcastLobby();
      }
    });
  }
}

module.exports = { RoomManager, Room };
