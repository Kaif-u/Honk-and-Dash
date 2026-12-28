// Client-side view of the server world.
// - Other players: interpolated between snapshots, rendered INTERP_MS in the past (no jitter).
// - Own car: predicted locally with the shared physics (instant steering), softly corrected
//   toward the server's authoritative position.
// - Traffic: extrapolated to "now" from the latest snapshot so it lines up with the predicted car.
const C = window.HD_CONFIG, S = window.HD_SIM;
const INTERP_MS = 100;
const TYPES = Object.keys(C.vehicles);

export class Game {
  constructor(app) { this.app = app; this.reset(); }

  reset() {
    this.snaps = []; this.offset = null; this.level = null; this.coins = []; this.coinAlive = '';
    this.pred = null; this.hist = []; this.vehicles = new Map(); this.players = new Map(); this.latest = null;
    this.lastRecv = 0; this.cones = []; this.light = null;
  }

  onLevel(m) {
    this.level = m; this.coins = m.coins; this.pads = m.pads || []; this.padHit = {}; this.coinAlive = '1'.repeat(m.coins.length);
    this.pred = null; this.hist = []; this.vehicles.clear(); this.snaps = [];
  }

  get lanes() { return this.level ? this.level.lvl.lanes : 2; }
  get worldH() { return S.worldHeight(this.lanes); }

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

  me() { return this.latest && this.app.pid ? this.latest.p.find((p) => p.id === this.app.pid) : null; }

  reconcile(s, now) {
    const me = s.p.find((p) => p.id === this.app.pid);
    if (!me) return;
    if (!this.pred || me.cr || me.f || s.ph !== 'playing') {
      // Server controls us while crashed / finished / counting down.
      this.pred = { x: me.x, y: me.y, vx: me.vx, vy: me.vy, boostT: 0 };
      this.hist = []; return;
    }
    // Compare with where we predicted we were when this state was produced (~1 RTT ago).
    const target = now - this.app.net.rtt - 1000 / C.server.tickRate / 2;
    let h = null;
    for (const e of this.hist) if (!h || Math.abs(e.t - target) < Math.abs(h.t - target)) h = e;
    if (!h) return;
    // jump pads are decided by the server: copy the hop into the prediction
    if (me.a > (this.pred.airT || 0) + 0.12) { this.pred.airT = me.a; if (me.a > C.pads.airMs / 1000 * 0.6) this.pred.vy = -C.pads.launch; }
    const ex = me.x - h.x, ey = me.y - h.y, err = Math.hypot(ex, ey);
    const k = err > 70 ? 1 : err > 4 ? 0.15 : 0;
    if (!k) return;
    this.pred.x += ex * k; this.pred.y += ey * k;
    for (const e of this.hist) { e.x += ex * k; e.y += ey * k; }
    if (err > 70) { this.pred.vx = me.vx; this.pred.vy = me.vy; }
  }

  /** Predict a dash locally so it feels instant; the server confirms it. */
  dash(inp) {
    const me = this.me();
    if (!this.pred || !me || !this.latest || this.latest.ph !== 'playing' || me.cr || me.f) return false;
    const now = performance.now();
    if (me.dc > 0.05 || now < (this.dashLock || 0)) return false;
    this.dashLock = now + C.dash.cooldownMs - 150;
    S.applyDash(this.pred, inp);
    return true;
  }

  /** Advance local prediction. Called every frame. */
  update(dt, inp) {
    const me = this.me();
    if (!this.pred || !me || !this.latest) return;
    if (this.latest.ph === 'playing' && !me.cr && !me.f && me.on) {
      this.pred.boostT = me.b ? 1 : 0;
      const info = this.app.playerInfo(this.app.pid);
      S.stepPlayer(this.pred, inp, Math.min(dt, 0.05), this.lanes, this.level && this.level.lvl.rain, C.carById(info && info.car));
      const now = performance.now();
      this.hist.push({ t: now, x: this.pred.x, y: this.pred.y });
      while (this.hist.length && now - this.hist[0].t > 1000) this.hist.shift();
    }
  }

  /** Interpolated view of all players at render time. */
  playerViews() {
    const out = [];
    if (!this.snaps.length) return out;
    const rt = performance.now() + this.offset - INTERP_MS;
    let a = this.snaps[0], b = this.snaps[this.snaps.length - 1];
    for (let i = this.snaps.length - 1; i > 0; i--) {
      if (this.snaps[i - 1].t <= rt) { a = this.snaps[i - 1]; b = this.snaps[i]; break; }
    }
    const f = b.t === a.t ? 1 : Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
    const latestP = new Map(this.latest.p.map((p) => [p.id, p]));
    for (const pb of b.p) {
      const pa = a.p.find((q) => q.id === pb.id) || pb;
      const L = latestP.get(pb.id) || pb;
      // Teleports (respawn) should snap, not slide across the screen.
      const jump = Math.hypot(pb.x - pa.x, pb.y - pa.y) > 120;
      const v = {
        ...L, x: jump ? pb.x : pa.x + (pb.x - pa.x) * f, y: jump ? pb.y : pa.y + (pb.y - pa.y) * f,
        vx: pb.vx, vy: pb.vy,
      };
      if (pb.id === this.app.pid && this.pred) { v.x = this.pred.x; v.y = this.pred.y; v.vx = this.pred.vx; v.vy = this.pred.vy; v.me = true; }
      out.push(v);
    }
    return out;
  }

  /** Traffic extrapolated to the present, smoothed to hide small corrections. */
  trafficViews(dt) {
    if (!this.latest) return [];
    const ahead = Math.min(0.25, (performance.now() - this.lastRecv + this.app.net.rtt / 2) / 1000);
    const seen = new Set();
    for (const r of this.latest.v) {
      const [id, ti, x, y, vx, stun, sig] = r;
      const tx = x + vx * ahead;
      let v = this.vehicles.get(id);
      if (!v) { v = { id, type: TYPES[ti], x: tx, y, spin: 0, hue: (id * 47) % 360 }; this.vehicles.set(id, v); }
      v.x += (tx - v.x) * Math.min(1, dt * 18);
      v.y += (y - v.y) * Math.min(1, dt * 14);
      v.vx = vx; v.stun = stun; v.sig = sig; v.spin += vx * dt / 15;
      // facing comes from the lane, so a car stopped at a red light doesn't flip around
      v.dir = S.laneDir(Math.max(0, Math.min(this.lanes - 1, Math.floor((v.y - S.roadTop()) / C.world.laneHeight))), this.lanes);
      seen.add(id);
    }
    for (const id of this.vehicles.keys()) if (!seen.has(id)) this.vehicles.delete(id);
    return [...this.vehicles.values()];
  }
}
