/*
 * Builds the scenery of one level for the 3D renderer: ground, road, island, tunnels, town, crowd, sky.
 * Runs once per level. Anything repeated is instanced, everything that stands still is merged into a few meshes.
 *
 *   x: across the screen (traffic direction) · z: 2D y, small = finish · y: height
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THEMES } from './scenery.js';
import { INKC, roadSurface, pavingSurface, groundSurface, windowSurface, brickSurface, waterSurface, wornPaint, skyTexture } from './mats3d.js';
import { ROWS, street, town, streetSheet, townSheet } from './prints3d.js';
import { Kit, Batch, S as SURF, PROPS, trees, shadowPart } from './models3d.js';
import { Quads, Weather, col } from './fx3d.js';

const C = window.HD_CONFIG, S = window.HD_SIM, W = C.world.width, LH = C.world.laneHeight, TAU = Math.PI * 2;
export const PLAZA = 3; // height of pavements and the island above the asphalt
const rand = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), pick = (list) => list[(Math.random() * list.length) | 0];

// ---------------------------------------------------------------- the light of each world
// sun/hemi: colour and strength · env: how strongly surfaces mirror the sky · bgMix: haze on the background
export const LOOK = {
  city:   { top: '#2f9df4', hor: '#cfeeff', hemi: [0xe6f4ff, 0x8b93a8, 0.95], sun: [0xfff0d2, 2.75], env: 0.5, bgMix: 0.2, cloud: 0xffffff },
  desert: { top: '#e9804f', hor: '#ffdfae', hemi: [0xfff0dc, 0xb98566, 0.95], sun: [0xffdca6, 2.85], env: 0.48, bgMix: 0.24, cloud: 0xffe6cc },
  snow:   { top: '#6fa2f2', hor: '#e6f0ff', hemi: [0xeaf2ff, 0xa9b8e0, 1.05], sun: [0xfff4e4, 2.05], env: 0.5, bgMix: 0.28, cloud: 0xffffff },
  neon:   { top: '#0d0430', hor: '#5b1c8c', hemi: [0xb29aff, 0x45307e, 1.5], sun: [0xcbb4ff, 1.35], env: 0.8, bgMix: 0.16, cloud: 0x6a3fa8, night: true },
  beach:  { top: '#1fa9f5', hor: '#ffefc4', hemi: [0xf0fbff, 0xa8b89a, 0.95], sun: [0xfff0cc, 2.8], env: 0.5, bgMix: 0.2, cloud: 0xffffff },
  rain:   { top: '#1b2146', hor: '#59608f', hemi: [0xb4c2ff, 0x474a78, 1.55], sun: [0xc4d2ff, 1.25], env: 0.95, bgMix: 0.26, cloud: 0x4a5280, night: true, wet: true },
};
const PASTEL = [0xff9ecb, 0x9fd8ff, 0xffe17a, 0xa8f0a0, 0xc9a6ff, 0xffb38a, 0x8af0e0];
const HOUSES = { desert: [0xf0c39a, 0xe8a87c, 0xf6d9b0, 0xd98e6a, 0xf2b98c], beach: [0xffffff, 0xff9fb8, 0x9fe8e0, 0xffe39a, 0xa9d8ff], snow: [0xd9e6ff, 0xb9ccf2, 0xf2dcd8, 0xc4d8e8], neon: [0x3a2a78, 0x2a2060, 0x4a2a80, 0x1f2a68] };
const FANS = [0xff3c8e, 0xffd21f, 0x22d3ff, 0x62e65a, 0xa974ff, 0xff8a3d].map(col), PETALS = ['#ffffff', '#ff7eb6', '#ffe14d', '#b48cff'].map(col);
const SHADOW = col(INKC), WARM = col('#ffc25a'), CYAN = col('#5ae0ff'), PINK = col('#ff508c'), GREENS = col('#7cff6b');

// ---------------------------------------------------------------- small builders
/** Textured quads merged into one mesh: ground decals, billboards, shop fronts. sheet = name -> [u0, v0, u1, v1]. */
class Prints {
  constructor(sheet) { this.sheet = sheet; this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  /** Centre x, y, z; size w x h; lying = flat on the ground, turn = rotation (around up). */
  add(name, x, y, z, w, h, { lying = false, turn = 0, tint = 1, alpha = 1 } = {}) {
    const R = this.sheet[name]; if (!R) return this; const b = this.p.length / 3, c = Math.cos(turn), s = Math.sin(turn);
    for (const [a, q, u, v] of [[-1, -1, R[0], R[1]], [1, -1, R[2], R[1]], [1, 1, R[2], R[3]], [-1, 1, R[0], R[3]]]) {
      const px = a * w / 2, py = q * h / 2; if (lying) { this.p.push(x + px * c - py * s, y, z - (px * s + py * c)); this.n.push(0, 1, 0); } else { this.p.push(x + px * c, y + py, z - px * s); this.n.push(s, 0, c); }
      this.uv.push(u, v); this.c.push(...(tint.length ? tint : [tint, tint, tint]), alpha);
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); return this;
  }
  geometry() { const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); f('position', this.p, 3); f('normal', this.n, 3); f('uv', this.uv, 2); f('color', this.c, 4); g.setIndex(this.i); return g; }
}
/** Texture coordinates from world position, so brickwork runs on across any box. */
function worldUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); uv.setXY(i, (ax > ay && ax > az ? p.getZ(i) : p.getX(i)) / tile, (ay > ax && ay > az ? p.getZ(i) : p.getY(i)) / tile); }
  return g;
}

/** Street furniture. Each one draws itself around 0,0,0 facing +Z. */
const THINGS = {
  bench(k) { for (const y of [0, 1, 2]) k.box(34, 1.3, 2.6, 0xc98a55, SURF.matte, { y: 9.4, z: 3.6 - y * 3.4, r: 0, line: y ? 0 : 0.5 }); for (const y of [0, 1]) k.box(34, 3, 1.2, 0xc98a55, SURF.matte, { y: 13.6 + y * 4, z: -5.4 - y, rx: -0.2, r: 0, line: 0.5 }); for (const x of [-13, 13]) { k.box(2, 9, 10, 0x3a3358, SURF.trim, { x, y: 4.5, r: 0, line: 0 }); k.box(2, 12, 1.6, 0x3a3358, SURF.trim, { x, y: 14, z: -6.6, rx: -0.2, r: 0, line: 0 }); } },
  bin(k) { k.tube(6, 5, 15, 0x2f9d6e, SURF.plastic, { y: 7.5, seg: 12 }); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; k.box(0.8, 12, 0.8, 0x1f6e4c, SURF.plastic, { x: Math.cos(a) * 5.8, y: 7.5, z: Math.sin(a) * 5.8, r: 0, line: 0 }); } k.tube(6.6, 6.6, 2, 0x24543f, SURF.trim, { y: 15.6, seg: 12 }); k.ball(3, 0xf4efe2, SURF.soft, { x: 1, y: 17, seg: 6, line: 0.4 }); k.box(3, 5, 3, 0xff5c5c, SURF.plastic, { x: -2.4, y: 17.6, rz: 0.4, r: 0, line: 0.4 }); },
  hydrant(k) { k.tube(4, 4.8, 13, 0xff4a3c, SURF.paint, { y: 7.5, seg: 10 }); k.tube(5.6, 5.6, 2, 0xd93a2e, SURF.paint, { y: 1.4, seg: 10 }); k.ball(4.3, 0xff4a3c, SURF.paint, { y: 14, sy: 0.7, seg: 9 }); k.box(2, 2.4, 2, 0xffd21f, SURF.plastic, { y: 17.6, r: 0, line: 0.5 }); for (const s of [-1, 1]) k.tube(2, 2, 3, 0xffd21f, SURF.plastic, { x: s * 5, y: 9.4, rz: Math.PI / 2, seg: 8, line: 0.5 }); k.tube(2.5, 2.5, 3, 0xffd21f, SURF.plastic, { y: 9, z: 4.6, rx: Math.PI / 2, seg: 8, line: 0.5 }); },
  planter(k, th) { k.box(32, 9, 13, 0xd9cfe8, SURF.stone, { y: 4.5, r: 1.4 }); k.box(28, 1, 10, 0x5a3f30, SURF.matte, { y: 9, r: 0, line: 0 }); for (let i = 0; i < 9; i++) { const x = -12 + i * 3, z = (i % 3 - 1) * 2.8; k.ball(3, i % 2 ? 0x3fae5a : 0x5cc873, SURF.soft, { x, y: 10.6, z, seg: 6, line: 0 }); k.ball(1.5, [0xff7eb6, 0xffe14d, 0xffffff][i % 3], SURF.soft, { x, y: 13.6, z, seg: 5, line: 0 }); } },
  bollard(k) { k.tube(2, 2.3, 15, 0x3a3358, SURF.trim, { y: 7.5, seg: 8 }); k.tube(2.1, 2.1, 2, 0xffffff, SURF.lamp, { y: 12, seg: 8, line: 0 }); k.ball(2.1, 0x3a3358, SURF.trim, { y: 15, seg: 7, line: 0.5 }); },
  vending(k) { k.box(24, 44, 16, 0x22315e, SURF.plastic, { y: 22, r: 1.6 }); k.print(22.5, 41, 'vend', 0x22315e, [0.3, 0, 0.55, 0.6], { y: 22.4, z: 8.2 }); k.box(25, 2, 17, 0xffe14d, SURF.lamp, { y: 45, r: 0, line: 0.5 }); },
  postbox(k) { k.box(13, 20, 11, 0xff3c5a, SURF.paint, { y: 15, r: 2.4 }); for (const s of [-1, 1]) k.box(2, 6, 9, 0x3a3358, SURF.trim, { x: s * 4, y: 3, r: 0, line: 0 }); k.box(9, 1.4, 1, 0x1b1033, SURF.black, { y: 20, z: 5.6, r: 0, line: 0 }); k.box(7, 4, 0.6, 0xffffff, SURF.plastic, { y: 13, z: 5.7, r: 0, line: 0 }); },
  board(k, th, i = 0) { for (const s of [-1, 1]) k.box(19, 24, 1.4, 0x8a5a3c, SURF.matte, { y: 12, z: s * 4, rx: -s * 0.3, r: 0, line: 0.6 }); k.print(17, 8.3, 'sign' + i % ROWS, 0xffffff, SURF.print, { y: 15.4, z: 4, rx: -0.3, }); k.print(15, 4.8, 'sticker' + i % ROWS, 0xffffff, SURF.print, { y: 7.2, z: 6.5, rx: -0.3 }); },
  meter(k) { k.tube(1.1, 1.3, 20, 0x8d93a6, SURF.chrome, { y: 10, seg: 7, line: 0.4 }); k.box(6, 9, 4.6, 0x5b6284, SURF.plastic, { y: 24, r: 1.6 }); k.box(3.6, 2.6, 0.5, 0xbfe8ff, SURF.lamp, { y: 25.6, z: 2.5, r: 0, line: 0 }); },
  cafe(k) { k.tube(1, 1, 40, 0xffffff, SURF.plastic, { y: 20, seg: 6, line: 0.4 }); for (let i = 0; i < 8; i++) k.add(new THREE.ConeGeometry(21, 9, 1, 1, false, i * TAU / 8, TAU / 8), i % 2 ? 0xffffff : 0xff6f8f, SURF.soft, { y: 40, line: 0 }); k.tube(9, 9, 1.2, 0xf7f4ff, SURF.plastic, { y: 14, seg: 12, line: 0.5 }); for (const s of [-1, 1]) { k.box(8, 1.4, 8, 0x3f8fd0, SURF.plastic, { x: s * 16, y: 8.4, r: 0, line: 0.5 }); k.box(1.2, 9, 8, 0x3f8fd0, SURF.plastic, { x: s * 20, y: 13, r: 0, line: 0.5 }); k.box(1, 8, 1, 0x3a3358, SURF.trim, { x: s * 16, y: 4, r: 0, line: 0 }); k.tube(1.6, 1.2, 3, 0xffffff, SURF.plastic, { x: s * 4, y: 16, seg: 7, line: 0 }); } },
  bikes(k) { for (const x of [-9, 0, 9]) { k.add(new THREE.TorusGeometry(7, 0.8, 5, 10, Math.PI), 0xd6dbe8, SURF.chrome, { x, y: 7, ry: Math.PI / 2, line: 0.4 }); for (const s of [-1, 1]) k.box(1.4, 7, 1.4, 0xd6dbe8, SURF.chrome, { x, y: 3.5, z: s * 7, r: 0, line: 0 }); } for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(6, 0.9, 5, 12), 0x24202e, SURF.rubber, { x: -4.5, y: 6.6, z: s * 9, ry: Math.PI / 2, line: 0 }); k.box(1.4, 1.4, 16, 0x22c0f0, SURF.paint, { x: -4.5, y: 11, r: 0, line: 0.4 }); k.box(5, 1, 1, 0x1b1033, SURF.trim, { x: -4.5, y: 15, z: 7, r: 0, line: 0 }); k.box(1.4, 5, 1.4, 0x22c0f0, SURF.paint, { x: -4.5, y: 13, z: 7, r: 0, line: 0 }); },
  stop(k, th) { for (const x of [-26, 26]) for (const z of [-8, 7]) k.box(2, 44, 2, 0x3a3358, SURF.trim, { x, y: 22, z, r: 0, line: 0.5 }); k.box(58, 3, 20, th.curb, SURF.paint, { y: 45, r: 1 }); k.box(50, 30, 0.8, 0x9fd0f0, SURF.glass, { y: 24, z: -8, r: 0, line: 0 }); k.box(36, 2, 8, 0xc98a55, SURF.matte, { x: -4, y: 11, z: -2, r: 0, line: 0.5 }); k.print(18, 8.7, 'sign2', 0xffffff, SURF.print, { x: 15, y: 31, z: -7.2 }); k.print(30, 9.5, 'sticker7', 0xffffff, SURF.print, { y: 45, z: 10.2 }); },
  crates(k) { for (const [x, y, z, c, a] of [[0, 6, 0, 0xc98a4a, 0], [13, 6, 2, 0xd99b5c, 0.2], [5, 18, 1, 0xe0aa6c, -0.15]]) { k.box(12, 12, 12, c, SURF.matte, { x, y, z, ry: a, r: 0.6 }); k.box(12.6, 1.6, 12.6, 0x8a5a34, SURF.matte, { x, y, z, ry: a, r: 0, line: 0 }); } },
};

// ---------------------------------------------------------------- the level
export function buildLevel(R, lvl) {
  const T = R.T, th = R.th = THEMES[lvl.theme] || THEMES.city, look = R.look = lvl.rain ? LOOK.rain : (LOOK[lvl.theme] || LOOK.city), theme = lvl.theme;
  const night = R.night = !!(th.night || look.night), wet = R.wet = !!lvl.rain; R.horizon = new THREE.Color(look.hor);
  const L = R.level = new THREE.Group(); R.batches = []; R.trash = []; R.items = null; R.coinsRef = null;
  const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes), wh = S.worldHeight(lvl.lanes), isl = lvl.island, iz = rt + isl * LH, izb = iz + LH; Object.assign(R, { rt, rb, wh, lanes: lvl.lanes, isl: [iz, izb] });
  const own = (x) => { R.trash.push(x); return x; }, more = !T.lite;
  const batch = (model, max, o) => { const b = new Batch(model, R.mats, Math.max(1, max), { still: true, ...o }); R.batches.push(b); L.add(b.group); return b; };
  const bg = (c, extra) => R.bg(c, extra);

  // sky, haze, light
  R.sky.material.map = R.texture('sky' + look.top, () => skyTexture(look)); R.sky.material.needsUpdate = true;
  R.scene.background = R.horizon; R.scene.fog = new THREE.Fog(R.horizon, 1350, 3600);
  R.hemi.color.set(look.hemi[0]); R.hemi.groundColor.set(look.hemi[1]); R.sun.color.set(look.sun[0]); R.hemi.intensity = look.hemi[2] * (T.pbr ? 1 : 1.5); R.sun.intensity = look.sun[1];
  R.scene.environment = T.pbr ? R.reflections(look, th.road) : null; R.scene.environmentIntensity = look.env;
  R.fitShadow();

  // ---- ground: flat sheets with world-sized texture coordinates
  const sheet = (x0, x1, z0, z1, y, tile, mat, ou = 0, ov = 0) => {
    const g = own(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2)), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < 4; i++) uv.setXY(i, (p.getX(i) + (x1 - x0) / 2 + x0 - ou) / tile[0], -(p.getZ(i) + (z1 - z0) / 2 + z0 - ov) / tile[1]);
    const m = new THREE.Mesh(g, mat); m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; L.add(m); return m;
  }, matte = !wet;
  const land = own(R.mats.surface(R.texture('land' + theme + wet, () => groundSurface(T, theme, th.ground, th.ground2, wet)), { matte, normalScale: 1.1, emissiveIntensity: 1.3, grain: [5, 5, 0.3, 0.3] }));
  const road = own(R.mats.surface(R.texture('road' + theme + wet, () => roadSurface(T, th.road, wet)), { matte, normalScale: wet ? 0.5 : 0.85, grain: [6.3, 3.1, wet ? 0.25 : 0.5, 0.42] }));
  const pave = own(R.mats.surface(R.texture('pave' + theme + wet, () => pavingSurface(T, th.walk, '#' + new THREE.Color(th.walk2).lerp(new THREE.Color(th.walk), 0.7).getHexString(), wet)), { matte, normalScale: 0.45, grain: [3.7, 3.7, 0.14, 0.12] }));
  const mudSides = theme === 'beach' ? wh + 190 : 3200; sheet(-3200, W + 3200, -3200, mudSides, -3, [190, 190], land).renderOrder = 1;
  sheet(-900, W + 900, rt, iz, 0, [288, 144], road, 0, rt); sheet(-900, W + 900, izb, rb, 0, [288, 144], road, 90, izb);
  sheet(-80, W + 80, -70, rt - 3, PLAZA, [128, 128], pave); sheet(-80, W + 80, rb + 3, wh + 64, PLAZA, [128, 128], pave); sheet(-420, W + 420, -172, -126, PLAZA - 1.6, [96, 96], pave);
  // the island: paved edge, soft middle
  const ix0 = -300, ix1 = W + 300; sheet(ix0, ix1, iz + 3, izb - 3, PLAZA, [128, 128], pave, 40, 20); sheet(ix0, ix1, iz + 15, izb - 15, PLAZA + 0.35, [190, 190], land, 30, 60);
  if (theme === 'beach') { R.seaT = R.texture('sea' + wet, () => waterSurface(T, wet ? '#1f4a7c' : '#12a6de', wet ? '#3a72a8' : '#37cdf2')); R.sea = sheet(-3200, W + 3200, wh + 176, 3400, -2.2, [260, 260], own(R.mats.surface(R.seaT, { roughness: 0.16, metalness: 0.1, normalScale: 0.7 }))); R.sea.renderOrder = 1; } else R.sea = null;

  // ---- road paint: one worn sheet of flat shapes
  const pp = [], pc = [], pi = [], white = [1, 1, 1], tone = (h) => { const c = col(h); return [c.r, c.g, c.b]; };
  const poly = (pts, y, c) => { const b = pp.length / 3; for (const [x, z] of pts) { pp.push(x, y, z); pc.push(...c); } for (let i = 1; i < pts.length - 1; i++) pi.push(b, b + i + 1, b + i); };
  const rectP = (x0, x1, z0, z1, y, c) => poly([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, c), line = tone(th.line), mid = tone(th.median), ink = tone(INKC), lanes = []; for (let i = 0; i < lvl.lanes; i++) if (i !== isl) lanes.push(i);
  for (const z of [rt + 6, rb - 6]) rectP(-900, W + 900, z - 1.6, z + 1.6, 0.3, white); for (const z of [iz - 6, izb + 6]) rectP(-900, W + 900, z - 1.6, z + 1.6, 0.3, mid);
  for (let i = 1; i < lvl.lanes; i++) { if (i === isl || i === isl + 1) continue; const z = rt + i * LH; for (let x = -880; x < W + 880; x += 72) rectP(x, x + 36, z - 2.3, z + 2.3, 0.3, line); }
  for (const i of lanes) for (const x of [70, W - 70, W / 2 + (i % 2 ? 150 : -150)]) {
    const d = S.laneDir(i, lvl.lanes), z = rt + (i + 0.5) * LH, a = [[-17, -3], [3, -3], [3, 3], [-17, 3]].map(([p, q]) => [x + p * d, z + q * d]), h = [[2, -9], [19, 0], [2, 9]].map(([p, q]) => [x + p * d, z + q * d]), soft = [0.62, 0.62, 0.66]; poly(a, 0.3, soft); poly(h, 0.3, soft);
  }
  const X = C.lights.crosswalkX, XW = C.lights.crosswalkW;
  if (lvl.lights) for (const [a, b] of [[rt, iz], [izb, rb]]) { for (let z = a + 10; z < b - 10; z += 15) rectP(X - XW / 2, X + XW / 2, z, z + 8, 0.34, white); for (const s of [-1, 1]) rectP(X + s * (XW / 2 + 12) - 2.2, X + s * (XW / 2 + 12) + 2.2, a + 8, b - 8, 0.34, white); }
  for (let x = -80, i = 0; x < W + 80; x += 12, i++) for (const j of [0, 1]) rectP(x, x + 12, rt - 34 + j * 12, rt - 22 + j * 12, PLAZA + 0.3, (i + j) % 2 ? ink : white);
  rectP(-80, W + 80, rb + 30, rb + 34, PLAZA + 0.3, white);
  const soft2 = [0.72, 0.7, 0.76]; for (let s = 0; s < 8; s++) { const x = S.startX(s), z = S.startY(lvl.lanes), zb = Math.abs(x - W / 2) < 120 ? Math.min(z + 34, wh - 37) : z + 34; for (const e of [-1, 1]) rectP(x + e * 25 - 1, x + e * 25 + 1, z - 34, zb, PLAZA + 0.3, soft2); rectP(x - 25, x + 25, z - 35, z - 33, PLAZA + 0.3, soft2); if (zb > z + 33) rectP(x - 25, x + 25, zb - 1, zb + 1, PLAZA + 0.3, soft2); } // parking bays at the start
  const pg = own(new THREE.BufferGeometry()); pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3)); pg.setIndex(pi);
  pg.setAttribute('normal', new THREE.Float32BufferAttribute(pp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: pp.length / 3 * 2 }, (_, i) => pp[(i >> 1) * 3 + (i & 1) * 2] / 150), 2));
  const po = { map: R.texture('worn', () => wornPaint(T)), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
  const paint = new THREE.Mesh(pg, own(T.pbr ? new THREE.MeshStandardMaterial({ ...po, roughness: wet ? 0.22 : 0.62 }) : new THREE.MeshLambertMaterial(po))); paint.receiveShadow = true; L.add(paint);

  // ---- things lying about: patches, oil, skid marks, manholes, painted jokes, chalk, litter
  const gtex = R.texture('street', () => streetSheet(T)), D = new Prints(street), flat = (name, x, z, w, h, turn = 0, y = 0.4, o = {}) => D.add(name, x, y, z, w, h, { lying: true, turn, ...o }), few = T.lite ? 0.5 : 1;
  const nWords = window.HD_MEMES.road.length; let wi = (lvl.n || 0) % nWords;
  lanes.forEach((i, k) => {
    const z = rt + (i + 0.5) * LH, d = S.laneDir(i, lvl.lanes); if (Math.random() < 0.3 * few) flat('patch', rand(0, W), z + rand(-10, 10), rand(70, 120), rand(38, 58), rand(-0.05, 0.05), 0.24, { alpha: 0.55 });
    if (Math.random() < 0.6 * few) flat('crack', rand(-20, W), z + rand(-26, 26), rand(90, 170), rand(34, 60), rand(0, TAU), 0.26, { alpha: 0.5 }); if (Math.random() < 0.5 * few) flat('oil', rand(20, W - 20), z + rand(-8, 8), rand(34, 62), rand(24, 40), rand(0, TAU), 0.28, { alpha: 0.4 });
    if (Math.random() < 0.3 * few) flat('skid', rand(150, W - 150), z + rand(-8, 8), rand(120, 190), 26, (d > 0 ? 0 : Math.PI) + rand(-0.14, 0.14), 0.3); if (k % 4 === 1) flat('manhole' + (k >> 1) % 2, rand(200, W - 200), z + (Math.random() < 0.5 ? -13 : 13), 26, 26, rand(0, TAU), 0.36);
    if (k === 1 || k === lanes.length - 2) { const x = (k === 1 ? 0.21 : 0.79) * W + rand(-34, 34); flat('road' + wi, x, z, 120, 30.5, 0, 0.42, { alpha: 0.88 }); wi = (wi + 1) % nWords; }
  });
  for (const [z, s] of [[rt + 14, 0], [iz - 14, 1], [izb + 14, 0], [rb - 14, 1]]) for (let x = 60 + s * 110; x < W; x += 310) flat('drain', x, z, 24, 9.6, 0, 0.46);
  for (const q of [0.25, 0.75]) flat('island', W * q, (iz + izb) / 2, 150, 38, 0, PLAZA + 0.9, { alpha: 0.95, tint: wet ? 1 : { snow: [0.1, 0.3, 0.85], beach: [0.95, 0.26, 0.16], desert: [0.8, 0.2, 0.12] }[theme] || 1 });
  const P = PLAZA + 0.5;
  flat('hop', 96, wh - 66, 30, 92, -0.12, P); flat('paws', 300, rb + 42, 54, 16, 0.2, P); flat('doodle', 520, wh + 168, 70, 50, 0.1, P);
  const dm = new THREE.Mesh(own(D.geometry()), own(new THREE.MeshLambertMaterial({ map: gtex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, emissive: night ? 0x30284a : 0 }))); dm.receiveShadow = true; dm.renderOrder = 0.5; L.add(dm);

  // ---- everything that stands still, merged: "near" has ink lines and casts shadows, "far" is plain backdrop
  const near = new Kit(T, { line: 0.9, ao: [46, 0.28] }), far = new Kit(T, { line: 0 }), walls = [], zc = (rt + rb) / 2, DZ = rb - rt;
  for (const z of [rt - 3, iz + 3, izb - 3, rb + 3]) for (let x = z > rt && z < rb ? -200 : -80, i = 0; x < (z > rt && z < rb ? W + 200 : W + 80); x += 40, i++) near.box(39.2, 7, 7, i % 2 ? th.curb : 0xffffff, SURF.stone, { x: x + 20, y: 1.4, z, r: T.fine ? 1.4 : 0, line: 0 });
  near.print(186, 48, 'START', th.curb, SURF.plastic, { x: W / 2, y: PLAZA + 0.35, z: wh - 12, rx: -Math.PI / 2 });
  // tunnels: two bores per side with a pillar on the island
  const brick = (w, h, d, x, y, z, c = th.tunnel) => { const g = new RoundedBoxGeometry(w, h, d, 1, 3).translate(x, y, z), n = g.attributes.position.count, k = col(c), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const f = 1.25 * (1 - 0.4 * Math.pow(1 - clamp(g.attributes.position.getY(i) / 70, 0, 1), 2)); a[i * 3] = k.r * f; a[i * 3 + 1] = k.g * f; a[i * 3 + 2] = k.b * f; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); walls.push(worldUV(g, 84)); };
  const townT = R.texture('town', () => townSheet(T)), B = new Prints(town), bores = [[rt, iz], [izb, rb]], roofY = 136; R.mouths = [];
  for (const sx of [-1, 1]) {
    const x = sx < 0 ? -132 : W + 132, edge = x - sx * 131, ry = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    brick(264, 28, DZ + 76, x, 121, zc); for (const z of [rt - 20, rb + 20]) brick(264, 116, 38, x, 56, z); brick(264, 116, LH - 20, x, 56, (iz + izb) / 2);
    near.box(268, 5, DZ + 80, th.curb, SURF.stone, { x, y: 109.5, z: zc, r: 1.2, line: 0.6 }); // ledge over the mouths
    sheet(x - 128, x + 128, rt - 34, rb + 34, roofY, [190, 190], land); for (const [w, d, px, pz] of [[264, 8, x, rt - 35], [264, 8, x, rb + 35], [8, DZ + 74, edge + sx * 4, zc]]) brick(w, 12, d, px, 138, pz);
    for (const [a, b] of bores) {
      const m = (a + b) / 2, D2 = b - a; near.box(236, 108, D2 + 4, 0x07040f, SURF.black, { x: x + sx * 16, y: 54, z: m, r: 0, line: 0 }); for (const z of [a - 1.5, b + 1.5]) near.print(108, 5, 'hazard', 0xffd23f, SURF.plastic, { x: edge - sx * 0.3, y: 54, z: z + (z < m ? -2 : 2), ry, rz: Math.PI / 2 });
      const wLed = Math.min(D2 - 8, 250), hLed = wLed / 1020 * 76 * 1.35; near.box(5, hLed + 6, wLed + 6, 0x1b1526, SURF.trim, { x: edge, y: 123, z: m, r: 1.4, line: 0.8 }); B.add('led' + ((sx > 0 ? 3 : 0) + (a > iz ? 1 : 0) + (lvl.n || 0)) % 6, edge - sx * 3, 123, m, wLed, hLed, { turn: ry });
      for (let q = 0; q < 3; q++) near.box(26, 2, 4, 0xfff0c0, SURF.glow, { x: edge + sx * 15, y: 106.5, z: a + (q + 0.5) * D2 / 3, r: 0, line: 0 });
    }
    for (const i of lanes) if ((S.laneDir(i, lvl.lanes) > 0) === (sx < 0)) { const z = rt + (i + 0.5) * LH; near.ball(4, 0x6a4a18, SURF.plastic, { x: edge - sx * 1, y: 101, z, seg: 9 }); near.tube(5, 5, 2, 0x2a2440, SURF.trim, { x: edge, y: 101, z, rz: Math.PI / 2, seg: 10, line: 0 }); R.mouths.push({ lane: i, x: edge - sx * 4, z, dir: -sx, on: 0 }); }
    near.box(4, 24, 60, th.curb, SURF.plastic, { x: edge - sx * 1, y: 84, z: (iz + izb) / 2, r: 2 }); near.print(54, 12, th.street, th.curb, SURF.plastic, { x: edge - sx * 3.2, y: 84, z: (iz + izb) / 2, ry });
    for (const z of [iz + 14, izb - 14]) { near.tube(1.6, 1.6, 110, 0x8d93a6, SURF.chrome, { x: edge - sx * 1.6, y: 55, z, seg: 7, line: 0.4 }); for (const y of [20, 60, 96]) near.box(2, 2, 5, 0x5b6078, SURF.trim, { x: edge - sx * 1, y, z, r: 0, line: 0 }); } // drainpipes
    // on the roof: a billboard that faces the players, and some clutter
    for (const z of [iz - 6]) { const bi = (sx > 0 ? 4 : 0) + (z > izb ? 1 : 0) + (lvl.n || 0), bx = edge + sx * 84; near.box(150, 78, 5, 0x2a2440, SURF.trim, { x: bx, y: roofY + 56, z, r: 1.6 }); B.add('board' + bi % 8, bx, roofY + 56, z + 3, 144, 72); for (const e of [-52, 52]) { near.box(5, 22, 5, 0x3a3358, SURF.trim, { x: bx + e, y: roofY + 10, z: z - 2, r: 0, line: 0.5 }); near.box(3, 50, 3, 0x3a3358, SURF.trim, { x: bx + e, y: roofY + 22, z: z - 18, rx: 0.5, r: 0, line: 0 }); } for (const e of [-44, 0, 44]) near.ball(2.4, 0xfff3b8, SURF.glow, { x: bx + e, y: roofY + 99, z: z + 9, seg: 6, line: 0.4 }); }
    if (more) { near.at(edge + sx * 60, roofY, (iz + rt) / 2, 0, (k) => THINGS.crates(k)); near.at(edge + sx * 34, roofY, izb + 40, 0, (k) => THINGS.bench(k)); near.tube(9, 9, 16, 0xb9c0d4, SURF.chrome, { x: edge + sx * 40, y: roofY + 8, z: iz + 30, seg: 10 }); near.box(26, 15, 20, 0xdfe3f0, SURF.plastic, { x: edge + sx * 90, y: roofY + 8, z: izb + 70, r: 2 }); near.add(new THREE.TorusGeometry(6, 1, 5, 12), 0x3a3358, SURF.trim, { x: edge + sx * 90, y: roofY + 15.8, z: izb + 70, rx: Math.PI / 2, line: 0 }); }
  }
  // finish arch
  const az = rt - 42;
  for (const x of [26, W - 26]) { near.box(18, 208, 18, 0xffffff, SURF.plastic, { x, y: 104 + PLAZA, z: az, r: 4 }); for (let i = 0; i < 6; i++) near.box(19, 17, 19, th.curb, SURF.plastic, { x, y: 14 + i * 36, z: az, r: 2, line: 0 }); near.box(34, 8, 34, 0x3a3358, SURF.trim, { x, y: PLAZA + 4, z: az, r: 2 }); if (more) for (const s of [-1, 1]) for (const e of [-1, 1]) near.ball(1.6, 0xd6dbe8, SURF.chrome, { x: x + s * 13, y: PLAZA + 8.6, z: az + e * 13, seg: 6, line: 0 }); }
  near.box(W - 24, 34, 14, th.median, SURF.plastic, { x: W / 2, y: 212, z: az, r: 5, big: 1 }); near.print(170, 34, 'FINISH', th.median, SURF.plastic, { x: W / 2, y: 212, z: az + 7.3 });
  for (const s of [-1, 1]) { for (let i = 0; i < 2; i++) near.print(130, 18, 'checker', 0xffffff, SURF.plastic, { x: W / 2 + s * (330 + i * 130) - s * 60, y: 212, z: az + 7.3 }); }
  // fences with brackets and gate posts
  for (const z of [-20, wh + 20]) { for (const y of [15, 26]) near.tube(1.3, 1.3, W + 150, 0xffffff, SURF.plastic, { x: W / 2, y: y + PLAZA, z, rz: Math.PI / 2, seg: 6, line: 0.5 }); for (let x = -60; x <= W + 60; x += 70) { near.box(4, 27, 4, 0xffffff, SURF.plastic, { x, y: 13 + PLAZA, z, r: 1, line: 0.5 }); near.ball(2.6, th.curb, SURF.plastic, { x, y: 28 + PLAZA, z, seg: 7, line: 0.5 }); if (more) near.box(7, 1.6, 7, 0x3a3358, SURF.trim, { x, y: PLAZA + 0.8, z, r: 0, line: 0 }); } }
  // traffic light posts at the far side; small light bollards where drivers wait
  R.heads = null;
  if (lvl.lights) { R.heads = []; for (const s of [-1, 1]) {
    const x = X + s * (XW / 2 + 22), z = rt - 24; near.tube(3, 4, 94, 0x3a3358, SURF.trim, { x, y: 47 + PLAZA, z }); near.box(25, 50, 14, 0x2a2440, SURF.trim, { x, y: 110, z, r: 5 }); for (let i = 0; i < 3; i++) { near.ball(6, 0x15101f, SURF.glass, { x, y: 126 - i * 15, z: z + 6, sz: 0.5, seg: 10, line: 0 }); near.box(14, 1.6, 6, 0x2a2440, SURF.trim, { x, y: 132.5 - i * 15, z: z + 9, r: 0, line: 0 }); } R.heads.push([x, z + 11, 126, 15, 1]);
    for (const q of [izb - 20, rb + 24]) { near.box(9, 24, 7, 0x2a2440, SURF.trim, { x, y: PLAZA + 12, z: q, r: 1.6 }); for (let i = 0; i < 3; i++) near.ball(2.4, 0x15101f, SURF.glass, { x, y: PLAZA + 19 - i * 6, z: q + 3.4, sz: 0.5, seg: 7, line: 0 }); R.heads.push([x, q + 5, PLAZA + 19, 6, 0.42]); }
  } }
  // ---- street furniture. Low things only on the near side, so they never hide a car
  const put = (name, x, z, ry = 0, i = 0) => { near.at(x, PLAZA, z, ry, (k) => THINGS[name](k, th, i)); R.footprints.push([x, z]); }; R.footprints = [];
  put('bench', 300, 2); put('bench', 700, 2); put('planter', 200, -6); put('planter', 800, -6); put('bin', 345, 0); put('hydrant', 130, 16); put('vending', W - 62, -6);
  put('bench', 205, wh + 6, Math.PI); put('planter', 760, wh + 8);
  if (more) { put('stop', 76, -2); put('bikes', 600, -4); }
  // behind the start line: a small square with cafe tables. Phones held upright look right at it
  sheet(-80, W + 80, wh + 64, wh + 330, PLAZA - 0.4, [128, 128], pave, 64, 64);
  for (const [i, x] of [140, 430, 760].entries()) put('cafe', x, wh + 130 + (i % 2) * 50, i * 0.5);
  put('bench', 290, wh + 110, Math.PI); put('planter', 600, wh + 130); put('planter', 250, wh + 240);
  // guide posts at both ends of the island (out of the players' way)
  for (const sx of [-1, 1]) { const x = W / 2 + sx * (W / 2 - 9), z = (iz + izb) / 2; near.tube(1.6, 1.8, 30, 0x3a3358, SURF.trim, { x, y: PLAZA + 15, z, seg: 7 }); near.tube(10, 10, 2, 0x2b7bff, SURF.paint, { x, y: PLAZA + 32, z: z + 1, rx: Math.PI / 2, seg: 18 }); near.box(3, 9, 1, 0xffffff, SURF.lamp, { x: x - 1, y: PLAZA + 32, z: z + 2.6, rz: -0.7, r: 0, line: 0 }); near.box(3, 7, 1, 0xffffff, SURF.lamp, { x: x + 2, y: PLAZA + 29.4, z: z + 2.6, rz: 0.75, r: 0, line: 0 }); }
  buildTown(R, L, far, B, near, lvl, theme, night, own);
  // billboards behind the crowd
  const boardX = [230, W - 230]; boardX.forEach((x, i) => { const z = -112, y = 96; near.box(168, 88, 6, 0x2a2440, SURF.trim, { x, y, z, r: 2 }); B.add('board' + (i * 3 + 2 + (lvl.n || 0)) % 8, x, y, z + 3.6, 160, 80); for (const e of [-56, 56]) near.box(6, 54, 6, 0x3a3358, SURF.trim, { x: x + e, y: 26, z: z - 1, r: 1 }); near.box(172, 3, 16, 0x3a3358, SURF.trim, { x, y: y - 47, z: z + 4, r: 0, line: 0.5 }); for (const e of [-50, 0, 50]) { near.box(1.4, 1.4, 14, 0x3a3358, SURF.trim, { x: x + e, y: y + 47, z: z + 8, r: 0, line: 0 }); near.ball(3, 0xfff3b8, SURF.glow, { x: x + e, y: y + 46, z: z + 15, seg: 7, line: 0.4 }); } });
  const bm = new THREE.Mesh(own(B.geometry()), own(new THREE.MeshLambertMaterial({ map: townT, vertexColors: true, emissive: 0xffffff, emissiveIntensity: night ? 0.75 : 0.16 }))); bm.material.emissiveMap = bm.material.map; bm.renderOrder = -1; L.add(bm);
  const bt = R.texture('brick', () => brickSurface(T)), wm = new THREE.Mesh(own(mergeGeometries(walls, false)), own(R.mats.surface(bt, { vertexColors: true, normalScale: 0.9, matte: true }))); for (const g of walls) g.dispose(); wm.castShadow = wm.receiveShadow = true; wm.renderOrder = -2; L.add(wm);

  // hills on the horizon
  for (let i = 0; i < 9; i++) { const x = -1500 + i * 500 + rand(-90, 90), h = rand(170, 420), c = bg(theme === 'snow' ? 0xffffff : theme === 'desert' ? 0xc97a54 : theme === 'neon' ? 0x3a1a70 : 0x4f9e72, 0.42); theme === 'desert' ? far.tube(rand(120, 190), rand(260, 340), h, c, SURF.soft, { x, y: h / 2 - 20, z: -1750, seg: 7 }) : far.add(new THREE.ConeGeometry(rand(330, 520), h * 1.3, 7), c, SURF.soft, { x, y: h * 0.6 - 30, z: -1750, ry: i }); }
  const still = (kit, cast) => { const m = kit.bake(), o = new THREE.Mesh(own(m.body), R.mats.still); o.castShadow = cast; if (cast) shadowPart(o); o.receiveShadow = cast; o.matrixAutoUpdate = false; o.renderOrder = cast ? -3 : -1; L.add(o); if (m.ink) { const k = new THREE.Mesh(own(m.ink), R.mats.ink); k.matrixAutoUpdate = false; k.renderOrder = -3; L.add(k); } };
  still(near, true); still(far, false);

  // ---- trees, lamps, crowd, balloons, wildlife
  const blobs = R.stillBlobs = own(new Quads(420, true)), glow = R.stillGlow = own(new Quads(140, false)); blobs.begin(); glow.begin();
  for (const [x, z] of R.footprints) blobs.add(x, PLAZA + 0.45, z, 15, 11, SHADOW, 0.5, true);
  const spots = [[], []], plant = (x, z, s, y = -3) => spots[(Math.random() * 2) | 0].push([x, z, s, y]), clear = (x) => boardX.every((b) => Math.abs(b - x) > 96);
  for (let x = -60; x < W + 100; x += rand(70, 120) / T.props) if (clear(x)) plant(x, -92 + rand(-8, 8), rand(0.8, 1.05), z3(x));
  for (let x = -320; x < W + 320; x += rand(130, 210) / T.props) plant(x, -330 + rand(-30, 30), rand(1.1, 1.5));
  for (const x of [-210, -120, W + 120, W + 210]) { plant(x, wh + 76 + rand(0, 26), rand(0.95, 1.2)); plant(x + (x < 0 ? -20 : 20), rand(rt, iz), rand(0.5, 0.7), roofY); plant(x, rand(izb + 90, rb - 20), rand(0.5, 0.75), roofY); }
  function z3(x) { return x > -80 && x < W + 80 ? -1 : -3; }
  trees(T, theme, (c) => bg(c, -0.08)).forEach((model, v) => { const b = batch(model, spots[v].length, { prop: true }); for (const [x, z, s, y] of spots[v]) { const i = b.add(x, y, z, rand(0, TAU), 0, 0, s); b.set(i, Math.random(), 0, theme === 'desert' || (theme === 'beach' && v) ? 0.004 : 0.02, 0); blobs.add(x, y > 0 ? y + 0.6 : PLAZA + 0.4, z, 34 * s, 28 * s, SHADOW, 0.5, true); } b.end(); });
  const lamps = batch(PROPS.lamp(T, night), 8, {});
  for (let x = 90; x < W; x += 205) { const z = rt - 66; lamps.add(x, PLAZA, z, -Math.PI / 2 + (x > W / 2 ? 0.5 : -0.5)); blobs.add(x, PLAZA + 0.4, z, 12, 10, SHADOW, 0.55, true); if (night) { glow.add(x, 83 + PLAZA, z + 13, 44, 44, WARM, 0.8, false); glow.add(x, PLAZA + 0.6, z + 26, 80, 62, WARM, 0.32, true); if (wet) glow.add(x, 0.6, rt + 40, 15, 80, WARM, 0.34, true); } }
  lamps.end();
  // the crowd: three kinds of fan, all doing the up-and-down hands
  const fans = []; for (const [z, back] of [[-40, 0], [wh + 40, 1]]) for (let x = 30; x < W - 10; x += (back ? 76 : 50) / T.props) fans.push([x + rand(-6, 6), z + rand(-5, 5), back]);
  const kinds = T.lite ? 2 : 3, crowd = Array.from({ length: kinds }, (_, v) => batch(PROPS.fan(T, v), fans.length, { prop: true, cast: false })), signs = batch(PROPS.sign(T), ROWS, { prop: true, cast: false });
  fans.forEach(([x, z, back], i) => { const b = crowd[i % kinds], k = b.add(x, PLAZA, z, back ? Math.PI : rand(-0.25, 0.25), 0, 0, rand(0.9, 1.12)); b.paint(k, pick(FANS)); b.set(k, Math.random(), 7, 0.0035, 0); blobs.add(x, PLAZA + 0.4, z, 14, 10, SHADOW, 0.5, true); });
  for (const b of crowd) b.end();
  const hold = (i, x, z, y = PLAZA + 38) => signs.set(signs.add(x, y, z, rand(-0.1, 0.1)), (i * 0.37) % 1, 8, 0.004, -(i % ROWS)); // '6' and '7' end up side by side
  [474, 528, 90, 370, 640, 910].forEach((x, i) => hold(i, x, -39)); signs.end();
  const bal = batch(PROPS.balloon(T), 22, { prop: true, cast: false }); for (let i = 0; i < 12; i++) { const k = bal.add(26 + (i / 11) * (W - 52), 245 + (i % 2) * 11, az, 0, 0, 0, 0.95 + (i % 3) * 0.1); bal.paint(k, col(PASTEL[i % PASTEL.length])); bal.set(k, i * 0.13 % 1, 4, 0.0012, 0); } bal.end();
  const monkey = batch(PROPS.monkey(T), 1, { prop: true }); monkey.set(monkey.add(560, PLAZA, -30, 0.1, 0, 0, 1.15), 0.3, 4, 0.006, 0); monkey.end(); blobs.add(560, PLAZA + 0.4, -30, 16, 12, SHADOW, 0.5, true);
  R.penguin = batch(PROPS.penguin(T), 1, { prop: true }); R.penguin.still = false; R.penguin.add(360, PLAZA, 10, Math.PI); R.penguin.end();
  // pigeons: peck about, and flap off when a car comes close
  const nb = Math.round(16 * few), birds = batch(PROPS.pigeon(T), nb, { prop: true, cast: false }); R.birds = { batch: birds, list: [] };
  for (let i = 0; i < nb; i++) { const q = i % 3, x = (q === 2 ? pick([0.12, 0.5, 0.88]) : pick([0.2, 0.42, 0.85])) * W + rand(-38, 38), z = q === 0 ? rand(rb + 30, wh - 90) : q === 1 ? rand(-8, 40) : rand(iz + 18, izb - 18), b = { x, z, y: PLAZA + (q === 2 ? 0.3 : 0), ry: rand(0, TAU), f: 0, away: 0 }; birds.set(birds.add(x, b.y, z, b.ry), Math.random(), i % 2 ? 2.4 : 0, 0.004, 0); R.birds.list.push(b); }
  birds.still = false; birds.end();
  // the island's own little meadow
  const nt = Math.round(190 * T.props * (T.lite ? 0.5 : 1)), tufts = batch(PROPS.tuft(T, theme), nt, { prop: true, cast: false }), nf = theme === 'desert' || theme === 'snow' ? 0 : Math.round(70 * T.props * few), blooms = nf ? batch(PROPS.flower(T), nf, { prop: true, cast: false }) : null;
  const bare = (x, z) => Math.abs(z - (iz + izb) / 2) < 17 && (Math.abs(x - W * 0.25) < 78 || Math.abs(x - W * 0.75) < 78); // keep the lettering readable
  for (let i = 0; i < nt; i++) { const x = rand(6, W - 6), z = rand(iz + 17, izb - 17); if (!bare(x, z)) tufts.set(tufts.add(x, PLAZA + 0.3, z, rand(0, TAU), 0, 0, rand(0.7, 1.35)), Math.random(), 0, 0.03, 0); } tufts.end();
  if (blooms) { for (let i = 0; i < nf; i++) { const x = rand(10, W - 10), z = rand(iz + 18, izb - 18); if (bare(x, z)) continue; const k = blooms.add(x, PLAZA + 0.3, z, rand(0, TAU), 0, 0, rand(0.8, 1.2)); blooms.paint(k, pick(PETALS)); blooms.set(k, Math.random(), 0, 0.03, 0); } blooms.end(); }
  if (theme === 'neon') for (let i = 0; i < 7; i++) glow.add(i * 170, 0.6, rt - 2, 90, 26, i % 2 ? CYAN : PINK, 0.5, true);
  if (night) for (let x = 60; x < W; x += 110) glow.add(x, PLAZA + 1, (iz + izb) / 2, 70, 34, theme === 'neon' ? (x % 220 ? CYAN : PINK) : GREENS, 0.16, true);
  if (night) for (const sx of [-1, 1]) for (const [a, b] of bores) glow.add(sx < 0 ? 6 : W - 6, 0.7, (a + b) / 2, 40, (b - a) / 2, WARM, 0.22, true);
  blobs.end(); glow.end(); L.add(blobs.mesh, glow.mesh);

  // clouds: puffs above the skyline, and their shadows gliding over the road
  R.clouds = null; R.drift = [];
  if (T.clouds) {
    const n = wet ? 12 : 9; R.clouds = new Batch(PROPS.cloud(T), R.mats, n, { cast: false }); R.batches.push(R.clouds); L.add(R.clouds.group);
    for (let i = 0; i < n; i++) R.drift.push({ x: -1500 + i * (4000 / n) + rand(-120, 120), y: rand(380, 640), z: rand(-1500, -760), s: rand(0.8, 1.9), v: rand(7, 16), shade: !night && i < 5 ? [rand(-300, 700), rand(rt, rb), rand(130, 190)] : null });
  }
  R.weather = null;
  if ((wet || theme === 'snow') && !R.settings.reduced) { R.weather = own(new Weather(wet ? 'rain' : 'snow', Math.round((wet ? 1000 : 700) * Math.max(0.4, T.fx)), [rt, rb])); L.add(R.weather.mesh); }
  R.scene.add(L); L.updateMatrixWorld(true);
}

/** Buildings: one mesh with real window glass, shop fronts at street level, and a roof full of things people put on roofs. */
function buildTown(R, L, far, B, near, lvl, theme, night, own) {
  const T = R.T, tex = R.texture('win' + night, () => windowSurface(T, night)), geos = [], cols = HOUSES[theme] || PASTEL, more = !T.lite, bg = (c, e) => R.bg(c, e); let si = (lvl.n || 0) * 3;
  for (const [zBase, scale, back] of [[-174, 1, 0], [-430, 1.6, 1]]) {
    for (let x = -620; x < W + 620;) {
      const low = theme === 'beach' || theme === 'desert' ? 0.72 : 1, w = rand(100, 168) * scale, h = rand(140, 300) * scale * low, d = rand(90, 130), z = zBase - d / 2 - rand(0, 16), base = bg(pick(cols), 0.12 + back * 0.2), c = [], base0 = back ? 0 : 62, hh = h - base0;
      const g = new RoundedBoxGeometry(w, hh, d, 1, 3), uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal, fw = Math.max(1, Math.round(w / 56)), fh = Math.max(1, Math.round(hh / 124));
      for (let i = 0; i < uv.count; i++) { const roof = Math.abs(n.getY(i)) > 0.8; uv.setXY(i, roof ? 0.03 : uv.getX(i) * fw, roof ? 0.02 : uv.getY(i) * fh); const f = back ? 1 - 0.34 * Math.pow(1 - clamp((p.getY(i) + hh / 2) / 120, 0, 1), 2) : 1; c.push(base.r * f, base.g * f, base.b * f); }
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.translate(x + w / 2, base0 + hh / 2 - 3, z); geos.push(g);
      const cx = x + w / 2, top = h - 3, trim = bg(R.th.curb, back * 0.22), o = { x: cx, z }, zf = z + d / 2;
      if (!back) { // ground floor: one or two shops
        far.box(w + 2, 62, d + 1, bg(0xe8e0ee, 0.1), SURF.stone, { x: cx, y: 28, z, r: 0 }); far.box(w + 7, 5, d + 8, trim, SURF.stone, { x: cx, y: 60, z, r: 0 });
        const ns = Math.max(1, Math.round(w / 74)), sw = (w - 6) / ns; for (let q = 0; q < ns; q++) { const sx = x + 3 + (q + 0.5) * sw, i = si++ % 8; B.add('shop' + i, sx, 28.5, zf + 1.2, sw - 3, 59); if (more && x > -300 && x < W + 200) { far.box(sw - 6, 1.6, 15, [0xff5c7a, 0x8a5cff, 0xc98a4a, 0x2fb8a8, 0xff8a3d, 0x3f8fff, 0x35b56a, 0xe5533c][i], SURF.soft, { x: sx, y: 39, z: zf + 8, rx: 0.42, r: 0 }); far.box(sw - 6, 3, 1, 0xffffff, SURF.soft, { x: sx, y: 35, z: zf + 14.6, r: 0 }); } }
        if (more && x > -200 && x < W + 100) { // ledges, balconies, fire escape
          for (let y = base0 + 62; y < top - 20; y += 62) far.box(w + 4, 2.6, 4, trim, SURF.stone, { x: cx, y, z: zf + 1, r: 0 });
          if (Math.random() < 0.6) for (let y = base0 + 18; y < top - 40; y += 62) { const bx = cx + (Math.random() < 0.5 ? -1 : 1) * w * 0.25; far.box(34, 2, 12, bg(0xf4f1fb, 0.1), SURF.stone, { x: bx, y, z: zf + 6, r: 0 }); for (let q = 0; q < 9; q++) far.box(0.9, 11, 0.9, 0x3a3358, SURF.trim, { x: bx - 16 + q * 4, y: y + 6, z: zf + 11.4, r: 0 }); far.box(34, 1.2, 1.4, 0x3a3358, SURF.trim, { x: bx, y: y + 12, z: zf + 11.4, r: 0 }); if (Math.random() < 0.6) for (let q = 0; q < 4; q++) far.ball(3, bg(q % 2 ? 0x3fae5a : 0xff7eb6), SURF.soft, { x: bx - 12 + q * 7, y: y + 4, z: zf + 8, seg: 5 }); else far.box(20, 9, 0.6, pick([0xff7eb6, 0x7fe3ff, 0xffe14d, 0xffffff]), SURF.soft, { x: bx, y: y + 7, z: zf + 12.4, r: 0 }); }
          far.tube(1.3, 1.3, top, bg(0x8d93a6), SURF.trim, { x: x + 4, y: top / 2, z: zf + 2, seg: 5 });
        }
      }
      if (theme === 'snow') { far.box(w + 7, 11, d + 7, 0xffffff, SURF.soft, { ...o, y: top + 3, r: 5 }); if (more && !back) for (let q = 0; q < 7; q++) far.cone(1.6, rand(7, 15), 0xdff0ff, SURF.glass, { x: x + 8 + q * (w - 16) / 6, y: top - 8, z: zf + 3, rx: Math.PI, seg: 5 }); }
      else if (theme === 'neon') { for (const e of [-1, 1]) far.box(2.4, h, 2.4, e > 0 ? 0xff3cac : 0x00e5ff, SURF.glow, { x: cx + e * (w / 2), y: h / 2, z: z + d / 2, r: 0 }); far.box(w + 3, 3, 3, 0x7cff6b, SURF.glow, { ...o, y: top, z: z + d / 2, r: 0 }); }
      else if (theme === 'beach') { const g2 = new THREE.CylinderGeometry(0.1, 1, 1, 4, 1).rotateY(Math.PI / 4); far.add(g2, bg(back ? 0xff8a6b : 0xff6f61, back * 0.22), SURF.matte, { ...o, y: top + 20, sx: w * 0.76, sy: 42, sz: d * 0.78 }); }
      else far.box(w + 5, 7, d + 5, trim, SURF.matte, { ...o, y: top + 2, r: 2 });
      if (theme === 'city' || theme === 'desert') { const k = Math.random(); if (k < 0.4) { far.tube(13, 13, 22, bg(0xa8703f, back * 0.2), SURF.matte, { ...o, y: top + 26 }); if (more) for (const y of [20, 28, 34]) far.tube(13.5, 13.5, 1.2, bg(0x5a5478, back * 0.2), SURF.trim, { ...o, y: top + y }); far.cone(15, 11, bg(0x6a5a80, back * 0.2), SURF.matte, { ...o, y: top + 42 }); for (const s of [-1, 1]) for (const q of [-1, 1]) far.box(1.6, 16, 1.6, 0x5a5478, SURF.trim, { x: cx + s * 8, y: top + 8, z: z + q * 8, r: 0 }); } else if (k < 0.75) { far.box(24, 14, 18, bg(0xdfe3f0, back * 0.2), SURF.matte, { x: cx - w * 0.2, y: top + 12, z, r: 2 }); if (more) for (let q = 0; q < 4; q++) far.box(20, 1, 0.8, 0x8d93a6, SURF.trim, { x: cx - w * 0.2, y: top + 8 + q * 2.6, z: z + 9.4, r: 0 }); far.tube(0.8, 1, 44, 0x5a5478, SURF.matte, { x: cx + w * 0.22, y: top + 26, z, seg: 5 }); far.add(new THREE.SphereGeometry(9, 9, 5, 0, TAU, 0, 1.1), 0xffffff, SURF.plastic, { x: cx + w * 0.05, y: top + 12, z: z + 10, rx: 1.9 }); } }
      x += w + rand(4, 26);
    }
  }
  const g = own(mergeGeometries(geos, false)); for (const q of geos) q.dispose();
  const m = new THREE.Mesh(g, own(R.mats.surface(tex, { vertexColors: true, color: new THREE.Color().setScalar(night ? 1.15 : 1.5), metalness: 1, normalScale: 0.8, emissiveIntensity: 1.05 }))); m.matrixAutoUpdate = false; m.renderOrder = -1; L.add(m);
}
