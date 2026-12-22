// Canvas renderer: themes, parallax, cartoon vehicles, squash & stretch, particles, camera.
const C = window.HD_CONFIG, S = window.HD_SIM;
const W = C.world.width;
const MAX_PARTICLES = 320;

const THEMES = {
  city:   { bg: '#1d1838', side: '#3b355f', walk: '#6d6896', road: '#2a2643', line: '#ffe14d', edge: '#ff3cac', sky: ['#2b1d5c', '#ff6ec7'], deco: 'buildings' },
  desert: { bg: '#5a3423', side: '#c98a4b', walk: '#e7b36b', road: '#3c2e36', line: '#ffffff', edge: '#ff8a3d', sky: ['#ff7b54', '#ffd36e'], deco: 'dunes' },
  snow:   { bg: '#2a3554', side: '#c9d8f5', walk: '#f2f6ff', road: '#3b4565', line: '#9ee7ff', edge: '#00e5ff', sky: ['#5b6ea8', '#c8dcff'], deco: 'pines' },
  neon:   { bg: '#0b0618', side: '#1d0f3a', walk: '#2b1757', road: '#0e0a22', line: '#00e5ff', edge: '#ff3cac', sky: ['#0b0618', '#4b1a8a'], deco: 'neon' },
  beach:  { bg: '#1f6f8b', side: '#e9cf8c', walk: '#f7e3a8', road: '#3a4562', line: '#ffffff', edge: '#7cff6b', sky: ['#38c6ff', '#b2f1ff'], deco: 'palms' },
};

const rand = (a, b) => a + Math.random() * (b - a);
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export class Renderer {
  constructor(app, canvas) {
    this.app = app; this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.cam = { x: W / 2, y: 400, scale: 1 }; this.shake = 0; this.t = 0;
    this.particles = []; this.pops = []; this.rings = []; this.bubbles = [];
    this.pdisp = new Map(); // per-player squash/stretch + trails
    this.clouds = Array.from({ length: 7 }, () => ({ x: Math.random(), y: Math.random(), s: rand(0.6, 1.4), v: rand(0.004, 0.012) }));
    this.rain = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), l: rand(10, 22) }));
    this.resize(); addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.floor(innerWidth * this.dpr); this.cv.height = Math.floor(innerHeight * this.dpr);
    this.cw = innerWidth; this.ch = innerHeight;
    // Portrait phones see ~600 world px across and follow the car; desktops see the whole road.
    this.cam.scale = Math.max(0.35, Math.min(this.cw / 620, this.ch / 640, 1.6));
  }

  get settings() { return this.app.ui.settings; }

  // ---------------- effects API (called from event handlers) ----------------
  addShake(n) { if (this.settings.shake && !this.settings.reduced) this.shake = Math.min(18, this.shake + n); }
  burst(x, y, n, colors, kind = 'confetti', speed = 260) {
    if (this.settings.reduced) n = Math.ceil(n / 3);
    for (let i = 0; i < n && this.particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(0.3, 1) * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (kind === 'confetti' ? 80 : 0), life: rand(0.5, 1.1), max: 1,
        c: colors[(Math.random() * colors.length) | 0], size: kind === 'spark' ? rand(2, 4) : rand(4, 8), kind, rot: Math.random() * 6, vr: rand(-10, 10) });
    }
  }
  pop(x, y, text, color = '#ffe14d', size = 26) { this.pops.push({ x, y, text, color, size, life: 1.1, max: 1.1 }); if (this.pops.length > 30) this.pops.shift(); }
  ring(x, y, color) { this.rings.push({ x, y, r: 10, life: 0.5, color }); }
  squash(pid, sx, sy) { const d = this.pd(pid); d.sx = sx; d.sy = sy; }
  bubble(pid, emoji) { this.bubbles = this.bubbles.filter((b) => b.pid !== pid); this.bubbles.push({ pid, emoji, life: 2.2 }); }
  pd(pid) {
    let d = this.pdisp.get(pid);
    if (!d) { d = { sx: 1, sy: 1, vsx: 0, vsy: 0, spin: 0, trail: [], lastVx: 0 }; this.pdisp.set(pid, d); }
    return d;
  }

  // ---------------- main draw ----------------
  render(dt, players, traffic) {
    const g = this.app.game, ctx = this.ctx, st = this.settings;
    this.t += dt;
    const lvl = g.level ? g.level.lvl : { lanes: 2, theme: 'city', rain: false, lights: false };
    const th = THEMES[lvl.theme] || THEMES.city;
    const worldH = S.worldHeight(lvl.lanes);

    // Camera: follow focus car with a little look-ahead toward the finish.
    const focus = players.find((p) => p.id === this.app.focusId()) || players[0];
    const sc = this.cam.scale, vw = this.cw / sc, vh = this.ch / sc;
    let tx = W / 2, ty = worldH / 2;
    if (focus) { tx = focus.x; ty = focus.y - 70 + (focus.vy || 0) * 0.25; }
    tx = vw >= W + 60 ? W / 2 : Math.max(vw / 2 - 30, Math.min(W - vw / 2 + 30, tx));
    ty = vh >= worldH + 120 ? worldH / 2 - 30 : Math.max(vh / 2 - 120, Math.min(worldH - vh / 2 + 20, ty));
    const k = st.reduced ? 1 : Math.min(1, dt * 6);
    this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    if (Math.abs(this.cam.x - tx) > 600 || Math.abs(this.cam.y - ty) > 600) { this.cam.x = tx; this.cam.y = ty; }
    this.shake *= Math.pow(0.002, dt);
    const shx = (Math.random() - 0.5) * this.shake, shy = (Math.random() - 0.5) * this.shake;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = th.bg; ctx.fillRect(0, 0, this.cw, this.ch);
    ctx.save();
    ctx.translate(this.cw / 2 + shx, this.ch / 2 + shy);
    ctx.scale(sc, sc);
    ctx.translate(-this.cam.x, -this.cam.y);

    this.drawBackdrop(ctx, th, lvl, worldH, vw, vh);
    this.drawRoad(ctx, th, lvl, worldH);
    this.drawCoins(ctx, g);
    this.drawCones(ctx, g.cones || []);
    for (const v of traffic) this.drawShadow(ctx, v.x, v.y + 6, v.w || C.vehicles[v.type].w, C.vehicles[v.type].h);
    for (const v of traffic) this.drawVehicle(ctx, v, lvl.theme);
    for (const p of players) this.drawPlayer(ctx, p, dt);
    this.drawFx(ctx, dt);
    for (const p of players) this.drawTag(ctx, p);
    ctx.restore();

    // Screen-space overlays
    if (lvl.rain) this.drawRain(ctx, dt);
    this.drawClouds(ctx, dt, th);
    const me = players.find((p) => p.me);
    if (me && me.b && !st.reduced) this.drawSpeedLines(ctx);
    if (lvl.lights && g.light) this.drawLightHud(ctx, g.light);
    this.drawMinimap(ctx, players, worldH);
  }

  drawBackdrop(ctx, th, lvl, worldH, vw, vh) {
    // Sky above the finish strip with parallax decor.
    const top = this.cam.y - vh / 2 - 50;
    const grd = ctx.createLinearGradient(0, top, 0, 0);
    grd.addColorStop(0, th.sky[0]); grd.addColorStop(1, th.sky[1]);
    ctx.fillStyle = grd; ctx.fillRect(this.cam.x - vw, top, vw * 2, -top + 2);
    const par = (this.cam.x - W / 2) * 0.4; // parallax shift
    ctx.save(); ctx.translate(par, 0);
    const n = 16;
    for (let i = -4; i < n + 4; i++) {
      const x = i * 90, h = 50 + ((((i * 37) % 5) + 5) % 5) * 22;
      if (th.deco === 'buildings' || th.deco === 'neon') {
        ctx.fillStyle = th.deco === 'neon' ? '#1a0b35' : '#3a2f6b';
        ctx.fillRect(x, -h, 70, h);
        ctx.fillStyle = th.deco === 'neon' ? (i % 2 ? '#ff3cac' : '#00e5ff') : '#ffe14d88';
        for (let wy = -h + 10; wy < -10; wy += 18) for (let wx = x + 10; wx < x + 60; wx += 18) if ((wx + wy + i) % 3) ctx.fillRect(wx, wy, 8, 8);
      } else if (th.deco === 'dunes') {
        ctx.fillStyle = i % 2 ? '#e8a35c' : '#d18848';
        ctx.beginPath(); ctx.ellipse(x, 0, 110, h * 0.8, 0, Math.PI, 0); ctx.fill();
        if (i % 3 === 0) { ctx.fillStyle = '#3aa35b'; rr(ctx, x + 20, -60, 12, 50, 6); ctx.fill(); rr(ctx, x + 8, -45, 10, 22, 5); ctx.fill(); }
      } else if (th.deco === 'pines') {
        ctx.fillStyle = '#2d6a5a';
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 30, -h - 20); ctx.lineTo(x + 60, 0); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x + 18, -h + 15); ctx.lineTo(x + 30, -h - 20); ctx.lineTo(x + 42, -h + 15); ctx.fill();
      } else if (th.deco === 'palms') {
        ctx.fillStyle = '#2a9df4'; ctx.fillRect(x, -40, 90, 40);
        if (i % 2 === 0) {
          ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x + 40, 0); ctx.quadraticCurveTo(x + 30, -50, x + 45, -h); ctx.stroke();
          ctx.fillStyle = '#2ecc71';
          for (let a = 0; a < 5; a++) { ctx.beginPath(); ctx.ellipse(x + 45, -h, 34, 8, a * 1.25, 0, Math.PI * 2); ctx.fill(); }
        }
      }
    }
    ctx.restore();
    // Side ground beyond the road edges.
    ctx.fillStyle = th.side;
    ctx.fillRect(-2000, 0, 2000, worldH + 2000); ctx.fillRect(W, 0, 2000, worldH + 2000);
    ctx.fillRect(-2000, worldH, W + 4000, 2000);
  }

  drawRoad(ctx, th, lvl, worldH) {
    const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes), LH = C.world.laneHeight;
    // Finish strip and start sidewalk
    ctx.fillStyle = th.walk; ctx.fillRect(0, 0, W, rt); ctx.fillRect(0, rb, W, worldH - rb);
    // checkered finish line
    for (let x = 0; x < W; x += 20) for (let r = 0; r < 2; r++) {
      ctx.fillStyle = ((x / 20 + r) % 2) ? '#111' : '#fff'; ctx.fillRect(x, rt - 22 + r * 10, 20, 10);
    }
    ctx.font = '700 30px Bungee, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0005'; ctx.fillText('🏁 FINISH 🏁', W / 2 + 3, rt / 2 - 8);
    ctx.fillStyle = th.edge; ctx.fillText('🏁 FINISH 🏁', W / 2, rt / 2 - 11);
    ctx.fillStyle = '#0003'; ctx.font = '700 22px Bungee, sans-serif'; ctx.fillText('START', W / 2, worldH - 22);
    // Road
    ctx.fillStyle = th.road; ctx.fillRect(0, rt, W, rb - rt);
    if (lvl.rain) { ctx.fillStyle = '#7fb3ff14'; ctx.fillRect(0, rt, W, rb - rt); }
    ctx.fillStyle = th.edge; ctx.fillRect(0, rt, W, 4); ctx.fillRect(0, rb - 4, W, 4);
    const off = (this.t * 40) % 60;
    for (let i = 1; i < lvl.lanes; i++) {
      const y = rt + i * LH, mid = i === Math.floor(lvl.lanes / 2);
      ctx.fillStyle = mid ? th.edge : th.line;
      if (mid) { ctx.fillRect(0, y - 3, W, 2); ctx.fillRect(0, y + 1, W, 2); }
      else for (let x = -60 + (i % 2 ? off : -off); x < W + 60; x += 60) ctx.fillRect(x, y - 2, 30, 4);
    }
    // lane direction arrows (faint)
    ctx.fillStyle = '#ffffff10'; ctx.font = '700 40px sans-serif';
    for (let i = 0; i < lvl.lanes; i++) {
      const d = S.laneDir(i, lvl.lanes);
      for (let x = 100; x < W; x += 260) ctx.fillText(d > 0 ? '➜' : '⬅', x, S.laneY(i));
    }
    if (lvl.lights) {
      const cx = C.lights.crosswalkX, cw = C.lights.crosswalkW, st = this.app.game.light ? this.app.game.light[0] : 'go';
      ctx.fillStyle = st === 'walk' || st === 'hurry' ? '#7cff6b33' : '#ff525222';
      ctx.fillRect(cx - cw / 2, rt, cw, rb - rt);
      ctx.fillStyle = '#ffffffaa';
      for (let y = rt + 6; y < rb - 6; y += 18) ctx.fillRect(cx - cw / 2 + 6, y, cw - 12, 9);
      // light poles at both ends
      for (const py of [rt - 30, rb + 30]) this.drawLightPole(ctx, cx + cw / 2 + 24, py, st);
    }
  }

  drawLightPole(ctx, x, y, st) {
    ctx.fillStyle = '#222'; rr(ctx, x - 14, y - 26, 28, 52, 6); ctx.fill();
    const walk = st === 'walk' || (st === 'hurry' && Math.floor(this.t * 6) % 2);
    const red = st === 'go' || (st === 'slow' && Math.floor(this.t * 6) % 2);
    ctx.fillStyle = red ? '#ff5252' : '#401818'; ctx.beginPath(); ctx.arc(x, y - 12, 9, 0, 7); ctx.fill();
    ctx.fillStyle = walk ? '#7cff6b' : '#183f18'; ctx.beginPath(); ctx.arc(x, y + 12, 9, 0, 7); ctx.fill();
  }

  drawCoins(ctx, g) {
    for (let i = 0; i < g.coins.length; i++) {
      if (g.coinAlive[i] !== '1') continue;
      const c = g.coins[i];
      if (c.star) {
        ctx.save(); ctx.translate(c.x, c.y + Math.sin(this.t * 4) * 4); ctx.rotate(this.t * 2);
        ctx.shadowColor = '#ffe14d'; ctx.shadowBlur = 20; ctx.fillStyle = `hsl(${(this.t * 200) % 360},100%,65%)`;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) { const r = k % 2 ? 9 : 22, a = k * Math.PI / 5; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.closePath(); ctx.fill(); ctx.restore();
      } else {
        const sx = Math.abs(Math.cos(this.t * 4 + c.id));
        ctx.fillStyle = '#c98a00'; ctx.beginPath(); ctx.ellipse(c.x, c.y + 2, 11 * sx + 1, 11, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(c.x, c.y, 11 * sx + 1, 11, 0, 0, 7); ctx.fill();
        if (sx > 0.4) { ctx.fillStyle = '#fff6b0'; ctx.fillRect(c.x - 2 * sx, c.y - 6, 4 * sx, 12); }
        if ((Math.floor(this.t * 3 + c.id) % 5) === 0) { ctx.fillStyle = '#fff'; ctx.fillRect(c.x + 8, c.y - 12, 3, 3); }
      }
    }
  }

  drawCones(ctx, cones) {
    for (const [x, y] of cones) {
      ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.moveTo(x - 13, y + 14); ctx.lineTo(x, y - 16); ctx.lineTo(x + 13, y + 14); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 7, y - 2, 14, 5);
      ctx.fillStyle = '#333'; ctx.fillRect(x - 15, y + 12, 30, 4);
    }
  }

  drawShadow(ctx, x, y, w, h) { ctx.fillStyle = '#0000003a'; rr(ctx, x - w / 2 + 3, y - h / 2 + 3, w, h, 10); ctx.fill(); }

  drawVehicle(ctx, v, theme) {
    const spec = C.vehicles[v.type], w = spec.w, h = spec.h, dir = v.vx < 0 ? -1 : 1;
    const neon = theme === 'neon';
    const body = `hsl(${v.hue},85%,${neon ? 55 : 60}%)`;
    ctx.save(); ctx.translate(v.x, v.y);
    if (v.type === 'tire') {
      ctx.rotate(v.spin);
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fill();
      ctx.fillStyle = '#888'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
      ctx.strokeStyle = '#444'; ctx.lineWidth = 3; for (let a = 0; a < 6; a++) { ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 15, Math.sin(a) * 15); ctx.stroke(); }
      ctx.restore(); return;
    }
    if (v.type === 'cart') {
      ctx.rotate(Math.sin(this.t * 12 + v.id) * 0.12);
      ctx.strokeStyle = '#d8e0ff'; ctx.lineWidth = 2.5; rr(ctx, -14, -12, 28, 22, 3); ctx.stroke();
      ctx.beginPath(); for (let i = -8; i <= 8; i += 8) { ctx.moveTo(i, -12); ctx.lineTo(i, 10); } ctx.stroke();
      ctx.fillStyle = '#ff3cac'; ctx.fillRect(-dir * 18 - 2, -12, 4, 22);
      ctx.fillStyle = '#222'; for (const [a, b] of [[-11, 13], [11, 13], [-11, -14], [11, -14]]) { ctx.beginPath(); ctx.arc(a, b, 3, 0, 7); ctx.fill(); }
      ctx.restore(); return;
    }
    ctx.scale(dir, 1);
    // wheels
    ctx.fillStyle = '#111';
    const wheels = v.type === 'bike' ? [[-14], [14]] : v.type === 'car' ? [[-20], [20]] : [[-w / 2 + 22], [w / 2 - 22], [w / 2 - 50]];
    for (const [wx] of wheels) { rr(ctx, wx - 8, -h / 2 - 3, 16, 7, 3); ctx.fill(); rr(ctx, wx - 8, h / 2 - 4, 16, 7, 3); ctx.fill(); }
    if (v.type === 'bike') {
      ctx.fillStyle = body; rr(ctx, -20, -6, 40, 12, 6); ctx.fill();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(-2, 0, 8, 0, 7); ctx.fill();
      ctx.fillStyle = `hsl(${(v.hue + 180) % 360},90%,60%)`; ctx.beginPath(); ctx.arc(-2, 0, 6, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = body; rr(ctx, -w / 2, -h / 2, w, h, v.type === 'car' ? 12 : 8); ctx.fill();
      ctx.fillStyle = '#ffffff33'; rr(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, 6, 3); ctx.fill();
      if (v.type === 'truck') {
        ctx.fillStyle = '#eee'; rr(ctx, -w / 2 + 4, -h / 2 + 4, w - 46, h - 8, 4); ctx.fill();
        ctx.fillStyle = body; ctx.font = '700 13px Bungee'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.save(); ctx.scale(dir, 1); ctx.fillText('HONK CO', -dir * 18, 1); ctx.restore();
        ctx.fillStyle = '#9ee7ff'; rr(ctx, w / 2 - 18, -h / 2 + 6, 10, h - 12, 3); ctx.fill();
      } else if (v.type === 'bus') {
        ctx.fillStyle = '#9ee7ff';
        for (let x = -w / 2 + 10; x < w / 2 - 20; x += 24) { rr(ctx, x, -h / 2 + 5, 16, 8, 3); ctx.fill(); rr(ctx, x, h / 2 - 13, 16, 8, 3); ctx.fill(); }
        rr(ctx, w / 2 - 16, -h / 2 + 6, 9, h - 12, 3); ctx.fill();
      } else {
        ctx.fillStyle = '#9ee7ff'; rr(ctx, 6, -h / 2 + 6, 14, h - 12, 4); ctx.fill();
        ctx.fillStyle = '#00000033'; rr(ctx, -20, -h / 2 + 7, 22, h - 14, 4); ctx.fill();
      }
    }
    // headlights + cartoon eyes
    ctx.fillStyle = '#fff8b0'; ctx.fillRect(w / 2 - 4, -h / 2 + 5, 4, 7); ctx.fillRect(w / 2 - 4, h / 2 - 12, 4, 7);
    if (v.stun) { // dizzy stars
      ctx.save(); ctx.scale(dir, 1);
      ctx.font = '16px sans-serif'; ctx.textAlign = 'center';
      for (let i = 0; i < 3; i++) { const a = this.t * 8 + i * 2.1; ctx.fillText('⭐', Math.cos(a) * 18, -h / 2 - 10 + Math.sin(a) * 5); }
      ctx.restore();
    }
    if (v.sig && Math.floor(this.t * 8) % 2) { // blinker before a lane change
      ctx.fillStyle = '#ffb300'; const sy = v.sig > 0 ? h / 2 : -h / 2;
      ctx.beginPath(); ctx.arc(w / 2 - 6, sy, 5, 0, 7); ctx.arc(-w / 2 + 6, sy, 5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  carPath(ctx, shape, w, h) {
    // Colorblind mode gives each player slot a distinct silhouette.
    switch (shape) {
      case 1: ctx.beginPath(); ctx.moveTo(0, -h / 2 - 6); ctx.lineTo(w / 2, -h / 2 + 12); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.lineTo(-w / 2, -h / 2 + 12); ctx.closePath(); break;
      case 2: ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); break;
      case 3: ctx.beginPath(); ctx.moveTo(-w / 2 + 8, -h / 2); ctx.lineTo(w / 2 - 8, -h / 2); ctx.lineTo(w / 2, -h / 2 + 8); ctx.lineTo(w / 2, h / 2 - 8); ctx.lineTo(w / 2 - 8, h / 2); ctx.lineTo(-w / 2 + 8, h / 2); ctx.lineTo(-w / 2, h / 2 - 8); ctx.lineTo(-w / 2, -h / 2 + 8); ctx.closePath(); break;
      case 4: ctx.beginPath(); ctx.ellipse(0, 0, w / 2 + 2, h / 2, 0, 0, 7); break;
      case 5: rr(ctx, -w / 2, -h / 2, w, h, 6); ctx.rect(-w / 2 - 5, h / 2 - 8, w + 10, 6); break;
      case 6: ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.bezierCurveTo(w / 2 + 8, -h / 2, w / 2, h / 2, 0, h / 2); ctx.bezierCurveTo(-w / 2, h / 2, -w / 2 - 8, -h / 2, 0, -h / 2); break;
      case 7: ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, -h / 4); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.lineTo(-w / 2, -h / 4); ctx.closePath(); break;
      default: rr(ctx, -w / 2, -h / 2, w, h, 13);
    }
  }

  drawPlayer(ctx, p, dt) {
    const info = this.app.playerInfo(p.id); if (!info) return;
    const d = this.pd(p.id), P = C.player, st = this.settings;
    // Squash & stretch spring + turn wobble.
    const turn = (p.vx || 0) - d.lastVx; d.lastVx = p.vx || 0;
    if (Math.abs(turn) > 60 && !st.reduced) { d.sx += 0.04; d.sy -= 0.04; }
    const kk = 180, damp = 12;
    d.vsx += ((1 - d.sx) * kk - d.vsx * damp) * dt; d.vsy += ((1 - d.sy) * kk - d.vsy * damp) * dt;
    d.sx += d.vsx * dt; d.sy += d.vsy * dt;
    d.spin = p.cr ? d.spin + dt * 14 : 0;
    // rainbow trail while boosted
    if (p.b && !st.reduced) { d.trail.push({ x: p.x, y: p.y + 20, a: 1 }); if (d.trail.length > 18) d.trail.shift(); }
    else if (d.trail.length) d.trail.shift();
    d.trail.forEach((tp, i) => {
      ctx.fillStyle = `hsla(${(i * 25 + this.t * 300) % 360},100%,60%,${i / d.trail.length * 0.7})`;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, 6 + i * 0.5, 0, 7); ctx.fill();
    });
    if (!p.on) ctx.globalAlpha = 0.35;
    if (p.iv && Math.floor(this.t * 12) % 2) ctx.globalAlpha = 0.4;
    this.drawShadow(ctx, p.x, p.y + 6, P.w, P.h);
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.rotate(p.cr ? d.spin : Math.max(-0.35, Math.min(0.35, (p.vx || 0) / P.maxSpeed * 0.3)));
    ctx.scale(d.sx, d.sy);
    const color = C.colors[info.colorIdx], w = P.w, h = P.h, shape = st.colorblind ? info.slot : 0;
    // wheels
    ctx.fillStyle = '#111'; for (const [wx, wy] of [[-w / 2 - 3, -14], [w / 2 - 4, -14], [-w / 2 - 3, 10], [w / 2 - 4, 10]]) { rr(ctx, wx, wy, 7, 13, 3); ctx.fill(); }
    ctx.fillStyle = color; this.carPath(ctx, shape, w, h); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = p.me ? '#fff' : '#0008'; ctx.stroke();
    ctx.fillStyle = '#9ee7ffdd'; rr(ctx, -w / 2 + 6, -h / 2 + 9, w - 12, 11, 4); ctx.fill();
    // googly eyes on the windshield
    const look = Math.max(-2, Math.min(2, (p.vx || 0) / 60));
    for (const ex of [-6, 6]) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, -h / 2 + 14, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(ex + look, -h / 2 + 13 + (p.cr ? Math.sin(this.t * 20) * 2 : 0), 2.4, 0, 7); ctx.fill(); }
    if (st.colorblind) {
      ctx.fillStyle = '#000'; ctx.font = '700 16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(C.shapes[info.slot % 8], 0, 8);
    } else { ctx.fillStyle = '#ffffff55'; rr(ctx, -4, -2, 8, h / 2 - 2, 3); ctx.fill(); }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  drawTag(ctx, p) {
    const info = this.app.playerInfo(p.id); if (!info) return;
    const y = p.y - 46;
    ctx.font = '700 13px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = (this.settings.colorblind ? C.shapes[info.slot % 8] + ' ' : '') + info.name + (p.on ? '' : ' 💤');
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = p.me ? '#ffffffee' : '#000a'; rr(ctx, p.x - tw / 2, y - 10, tw, 20, 10); ctx.fill();
    ctx.fillStyle = p.me ? '#000' : C.colors[info.colorIdx]; ctx.fillText(label, p.x, y + 1);
    const b = this.bubbles.find((q) => q.pid === p.id);
    if (b) {
      const s = 1 + Math.max(0, b.life - 1.9) * 3;
      ctx.font = `${Math.round(34 * s)}px sans-serif`; ctx.fillText(b.emoji, p.x, y - 30 - (2.2 - b.life) * 8);
    }
    if (p.c >= 2) { ctx.font = '700 12px Bungee, sans-serif'; ctx.fillStyle = '#7cff6b'; ctx.fillText('x' + p.c, p.x + 30, p.y - 24); }
  }

  drawFx(ctx, dt) {
    for (const r of this.rings) {
      r.life -= dt; r.r += dt * 320;
      ctx.strokeStyle = r.color; ctx.globalAlpha = Math.max(0, r.life * 2); ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1; this.rings = this.rings.filter((r) => r.life > 0);
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.kind === 'confetti' ? 300 : 120) * dt;
      p.vx *= 0.98; p.rot += p.vr * dt;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); ctx.fillStyle = p.c;
      if (p.kind === 'confetti') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
      else ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1; this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.pops) {
      t.life -= dt;
      const age = t.max - t.life, s = age < 0.15 ? 0.4 + age / 0.15 * 0.9 : 1.3 - Math.min(0.3, (age - 0.15));
      ctx.save(); ctx.translate(t.x, t.y - age * 40); ctx.rotate(Math.sin(t.x) * 0.15); ctx.scale(s, s);
      ctx.globalAlpha = Math.min(1, t.life * 2.5);
      ctx.font = `${t.size}px Bungee, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6; ctx.strokeStyle = '#000'; ctx.strokeText(t.text, 0, 0); ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
    this.pops = this.pops.filter((t) => t.life > 0);
    for (const b of this.bubbles) b.life -= dt;
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
  }

  drawRain(ctx, dt) {
    const n = this.settings.reduced ? 35 : 90;
    ctx.strokeStyle = '#bcd7ff88'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const r = this.rain[i]; r.y += dt * 1.3; r.x -= dt * 0.25;
      if (r.y > 1) { r.y = 0; r.x = Math.random() * 1.2; }
      const x = r.x * this.cw, y = r.y * this.ch; ctx.moveTo(x, y); ctx.lineTo(x - r.l * 0.3, y + r.l);
    }
    ctx.stroke();
    ctx.fillStyle = '#1a2a5022'; ctx.fillRect(0, 0, this.cw, this.ch);
  }

  drawClouds(ctx, dt, th) {
    ctx.fillStyle = th.deco === 'neon' ? '#ff3cac10' : '#ffffff14';
    for (const c of this.clouds) {
      c.x += c.v * dt; if (c.x > 1.3) c.x = -0.3;
      const x = ((c.x - this.cam.x / 6000) % 1.6) * this.cw, y = (c.y * 0.7 - this.cam.y / 4000) * this.ch;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(x + k * 40 * c.s, y + (k % 2) * 8, 50 * c.s, 24 * c.s, 0, 0, 7); ctx.fill(); }
    }
  }

  drawSpeedLines(ctx) {
    ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 2; ctx.beginPath();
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
    ctx.fillStyle = walk ? '#1f8a2bdd' : st === 'slow' ? '#b38a00dd' : '#a01d1ddd';
    rr(ctx, x - tw / 2, y - 18, tw, 36, 18); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(label, x, y + 1);
  }

  drawMinimap(ctx, players, worldH) {
    const h = Math.min(200, this.ch * 0.35), x = 14, y = this.ch / 2 - h / 2;
    ctx.fillStyle = '#0007'; rr(ctx, x - 6, y - 8, 14, h + 16, 7); ctx.fill();
    ctx.fillStyle = '#ffffff22'; ctx.fillRect(x, y, 2, h);
    ctx.fillStyle = '#7cff6b'; ctx.fillRect(x - 4, y - 2, 10, 3);
    for (const p of players) {
      const info = this.app.playerInfo(p.id); if (!info) continue;
      const f = Math.max(0, Math.min(1, p.y / worldH));
      ctx.fillStyle = C.colors[info.colorIdx]; ctx.beginPath(); ctx.arc(x + 1, y + f * h, p.me ? 6 : 4, 0, 7); ctx.fill();
      if (p.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    }
  }
}
