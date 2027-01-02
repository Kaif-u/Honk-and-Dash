// Canvas renderer: camera, scenery, vehicles, players, particles, overlays.
// Art lives in sprites.js (vehicles, pickups) and scenery.js (world); this file composes a frame.
import { drawTraffic, drawPlayerCar, drawCoin, drawStarPickup, drawCone, sparkle, rr, INK, shade } from './sprites.js';
import { Scenery, THEMES } from './scenery.js';
const C = window.HD_CONFIG, S = window.HD_SIM;
const W = C.world.width;
const MAX_PARTICLES = 360;
const TAU = Math.PI * 2;
const TYPES = Object.keys(C.vehicles);
const rand = (a, b) => a + Math.random() * (b - a);

export class Renderer {
  constructor(app, canvas) {
    this.app = app; this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.cam = { x: W / 2, y: 400, scale: 1 }; this.shake = 0; this.t = 0;
    this.particles = []; this.pops = []; this.rings = []; this.bubbles = []; this.skids = [];
    this.pdisp = new Map(); // per-player squash/stretch + trails
    this.scenery = new Scenery();
    this.clouds = Array.from({ length: 5 }, () => ({ x: rand(-300, W + 300), y: rand(-200, 700), r: rand(140, 260), v: rand(8, 18) }));
    this.rain = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), l: rand(10, 22) }));
    this.snow = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: rand(1.2, 3.4), v: rand(0.04, 0.12), ph: rand(0, 6) }));
    this.demo = null;
    if (document.fonts) document.fonts.ready.then(() => { this.scenery.fontsOk = true; });
    this.resize(); addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr || 2); this.clean = false;
    this.cv.width = Math.floor(innerWidth * this.dpr); this.cv.height = Math.floor(innerHeight * this.dpr);
    this.cw = innerWidth; this.ch = innerHeight;
    // Phones see ~560 world px and follow the car; big screens zoom in for chunkier art.
    this.cam.scale = Math.max(0.45, Math.min(this.cw / 560, this.ch / 600, 1.7));
    this.vig = null;
  }

  get settings() { return this.app.ui.settings; }

  // ---------------- effects API (called from event handlers) ----------------
  addShake(n) { if (this.settings.shake && !this.settings.reduced) this.shake = Math.min(18, this.shake + n); }
  // while the 3D world is on, this.fx3d draws these on the graphics chip instead
  burst(x, y, n, colors, kind = 'confetti', speed = 260) {
    if (this.fx3d) return this.fx3d.burst(x, y, n, colors, kind, speed);
    if (this.settings.reduced) n = Math.ceil(n / 3);
    for (let i = 0; i < n && this.particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * TAU, s = rand(0.3, 1) * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (kind === 'confetti' ? 80 : 0), life: rand(0.5, 1.1), max: 1,
        c: colors[(Math.random() * colors.length) | 0], size: kind === 'spark' ? rand(2, 4) : rand(4, 8), kind, rot: Math.random() * 6, vr: rand(-10, 10) });
    }
    if (kind === 'confetti' && n > 15) this.puff(x, y, 6, '#ffffff', 26); // crash smoke
  }
  puff(x, y, n, color = '#e8e3f5', size = 10, vx = 0) {
    if (this.fx3d) return this.fx3d.puff(x, y, n, color, size, vx);
    for (let i = 0; i < n && this.particles.length < MAX_PARTICLES; i++) {
      this.particles.push({ x: x + rand(-6, 6), y: y + rand(-6, 6), vx: vx + rand(-30, 30), vy: rand(-30, 10), life: rand(0.5, 0.9), max: 0.9, c: color, size: size * rand(0.6, 1), kind: 'puff', rot: 0, vr: 0 });
    }
  }
  pop(x, y, text, color = '#ffe14d', size = 26) { this.pops.push({ x, y, text, color, size, life: 1.1, max: 1.1 }); if (this.pops.length > 30) this.pops.shift(); }
  ring(x, y, color) { if (this.fx3d) return this.fx3d.ring(x, y, color); this.rings.push({ x, y, r: 10, life: 0.5, color }); }
  squash(pid, sx, sy) { const d = this.pd(pid); d.sx = sx; d.sy = sy; }
  honked(pid) { this.pd(pid).honkT = 0.7; }
  flash(a = 0.35) { if (!this.settings.reduced) this.flashA = Math.max(this.flashA || 0, a); }
  punch(z) { if (!this.settings.reduced) this.zoomV = (this.zoomV || 0) + z * 8; }
  victory(pid) { this.pd(pid).victory = 1; }
  bubble(pid, emoji) { this.bubbles = this.bubbles.filter((b) => b.pid !== pid); this.bubbles.push({ pid, emoji, life: 2.2 }); }
  pd(pid) {
    let d = this.pdisp.get(pid);
    if (!d) { d = { sx: 1, sy: 1, vsx: 0, vsy: 0, spin: 0, trail: [], lastVx: 0, honkT: 0, dust: 0 }; this.pdisp.set(pid, d); }
    return d;
  }

  // ---------------- main draw ----------------
  render(dt, players, traffic) {
    const g = this.app.game, ctx = this.ctx, st = this.settings;
    this.t += dt;
    // auto quality: a slow device drops to fewer pixels instead of stuttering
    this.perfT = (this.perfT || 0) + dt; this.perfN = (this.perfN || 0) + 1;
    if (this.perfT > 2) {
      const fps = this.perfN / this.perfT; this.perfT = 0; this.perfN = 0;
      if (fps < 45 && (this.maxDpr || 2) > 1) { this.maxDpr = Math.max(1, (this.maxDpr || 2) - 0.5); this.resize(); }
    }
    let lvl = g.level ? g.level.lvl : null, info = (id) => this.app.playerInfo(id);
    if (!this.app.inGame || !lvl) { // attract mode behind the menus
      const d = this.demoScene(dt); lvl = d.lvl; players = d.players; traffic = d.traffic; info = d.info;
    } else this.demo = null;
    const th = THEMES[lvl.theme] || THEMES.city;
    const worldH = S.worldHeight(lvl.lanes);
    const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes);

    // Camera: follow the focus car with a little look-ahead toward the finish.
    const focus = players.find((p) => p.id === this.app.focusId()) || null;
    // camera zoom: eases out a touch at speed, springs on punches
    const fsp = focus && !this.demo ? Math.hypot(focus.vx || 0, focus.vy || 0) : 0;
    this.zoom = this.zoom || 1; this.zoomV = this.zoomV || 0;
    this.zoomV += ((1 - fsp / 2600 - this.zoom) * 60 - this.zoomV * 9) * dt; this.zoom += this.zoomV * dt;
    const sc = this.demo ? Math.max(0.4, Math.min(this.cw / 1150, this.ch / (worldH + 60), 1.3)) : this.cam.scale * this.zoom;
    const vw = this.cw / sc, vh = this.ch / sc;
    let tx = W / 2, ty = worldH / 2;
    if (focus && !this.demo) { tx = focus.x; ty = focus.y - 70 + (focus.vy || 0) * 0.25; }
    if (this.demo) tx = W / 2 + Math.sin(this.t * 0.12) * Math.max(0, (W - vw) / 2 + 40);
    tx = vw >= W + 60 ? W / 2 : Math.max(vw / 2 - 40, Math.min(W - vw / 2 + 40, tx));
    ty = vh >= worldH + 120 ? worldH / 2 - 20 : Math.max(vh / 2 - 140, Math.min(worldH - vh / 2 + 30, ty));
    const k = st.reduced ? 1 : Math.min(1, dt * 6);
    this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    if (Math.abs(this.cam.x - tx) > 600 || Math.abs(this.cam.y - ty) > 600) { this.cam.x = tx; this.cam.y = ty; }
    this.shake *= Math.pow(0.002, dt);
    const shx = (Math.random() - 0.5) * this.shake, shy = (Math.random() - 0.5) * this.shake;

    this.scenery.ensure(lvl, this.dpr * (this.demo ? sc : this.cam.scale)); // base zoom only, so camera punches never repaint the world
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.fillStyle = th.ground; ctx.fillRect(0, 0, this.cw, this.ch);
    ctx.save();
    ctx.translate(this.cw / 2 + shx, this.ch / 2 + shy);
    ctx.scale(sc, sc);
    ctx.translate(-this.cam.x, -this.cam.y);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    const vx0 = this.cam.x - (this.cw / 2 + 20) / sc, vy0 = this.cam.y - (this.ch / 2 + 20) / sc;
    this.scenery.drawStatic(ctx, { x0: vx0, y0: vy0, x1: vx0 + (this.cw + 40) / sc, y1: vy0 + (this.ch + 40) / sc });
    this.scenery.drawUnder(ctx, this.t, g);
    this.drawSkids(ctx, dt);
    this.drawCrowd(ctx, worldH, vx0, vx0 + (this.cw + 40) / sc, dt);
    if (!this.demo) this.drawPads(ctx, g);
    if (!this.demo) { this.drawCoins(ctx, g); for (const [x, y] of g.cones || []) drawCone(ctx, x, y); }

    // Traffic stays inside the road band (it enters and leaves through the tunnels).
    const night = th.night || lvl.rain;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, rt - 6, W, rb - rt + 22); ctx.clip();
    if (night) this.drawHeadlights(ctx, traffic);
    for (const v of traffic) {
      this.trafficFx(v, dt);
      drawTraffic(ctx, v, this.t, night, focus);
    }
    ctx.restore();

    for (const p of players) this.drawPlayer(ctx, p, dt, info(p.id), th);
    this.drawFx(ctx, dt);
    this.scenery.drawOver(ctx, this.t, dt, g);
    if (th.clouds && !st.reduced) this.drawCloudShadows(ctx, dt);
    for (const p of players) this.drawTag(ctx, p, info(p.id));
    ctx.restore();

    // Screen-space overlays
    if (lvl.rain) this.drawRain(ctx, dt);
    if (lvl.theme === 'snow' && !st.reduced) this.drawSnow(ctx, dt);
    const me = players.find((p) => p.me);
    if (me && me.b && !st.reduced) this.drawSpeedLines(ctx);
    this.drawVignette(ctx, th);
    if (this.flashA > 0) { ctx.fillStyle = `rgba(255,255,255,${this.flashA})`; ctx.fillRect(0, 0, this.cw, this.ch); this.flashA = Math.max(0, this.flashA - dt * 2.5); }
    if (this.demo) return;
    if (lvl.lights && g.light) this.drawLightHud(ctx, g.light);
    this.drawMinimap(ctx, players, worldH);
  }

  // ---------------- attract mode for the menus ----------------
  /** A quiet street for behind the menus. big = the 3D version: wider, and one world per visit (building one takes a moment). */
  demoScene(dt, big = false) {
    const themes = C.themes, fresh = !this.demo || this.demo.big !== big;
    if (fresh) this.demo = { big, tIdx: big ? (Math.random() * themes.length) | 0 : 0, tT: 0, veh: [], id: 1, spawn: [] };
    const D = this.demo;
    D.tT += dt;
    if (D.tT > 14 && !big) { D.tT = 0; D.tIdx = (D.tIdx + 1) % themes.length; D.veh = []; }
    const lvl = { lanes: big ? 7 : 5, island: big ? 3 : 2, theme: themes[D.tIdx], rain: false, lights: false };
    if (fresh) for (let i = 0; i < 90; i++) this.demoTraffic(D, lvl, 0.1); // start with traffic already on the road
    this.demoTraffic(D, lvl, dt);
    // the player's own garage car(s) waiting on the start grid
    const lobby = this.app.lobby && this.app.lobby.players && this.app.lobby.players.length ? this.app.lobby.players : null;
    const prof = this.app.ui.profile || {};
    const list = lobby ? lobby.map((p, i) => ({ id: 'demo' + i, name: p.name, colorIdx: p.colorIdx, car: p.car, acc: p.acc, decal: p.decal, trail: p.trail, slot: p.slot ?? i, me: p.id === this.app.pid }))
      : [{ id: 'demo0', name: prof.name || 'You', colorIdx: prof.color || 0, car: prof.car, acc: prof.acc, decal: prof.decal, trail: prof.trail, slot: 0, me: true }];
    const sy = S.startY(lvl.lanes);
    const players = list.map((p, i) => ({ id: p.id, x: S.startX(p.slot), y: sy + Math.sin(this.t * 3 + i) * 1.5, vx: 0, vy: 0, on: true, me: false, idle: true }));
    const byId = new Map(list.map((p) => [p.id, p]));
    return { lvl, players, traffic: D.veh, info: (id) => byId.get(id) };
  }

  demoTraffic(D, lvl, dt) {
    if (D.spawn.length !== lvl.lanes) D.spawn = Array.from({ length: lvl.lanes }, (_, i) => i * 0.7);
    for (let i = 0; i < lvl.lanes; i++) {
      if (i === lvl.island) continue;
      D.spawn[i] -= dt;
      if (D.spawn[i] <= 0) {
        const pool = ['car', 'car', 'car', 'truck', 'bus', 'bike', 'cart', 'tire'], type = pool[(Math.random() * pool.length) | 0];
        const dir = S.laneDir(i, lvl.lanes), spec = C.vehicles[type], sp = (90 + i * 12) * spec.speedMul;
        D.veh.push({ id: D.id++, type, dir, x: dir > 0 ? -200 : W + 200, y: S.laneY(i), vx: dir * sp, cruise: sp, spin: 0, stun: 0, sig: 0, lane: i });
        D.spawn[i] = rand(2.2, 4.2);
      }
    }
    for (const v of D.veh) {
      let sp = v.cruise; for (const o of D.veh) if (o !== v && o.lane === v.lane) { const gap = (o.x - v.x) * v.dir; if (gap > 0 && gap < 190) sp = Math.min(sp, Math.abs(o.vx)); } // nobody drives through anybody
      v.vx = v.dir * sp; v.x += v.vx * dt; v.spin += v.vx * dt / 15;
    }
    D.veh = D.veh.filter((v) => v.x > -260 && v.x < W + 260);
  }

  // ---------------- vehicles ----------------
  trafficFx(v, dt) {
    // brake lights when a vehicle is slowing down (e.g. car-following or a red light)
    const s = Math.abs(v.vx || 0);
    if (v._ps !== undefined) v._br = s < v._ps - 1.5 ? 0.35 : Math.max(0, (v._br || 0) - dt);
    if (v._py !== undefined && dt > 0) v.vyv = (v.vyv || 0) * 0.8 + ((v.y - v._py) / dt) * 0.2;
    v._py = v.y;
    v._ps = s; v.brake = v._br > 0 || (s < 4 && v.type !== 'tire');
    if (this.settings.reduced || v.type === 'cart' || v.type === 'tire') return;
    v._puff = (v._puff || Math.random()) - dt * (v.type === 'truck' || v.type === 'bus' ? 1.6 : 0.8);
    if (v._puff <= 0) {
      v._puff = rand(0.6, 1.4);
      const dir = v.dir || Math.sign(v.vx || 1), spec = C.vehicles[v.type];
      this.puff(v.x - dir * (spec.w / 2 + 4), v.y + spec.h / 2 - 8, 1, 'rgba(230,225,245,.7)', v.type === 'truck' ? 9 : 6, -dir * 20);
    }
  }

  drawHeadlights(ctx, traffic) {
    if (!this.beamCv) {
      const cv = document.createElement('canvas'); cv.width = 150; cv.height = 100;
      const c = cv.getContext('2d'), g = c.createLinearGradient(0, 0, 150, 0);
      g.addColorStop(0, 'rgba(255,240,170,.17)'); g.addColorStop(1, 'rgba(255,240,170,0)');
      c.fillStyle = g; c.beginPath(); c.moveTo(0, 35); c.lineTo(150, 0); c.lineTo(150, 100); c.lineTo(0, 65); c.closePath(); c.fill();
      this.beamCv = cv;
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const v of traffic) {
      if (v.type === 'cart' || v.type === 'tire') continue;
      const dir = v.dir || Math.sign(v.vx || 1), spec = C.vehicles[v.type], fx = v.x + dir * spec.w / 2, h = spec.h * 1.8;
      ctx.save(); ctx.translate(fx, v.y); ctx.scale(dir, 1); ctx.drawImage(this.beamCv, 0, -h / 2, 150, h); ctx.restore();
    }
    ctx.restore();
  }

  drawCoins(ctx, g) {
    for (let i = 0; i < g.coins.length; i++) {
      if (g.coinAlive[i] !== '1') continue;
      const c = g.coins[i];
      if (c.box) this.drawBox(ctx, c.x, c.y); else if (c.star) drawStarPickup(ctx, c.x, c.y, this.t); else drawCoin(ctx, c.x, c.y, this.t, c.id);
    }
  }

  drawBox(ctx, x, y) {
    const t = this.t, b = Math.abs(Math.sin(t * 4 + x)) * 6, w = Math.sin(t * 3 + y) * 0.15;
    ctx.fillStyle = 'rgba(20,10,40,.3)'; ctx.beginPath(); ctx.ellipse(x, y + 14, 14 - b, 5, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y - b); ctx.rotate(w);
    const hue = (t * 120) % 360;
    ctx.fillStyle = `hsl(${hue},90%,60%)`; ctx.strokeStyle = '#1b1033'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.rect(-13, -13, 26, 26); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-11, -11, 22, 6);
    ctx.fillStyle = '#fff'; ctx.font = '900 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeText('?', 0, 2); ctx.fillText('?', 0, 2);
    ctx.restore();
  }

  drawPads(ctx, g) {
    const pads = g.pads || [];
    for (const pd of pads) {
      const hit = g.padHit[pd.id] || 0, age = this.t - hit, sq = age < 0.4 ? Math.sin(age * 25) * (0.4 - age) : 0;
      const r = C.pads.radius;
      ctx.save(); ctx.translate(pd.x, pd.y); ctx.scale(1 + sq, 1 - sq);
      ctx.fillStyle = '#1b1033'; ctx.beginPath(); ctx.ellipse(0, 4, r + 3, r * 0.62 + 3, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2fd07a'; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.62, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#7cff6b'; ctx.beginPath(); ctx.ellipse(0, -2, r * 0.7, r * 0.4, 0, 0, TAU); ctx.fill();
      const bob = (this.t * 2 + pd.x * 0.01) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${1 - bob})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-7, 4 - bob * 10); ctx.lineTo(0, -4 - bob * 10); ctx.lineTo(7, 4 - bob * 10); ctx.stroke();
      ctx.restore();
    }
  }

  // original little fans behind the fences, bopping to the music beat
  drawCrowd(ctx, worldH, x0, x1, dt) {
    if (this.settings.reduced) return;
    const bt = this.app.audio && this.app.audio.beat ? this.app.audio.beat() : null;
    const beat = bt == null ? this.t * 2 : bt;
    const hype = this.crowdHype = Math.max(0, (this.crowdHype || 0) - dt);
    const cols = ['#ff3c8e', '#ffe14d', '#3ce0ff', '#7cff6b', '#b388ff', '#ff8a3d'];
    for (const [yy, flip] of [[-14, 1], [worldH + 14, -1]]) {
      for (let x = Math.max(20, Math.floor(x0 / 46) * 46 + 23); x < Math.min(W - 20, x1); x += 46) {
        const i = Math.round(x / 46), ph = (beat + i * 0.25) % 1, hop = Math.pow(Math.sin(ph * Math.PI), 2) * (hype > 0 ? 12 : 5);
        const cx = x + Math.sin(i * 7.3) * 8, cy = yy - hop * flip - (flip < 0 ? 0 : 0);
        const col = cols[i % cols.length];
        ctx.fillStyle = col; ctx.strokeStyle = '#1b1033'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(cx, cy, 9, 11, 0, 0, TAU); ctx.fill(); ctx.stroke();
        // waving arms
        const arm = hype > 0 || i % 3 === 0 ? Math.sin(beat * Math.PI * 2 + i) * 0.6 : 0.2;
        ctx.beginPath(); ctx.moveTo(cx - 8, cy - 2); ctx.lineTo(cx - 15, cy - 12 + arm * 8);
        ctx.moveTo(cx + 8, cy - 2); ctx.lineTo(cx + 15, cy - 12 - arm * 8); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx - 3, cy - 3, 2.6, 0, TAU); ctx.arc(cx + 3, cy - 3, 2.6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1b1033'; ctx.beginPath(); ctx.arc(cx - 3, cy - 3, 1.2, 0, TAU); ctx.arc(cx + 3, cy - 3, 1.2, 0, TAU); ctx.fill();
        if (i % 5 === 2) { // a fan holding up a sign
          ctx.fillStyle = '#fff'; ctx.fillRect(cx - 14, cy - 34 - hop * 0.5, 28, 14); ctx.strokeRect(cx - 14, cy - 34 - hop * 0.5, 28, 14);
          ctx.fillStyle = '#ff3c8e'; ctx.font = '900 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(['GO!', 'HONK', 'DASH', '10/10', 'W', 'VIBES'][((i / 5) | 0) % 6], cx, cy - 27 - hop * 0.5);
        }
      }
    }
  }

  dashFx(e) {
    if (this.settings.reduced || e.x == null) return;
    if (this.fx3d) return this.fx3d.dash(e);
    for (let i = 0; i < 8; i++) this.puff(e.x + rand(-14, 14), e.y + rand(-10, 20), 1, 'rgba(200,240,255,.8)', 7);
  }
  padHit(id) { this.app.game.padHit[id] = this.t; }
  cheer(x) {
    if (this.settings.reduced) return;
    this.crowdHype = 2.5;
    if (this.fx3d) return this.fx3d.cheer(x);
    const y = S.roadTop() - 40;
    for (const px of [x - 90, x + 90]) this.burst(px, y, 24, ['#ff3c8e', '#ffe14d', '#3ce0ff', '#7cff6b'], 'confetti', 340);
  }

  drawPlayer(ctx, p, dt, info, th) {
    if (!info) return;
    const d = this.pd(p.id), P = C.player, st = this.settings;
    // Squash & stretch spring + turn wobble.
    const turn = (p.vx || 0) - d.lastVx; d.lastVx = p.vx || 0;
    if (Math.abs(turn) > 60 && !st.reduced) {
      d.sx += 0.04; d.sy -= 0.04;
      if (Math.abs(turn) > 120) this.addSkid(p.x, p.y, P);
    }
    const kk = 180, damp = 12;
    d.vsx += ((1 - d.sx) * kk - d.vsx * damp) * dt; d.vsy += ((1 - d.sy) * kk - d.vsy * damp) * dt;
    d.sx += d.vsx * dt; d.sy += d.vsy * dt;
    d.spin = p.cr ? d.spin + dt * 14 : 0;
    if (d.victory > 0) d.victory = Math.max(0, d.victory - dt * 1.4);
    d.honkT = Math.max(0, d.honkT - dt);
    if (p.cr && Math.random() < dt * 20) this.addSkid(p.x, p.y, P);
    // dust puffs when driving fast
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    d.dust -= dt;
    if (speed > 150 && d.dust <= 0 && !st.reduced && !th.night) { d.dust = 0.12; this.puff(p.x + rand(-8, 8), p.y + P.h / 2, 1, 'rgba(255,255,255,.55)', 6); }
    // boost trail in the player's chosen style
    if (p.b && !st.reduced) { d.trail.push({ x: p.x + rand(-2, 2), y: p.y + P.h / 2, t: this.t }); if (d.trail.length > 22) d.trail.shift(); }
    else if (d.trail.length) d.trail.shift();
    this.drawTrail(ctx, d.trail, info.trail || 'rainbow', C.colors[info.colorIdx]);
    if (th.night) { // neon underglow
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const col = C.colors[info.colorIdx], gg = ctx.createRadialGradient(p.x, p.y + 4, 4, p.x, p.y + 4, 46);
      gg.addColorStop(0, shade(col, 0, 0.55)); gg.addColorStop(1, shade(col, 0, 0));
      ctx.fillStyle = gg; ctx.fillRect(p.x - 46, p.y - 42, 92, 92); ctx.restore();
    }
    // heading spring with a little overshoot: the car swings into turns instead of sliding sideways
    const hvx = p.vx || 0, hvy = p.vy || 0;
    let target = Math.abs(hvx) < 8 ? 0 : Math.max(-1, Math.min(1, Math.atan2(hvx, Math.max(60, -hvy))));
    if (hvy > 40) target = Math.max(-0.3, Math.min(0.3, -hvx / 400)); // reversing: gentle opposite tilt
    if (st.reduced) target *= 0.4;
    d.head = d.head || 0; d.headV = d.headV || 0;
    d.headV += ((target - d.head) * 160 - d.headV * 14) * dt; d.head += d.headV * dt;
    if (Math.abs(d.headV) > 4.5 && speed > 120 && !st.reduced) { // drift: smoke and rubber
      d.drift = (d.drift || 0) - dt;
      if (d.drift <= 0) { d.drift = 0.05; this.addSkid(p.x, p.y, P); this.puff(p.x - Math.sin(d.head) * 14, p.y + P.h / 2, 1, 'rgba(240,236,250,.7)', 8, -hvx * 0.2); }
    }
    // jump pads: lift the car, keep a shadow on the ground
    const air = Math.max(0, p.a || 0), airMax = C.pads.airMs / 1000, hh = air > 0 ? Math.sin(Math.PI * Math.min(1, 1 - air / airMax)) : 0;
    if (hh > 0) {
      ctx.fillStyle = `rgba(20,10,40,${0.35 - hh * 0.15})`;
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 6, 24 * (1 - hh * 0.3), 10 * (1 - hh * 0.3), 0, 0, TAU); ctx.fill();
    }
    // dash: afterimages and see-through phase
    if (p.ds && !st.reduced) {
      d.ghosts = d.ghosts || []; d.ghosts.push({ x: p.x, y: p.y, h: d.head, life: 0.25 });
    }
    if (d.ghosts && d.ghosts.length) {
      for (const gh of d.ghosts) gh.life -= dt;
      d.ghosts = d.ghosts.filter((gh) => gh.life > 0);
      const col = C.colors[info.colorIdx];
      for (const gh of d.ghosts) {
        ctx.save(); ctx.globalAlpha = gh.life * 1.6; ctx.translate(gh.x, gh.y); ctx.rotate(gh.h);
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-P.w / 2, -P.h / 2, P.w, P.h, 9) : ctx.rect(-P.w / 2, -P.h / 2, P.w, P.h); ctx.fill();
        ctx.restore();
      }
    }
    // power-up auras (drawn under the car)
    if (p.mg) {
      const r = C.powerups.magnetRadius * (0.85 + 0.15 * Math.sin(this.t * 6));
      ctx.save(); ctx.strokeStyle = 'rgba(255,80,140,.45)'; ctx.lineWidth = 3; ctx.setLineDash([10, 12]); ctx.lineDashOffset = -this.t * 60;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.5, 0, TAU); ctx.stroke(); ctx.restore();
    }
    if ((p.c || 0) >= 5 && !st.reduced) { // ON FIRE aura for long combos
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const a = this.t * 5 + i * 1.05, fr = 30 + Math.sin(this.t * 13 + i) * 5;
        ctx.fillStyle = i % 2 ? 'rgba(255,140,40,.35)' : 'rgba(255,220,60,.3)';
        ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * fr * 0.6, p.y + Math.sin(a) * fr * 0.8, 10, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    if (!p.on) ctx.globalAlpha = 0.35;
    if (p.ds) ctx.globalAlpha = 0.55;
    if (p.iv && Math.floor(this.t * 12) % 2) ctx.globalAlpha = 0.4;
    ctx.save(); ctx.translate(p.x, p.y - hh * 26);
    if (hh > 0) ctx.scale(1 + 0.35 * hh, 1 + 0.35 * hh);
    if (p.ti) ctx.scale(C.powerups.tinyScale, C.powerups.tinyScale);
    ctx.rotate(p.cr ? d.spin : d.victory > 0 ? (1 - d.victory) * TAU * 2 : d.head);
    if (d.victory > 0) { const j = Math.sin((1 - d.victory) * Math.PI); ctx.translate(0, -j * 10); ctx.scale(1 + j * 0.25, 1 + j * 0.25); }
    // body roll & suspension: lean with steering, squat when accelerating
    const acc = (p.vy || 0) - (d.lastVy || 0); d.lastVy = p.vy || 0;
    d.pitch = (d.pitch || 0) * 0.85 + Math.max(-0.06, Math.min(0.06, acc / 400)) * 0.15;
    ctx.scale(1, 1 + d.pitch); ctx.translate(0, Math.sin(this.t * 16 + (info.slot || 0)) * 0.5 * Math.min(1, speed / 120));
    ctx.scale(d.sx, d.sy);
    if (p.idle) ctx.translate(0, Math.sin(this.t * 18) * 0.4); // engine idling rumble
    drawPlayerCar(ctx, {
      car: info.car, acc: info.acc, decal: info.decal, color: C.colors[info.colorIdx], t: this.t, cr: p.cr, boost: p.b,
      vx: hvx * Math.cos(d.head) + hvy * Math.sin(d.head), vy: -hvx * Math.sin(d.head) + hvy * Math.cos(d.head), finished: p.f, honk: d.honkT > 0, blinkSeed: (info.slot || 0) * 0.9,
    });
    if (st.colorblind) { // shape symbol so colours aren't the only cue
      ctx.fillStyle = '#000'; ctx.font = '700 14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(C.shapes[info.slot % 8], 0, P.h / 2 - 6);
    }
    ctx.restore();
    if (p.sh) { // shield bubble
      const r = 38 + Math.sin(this.t * 5) * 2;
      ctx.save(); ctx.globalAlpha = 0.9;
      const gb = ctx.createRadialGradient(p.x - 10, p.y - hh * 26 - 12, 4, p.x, p.y - hh * 26, r);
      gb.addColorStop(0, 'rgba(255,255,255,.5)'); gb.addColorStop(0.7, 'rgba(90,220,255,.12)'); gb.addColorStop(1, 'rgba(90,220,255,.55)');
      ctx.fillStyle = gb; ctx.strokeStyle = 'rgba(160,240,255,.9)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y - hh * 26, r, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (p.me && p.dc > 0.05 && !p.f) { // dash cooldown ring
      const f = 1 - Math.min(1, p.dc / (C.dash.cooldownMs / 1000));
      ctx.save(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(27,16,51,.35)';
      ctx.beginPath(); ctx.arc(p.x, p.y + P.h / 2 + 12, 7, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#7cff6b'; ctx.beginPath(); ctx.arc(p.x, p.y + P.h / 2 + 12, 7, -Math.PI / 2, -Math.PI / 2 + f * TAU); ctx.stroke(); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawTrail(ctx, trail, style, col) {
    const n = trail.length; if (!n) return;
    for (let i = 0; i < n; i++) {
      const tp = trail[i], f = (i + 1) / n, age = this.t - tp.t;
      ctx.globalAlpha = f * 0.85;
      if (style === 'fire') {
        const r = 4 + f * 9;
        ctx.fillStyle = f > 0.7 ? '#ffe14d' : f > 0.4 ? '#ff8a3d' : '#ff3c5c';
        ctx.beginPath(); ctx.arc(tp.x + Math.sin(age * 30 + i) * 2, tp.y + age * 20, r, 0, TAU); ctx.fill();
      } else if (style === 'hearts') {
        if (i % 3) continue;
        const s = 4 + f * 5, x = tp.x + Math.sin(i * 1.7) * 6, y = tp.y + age * 10;
        ctx.fillStyle = i % 6 ? '#ff3cac' : '#ff9ad0';
        ctx.beginPath(); ctx.moveTo(x, y + s); ctx.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.6, y - s * 1.4, x, y - s * 0.4); ctx.bezierCurveTo(x + s * 0.6, y - s * 1.4, x + s * 1.6, y - s * 0.2, x, y + s); ctx.fill();
        ctx.lineWidth = 1.2; ctx.strokeStyle = INK; ctx.stroke();
      } else if (style === 'bubbles') {
        if (i % 2) continue;
        const r = 3 + f * 6, x = tp.x + Math.sin(i * 2.3 + age * 4) * 7;
        ctx.strokeStyle = '#bff3ff'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, tp.y, r, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(191,243,255,.25)'; ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - r * 0.35, tp.y - r * 0.35, r * 0.25, 0, TAU); ctx.fill();
      } else if (style === 'confetti') {
        const k = ['#ff3cac', '#00e5ff', '#ffe14d', '#7cff6b', '#b46bff'][i % 5];
        ctx.save(); ctx.translate(tp.x + Math.sin(i * 2.1) * 9, tp.y + age * 14); ctx.rotate(age * 9 + i);
        ctx.fillStyle = k; ctx.fillRect(-3, -1.6, 6, 3.2); ctx.restore();
      } else if (style === 'stars') {
        if (i % 2) continue;
        sparkle(ctx, tp.x + Math.sin(i * 1.3) * 8, tp.y, 3 + f * 6);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(tp.x - Math.sin(i * 1.3) * 6, tp.y + 3, 1.6, 0, TAU); ctx.fill();
      } else { // rainbow ribbon
        if (i === 0) continue;
        const a = trail[i - 1];
        ctx.strokeStyle = `hsl(${(i * 22 + this.t * 300) % 360},100%,62%)`; ctx.lineWidth = 6 + f * 10;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(tp.x, tp.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  addSkid(x, y, P) {
    for (const s of [-1, 1]) this.skids.push({ x: x + s * 12, y: y + P.h / 2 - 8, a: 1 });
    if (this.skids.length > 260) this.skids.splice(0, this.skids.length - 260);
  }
  drawSkids(ctx, dt) {
    ctx.fillStyle = INK;
    for (const s of this.skids) {
      s.a -= dt * 0.25; if (s.a <= 0) continue;
      ctx.globalAlpha = s.a * 0.35; ctx.beginPath(); ctx.ellipse(s.x, s.y, 3.2, 4.5, 0, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    this.skids = this.skids.filter((s) => s.a > 0);
  }

  drawTag(ctx, p, info) {
    if (!info) return;
    const y = p.y - 44;
    ctx.globalAlpha = p.me || info.me ? 1 : 0.8;
    ctx.font = '700 11px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = (this.settings.colorblind ? C.shapes[info.slot % 8] + ' ' : '') + info.name + (p.on ? '' : ' 💤');
    const tw = ctx.measureText(label).width + 16, me = p.me || info.me;
    ctx.fillStyle = me ? '#ffffff' : 'rgba(27,16,51,.8)'; rr(ctx, p.x - tw / 2, y - 9, tw, 17, 8); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = C.colors[info.colorIdx]; ctx.stroke();
    if (me) { ctx.beginPath(); ctx.moveTo(p.x - 5, y + 10); ctx.lineTo(p.x + 5, y + 10); ctx.lineTo(p.x, y + 16); ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill(); }
    ctx.fillStyle = me ? '#1b1033' : C.colors[info.colorIdx]; ctx.fillText(label, p.x, y);
    ctx.globalAlpha = 1;
    const b = this.bubbles.find((q) => q.pid === p.id);
    if (b) {
      const s = 1 + Math.max(0, b.life - 1.9) * 3;
      ctx.font = `${Math.round(34 * s)}px sans-serif`; ctx.fillText(b.emoji, p.x, y - 30 - (2.2 - b.life) * 8);
    }
    if (p.c >= 2) { ctx.font = '700 12px Bungee, sans-serif'; ctx.fillStyle = '#7cff6b'; ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.strokeText('x' + p.c, p.x + 30, p.y - 24); ctx.fillText('x' + p.c, p.x + 30, p.y - 24); }
  }

  drawFx(ctx, dt) {
    for (const r of this.rings) {
      r.life -= dt; r.r += dt * 320;
      ctx.globalAlpha = Math.max(0, r.life * 2);
      ctx.strokeStyle = INK; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = r.color; ctx.lineWidth = 5; ctx.stroke();
    }
    ctx.globalAlpha = 1; this.rings = this.rings.filter((r) => r.life > 0);
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'puff') { p.vx *= 0.94; p.vy *= 0.94; p.size += dt * 14; }
      else { p.vy += (p.kind === 'confetti' ? 300 : 120) * dt; p.vx *= 0.98; p.rot += p.vr * dt; }
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)) * (p.kind === 'puff' ? 0.7 : 1); ctx.fillStyle = p.c;
      if (p.kind === 'confetti') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
      else if (p.kind === 'puff') { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.6, 0, TAU); ctx.fill(); }
    }
    ctx.globalAlpha = 1; this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.pops) {
      t.life -= dt;
      const age = t.max - t.life, s = age < 0.15 ? 0.4 + age / 0.15 * 0.9 : 1.3 - Math.min(0.3, (age - 0.15));
      ctx.save(); ctx.translate(t.x, t.y - age * 40); ctx.rotate(Math.sin(t.x) * 0.15); ctx.scale(s, s);
      ctx.globalAlpha = Math.min(1, t.life * 2.5);
      ctx.font = `${t.size}px Bungee, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.strokeText(t.text, 2, 3); ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
    this.pops = this.pops.filter((t) => t.life > 0);
    for (const b of this.bubbles) b.life -= dt;
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
  }

  drawCloudShadows(ctx, dt) {
    if (!this.cloudCv) {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 92;
      const c = cv.getContext('2d'), g = c.createRadialGradient(64, 46, 8, 64, 46, 46);
      g.addColorStop(0, 'rgba(30,10,70,.13)'); g.addColorStop(1, 'rgba(30,10,70,0)');
      c.fillStyle = g; c.setTransform(1.4, 0, 0, 1, -25.6, 0); c.fillRect(0, 0, 128, 92); this.cloudCv = cv;
    }
    for (const c of this.clouds) {
      c.x += c.v * dt; if (c.x - c.r > W + 500) { c.x = -500 - c.r; c.y = rand(-200, 700); }
      ctx.drawImage(this.cloudCv, c.x - c.r * 1.4, c.y - c.r, c.r * 2.8, c.r * 2);
    }
  }

  drawRain(ctx, dt) {
    const n = this.settings.reduced ? 35 : 110;
    ctx.strokeStyle = 'rgba(200,225,255,.55)'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const r = this.rain[i]; r.y += dt * 1.4; r.x -= dt * 0.25;
      if (r.y > 1) { r.y = 0; r.x = Math.random() * 1.2; }
      const x = r.x * this.cw, y = r.y * this.ch; ctx.moveTo(x, y); ctx.lineTo(x - r.l * 0.3, y + r.l);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(26,42,80,.16)'; ctx.fillRect(0, 0, this.cw, this.ch);
  }

  drawSnow(ctx, dt) {
    ctx.fillStyle = '#ffffff';
    for (const f of this.snow) {
      f.y += f.v * dt; f.ph += dt;
      if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc((f.x + Math.sin(f.ph) * 0.01) * this.cw, f.y * this.ch, f.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawVignette(ctx, th) {
    // painted once into a small canvas and stretched: a full-screen gradient every frame is costly
    if (!this.vig || this.vig.c !== th.vignette) {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160;
      const c = cv.getContext('2d'), g = c.createRadialGradient(128, 80, 50, 128, 80, 152);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, th.vignette);
      c.fillStyle = g; c.fillRect(0, 0, 256, 160);
      this.vig = { cv, c: th.vignette };
    }
    ctx.drawImage(this.vig.cv, 0, 0, this.cw, this.ch);
  }

  drawSpeedLines(ctx) {
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * this.cw, y = ((this.t * 2.5 + i * 0.37) % 1) * this.ch;
      ctx.moveTo(x, y); ctx.lineTo(x, y + 40 + (i % 3) * 20);
    }
    ctx.stroke();
  }

  drawLightHud(ctx, light) {
    const [st, t] = light, walk = st === 'walk' || st === 'hurry';
    const x = this.cw / 2, y = this.ch - 40;
    ctx.font = '700 18px Bungee, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = walk ? `🚶 WALK ${Math.ceil(t + (st === 'walk' ? C.lights.hurryMs / 1000 : 0))}` : st === 'slow' ? '🟡 GET READY' : '✋ WAIT';
    const tw = ctx.measureText(label).width + 24;
    ctx.fillStyle = walk ? '#1f8a2b' : st === 'slow' ? '#b38a00' : '#a01d1d';
    rr(ctx, x - tw / 2, y - 18, tw, 36, 18); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillText(label, x, y + 1);
  }

  drawMinimap(ctx, players, worldH) {
    const h = Math.min(200, this.ch * 0.35), x = 16, y = this.ch / 2 - h / 2;
    ctx.fillStyle = 'rgba(27,16,51,.75)'; rr(ctx, x - 7, y - 10, 16, h + 20, 8); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.stroke();
    ctx.fillStyle = '#ffffff22'; ctx.fillRect(x, y, 2, h);
    for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#fff' : INK; ctx.fillRect(x - 4 + k * 2.5, y - 4, 2.5, 4); }
    for (const p of players) {
      const info = this.app.playerInfo(p.id); if (!info) continue;
      const f = Math.max(0, Math.min(1, p.y / worldH));
      ctx.fillStyle = C.colors[info.colorIdx]; ctx.beginPath(); ctx.arc(x + 1, y + f * h, p.me ? 6 : 4, 0, TAU); ctx.fill();
      ctx.strokeStyle = p.me ? '#fff' : INK; ctx.lineWidth = 2; ctx.stroke();
    }
  }
}
