// Client-side view of the server world.
// - Other players: interpolated between snapshots, rendered INTERP_MS in the past (no jitter).
// - Own car: predicted locally with the shared physics (instant steering). Each snapshot says which of our
//   inputs the server had used and for how long, so we compare like with like, replay what came after,
//   and slide out any difference instead of jumping.
// - Traffic: drawn where it will be when the server judges our current position, so what looks like a
//   miss is a miss.
const C = window.HD_CONFIG, S = window.HD_SIM;
const INTERP_MS = 100;
const TYPES = Object.keys(C.vehicles);
const HN = 512; // remembered prediction steps (over 2 s even at 240 fps)

export class Game {
  constructor(app) {
    this.app = app;
    this.h = { t: new Float64Array(HN), dt: new Float64Array(HN), dx: new Float32Array(HN), dy: new Float32Array(HN), ds: new Uint8Array(HN), sx: new Float32Array(HN), sy: new Float32Array(HN), x: new Float64Array(HN), y: new Float64Array(HN) };
    this.views = new Map(); this.out = []; this.vout = []; this.seenTick = 0;
    this.reset();
  }

  reset() {
    this.snaps = []; this.offset = null; this.level = null; this.coins = []; this.coinAlive = ''; this.pads = []; this.padHit = {};
    this.vehicles = new Map(); this.players = new Map(); this.latest = null;
    this.lastRecv = 0; this.cones = []; this.light = null;
    this.resetPrediction();
  }
  resetPrediction() {
    this.pred = null; this.off = { x: 0, y: 0 }; this.hn = 0; // hn = steps recorded so far
    this.clock = 0; this.dashNow = null; this.dashAt = 0; this.hornAt = 0; this.dashSent = 0; this.hornSent = 0;
  }

  onLevel(m) {
    this.level = m; this.coins = m.coins; this.pads = m.pads || []; this.padHit = {}; this.coinAlive = '1'.repeat(m.coins.length);
    this.pred = null; this.hn = 0; this.dashAt = 0; this.vehicles.clear(); this.snaps = [];
  }

  get lanes() { return this.level ? this.level.lvl.lanes : 2; }
  get worldH() { return S.worldHeight(this.lanes); }
  get rain() { return !!(this.level && this.level.lvl.rain); }

  onSnap(s) {
    const now = performance.now();
    const est = s.t - now;
    // Track the server clock; jump quickly if packets get faster, drift slowly otherwise.
    if (this.offset === null || est > this.offset) this.offset = est;
    else this.offset += (est - this.offset) * 0.05;
    this.snaps.push(s); if (this.snaps.length > 30) this.snaps.shift();
    this.latest = s; this.lastRecv = now;
    this.coinAlive = s.cg; this.cones = s.cn; this.light = s.li;
    this.reconcile(s, now);
  }

  me() {
    if (!this.latest || !this.app.pid) return null;
    for (const p of this.latest.p) if (p.id === this.app.pid) return p;
    return null;
  }

  // ---------- own car ----------
  reconcile(s, now) {
    const me = this.me(); if (!me) return;
    // cooldowns: what will be left when a press made now arrives
    const rtt = this.app.net.rtt;
    if (now - this.dashSent > rtt + 150) this.dashAt = now + Math.max(0, me.dc * 1000 - rtt);
    if (now - this.hornSent > rtt + 150) this.hornAt = now + Math.max(0, me.hc * 1000 - rtt);

    if (!this.pred || me.cr || me.f || s.ph !== 'playing') {
      // Server controls us while crashed / finished / counting down.
      if (this.pred) { this.off.x += this.pred.x - me.x; this.off.y += this.pred.y - me.y; this.capOffset(); }
      this.pred = { x: me.x, y: me.y, vx: me.vx, vy: me.vy, boostT: 0, dashT: 0, airT: 0 };
      this.hn = 0; return;
    }
    const h = this.h, sent = this.app.net.sentClock(me.q);
    const T = sent === null ? this.clock - rtt / 1000 : sent + me.qa / 1000; // the server's state, on our own clock
    const last = this.hn - 1, first = Math.max(0, this.hn - HN);
    if (last < first || T > h.t[last % HN]) return;
    let i = last; while (i > first && h.t[(i - 1) % HN] >= T) i--;
    const k0 = i % HN;
    if (T < h.t[k0] - h.dt[k0] - 1e-6) return; // before the history starts (just respawned)
    // where we thought we were at T
    const f = h.dt[k0] > 0 ? 1 - (h.t[k0] - T) / h.dt[k0] : 1, kp = (i - 1) % HN;
    const px = i > first ? h.x[kp] + (h.x[k0] - h.x[kp]) * f : h.x[k0], py = i > first ? h.y[kp] + (h.y[k0] - h.y[kp]) * f : h.y[k0];
    const hop = me.a > 0 && !(this.pred.airT > 0); // jump pads are decided by the server
    if (Math.hypot(me.x - px, me.y - py) < 2 && !hop) return;
    // replay everything we did after T on top of the server's truth
    const st = { x: me.x, y: me.y, vx: me.vx, vy: me.vy, boostT: me.b, airT: me.a, dashT: (me.dh || 0) / 1000 }, inp = { dx: 0, dy: 0 };
    for (let n = i; n <= last; n++) {
      const k = n % HN, part = n === i ? h.t[k] - T : h.dt[k];
      if (h.ds[k] && h.t[k] - h.dt[k] >= T - 1e-6) { inp.dx = h.sx[k]; inp.dy = h.sy[k]; S.applyDash(st, inp); }
      inp.dx = h.dx[k]; inp.dy = h.dy[k];
      S.stepPlayer(st, inp, part, this.lanes, this.rain);
      h.x[k] = st.x; h.y[k] = st.y;
    }
    this.off.x += this.pred.x - st.x; this.off.y += this.pred.y - st.y; this.capOffset();
    Object.assign(this.pred, st);
  }
  capOffset() { if (Math.hypot(this.off.x, this.off.y) > 140) this.off.x = this.off.y = 0; } // a respawn, not a correction

  driving() { const me = this.me(); return !!(me && this.pred && this.latest.ph === 'playing' && !me.cr && !me.f && me.on); }
  canDash(now) { return this.driving() && now >= this.dashAt; }
  canHonk(now) { const me = this.me(); return !!(me && !me.cr && now >= this.hornAt); }
  /** 0 = just used, 1 = ready. */
  ready(which, now) { const at = which === 'dash' ? this.dashAt : this.hornAt, cd = which === 'dash' ? C.dash.cooldownMs : C.horn.cooldownMs; return Math.max(0, Math.min(1, 1 - (at - now) / cd)); }

  /** Predict a dash so it feels instant; the server confirms it. */
  dash(dir, now) {
    this.dashSent = now; this.dashAt = now + C.dash.cooldownMs;
    this.dashNow = { dx: dir.dx, dy: dir.dy };
    S.applyDash(this.pred, dir);
  }

  /** Advance our own car by the real time since the last frame. */
  update(dt, inp) {
    const me = this.me();
    const k = Math.exp(-10 * dt); this.off.x *= k; this.off.y *= k;
    if (!this.driving()) { this.clock += dt; this.dashNow = null; return; }
    const step = Math.min(dt, 1), h = this.h, i = this.hn++ % HN;
    this.pred.boostT = me.b;
    h.ds[i] = this.dashNow ? 1 : 0; if (this.dashNow) { h.sx[i] = this.dashNow.dx; h.sy[i] = this.dashNow.dy; this.dashNow = null; }
    S.stepPlayer(this.pred, inp, step, this.lanes, this.rain);
    this.clock += dt;
    h.t[i] = this.clock; h.dt[i] = step; h.dx[i] = inp.dx; h.dy[i] = inp.dy; h.x[i] = this.pred.x; h.y[i] = this.pred.y;
  }

  // ---------- what the renderers draw (objects are reused from frame to frame) ----------
  /** All players at render time. */
  playerViews() {
    const out = this.out; out.length = 0;
    if (!this.snaps.length) return out;
    const rt = performance.now() + this.offset - INTERP_MS;
    let a = this.snaps[0], b = this.snaps[this.snaps.length - 1];
    for (let i = this.snaps.length - 1; i > 0; i--) {
      if (this.snaps[i - 1].t <= rt) { a = this.snaps[i - 1]; b = this.snaps[i]; break; }
    }
    const f = b.t === a.t ? 1 : Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
    const find = (list, id) => { for (const q of list) if (q.id === id) return q; return null; };
    for (const pb of b.p) {
      const pa = find(a.p, pb.id) || pb, L = find(this.latest.p, pb.id) || pb;
      let v = this.views.get(pb.id); if (!v) this.views.set(pb.id, v = {});
      Object.assign(v, L);
      if (pb.id === this.app.pid && this.pred) { v.x = this.pred.x + this.off.x; v.y = this.pred.y + this.off.y; v.vx = this.pred.vx; v.vy = this.pred.vy; v.me = true; if (performance.now() - this.dashSent < C.dash.phaseMs && this.dashSent) v.ds = 1; out.push(v); continue; }
      // Teleports (respawn) should snap, not slide across the screen.
      const jump = Math.hypot(pb.x - pa.x, pb.y - pa.y) > 120;
      v.x = jump ? pb.x : pa.x + (pb.x - pa.x) * f; v.y = jump ? pb.y : pa.y + (pb.y - pa.y) * f; v.vx = pb.vx; v.vy = pb.vy; v.me = false;
      out.push(v);
    }
    return out;
  }

  /** Traffic, carried forward to the moment our current position reaches the server. */
  trafficViews(dt) {
    const out = this.vout; out.length = 0;
    if (!this.latest) return out;
    const lag = performance.now() + this.offset + this.app.net.rtt - this.latest.t, stale = lag > 450;
    const ahead = Math.max(0, Math.min(0.35, lag / 1000)), seen = ++this.seenTick, fix = 1 - Math.exp(-12 * dt), slide = 1 - Math.exp(-14 * dt);
    for (const r of this.latest.v) {
      const id = r[0], vx = r[4], tx = r[2] + vx * ahead, y = r[3];
      let v = this.vehicles.get(id);
      if (!v) { v = { id, type: TYPES[r[1]], x: tx, y, spin: 0, hue: (id * 47) % 360 }; this.vehicles.set(id, v); }
      if (!stale) v.x += vx * dt; // drive on at its own speed, then ease out what's left: no lag behind the truth
      const e = tx - v.x; v.x = Math.abs(e) > 80 ? tx : v.x + e * fix;
      v.y += (y - v.y) * slide;
      v.vx = vx; v.stun = r[5]; v.sig = r[6]; v.spin += vx * dt / 15; v.seen = seen;
      // facing comes from the lane, so a car stopped at a red light doesn't flip around
      v.dir = S.laneDir(Math.max(0, Math.min(this.lanes - 1, Math.floor((v.y - S.roadTop()) / C.world.laneHeight))), this.lanes);
      out.push(v);
    }
    for (const [id, v] of this.vehicles) if (v.seen !== seen) this.vehicles.delete(id);
    return out;
  }
}
