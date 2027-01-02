/*
 * HONK & DASH — 3D renderer (Three.js).
 *
 * Draws the server-driven game state as a toy-car world. Gameplay never lives here: positions come from
 * game.js, effect state from the 2D renderer (which forwards its particles to us while 3D is on).
 *
 *   level3d.js   builds the scenery of a level
 *   prints3d.js  everything printed: car skins, labels, billboards, road decals
 *   mats3d.js    surfaces, generated textures, the shared "toy" material
 *   models3d.js  cars, traffic, scenery
 *   booth3d.js   the turntable in the garage
 *   fx3d.js      particles, glows, contact shadows, weather
 *   quality.js   High / Low / Auto
 *
 * Rules that keep it fast: anything that appears more than once is instanced, scenery is merged into one mesh,
 * small motion happens in shaders, and nothing is allocated per frame.
 *
 * World mapping: 2D x -> X, 2D y -> Z, height -> Y. One unit = one game pixel.
 */
import * as THREE from 'three';
import { Materials, INK, INKC, uni, disposeSurface } from './mats3d.js';
import { ROWS, atlas } from './prints3d.js';
import { Batch, TRAFFIC, trafficKey, playerCar, PROPS } from './models3d.js';
import { buildLevel, PLAZA } from './level3d.js';
import { Quads, Particles, FX, col } from './fx3d.js';
import { Booth } from './booth3d.js';

const C = window.HD_CONFIG, S = window.HD_SIM;
const W = C.world.width, LH = C.world.laneHeight, TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => t * t * (3 - 2 * t);

const SUN = new THREE.Vector3(-210, 700, 380).normalize();       // toward the sun
const SUN_R = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), SUN_U = new THREE.Vector3().crossVectors(SUN, SUN_R); // shadow map axes
const TRAFFIC_COLS = ['#ff6f9f', '#5cc4ff', '#a98bff', '#6fdc7a', '#ffb648', '#ff8560', '#4fe0c8', '#f4f1ff'].map(col), BUS_COLS = ['#ffcf2e', '#ff7f32', '#19c8f5'].map(col), WHITE = col('#ffffff');
const RAINBOW = ['#ff3c8e', '#ff8a3d', '#ffe14d', '#7cff6b', '#3ce0ff', '#b388ff'].map(col);
const TRAIL = { rainbow: [RAINBOW, FX.dot], fire: [['#ffe14d', '#ff8a3d', '#ff3c3c'].map(col), FX.dot], hearts: [['#ff6fae', '#ff3c8e'].map(col), FX.heart], bubbles: [['#bfeaff', '#ffffff'].map(col), FX.bubble], stars: [['#ffe14d', '#ffffff'].map(col), FX.star], confetti: [RAINBOW, FX.confetti] };
const G = { shadow: col(INKC), coin: col('#ffd23f'), pink: col('#ff8ad8'), white: WHITE, head: col('#fff2b0'), warm: col('#ffc25a'), tail: col('#ff2a50'), amber: col('#ffb020'), green: col('#7cff6b'), shield: col('#5ae0ff'), magnet: col('#ff508c'), dust: col('#efe9f5'), smoke: col('#5c5270'), go: ['#ff3c3c', '#ffd23f', '#3cff7a'].map(col), orange: col('#ff8a3d'), yellow: col('#ffe14d') };

/** Critically damped spring toward a target (smooth camera without overshoot). */
function smoothDamp(cur, target, vel, time, dt) {
  const omega = 2 / time, x = omega * dt, exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  for (const k of ['x', 'y', 'z']) {
    const change = cur[k] - target[k], temp = (vel[k] + omega * change) * dt;
    vel[k] = (vel[k] - omega * temp) * exp; cur[k] = target[k] + (change + temp) * exp;
  }
}

export class Renderer3D {
  constructor(app, r2d, tier) {
    this.app = app; this.R = r2d; this.T = tier;
    const cv = this.cv = document.createElement('canvas'); cv.id = 'game3d';
    document.body.insertBefore(cv, document.body.firstChild);
    const gl = this.gl = new THREE.WebGLRenderer({ canvas: cv, antialias: tier.aa, powerPreference: 'high-performance', stencil: false });
    gl.shadowMap.enabled = tier.shadow > 0; gl.shadowMap.type = THREE.PCFShadowMap; // hardware-filtered soft edges
    gl.toneMapping = THREE.NeutralToneMapping; gl.toneMappingExposure = 1.06;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 12, 6000);
    this.camMode = 0; this.fov = 40; this.dashK = 0;
    this.cam = { pos: new THREE.Vector3(W / 2, 400, 900), look: new THREE.Vector3(W / 2, 0, 300), vp: { x: 0, y: 0, z: 0 }, vl: { x: 0, y: 0, z: 0 } };
    this.to = { pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 } };
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a7ab0, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    if (tier.shadow) { this.sun.castShadow = true; this.sun.shadow.mapSize.set(tier.shadow, tier.shadow); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = tier.shadow > 1500 ? 0.9 : 1.6; this.sun.shadow.radius = 2; }
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4600, 24, 14), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    this.sky.renderOrder = 2; // solid things are drawn nearest first (cars, scenery, road, land, sky), so hidden pixels cost nothing
    this.scene.add(this.hemi, this.sun, this.sun.target, this.sky);

    this.mats = new Materials(tier); atlas(tier, uni);
    this.blobs = new Quads(360, true); this.glows = new Quads(420, false); this.parts = new Particles(Math.round(1500 * tier.fx));
    this.scene.add(this.blobs.mesh, this.glows.mesh, this.parts.mesh);
    this.fleet = {}; for (const k in TRAFFIC) { const b = this.fleet[k] = new Batch(TRAFFIC[k](tier), this.mats, k === 'bus' || k === 'truck' ? 24 : 34, { coat: true, receive: tier.shadow > 0 }); this.scene.add(b.group); }
    this.cones = new Batch(PROPS.cone(tier), this.mats, 8); this.scene.add(this.cones.group);
    this.surf = new Map(); this.envs = new Map();
    this.byId = (id) => app.playerInfo(id); this.levelKey = ''; this.level = null; this.players = new Map(); this.ghosts = []; this.items = null;
    this.hitStop = 0; this.lastCr = false; this.lastCombo = 0; this.v3 = new THREE.Vector3(); this.drew = true; this.popCache = new Map();
    this.fxApi = this.makeFx();
    this.on = new AbortController(); const sig = { signal: this.on.signal };
    addEventListener('resize', () => this.resize(), sig);
    addEventListener('keydown', (e) => { if (e.code === 'KeyC' && this.active && !e.repeat) this.camMode = (this.camMode + 1) % 2; }, sig);
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!this.dead) setTimeout(() => this.app.quality.set('low'), 300); }, sig); // the device ran out of graphics memory
    this.resize();
  }

  dispose() {
    if (this.booth) this.booth.dispose();
    this.dead = true; this.on.abort(); this.setActive(false); this.disposeLevel(true);
    for (const k in this.fleet) this.fleet[k].dispose(); this.cones.dispose(); this.blobs.dispose(); this.glows.dispose(); this.parts.dispose(); this.mats.dispose();
    for (const e of this.players.values()) e.car.dispose(); for (const t of this.envs.values()) t.dispose();
    this.gl.dispose(); this.gl.forceContextLoss(); this.cv.remove();
  }

  get settings() { return this.app.ui.settings; }
  setActive(on) {
    this.active = on; this.cv.style.display = on ? 'block' : 'none';
    this.R.cv.classList.toggle('overlay3d', on); this.R.fx3d = on ? this.fxApi : null; this.drew = true;
    document.body.classList.toggle('mode3d', on);
  }
  resize() {
    this.cw = innerWidth; this.ch = innerHeight;
    this.gl.setPixelRatio(this.app.quality.pixelRatio()); this.gl.setSize(this.cw, this.ch, false);
    this.camera.aspect = this.cw / this.ch;
    this.fov = this.camera.aspect < 0.8 ? 54 : 40; // portrait phones need a wider lens
    this.camera.fov = this.fov; this.camera.updateProjectionMatrix();
    this.fitShadow();
  }
  /** The shadow map covers just the road and pavements in view, so its pixels aren't wasted. */
  fitShadow() {
    if (!this.T.shadow || !this.level) return;
    const hx = Math.min(560, 330 * Math.max(1, this.camera.aspect)), full = (this.wh + 40 - (this.rt - 120)) / 2, hz = Math.min(full, 400), a = Math.abs(SUN_R.x), b = Math.abs(SUN_R.z);
    const w = hx * a + hz * b + 20, h = (hx * b + hz * a) * SUN.y + 90, sc = this.sun.shadow.camera;
    sc.left = -w; sc.right = w; sc.top = h; sc.bottom = -h; sc.near = 200; sc.far = 1900; sc.updateProjectionMatrix();
    this.texel = [2 * w / this.T.shadow, 2 * h / this.T.shadow]; this.shadowSpan = [this.rt - 120 + hz, this.wh + 40 - hz]; // on a wide road it follows the camera
  }
  /** Height of the ground at a world y (asphalt or raised pavement). */
  surface(y) { return y < this.rt - 2 || y > this.rb + 2 || (y > this.isl[0] + 1 && y < this.isl[1] - 1) ? PLAZA : 0; }
  /** Background tint: haze pushes scenery toward the horizon so the playfield stands out. */
  bg(color, extra = 0) { return new THREE.Color(color).lerp(this.horizon, this.look.bgMix + extra); }

  /** What paint, glass and wet asphalt mirror: a tiny studio in this world's colours, blurred once per look. */
  reflections(look, road) {
    const key = look.top + look.hor + road;
    if (!this.envs.has(key)) {
      const s = new THREE.Scene(), k = look.night ? 0.5 : 1, junk = [];
      const add = (g, c, power, x, y, z) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(power), side: THREE.DoubleSide }), o = new THREE.Mesh(g, m); o.position.set(x, y, z); if (x || y || z) o.lookAt(0, 0, 0); s.add(o); junk.push(g, m); };
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, 0, Math.PI * 0.3), look.top, 0.9 * k, 0, 0, 0);
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, Math.PI * 0.3, Math.PI * 0.2), look.hor, k, 0, 0, 0);
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, Math.PI * 0.5, Math.PI * 0.5), road, 0.8, 0, 0, 0);
      add(new THREE.PlaneGeometry(26, 9), '#ffffff', look.night ? 5 : 7, -10, 30, 14); add(new THREE.PlaneGeometry(10, 22), '#ffffff', look.night ? 3 : 4, 26, 26, 4);
      add(new THREE.PlaneGeometry(50, 5), look.night ? '#ff4fc3' : '#fff3dc', look.night ? 5 : 2, 0, 9, -38);
      if (look.night) { add(new THREE.PlaneGeometry(5, 26), '#3ce0ff', 5, -34, 12, -14); add(new THREE.PlaneGeometry(5, 18), '#ffb84d', 4, 30, 10, -22); }
      const pm = new THREE.PMREMGenerator(this.gl), rt = pm.fromScene(s, 0.012);
      pm.dispose(); for (const j of junk) j.dispose(); this.envs.set(key, rt.texture);
    }
    return this.envs.get(key);
  }
  texture(key, make) { let t = this.surf.get(key); if (!t) this.surf.set(key, t = make()); t.used = true; return t; }

  // ================================================================ level scene
  disposeLevel(all) {
    if (this.level) {
      this.scene.remove(this.level);
      for (const b of this.batches) b.dispose(); for (const x of this.trash) x.dispose();
      this.level = null;
    }
    for (const [k, t] of this.surf) { if (all || !t.used) { t.map ? disposeSurface(t) : t.dispose(); this.surf.delete(k); } else t.used = false; }
  }

  buildLevel(lvl) { this.disposeLevel(); buildLevel(this, lvl); }

  // ================================================================ effects API (the 2D renderer forwards here)
  makeFx() {
    const P = this.parts, k = () => this.T.fx * (this.settings.reduced ? 0.35 : 1), count = (n) => Math.max(1, Math.round(n * Math.max(0.4, k()))), y0 = (z) => this.surface(z);
    return {
      burst: (x, z, n, colors, kind = 'confetti', speed = 260) => {
        const c = colors.map(col), conf = kind === 'confetti';
        for (let i = count(n * 1.4); i--;) { const a = Math.random() * TAU, s = rand(0.35, 1) * speed; P.add(conf ? FX.confetti : i % 3 ? FX.streak : FX.star, x, y0(z) + 14, z, Math.cos(a) * s, rand(0.5, 1.25) * speed * 0.8, Math.sin(a) * s * 0.7, c[(Math.random() * c.length) | 0], rand(0.6, conf ? 1.5 : 0.8), conf ? rand(3, 5.5) : rand(2.6, 4.6), 0, conf ? -330 : -420, rand(-9, 9)); }
        if (conf && n > 15) for (let i = count(7); i--;) P.add(FX.puff, x, y0(z) + 10, z, rand(-70, 70), rand(20, 70), rand(-60, 60), G.white, rand(0.5, 0.9), rand(12, 20), 30);
      },
      puff: (x, z, n, color, size = 10, vx = 0) => { const c = col(color); for (let i = count(n); i--;) P.add(FX.puff, x + rand(-6, 6), y0(z) + 5, z + rand(-6, 6), vx + rand(-30, 30), rand(14, 40), rand(-20, 20), c, rand(0.45, 0.85), size * rand(0.5, 0.9), 16); },
      ring: (x, z, color) => { const y = y0(z) + 2, c = col(color); P.add(FX.ring, x, y, z, 0, 0, 0, c, 0.55, 12, C.horn.radius - 12); P.add(FX.ring, x, y, z, 0, 0, 0, G.white, 0.4, 6, C.horn.radius * 0.66); },
      dash: (e) => {
        const l = Math.hypot(e.vx || 0, e.vy || 0) || 1, dx = (e.vx || 0) / l, dz = e.vx || e.vy ? (e.vy || 0) / l : -1, y = y0(e.y);
        P.add(FX.ring, e.x, y + 2, e.y, 0, 0, 0, G.shield, 0.4, 8, 46);
        for (let i = count(16); i--;) P.add(i % 2 ? FX.puff : FX.streak, e.x - dx * 12 + rand(-13, 13), y + rand(3, 15), e.y - dz * 12 + rand(-13, 13), -dx * rand(90, 260), rand(5, 40), -dz * rand(90, 260), i % 2 ? G.dust : G.shield, rand(0.3, 0.55), i % 2 ? rand(6, 10) : rand(3, 5), i % 2 ? 22 : 0);
      },
      cheer: (x) => { for (const q of [-150, -60, 60, 150]) for (let i = count(20); i--;) P.add(FX.confetti, x + q, 190, this.rt - 34, rand(-110, 110), rand(20, 190), rand(20, 190), RAINBOW[(Math.random() * 6) | 0], rand(1.5, 2.6), rand(3.4, 6), 0, -140, rand(-8, 8)); },
    };
  }

  // ================================================================ per frame
  /** demo = the quiet street behind the menus (see demoScene in renderer.js) */
  render(dt, players, traffic, demo = null) {
    const R = this.R, g = this.app.game, lvl = demo ? demo.lvl : g.level && g.level.lvl; if (!lvl) return;
    this.demo = demo; this.info = demo ? demo.info : this.byId;
    let me = null; for (const p of players) if (p.me) me = p;
    const st = this.settings, snap = demo ? null : g.latest;
    // hit-stop: my own crash freezes the world for a beat; combo milestones get a ring
    if (me && me.cr && !this.lastCr && !st.reduced) this.hitStop = 0.09;
    if (me) { if ((me.c || 0) > this.lastCombo && me.c >= 3 && !st.reduced) this.fxApi.ring(me.x, me.y, me.c >= 5 ? '#ff8a3d' : '#7cff6b'); this.lastCombo = me.c || 0; this.lastCr = !!me.cr; }
    if (this.hitStop > 0) { this.hitStop -= dt; dt *= 0.12; }
    R.t += dt; const t = this.t = R.t; uni.uTime.value = t % 3600;
    const key = `${lvl.n}|${lvl.theme}|${lvl.lanes}|${lvl.rain}|${lvl.lights}`, fresh = key !== this.levelKey;
    if (fresh) { this.levelKey = key; this.buildLevel(lvl); }
    let focus = null; const fid = this.app.focusId(); for (const p of players) if (p.id === fid) focus = p; focus = focus || players[0];
    this.blobs.begin(); this.glows.begin();
    this.updateCamera(dt, focus, snap);
    this.updatePlayers(dt, players); this.updateTraffic(dt, traffic, focus); if (!demo) this.updateItems(dt, g); this.updateWorld(dt, g, traffic); this.updateBirds(dt, players);
    this.blobs.end(); this.glows.end(); this.parts.update(t);
    if (fresh) this.gl.compile(this.scene, this.camera); // build every shader now, behind the level card, not at the first coin
    if (demo && this.garage) { this.booth = this.booth || new Booth(this, TRAIL); this.booth.want = this.garage; this.booth.draw(dt, t); }
    this.gl.render(this.scene, this.camera);
    this.drawOverlay(dt, players, me);
  }

  /**
   * The chase camera sits behind and above the focus car and aims ahead of it, so oncoming lanes are in view
   * before a dash. It opens each level with a short sweep across the road, and drops low to celebrate a finish.
   */
  updateCamera(dt, focus, snap) {
    const R = this.R, st = this.settings; R.zoom = R.zoom || 1; R.zoomV = R.zoomV || 0;
    const sd = Math.min(dt, 0.05); R.zoomV += ((1 - R.zoom) * 60 - R.zoomV * 9) * sd; R.zoom += R.zoomV * sd;
    const fx = focus ? focus.x : W / 2, fy = focus ? focus.y : this.wh / 2, vy = focus ? focus.vy || 0 : 0;
    const dashing = focus && focus.ds && !st.reduced; this.dashK += ((dashing ? 1 : 0) - this.dashK) * (1 - Math.exp(-(dashing ? 14 : 4) * dt));
    const aspect = this.camera.aspect, tall = aspect < 1 ? 1 / aspect : 1, span = 1.1 * (tall > 1 ? clamp(0.6 + tall * 0.45, 1, 1.65) : 1) / R.zoom * (1 + this.dashK * 0.05);
    const half = Math.min(W / 2, 380 * span * Math.max(1, aspect / 1.6)), cx = clamp(fx, half - 40, W - half + 40), P = this.to.pos, L = this.to.look;
    if (this.demo) { const a = st.reduced ? 0.6 : this.t * 0.09 + 0.6, back = (tall - 1) * 190; P.x = W / 2 + Math.sin(a) * 300; P.y = 175 + Math.sin(a * 1.7) * 45 + back * 0.5; P.z = this.wh + 90 + back; L.x = W / 2 - Math.sin(a) * 90; L.y = 42; L.z = this.rt + 90;
      if (this.app.code) { P.x = W / 2 + Math.sin(a) * 130; P.y = 190 + back * 0.6; P.z = this.wh + 190 + back; L.y = 0; L.z = this.rb - 30; } } // in a lobby: everyone's cars at the start line
    else if (focus && focus.f && !st.reduced) { P.x = clamp(fx, 160, W - 160) + 70; P.y = 92; P.z = fy + 300; L.x = clamp(fx, 200, W - 200); L.y = 120; L.z = fy - 160; }
    else if (this.camMode === 0) { P.x = cx * 0.8 + fx * 0.2; P.y = 338 * span; P.z = fy + 338 * span; L.x = cx; L.y = 0; L.z = clamp(fy - (tall > 1 ? 225 : 178) - Math.max(0, -vy) * 0.13 - this.dashK * 40, this.rt - 70, this.wh); }
    else { P.x = cx; P.y = 720 * span; P.z = fy + 250 * span; L.x = cx; L.y = 0; L.z = fy - 95; }
    const c = this.cam, intro = snap && snap.ph === 'countdown' && !st.reduced ? ease(clamp((snap.cd - 0.5) / 2.3, 0, 1)) : 0;
    if (intro > 0) {
      const w = 1 - intro; this.introK = this.introK === undefined ? intro : this.introK + (intro - this.introK) * (1 - Math.exp(-12 * dt)); const k = this.introK;
      P.x += (W * 0.5 - 330 * (1 - w * 0.5) - P.x) * k; P.y += (84 - P.y) * k; P.z += (this.wh + 40 - P.z) * k; L.x += (W * 0.5 + 60 - L.x) * k; L.y += (150 - L.y) * k; L.z += (-420 - L.z) * k;
      c.pos.set(P.x, P.y, P.z); c.look.set(L.x, L.y, L.z); for (const v of [c.vp, c.vl]) v.x = v.y = v.z = 0;
    } else {
      this.introK = undefined;
      if (st.reduced || c.pos.distanceTo(this.v3.set(P.x, P.y, P.z)) > 1200) { c.pos.set(P.x, P.y, P.z); c.look.set(L.x, L.y, L.z); }
      const slow = focus && focus.f ? 3 : 1; smoothDamp(c.pos, P, c.vp, 0.26 * slow, dt); smoothDamp(c.look, L, c.vl, 0.18 * slow, dt);
    }
    R.shake = (R.shake || 0) * Math.pow(0.002, dt); const sh = R.shake, n = this.t * 47;
    this.camera.position.set(c.pos.x + Math.sin(n) * sh * 0.6, c.pos.y + Math.cos(n * 1.3) * sh * 0.6, c.pos.z);
    this.camera.lookAt(c.look.x + Math.sin(n * 0.7) * sh * 0.3, c.look.y, c.look.z);
    const fov = this.fov + this.dashK * 5; if (Math.abs(fov - this.camera.fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.sky.position.copy(this.camera.position);
    // the shadow box moves in whole shadow pixels, otherwise edges shimmer
    const tg = this.sun.target.position.set(c.look.x, 0, this.shadowSpan ? clamp(c.look.z - 60, this.shadowSpan[0], this.shadowSpan[1]) : this.wh / 2);
    if (this.texel) { const r = tg.dot(SUN_R), u = tg.dot(SUN_U); tg.addScaledVector(SUN_R, Math.round(r / this.texel[0]) * this.texel[0] - r).addScaledVector(SUN_U, Math.round(u / this.texel[1]) * this.texel[1] - u); }
    this.sun.position.copy(tg).addScaledVector(SUN, 1000);
  }

  updatePlayers(dt, players) {
    const R = this.R, st = this.settings, t = this.t, P = this.parts, frame = this.frameNo = (this.frameNo || 0) + 1, live = !st.reduced;
    for (const p of players) {
      const info = this.info(p.id); if (!info) continue;
      let e = this.players.get(p.id);
      if (!e || e.car0 !== info.car || e.acc !== info.acc || e.decal !== info.decal) {
        if (e) { this.scene.remove(e.car.group); e.car.dispose(); }
        const model = playerCar(this.T, info); e = { car: new Batch(model, this.mats, 1, { coat: true, receive: this.T.shadow > 0 }), model, car0: info.car, acc: info.acc, decal: info.decal, head: 0, headV: 0, roll: 0, pitch: 0, y: this.surface(p.y), wheel: 0, dust: 0, trail: 0, step: 0, tag: [...p.id].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7) % ROWS }; // tag = its number plate
        this.scene.add(e.car.group); this.players.set(p.id, e);
      }
      e.seen = frame;
      const d = R.pd(p.id), k = Math.min(1, dt * 14), sd = Math.min(dt, 0.04); // springs stay stable on slow frames
      // squash and stretch spring (events set d.sx/d.sy)
      d.vsx += ((1 - d.sx) * 180 - d.vsx * 12) * sd; d.vsy += ((1 - d.sy) * 180 - d.vsy * 12) * sd; d.sx += d.vsx * sd; d.sy += d.vsy * sd;
      if (d.victory > 0) d.victory = Math.max(0, d.victory - dt * 1.1); d.honkT = Math.max(0, d.honkT - dt);
      const vx = p.vx || 0, vy = p.vy || 0, speed = Math.hypot(vx, vy), dash = p.ds && !p.cr;
      // the nose swings toward the way you steer; kept modest so the car on screen matches its hitbox
      let want = Math.abs(vx) < 10 ? 0 : clamp(Math.atan2(vx, Math.max(110, -vy)), -0.66, 0.66); if (vy > 40) want = clamp(-vx / 500, -0.28, 0.28); if (st.reduced) want *= 0.4;
      e.headV += ((want - e.head) * 240 - e.headV * 19) * sd; e.head += e.headV * sd;
      d.spin = p.cr ? (d.spin || 0) + dt * 14 : 0;
      e.y += (this.surface(p.y) - e.y) * k;
      const air = Math.max(0, p.a || 0), q = 1 - air / (C.pads.airMs / 1000), hop = air > 0 ? Math.sin(Math.PI * Math.min(1, q)) * 70 : 0;
      // body language: leans into turns, squats when pulling away, dips when braking, little bounce while driving
      const ax = (vx - (e.vx0 ?? vx)) / Math.max(dt, 0.004), ay = (vy - (e.vy0 ?? vy)) / Math.max(dt, 0.004); e.vx0 = vx; e.vy0 = vy;
      e.roll += (clamp(ax / 5200, -0.2, 0.2) - e.roll) * k; e.pitch += (clamp(-ay / 6000, -0.13, 0.15) + (dash ? 0.1 : 0) - e.pitch) * k;
      e.step += speed * dt * 0.085; const bounce = live ? Math.abs(Math.sin(e.step)) * 1.7 * Math.min(1, speed / 200) + (speed < 12 ? Math.sin(t * 26) * 0.18 : 0) : 0;
      let y = e.y + hop + bounce, pitch = e.pitch + (hop > 0 ? 0.35 * Math.cos(Math.PI * q) : 0);
      if (d.victory > 0) { const j = 1 - d.victory; y += Math.sin(j * Math.PI) * 46; pitch = j * TAU; }
      const tiny = p.ti ? C.powerups.tinyScale : 1, sy = Math.max(0.05, d.sy * tiny), sx = d.sx * tiny, ry = Math.PI / 2 - (p.cr ? d.spin : e.head), show = !(p.iv && Math.floor(t * 12) % 2);
      const b = e.car, paint = col(C.colors[info.colorIdx] || '#ff3cac'); b.begin();
      if (show) {
        b.add(p.x, y, p.y, ry, -e.roll, pitch, sx * (dash ? 1.14 : 1), sy, sx); b.paint(0, paint);
        e.wheel = (e.wheel - (speed * (vy > 20 ? -1 : 1)) * dt / 7) % TAU;
        const lx = clamp((vx * Math.cos(e.head) - vy * Math.sin(e.head)) / 300, -1, 1);
        b.set(0, e.wheel, (vy > 30 || (e.sp0 || 0) - speed > 14 ? 1 : 0) + 2 * e.tag, p.cr ? Math.cos(t * 18) * 1.6 : lx * 1.7, p.cr ? Math.sin(t * 18) * 1.6 : 0);
      }
      e.sp0 = speed; b.end(); e.top = y + e.model.top * sy;
      const lift = hop + (d.victory > 0 ? y - e.y : 0), ss = 1 - Math.min(0.55, lift / 130);
      this.blobs.add(p.x, e.y + 0.7, p.y, 29 * ss * sx, 39 * ss * sx, G.shadow, (this.T.shadow ? 0.62 : 0.78) * (1 - Math.min(0.6, lift / 120)), true);
      // glows and power-ups
      if (this.night) this.glows.add(p.x, e.y + 0.8, p.y - 46, 34, 52, G.head, 0.42, true);
      if (this.night || p.b) this.glows.add(p.x, e.y + 0.7, p.y, 58, 58, paint, p.b ? 0.75 : 0.4, true);
      this.shield(e, p, y); this.magnet(e, p, y);
      if ((p.c || 0) >= 5 && live) for (let i = 0; i < 6; i++) { const a = t * 5 + i * 1.05; this.glows.add(p.x + Math.cos(a) * 22, y + 16 + Math.sin(t * 13 + i) * 6, p.y + Math.sin(a) * 28, 15, 15, i % 2 ? G.orange : G.yellow, 0.8, false); }
      if (dash && live && this.T.pbr) this.ghost(e, dt, paint);
      // particles, by distance and time so every frame rate gets the same amount
      if (!live) continue;
      const back = e.model.tail, bx = p.x - Math.sin(e.head) * back, bz = p.y + Math.cos(e.head) * back, fx = this.T.fx;
      if (speed > 90 && !hop && !p.cr) {
        e.dust += dt * fx * (this.wet ? 26 : speed > 200 ? 15 : 8) * (Math.abs(e.headV) > 3 ? 2.2 : 1);
        while (e.dust > 1) { e.dust--; const s = Math.random() < 0.5 ? -12 : 12; if (this.wet) P.add(FX.dot, bx + s, e.y + 3, bz, rand(-26, 26) - vx * 0.15, rand(50, 110), rand(10, 60) - vy * 0.1, G.shield, rand(0.25, 0.45), rand(1.4, 2.6), 0, -420); else P.add(FX.puff, bx + s, e.y + 3, bz, rand(-14, 14) - vx * 0.12, rand(8, 26), rand(-6, 14) - vy * 0.12, this.dustCol(), rand(0.35, 0.65), rand(3, 6), 17); }
      }
      if (p.b || dash) {
        const [cs, kind] = TRAIL[info.trail] || TRAIL.rainbow; e.trail += dt * fx * (dash ? 110 : 60);
        while (e.trail > 1) { e.trail--; const c = cs[kind === FX.dot && cs === RAINBOW ? Math.floor(t * 14 + e.trail) % 6 : (Math.random() * cs.length) | 0]; P.add(kind, bx + rand(-9, 9), y + rand(5, 13), bz + rand(-3, 3), rand(-20, 20) - vx * 0.1, rand(0, 34), rand(10, 50) - vy * 0.08, c, rand(0.45, 0.85), kind === FX.dot ? rand(5, 9) : rand(4.5, 7.5), kind === FX.dot ? -5 : 0, kind === FX.confetti ? -120 : 12, rand(-6, 6)); }
      }
      if (p.cr) { e.dust += dt * 26 * fx; while (e.dust > 1) { e.dust--; P.add(FX.puff, p.x + rand(-8, 8), y + 16, p.y + rand(-8, 8), rand(-16, 16), rand(40, 80), rand(-10, 10), G.smoke, rand(0.6, 1.1), rand(6, 11), 20); } }
    }
    for (const [id, e] of this.players) if (e.seen !== frame) { this.scene.remove(e.car.group); e.car.dispose(); this.players.delete(id); }
    for (const h of this.ghosts) if (h.life > 0) { h.life -= dt; h.m.visible = h.life > 0; h.m.material.opacity = Math.max(0, h.life * 1.5); }
  }
  dustCol() { return this.dustC && this.dustK === this.levelKey ? this.dustC : (this.dustK = this.levelKey, this.dustC = new THREE.Color(this.th.ground).lerp(WHITE, 0.55)); }

  shield(e, p, y) {
    if (p.sh && !e.bubble) { const m = this.bubbleMat = this.bubbleMat || this.mats.keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: uni.uTime }, vertexShader: 'varying vec3 n; varying vec3 v; varying float h; void main() { n = normalize(normalMatrix * normal); vec4 m = modelViewMatrix * vec4(position, 1.0); v = -m.xyz; h = position.y; gl_Position = projectionMatrix * m; }', fragmentShader: 'uniform float uTime; varying vec3 n; varying vec3 v; varying float h; void main() { float f = pow(1.0 - abs(dot(normalize(n), normalize(v))), 2.2); float b = smoothstep(0.92, 1.0, sin(h * 6.0 - uTime * 5.0)); gl_FragColor = vec4(vec3(0.35, 0.85, 1.0) * (f * 1.1 + 0.1 + b * 0.25), 1.0); }' })); e.bubble = new THREE.Mesh(this.ballG = this.ballG || new THREE.SphereGeometry(1, 20, 14), m); e.car.group.add(e.bubble); }
    if (e.bubble) { e.bubble.visible = !!p.sh; if (p.sh) { e.bubble.position.set(p.x, y + 16, p.y); e.bubble.scale.setScalar(37 + Math.sin(this.t * 5) * 1.5); e.car.group.visible = true; } }
  }
  magnet(e, p, y) {
    if (!p.mg) return; const n = 10, r = C.powerups.magnetRadius * (0.5 - 0.42 * ((this.t * 0.9) % 1));
    for (let i = 0; i < n; i++) { const a = i / n * TAU + this.t * 2; this.glows.add(p.x + Math.cos(a) * r, y + 6, p.y + Math.sin(a) * r, 9, 9, G.magnet, 0.9, false); }
    this.glows.add(p.x, e.y + 0.9, p.y, 74, 74, G.magnet, 0.45, true);
  }
  /** Dash after-images: a few pooled see-through copies of the car. */
  ghost(e, dt, c) {
    e.gh = (e.gh || 0) + dt; if (e.gh < 0.035) return; e.gh = 0;
    let h = null; for (const x of this.ghosts) if (x.life <= 0) { h = x; break; }
    if (!h) { if (this.ghosts.length >= 12) return; h = { m: new THREE.Mesh(e.model.body, this.mats.keep(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))), life: 0 }; h.m.matrixAutoUpdate = false; h.m.frustumCulled = false; this.scene.add(h.m); this.ghosts.push(h); }
    h.m.geometry = e.model.body; h.m.material.color.copy(c); h.m.matrix.fromArray(e.car.mesh.instanceMatrix.array); h.m.matrixWorldNeedsUpdate = true; h.life = 0.26;
  }

  updateTraffic(dt, traffic, focus) {
    const F = this.fleet, t = this.t, night = this.night; for (const k in F) F[k].begin();
    for (const v of traffic) {
      const b = F[trafficKey(v)]; if (!b) continue;
      const dir = v.dir || 1, spd = Math.abs(v.vx), dy = v.y - (v.y0 ?? v.y), braking = spd < (v.s0 ?? spd) - 0.5 || spd < 5; v.y0 = v.y; v.s0 = spd;
      v.brk = braking ? 0.25 : Math.max(0, (v.brk || 0) - dt); v.lean = (v.lean || 0) + (clamp(dy / Math.max(dt, 0.004) / 420, -0.16, 0.16) - (v.lean || 0)) * Math.min(1, dt * 10); v.nose = (v.nose || 0) + ((v.brk > 0 && spd > 5 ? -0.035 : 0) - (v.nose || 0)) * Math.min(1, dt * 9);
      const y = v.type === 'tire' ? Math.abs(Math.sin(t * 8 + v.id)) * 6 : Math.abs(Math.sin(t * 13 + v.id)) * (spd > 5 ? 0.9 : 0.25), stun = v.stun ? Math.sin(t * 42) * 0.09 : 0;
      const i = b.add(v.x, y, v.y, (dir > 0 ? 0 : Math.PI) + (v.type === 'cart' ? Math.sin(t * 9 + v.id) * 0.14 : -v.lean * dir * 1.4), v.lean * dir + stun, v.nose); if (i < 0) continue;
      b.paint(i, v.type === 'bus' ? BUS_COLS[v.id % 3] : TRAFFIC_COLS[v.id % TRAFFIC_COLS.length]);
      v.w0 = ((v.w0 || 0) - spd * dt / (v.type === 'tire' ? 16 : 8)) % TAU;
      let lz = 0, near = 0; if (focus) { const dx = focus.x - v.x, dz = (focus.y - v.y) * dir; lz = clamp(dz / 110, -1, 1) * 1.6; near = Math.abs(dx) + Math.abs(dz) < 150 ? 1 : 0; }
      b.set(i, v.w0, (v.brk > 0 ? 1 : 0) + 2 * (v.id % 5 < 2 ? v.id * 7 % 10 : 10 + v.id % 6), lz, near * 0.9);
      const w = C.vehicles[v.type].w, h = C.vehicles[v.type].h;
      this.blobs.add(v.x, 0.45, v.y, w * 0.62, h * 0.86, G.shadow, this.T.shadow ? 0.62 : 0.78, true);
      if (night && v.type !== 'tire' && v.type !== 'cart') {
        this.glows.add(v.x + dir * (w / 2 + 62), 0.7, v.y, 74, 30, G.head, 0.5, true);
        for (const s of v.type === 'bike' ? ONE : TWO) { this.glows.add(v.x + dir * w * 0.49, v.type === 'car' ? 15 : 18, v.y + s * h * 0.3, 13, 13, G.head, 0.85, false); this.glows.add(v.x - dir * w * 0.49, v.type === 'car' ? 15 : 18, v.y + s * h * 0.3, 9, 9, G.tail, v.brk > 0 ? 1 : 0.5, false); }
        if (this.wet) { this.glows.add(v.x + dir * w * 0.4, 0.6, v.y + 34, 9, 40, G.head, 0.3, true); this.glows.add(v.x - dir * w * 0.45, 0.6, v.y + 30, 8, 34, G.tail, 0.4, true); }
      }
      if (v.sig && Math.floor(t * 5) % 2) for (const e of TWO) this.glows.add(v.x + e * w * 0.45, 16, v.y + v.sig * h * 0.4, 10, 10, G.amber, 1, false);
      if (this.wet && spd > 40 && !this.settings.reduced) { v.sp = (v.sp || 0) + dt * 16 * this.T.fx; while (v.sp > 1) { v.sp--; this.parts.add(FX.dot, v.x - dir * w * rand(0.1, 0.45), 2, v.y + rand(-0.4, 0.4) * h, -v.vx * 0.25, rand(30, 80), rand(-24, 24), G.shield, rand(0.2, 0.4), rand(1.2, 2.3), 0, -360); } }
    }
    for (const k in F) F[k].end();
  }

  buildItems(g) {
    this.coinsRef = g.coins; this.alivePrev = g.coinAlive;
    if (this.items) for (const b of this.items.all) { this.level.remove(b.group); this.batches.splice(this.batches.indexOf(b), 1); b.dispose(); }
    const T = this.T, all = [], mk = (model, n, o) => { const b = new Batch(model, this.mats, Math.max(1, n), { prop: true, ...o }); all.push(b); this.batches.push(b); this.level.add(b.group); return b; };
    const count = (f) => g.coins.filter(f).length, pads = g.pads || [];
    const coin = mk(PROPS.coin(T), count((c) => !c.star && !c.box)), star = mk(PROPS.star(T), count((c) => c.star)), box = mk(PROPS.box(T), count((c) => c.box));
    const list = g.coins.map((c, i) => { const b = c.box ? box : c.star ? star : coin, h = c.box ? 26 : c.star ? 28 : 19, y = this.surface(c.y) + h, k = b.add(c.x, y, c.y); b.set(k, (i * 0.37) % 1, 0, 0, c.box ? 1.3 : 3); return { b, k, c, y, pop: 0, on: true }; });
    const pad = mk(PROPS.pad(T), pads.length, { prop: false }), arrow = mk(PROPS.arrow(T), pads.length, { cast: false });
    pads.forEach((p, i) => { pad.add(p.x, 0, p.y); arrow.set(arrow.add(p.x, 13, p.y), i * 0.3 % 1, 9, 0, 0); });
    for (const b of all) b.end(); this.items = { all, list, pad, arrow, pads, ring: 0 };
  }
  updateItems(dt, g) {
    if (this.coinsRef !== g.coins || !this.items) this.buildItems(g);
    const I = this.items, t = this.t, alive = g.coinAlive;
    for (let i = 0; i < I.list.length; i++) {
      const o = I.list[i], c = o.c;
      if (alive[i] === '1') {
        if (!o.on) { o.on = true; o.b.place(o.k, c.x, o.y, c.y); o.b.mesh.instanceMatrix.needsUpdate = true; }
        const s = c.box ? 20 : c.star ? 16 : 11; this.blobs.add(c.x, o.y - (c.box ? 26 : c.star ? 28 : 19) + 0.5, c.y, s, s * 0.8, G.shadow, 0.5, true);
        if (c.box || c.star) { this.glows.add(c.x, o.y, c.y, 40, 40, c.box ? G.pink : G.coin, 0.42, false); for (let k = 0; k < 2; k++) { const a = t * (2 + k) + k * 3 + i, q = 0.5 + 0.5 * Math.sin(t * 9 + k * 2); this.glows.add(c.x + Math.cos(a) * 21, o.y + Math.sin(a * 1.7) * 11, c.y + Math.sin(a) * 21, 6, 6, G.white, q, false); } }
        else if (this.night) this.glows.add(c.x, o.y, c.y, 22, 22, G.coin, 0.45, false);
        continue;
      }
      if (o.on) { o.on = false; o.pop = 0.3; }
      if (o.pop > 0) { o.pop = Math.max(0, o.pop - dt); const k = 1 - o.pop / 0.3, s = o.pop ? Math.max(0.001, 1 + k * 1.1 - k * k * 2.1) : 0; o.b.place(o.k, c.x, o.y + k * 34, c.y, k * 9, 0, 0, s); o.b.mesh.instanceMatrix.needsUpdate = true; }
    }
    // jump pads: squash when used, rings say "jump here"
    I.ring += dt; const pulse = I.ring > 0.9; if (pulse) I.ring = 0; let moved = false;
    I.pads.forEach((p, i) => {
      const age = t - (g.padHit[p.id] ?? -9), sq = age >= 0 && age < 0.45 ? Math.sin(age * 25) * (0.45 - age) : 0; if (sq || p.sq) { I.pad.place(i, p.x, 0, p.y, 0, 0, 0, 1 + sq, 1 - sq * 1.6, 1 + sq); moved = true; } p.sq = sq;
      this.glows.add(p.x, 0.7, p.y, 48, 48, G.green, this.night ? 0.7 : 0.4, true); this.blobs.add(p.x, 0.4, p.y, 36, 32, G.shadow, 0.45, true);
      if (pulse && !this.settings.reduced) this.parts.add(FX.ring, p.x, 9, p.y, 0, 12, 0, G.green, 0.8, 16, 24);
    });
    if (moved) I.pad.mesh.instanceMatrix.needsUpdate = true;
    const B = this.cones; B.begin(); for (const c of g.cones || []) { B.add(c[0], 0, c[1], 0.4); this.blobs.add(c[0], 0.45, c[1], 18, 16, G.shadow, 0.55, true); } B.end();
  }

  updateWorld(dt, g, traffic) {
    const t = this.t, st = this.settings, bt = this.app.audio.beat();
    this.R.crowdHype = Math.max(0, (this.R.crowdHype || 0) - dt);
    uni.uBeat.value = st.reduced ? 0 : (bt == null ? t * 2 : bt) % 4096; uni.uHype.value = Math.min(1, this.R.crowdHype);
    if (this.heads && g.light) { const s = g.light[0], on = s === 'go' ? 2 : s === 'slow' ? 1 : 0; for (const [x, z, y, gap, k] of this.heads) { this.glows.add(x, y - on * gap, z, 9 * k, 9 * k, G.white, 1, false); this.glows.add(x, y - on * gap, z, 34 * k, 34 * k, G.go[on], 1, false); } }
    // a tunnel lamp blinks when something is about to come out of that lane
    for (const m of this.mouths) {
      let warn = 0; for (const v of traffic) if (Math.floor((v.y - this.rt) / LH) === m.lane && (m.dir > 0 ? v.x < 40 && v.x > -320 : v.x > W - 40 && v.x < W + 320)) { warn = 1; break; }
      m.on += (warn - m.on) * Math.min(1, dt * 12); const k = m.on * (warn && Math.sin(t * 22) < 0 ? 0.35 : 1);
      this.glows.add(m.x, 101, m.z, 34, 34, G.amber, k, false); this.glows.add(m.x + m.dir * 18, 0.7, m.z, 34, 26, G.amber, k * 0.5, true);
    }
    if (this.clouds) {
      const B = this.clouds, tint = col(this.look.cloud); B.begin();
      for (const c of this.drift) { if (!st.reduced) c.x += c.v * dt; if (c.x > 2700) c.x = -1700; const i = B.add(c.x, c.y, c.z, 0, 0, 0, c.s); B.paint(i, tint); if (c.shade) { const h = c.shade; if (!st.reduced) h[0] += c.v * 1.6 * dt; if (h[0] > W + 500) h[0] = -500; this.blobs.add(h[0], PLAZA + 1.2, h[1], h[2] * 1.7, h[2], G.shadow, 0.13, true); } }
      B.end();
    }
    if (this.weather) this.weather.update(t, this.cam.look);
    if (this.sea) { this.sea.position.y = -2.2 + Math.sin(t * 0.8) * 0.6; for (const k of ['map', 'normal', 'rough']) if (this.seaT[k]) this.seaT[k].offset.set(Math.sin(t * 0.11) * 0.06, t * 0.012 % 1); }
    if (this.penguin) { // one penguin, walking away from it all. Starts again when nobody is looking
      const q = st.reduced ? 0.2 : (t * 0.022) % 1, B = this.penguin, z = 20 - q * 200, sway = Math.sin(t * 7) * 0.13; B.place(0, 400 + q * 40, z > -70 ? PLAZA : 0, z, Math.PI - 0.2, 0, sway); B.mesh.instanceMatrix.needsUpdate = true; this.blobs.add(400 + q * 40, (z > -70 ? PLAZA : 0) + 0.5, z, 10, 8, G.shadow, 0.5, true);
    }
  }

  /** Pigeons sit still until a car (or its horn) comes close, then flap away and land again a little later. */
  updateBirds(dt, players) {
    const Q = this.birds, B = Q.batch, still = this.settings.reduced; let moved = false;
    for (let i = 0; i < Q.list.length; i++) {
      const b = Q.list[i]; let near = null;
      if (!still && (!b.f || b.f > 5)) for (const p of players) { const dx = b.x - p.x, dz = b.z - p.y, reach = this.R.pd(p.id).honkT > 0 ? 130 : 58; if (dx * dx + dz * dz < reach * reach) near = p; }
      if (!b.f && near) { b.f = 0.001 + Math.random() * 0.1; b.away = Math.atan2(b.x - near.x, b.z - near.y) + rand(-0.5, 0.5); for (let n = 0; n < 2; n++) this.parts.add(FX.puff, b.x, 8, b.z, rand(-20, 20), 14, rand(-20, 20), G.dust, 0.5, 3, 7); }
      if (!b.f) { this.blobs.add(b.x, b.y + 0.9, b.z, 5, 4, G.shadow, 0.5, true); continue; }
      b.f += dt; moved = true; const back = b.f > 5; if (back && near && b.f < 5.1) b.f = 5; // wait until it is quiet
      const q = clamp(back ? (6.1 - b.f) / 1.1 : b.f / 1.3, 0, 1), out = q >= 1, flap = Math.sin(b.f * 46);
      if (b.f > 6.1) { b.f = 0; B.place(i, b.x, b.y, b.z, b.ry); continue; }
      B.place(i, b.x + Math.sin(b.away) * q * 300, b.y + q * (0.9 + q) * 190, b.z + Math.cos(b.away) * q * 300, b.away + (back ? Math.PI : 0), -0.35, 0, out ? 0.001 : 1.15 + flap * 0.5, out ? 0.001 : 1 - flap * 0.18, out ? 0.001 : 1);
    }
    if (moved) B.mesh.instanceMatrix.needsUpdate = true;
  }

  // ================================================================ 2D overlay (words and name tags)
  project(x, y, h) {
    const v = this.v3.set(x, h, y), dist = v.distanceTo(this.camera.position); v.project(this.camera);
    if (v.z > 1 || v.x < -1.3 || v.x > 1.3 || v.y < -1.3 || v.y > 1.3) return null;
    const o = this.pt = this.pt || [0, 0, 0]; o[0] = (v.x + 1) / 2 * this.cw; o[1] = (1 - v.y) / 2 * this.ch; o[2] = (this.ch / 2) / Math.tan(this.camera.fov * Math.PI / 360) / dist; return o;
  }
  /** Comic words are drawn once into a small picture and then stamped. */
  word(t) {
    const key = t.text + t.color + t.size; let c = this.popCache.get(key);
    if (!c) {
      if (this.popCache.size > 60) this.popCache.clear();
      const k = 1.6, cv = document.createElement('canvas'), x = cv.getContext('2d'), f = `${t.size * k}px Bungee, Impact, sans-serif`; x.font = f;
      const w = Math.ceil(x.measureText(t.text).width + 26 * k), h = Math.ceil(t.size * k * 1.5 + 12); cv.width = w; cv.height = h; x.font = f; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      x.lineWidth = 8 * k; x.strokeStyle = INK; x.strokeText(t.text, w / 2 + 2, h / 2 + 4); x.strokeText(t.text, w / 2, h / 2); x.fillStyle = t.color; x.fillText(t.text, w / 2, h / 2);
      c = { cv, w: w / k, h: h / k }; this.popCache.set(key, c);
    }
    return c;
  }
  drawOverlay(dt, players, me) {
    const R = this.R, ctx = R.ctx, dpr = R.dpr;
    for (const b of R.bubbles) b.life -= dt; if (R.bubbles.length) R.bubbles = R.bubbles.filter((b) => b.life > 0);
    const tags = players.length > 1 || R.bubbles.length, lines = me && me.b && !this.settings.reduced, busy = tags || R.pops.length || R.flashA > 0 || lines;
    if (!busy && !this.drew) return; // nothing to draw and already blank: leave the layer alone
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, R.cv.width, R.cv.height); this.drew = !!busy;
    if (tags) for (const p of players) {
      const info = this.info(p.id), e = this.players.get(p.id); if (!info || !e) continue;
      const s = this.project(p.x, p.y, e.top + 8); if (!s) continue;
      const k = 1.2; ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (Math.round(s[0]) - p.x * k), dpr * (Math.round(s[1]) - (p.y - 44) * k)); R.drawTag(ctx, p, info);
    }
    for (const t of R.pops) {
      t.life -= dt; const age = t.max - t.life, sc = age < 0.12 ? 0.4 + age / 0.12 * 0.95 : 1.35 - Math.min(0.35, (age - 0.12) * 1.4), s = this.project(t.x, t.y, 56 + age * 52); if (!s || t.life <= 0) continue;
      const w = this.word(t), k = clamp(s[2], 0.55, 0.85) * sc * dpr, a = Math.sin(t.x) * 0.12, c = Math.cos(a) * k, n = Math.sin(a) * k;
      ctx.setTransform(c, n, -n, c, s[0] * dpr, s[1] * dpr); ctx.globalAlpha = clamp(t.life * 2.5, 0, 1); ctx.drawImage(w.cv, -w.w / 2, -w.h / 2, w.w, w.h);
    }
    ctx.globalAlpha = 1; if (R.pops.length) R.pops = R.pops.filter((t) => t.life > 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (lines) R.drawSpeedLines(ctx);
    if (R.flashA > 0) { ctx.fillStyle = `rgba(255,255,255,${R.flashA * 0.5})`; ctx.fillRect(0, 0, this.cw, this.ch); R.flashA = Math.max(0, R.flashA - dt * 2.8); }
  }
}
const ONE = [0], TWO = [-1, 1];
