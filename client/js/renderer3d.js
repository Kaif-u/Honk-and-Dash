/*
 * HONK & DASH — 3D renderer (Three.js).
 *
 * Draws the server-driven game state as a toy-car world. Gameplay never lives here:
 * positions come from game.js (prediction + interpolation), effects state from the 2D renderer.
 *
 * Art direction (applies to EVERY asset so nothing looks out of place):
 *   - two material families: vehicles are glossy die-cast toys (physically based paint, glass, chrome,
 *     rubber, reflecting the sky of the current world); the world around them stays matte cel-shaded,
 *     so the eye always goes to the things that move. Slow devices fall back to cel-shaded vehicles.
 *   - one outline: an ink hull of constant world thickness on gameplay objects;
 *     background scenery gets a thinner/no line and is tinted toward the horizon (atmospheric depth)
 *   - rounded, bevelled primitives (RoundedBox) for every body, building and prop
 *   - every object stands on a soft contact shadow; the shadow map adds direction on top
 *   - emissive things (lamps, headlights, pickups) get soft additive glows, never flat blobs
 *
 * World mapping: 2D x -> X, 2D y -> Z, height -> Y. One unit = one game pixel.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { THEMES } from './scenery.js';
import { INK } from './sprites.js';

const C = window.HD_CONFIG, S = window.HD_SIM;
const W = C.world.width, LH = C.world.laneHeight, TAU = Math.PI * 2;
const INKC = 0x1b1033, OUTLINE = 1.3;
const PLAZA = 3;                       // sidewalk/plaza height above the asphalt
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- theme look
// Every lighting state is tuned here so day, night and weather stay vibrant and readable.
const LOOK = {
  city:   { top: '#5fc8ff', hor: '#d8f3ff', hemi: [0xffffff, 0x9a8cc8, 1.25], sun: [0xfff3e0, 1.75], bgMix: 0.28 },
  desert: { top: '#ff9e6b', hor: '#ffe3b8', hemi: [0xfff1dc, 0xc28a6a, 1.25], sun: [0xffe2b8, 1.8], bgMix: 0.3 },
  snow:   { top: '#8fb8ff', hor: '#eef4ff', hemi: [0xffffff, 0xa8b8e8, 1.3], sun: [0xffffff, 1.5], bgMix: 0.35 },
  neon:   { top: '#120638', hor: '#5a1e8a', hemi: [0xb99cff, 0x3a2470, 1.15], sun: [0xc9b0ff, 0.75], bgMix: 0.22, night: true },
  beach:  { top: '#3fc4ff', hor: '#fff1c9', hemi: [0xffffff, 0x8fc8c0, 1.25], sun: [0xfff0d0, 1.8], bgMix: 0.28 },
  rain:   { top: '#1d2348', hor: '#5b5f94', hemi: [0xb0c0ff, 0x3a3a6a, 1.15], sun: [0xc0d0ff, 0.7], bgMix: 0.3, night: true },
};

// ---------------------------------------------------------------- shared caches
const grad = new THREE.DataTexture(new Uint8Array([95, 95, 95, 255, 160, 160, 160, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 4, 1);
grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
const mats = new Map(), geos = new Map(), texs = new Map();
const cache = (map, key, make) => { let v = map.get(key); if (!v) { v = make(); map.set(key, v); } return v; };
const keepGeo = (g) => { g.userData.keep = true; return g; };

function toon(color, opts = null) {
  return cache(mats, 't' + color + (opts ? JSON.stringify(opts) : ''), () => new THREE.MeshToonMaterial({ color, gradientMap: grad, ...opts }));
}
function basic(color, opts = null) {
  return cache(mats, 'b' + color + (opts ? JSON.stringify(opts) : ''), () => new THREE.MeshBasicMaterial({ color, ...opts }));
}
// ---------------------------------------------------------------- die-cast vehicle materials
let GLOSS = true; // switched off by autoQuality on slow devices
const physical = (key, toonColor, make) => (GLOSS ? cache(mats, 'phys' + key, make) : toon(toonColor));
const paint = (color) => physical('paint' + color, color, () => new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).multiplyScalar(0.88), emissive: color, emissiveIntensity: 0.14, metalness: 0.15, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.5 }));
const glass = () => physical('glass', 0xbfeaff, () => new THREE.MeshPhysicalMaterial({ color: 0x5f86b0, metalness: 0.85, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.9 }));
const chrome = () => physical('chrome', 0xdcd6f0, () => new THREE.MeshStandardMaterial({ color: 0xe8ecf4, metalness: 1, roughness: 0.16, envMapIntensity: 1.25 }));
const rubber = () => physical('rubber', 0x2a2440, () => new THREE.MeshStandardMaterial({ color: 0x1d1a26, metalness: 0, roughness: 0.88, envMapIntensity: 0.5 }));
const trim = () => physical('trim', 0x2a2440, () => new THREE.MeshStandardMaterial({ color: 0x242030, metalness: 0.1, roughness: 0.55, envMapIntensity: 0.7 }));

const inkMat = new THREE.MeshBasicMaterial({ color: INKC, side: THREE.BackSide });
const tailOff = new THREE.MeshBasicMaterial({ color: 0x8a1830 }), tailOn = new THREE.MeshBasicMaterial({ color: 0xff2a50 });
const geo = (key, make) => cache(geos, key, () => keepGeo(make()));
const rbox = (w, h, d, r = 3) => geo(`r${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01)));
const sphG = (r, s = 14) => geo(`s${r},${s}`, () => new THREE.SphereGeometry(r, s, Math.max(6, s >> 1)));
const cylG = (rt, rb, h, s = 16) => geo(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const coneG = (r, h, s = 10) => geo(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s));

/** Outline hull for concave shapes: every vertex pushed out along its smoothed normal. */
function offsetHull(g, line) {
  return geo(`hull${g.uuid}|${line}`, () => {
    let h = new THREE.BufferGeometry(); h.setAttribute('position', g.attributes.position.clone()); if (g.index) h.setIndex(g.index.clone());
    h = mergeVertices(h, 1e-3); h.computeVertexNormals();
    const p = h.attributes.position, n = h.attributes.normal;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * line, p.getY(i) + n.getY(i) * line, p.getZ(i) + n.getZ(i) * line);
    h.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
    return h;
  });
}
const curvy = (g) => { g.userData.curvy = true; return g; };
/**
 * A mesh with an ink outline of constant world thickness (inverted hull scaled per axis,
 * so a long bus and a tiny coin get the same line weight).
 */
function part(g, m, line = OUTLINE, cast = true) {
  const o = new THREE.Mesh(g, m);
  o.castShadow = cast;
  if (line > 0) {
    let h;
    if (g.userData.curvy) h = new THREE.Mesh(offsetHull(g, line), inkMat); // arches and rakes: offset along the surface
    else {
      if (!g.boundingBox) g.computeBoundingBox();
      const s = g.boundingBox.getSize(new THREE.Vector3()), c = g.boundingBox.getCenter(new THREE.Vector3());
      h = new THREE.Mesh(g, inkMat);
      h.scale.set(1 + 2 * line / Math.max(s.x, 1), 1 + 2 * line / Math.max(s.y, 1), 1 + 2 * line / Math.max(s.z, 1));
      h.position.set(c.x * (1 - h.scale.x), c.y * (1 - h.scale.y), c.z * (1 - h.scale.z)); // grow about the shape's own centre
    }
    o.add(h);
  }
  return o;
}
function at(o, x, y, z) { o.position.set(x, y, z); return o; }
const block = (w, h, d, color, x, y, z, r = 3, line = OUTLINE) => at(part(rbox(w, h, d, r), typeof color === 'object' ? color : toon(color), line), x, y, z);

// ---------------------------------------------------------------- car body shapes (length on X, nose at +X)
const BEVEL = 1.6;
/** Furthest-out wheel position whose arch still fits inside a body of length L. */
const axle = (L, wr) => L / 2 - BEVEL * 2 - wr - 1.8;
/** Side profile extruded across the width with a rounded bevel: real wheel arches, bonnet and boot. */
function shellG(L, w, base, shoulder, wx, wr, hood = 0.82) {
  return geo(`shell${[L, w, base, shoulder, wx, wr, hood]}`, () => {
    const b = BEVEL, x = L / 2 - b, y0 = base + b, y1 = shoulder - b, ar = wr + 1 + b, hy = y0 + (y1 - y0) * hood;
    const s = new THREE.Shape();
    s.moveTo(-x + 1, y0);
    if (wr > 0) for (const c of [-wx, wx]) { const dy = Math.max(0, y0 - wr), hx = Math.sqrt(Math.max(1, ar * ar - dy * dy)); s.lineTo(c - hx, y0); s.absarc(c, wr, ar, Math.PI - Math.asin(dy / ar), Math.asin(dy / ar), true); }
    s.lineTo(x - 1, y0); s.quadraticCurveTo(x + 0.6, y0 + 1, x, hy - 2);          // front bumper
    s.quadraticCurveTo(x - 0.5, hy, x - 4, hy + 0.4);                            // bonnet edge
    s.quadraticCurveTo(L * 0.22, y1 - 0.6, L * 0.12, y1);                        // bonnet up to the windscreen
    s.lineTo(-L * 0.3, y1); s.quadraticCurveTo(-x + 1, y1, -x, y1 - 3);          // boot
    s.quadraticCurveTo(-x - 0.5, y0 + 3, -x + 1, y0);
    const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, -(w - 2 * b) / 2);
    return curvy(toCreasedNormals(g, 0.75));
  });
}
/** Tapered cabin: x0/x1 = rear/front at the base, inset toward the roof. */
function cabinG(x0, x1, w, y0, h, rake = 0.55) {
  return geo(`cab${[x0, x1, w, y0, h, rake]}`, () => {
    const b = 1.6, s = new THREE.Shape(), r = h * rake;
    s.moveTo(x0 + b, y0); s.lineTo(x1 - b, y0); s.lineTo(x1 - b - r, y0 + h - b); s.lineTo(x0 + b + r * 0.55, y0 + h - b); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3 });
    g.translate(0, 0, -(w - 2 * b) / 2);
    return curvy(toCreasedNormals(g, 0.6));
  });
}
/** Tyre with a recessed centre, and a five-spoke rim that shows on both sides (axle on Y). */
const tyreG = (r, w) => geo(`tyre${r},${w}`, () => {
  const h = w / 2, p = [[0, -h + 1.4], [r * 0.6, -h + 1.4], [r * 0.64, -h], [r * 0.88, -h], [r, -h + 1.3], [r, h - 1.3], [r * 0.88, h], [r * 0.64, h], [r * 0.6, h - 1.4], [0, h - 1.4]];
  return toCreasedNormals(new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 20), 0.7);
});
const rimG = (r, w) => geo(`rim${r},${w}`, () => {
  const parts = [];
  for (const sd of [-1, 1]) {
    const y = sd * (w / 2 - 0.9);
    for (let i = 0; i < 5; i++) parts.push(new THREE.BoxGeometry(r * 0.5, 1, r * 0.17).translate(r * 0.3, y, 0).rotateY(i * TAU / 5));
    parts.push(new THREE.CylinderGeometry(r * 0.17, r * 0.17, 1.6, 10).translate(0, y, 0));
    parts.push(new THREE.TorusGeometry(r * 0.58, r * 0.06, 5, 20).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()), false);
});

// ---------------------------------------------------------------- textures
function canvasTex(key, w, h, draw, repeat = false) {
  return cache(texs, key, () => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = repeat ? 4 : 1;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}
/** Crisp sign text: big canvas, ink stroke, auto-fit with safe margins so nothing clips. */
function labelTex(text, bg, fg, w = 512, h = 128) {
  return canvasTex(`l${text}|${bg}|${fg}|${w}`, w, h, (c) => {
    if (bg !== 'none') { c.fillStyle = bg; c.fillRect(0, 0, w, h); }
    let size = h * 0.56; c.font = `${size}px Bungee, Impact, sans-serif`;
    while (c.measureText(text).width > w * 0.86 && size > 10) { size -= 2; c.font = `${size}px Bungee, Impact, sans-serif`; }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = size * 0.2; c.strokeStyle = '#1b1033'; c.strokeText(text, w / 2, h / 2 + size * 0.04);
    c.fillStyle = fg; c.fillText(text, w / 2, h / 2 + size * 0.04);
  });
}
const basicMap = (key, map) => cache(mats, 'map' + key, () => new THREE.MeshBasicMaterial({ map }));
const labelMat = (text, bg, fg, w, h, transparent = false) => cache(mats, `lab${text}|${bg}|${fg}|${w}`, () => new THREE.MeshBasicMaterial({ map: labelTex(text, bg, fg, w, h), transparent }));
const noiseFill = (c, w, h, base, spots, n, a = 0.18) => {
  c.fillStyle = base; c.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { c.globalAlpha = Math.random() * a; c.fillStyle = spots[i % spots.length]; c.fillRect(Math.random() * w, Math.random() * h, rand(1, 3), rand(1, 3)); }
  c.globalAlpha = 1;
};
const asphaltTex = (col) => canvasTex('asph' + col, 256, 256, (c, w, h) => noiseFill(c, w, h, col, ['#ffffff', '#000000'], 2600, 0.16), true);
const plazaTex = (a, b) => canvasTex('plaza' + a, 128, 128, (c, w, h) => {
  c.fillStyle = a; c.fillRect(0, 0, w, h); c.fillStyle = b;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) c.fillRect(x * 32, y * 32, 32, 32);
  c.strokeStyle = 'rgba(27,16,51,.18)'; c.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke(); }
}, true);
const grassTex = (a, b) => canvasTex('grass' + a, 256, 256, (c, w, h) => noiseFill(c, w, h, a, [b, '#ffffff'], 1800, 0.35), true);
const checkerTex = () => canvasTex('checker', 256, 64, (c) => {
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#1b1033' : '#ffffff'; c.fillRect(i * 16, j * 16, 16, 16); }
}, true);
const windowsTex = (night) => canvasTex('win' + night, 64, 128, (c) => {
  c.fillStyle = night ? '#000000' : '#ffffff'; c.fillRect(0, 0, 64, 128);
  for (let y = 10; y < 128; y += 26) for (let x = 9; x < 64; x += 24) {
    const lit = Math.random() < 0.65;
    c.fillStyle = night ? (lit ? '#ffd36b' : '#000000') : '#bfe6ff'; c.fillRect(x, y, 14, 16);
    if (!night) { c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(x + 2, y + 2, 4, 6); }
  }
}, true);
const qTex = () => canvasTex('qbox', 128, 128, (c) => {
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, 128, 128);
  c.font = '92px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  c.lineWidth = 14; c.strokeStyle = '#1b1033'; c.strokeText('?', 64, 70); c.fillStyle = '#ffffff'; c.fillText('?', 64, 70);
});
const radialTex = (key, stops) => canvasTex(key, 128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
});
const glowTex = () => radialTex('glow', [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
const blobTex = () => radialTex('blob', [[0, 'rgba(0,0,0,.62)'], [0.55, 'rgba(0,0,0,.32)'], [1, 'rgba(0,0,0,0)']]);
const skyTex = (top, hor) => canvasTex('sky' + top + hor, 4, 256, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, top); g.addColorStop(0.62, hor); g.addColorStop(1, hor);
  c.fillStyle = g; c.fillRect(0, 0, 4, 256);
});

// soft contact shadow: one shared quad and material, scaled per object
const blobGeo = keepGeo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
const blobMat = new THREE.MeshBasicMaterial({ map: blobTex(), color: INKC, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
function blob(w, d) { const m = new THREE.Mesh(blobGeo, blobMat); m.scale.set(w, 1, d); m.renderOrder = 1; return m; }
/** Soft additive glow sprite. Shared material unless its opacity is animated per instance. */
function glow(color, size, opacity = 0.8, shared = true) {
  const make = () => new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(shared ? cache(mats, `gl${color}|${opacity}`, make) : make());
  s.scale.set(size, size, 1); return s;
}
function groundGlow(color, w, d, opacity = 0.5) {
  const m = new THREE.Mesh(blobGeo, cache(mats, `gg${color}|${opacity}`, () => new THREE.MeshBasicMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false })));
  m.scale.set(w, 1, d); return m;
}

/**
 * Batch a rigid sub-tree (a car body) into one mesh per material, in the body's own space.
 * Results are cached by key, so a car type is merged once and reused for every spawn.
 */
const bakeCache = new Map();
function bakeLocal(body, key) {
  key += GLOSS ? '' : '|toon';
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), victims = [];
  let baked = bakeCache.get(key);
  const groups = baked ? null : new Map();
  const walk = (o) => {
    for (const c of [...o.children]) {
      if (c.userData.dynamic) continue;
      if (c.isMesh && !Array.isArray(c.material) && !c.material.transparent) {
        if (groups) {
          const k = c.material.uuid + (c.castShadow ? 'c' : '');
          let gr = groups.get(k); if (!gr) groups.set(k, gr = { mat: c.material, cast: c.castShadow, geos: [] });
          const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
          g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
          for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
          if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
          gr.geos.push(g);
        }
        victims.push(c);
      }
      walk(c);
    }
  };
  walk(body);
  if (!baked) {
    baked = [];
    for (const gr of groups.values()) {
      const merged = mergeGeometries(gr.geos, false); for (const g of gr.geos) g.dispose();
      if (merged) baked.push({ geo: keepGeo(merged), mat: gr.mat, cast: gr.cast });
    }
    bakeCache.set(key, baked);
  }
  for (const v of victims) { v.removeFromParent(); for (const ch of [...v.children]) if (ch.userData.dynamic) body.attach(ch); }
  for (const b of baked) { const m = new THREE.Mesh(b.geo, b.mat); m.castShadow = b.cast; body.add(m); }
}

const PASTEL = [0xff9ecb, 0x9fd8ff, 0xffe17a, 0xa8f0a0, 0xc9a6ff, 0xffb38a, 0x8af0e0];
const FAN_COLS = [0xff3c8e, 0xffe14d, 0x3ce0ff, 0x7cff6b, 0xb388ff, 0xff8a3d];
const TRAIL_COLS = { fire: ['#ffe14d', '#ff8a3d', '#ff3c5c'], hearts: ['#ff6fae', '#ff3c8e'], bubbles: ['#bfeaff', '#ffffff'], stars: ['#ffe14d', '#ffffff'], confetti: ['#ff3c8e', '#ffe14d', '#3ce0ff', '#7cff6b'] };
 // traffic body colours: one fixed palette keeps the street cohesive (and lets bodies be batched)
const TRAFFIC_COLS = ['#ff8fb8', '#8fd3ff', '#b9a0ff', '#9be89b', '#ffc46b', '#ff9e7a', '#7fe6d6', '#f2f0ff'];
const RAINBOW = ['#ff3c8e', '#ffe14d', '#3ce0ff', '#7cff6b', '#b388ff'];

/** Critically damped spring toward a target (smooth camera without overshoot). */
function smoothDamp(cur, target, vel, time, dt) {
  const omega = 2 / time, x = omega * dt, exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  for (const k of ['x', 'y', 'z']) {
    const change = cur[k] - target[k], temp = (vel[k] + omega * change) * dt;
    vel[k] = (vel[k] - omega * temp) * exp; cur[k] = target[k] + (change + temp) * exp;
  }
}

export class Renderer3D {
  constructor(app, r2d) {
    this.app = app; this.R = r2d;
    const cv = document.createElement('canvas'); cv.id = 'game3d';
    document.body.insertBefore(cv, document.body.firstChild);
    this.cv = cv;
    this.gl = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 8, 6000);
    this.camMode = 0;
    this.cam = { pos: new THREE.Vector3(W / 2, 400, 900), look: new THREE.Vector3(W / 2, 0, 300), vp: { x: 0, y: 0, z: 0 }, vl: { x: 0, y: 0, z: 0 } };
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a7ab0, 1.3); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.8);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera; sc.left = -700; sc.right = 700; sc.top = 700; sc.bottom = -700; sc.near = 10; sc.far = 2000;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.8;
    this.scene.add(this.sun, this.sun.target);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false }));
    this.scene.add(this.sky);
    this.levelKey = ''; this.level = null; this.dyn = new THREE.Group(); this.scene.add(this.dyn);
    this.players = new Map(); this.vehicles = new Map(); this.items = new Map();
    this.coneMeshes = []; this.ghosts = []; this.ghostPool = [];
    this.hitStop = 0; this.lastCr = false; this.lastCombo = 0;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5); // 1.5x is sharp enough; auto quality steps down from here
    this.v3 = new THREE.Vector3();
    this.resize(); addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => { if (e.code === 'KeyC' && this.active && !e.repeat) this.camMode = (this.camMode + 1) % 2; });
  }

  get settings() { return this.app.ui.settings; }
  setActive(on) {
    this.active = on; this.cv.style.display = on ? 'block' : 'none';
    this.app.renderer.cv.classList.toggle('overlay3d', on);
    document.body.classList.toggle('mode3d', on);
  }
  resize() {
    this.cw = innerWidth; this.ch = innerHeight;
    this.gl.setPixelRatio(this.pixelRatio); this.gl.setSize(this.cw, this.ch, false);
    this.camera.aspect = this.cw / this.ch;
    this.camera.fov = this.camera.aspect < 0.8 ? 52 : 40; // portrait phones need a wider lens
    this.camera.updateProjectionMatrix();
  }
  /** Height of the walkable surface at a world y (asphalt vs raised plaza). */
  surface(y) { return y < this.rt - 2 || y > this.rb + 2 ? PLAZA : 0; }
  /** Background tint: push scenery toward the horizon colour so the playfield stands out. */
  bg(color, extra = 0) { return '#' + new THREE.Color(color).lerp(this.horizon, this.look.bgMix + extra).getHexString(); }

  /**
   * What the paint and glass reflect: a tiny studio in the colours of this world (its sky, its road,
   * two overhead softboxes and a low side light). Rendered once per look, then reused.
   */
  reflections(look, road) {
    this.envs = this.envs || new Map();
    const key = look.top + look.hor + road;
    if (!this.envs.has(key)) {
      const s = new THREE.Scene(), k = look.night ? 0.55 : 1, junk = [];
      const add = (g, col, power, x, y, z) => {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(power), side: THREE.DoubleSide });
        const o = new THREE.Mesh(g, m); o.position.set(x, y, z); if (x || y || z) o.lookAt(0, 0, 0); s.add(o); junk.push(g, m);
      };
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, 0, Math.PI * 0.3), look.top, 0.9 * k, 0, 0, 0);
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, Math.PI * 0.3, Math.PI * 0.2), look.hor, 1.0 * k, 0, 0, 0);
      add(new THREE.SphereGeometry(50, 24, 12, 0, TAU, Math.PI * 0.5, Math.PI * 0.5), road, 0.8, 0, 0, 0);
      add(new THREE.PlaneGeometry(26, 9), '#ffffff', look.night ? 5 : 7, -10, 30, 14);
      add(new THREE.PlaneGeometry(10, 22), '#ffffff', look.night ? 3 : 4, 26, 26, 4);
      add(new THREE.PlaneGeometry(50, 4), look.night ? '#ff4fc3' : '#fff3dc', look.night ? 3 : 2, 0, 8, -38);
      if (look.night) add(new THREE.PlaneGeometry(4, 30), '#3ce0ff', 3, -38, 10, 6);
      const pm = new THREE.PMREMGenerator(this.gl), rt = pm.fromScene(s, 0.015);
      pm.dispose(); for (const j of junk) j.dispose();
      this.envs.set(key, rt.texture);
    }
    return this.envs.get(key);
  }

  // ================================================================ level scene
  disposeLevel() {
    if (!this.level) return;
    this.scene.remove(this.level);
    this.level.traverse((o) => {
      if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
      if (o.material && o.material.userData && o.material.userData.own) { if (o.material.map && o.material.userData.ownMap) o.material.map.dispose(); o.material.dispose(); }
    });
    this.level = null;
  }

  buildLevel(lvl) {
    this.disposeLevel();
    for (const m of this.items.values()) this.dyn.remove(m); this.items.clear(); this.coinsRef = null;
    for (const e of this.players.values()) this.dyn.remove(e.m); this.players.clear();
    for (const m of this.vehicles.values()) this.dyn.remove(m); this.vehicles.clear();
    const th = THEMES[lvl.theme] || THEMES.city;
    const look = lvl.rain ? LOOK.rain : (LOOK[lvl.theme] || LOOK.city);
    const night = !!(th.night || lvl.rain || look.night);
    this.th = th; this.look = look; this.night = night; this.horizon = new THREE.Color(look.hor);
    const G = new THREE.Group(); this.level = G; this.scene.add(G);
    const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes), wh = S.worldHeight(lvl.lanes);
    Object.assign(this, { rt, rb, wh, lanes: lvl.lanes });

    // sky gradient, fog that matches the horizon, theme lighting
    this.sky.material.map = skyTex(look.top, look.hor); this.sky.material.needsUpdate = true;
    this.scene.background = this.horizon.clone();
    this.scene.fog = new THREE.Fog(this.horizon, 1300, 3400);
    this.hemi.color.set(look.hemi[0]); this.hemi.groundColor.set(look.hemi[1]); this.hemi.intensity = look.hemi[2];
    this.scene.environment = this.reflections(look, th.road);
    this.sun.color.set(look.sun[0]); this.sun.intensity = look.sun[1];

    const add = (o) => { G.add(o); return o; };
    const own = (m) => { m.userData.own = true; return m; };
    const slab = (x0, x1, z0, z1, h, mat, y = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), typeof mat === 'object' ? mat : toon(mat));
      m.position.set((x0 + x1) / 2, y + h / 2, (z0 + z1) / 2); m.receiveShadow = true; return add(m);
    };
    const texMat = (tex, rx, ry) => {
      const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
      const m = own(new THREE.MeshToonMaterial({ map: t, gradientMap: grad })); m.userData.ownMap = true; return m;
    };

    // ground, asphalt, plazas, curbs
    slab(-3000, W + 3000, -3000, 3000, 2, texMat(grassTex(th.ground, th.ground2), 40, 40), -6);
    slab(-1200, W + 1200, rt, rb, 1, texMat(asphaltTex(th.road), (W + 2400) / 256, (rb - rt) / 256), -1);
    slab(-80, W + 80, -70, rt - 6, PLAZA, texMat(plazaTex(th.walk, th.walk2), (W + 160) / 64, (rt + 64) / 64), -0.01);
    slab(-80, W + 80, rb + 6, wh + 60, PLAZA, texMat(plazaTex(th.walk, th.walk2), (W + 160) / 64, (wh + 54 - rb) / 64), -0.01);
    for (const z of [rt - 3, rb + 3]) add(block(W + 160, PLAZA + 3, 6, th.curb, W / 2, (PLAZA + 3) / 2 - 1, z, 1.5, 0.8)).receiveShadow = true;

    // lane paint: dashes between same-direction lanes, double line where traffic flips (instanced)
    const dashes = [], doubles = [];
    for (let i = 1; i < lvl.lanes; i++) {
      const z = rt + i * LH;
      if (S.laneDir(i - 1, lvl.lanes) !== S.laneDir(i, lvl.lanes)) doubles.push(z);
      else for (let x = -1180; x < W + 1180; x += 72) dashes.push([x, z]);
    }
    if (dashes.length) {
      const im = new THREE.InstancedMesh(geo('dash', () => new THREE.BoxGeometry(36, 0.6, 5)), toon(th.line), dashes.length), m4 = new THREE.Matrix4();
      dashes.forEach(([x, z], i) => { m4.makeTranslation(x, 0.3, z); im.setMatrixAt(i, m4); });
      im.receiveShadow = true; add(im);
    }
    for (const z of doubles) for (const o of [-4, 4]) slab(-1200, W + 1200, z + o - 2, z + o + 2, 0.7, th.median);
    // painted direction arrows at both road ends
    const arrowG = geo('arrow', () => { const s = new THREE.Shape(); s.moveTo(-16, -6); s.lineTo(4, -6); s.lineTo(4, -13); s.lineTo(18, 0); s.lineTo(4, 13); s.lineTo(4, 6); s.lineTo(-16, 6); s.closePath(); return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); });
    for (let i = 0; i < lvl.lanes; i++) {
      const dir = S.laneDir(i, lvl.lanes), z = rt + (i + 0.5) * LH;
      for (const x of [60, W - 60]) { const m = new THREE.Mesh(arrowG, basic(0xffffff, { transparent: true, opacity: 0.35 })); m.position.set(x, 0.35, z); m.rotation.y = dir > 0 ? 0 : Math.PI; add(m); }
    }
    // finish line (checker, ~12-unit squares) and start line
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(W + 160, 24).rotateX(-Math.PI / 2), texMat(checkerTex(), (W + 160) / 192, 1));
    fin.position.set(W / 2, PLAZA + 0.05, rt - 20); fin.receiveShadow = true; add(fin);
    slab(-80, W + 80, rb + 32, rb + 36, 0.4, 0xffffff, PLAZA);
    const startTxt = new THREE.Mesh(new THREE.PlaneGeometry(240, 60).rotateX(-Math.PI / 2), labelMat('START', 'none', '#ffffff', 512, 128, true));
    startTxt.position.set(W / 2, PLAZA + 0.1, wh - 34); add(startTxt);

    // crosswalk + traffic lights (both behind the road so they never block the view)
    this.lightHeads = null;
    if (lvl.lights) {
      const cx = C.lights.crosswalkX, cwid = C.lights.crosswalkW;
      for (let z = rt + 6; z < rb - 4; z += 14) slab(cx - cwid / 2, cx + cwid / 2, z, z + 7, 0.6, 0xffffff);
      this.lightHeads = [];
      for (const x of [cx - cwid / 2 - 22, cx + cwid / 2 + 22]) {
        add(block(6, 100, 6, 0x3a3358, x, 50 + PLAZA, rt - 26, 2));
        add(block(24, 46, 16, 0x2a2440, x, 108, rt - 26, 5));
        add(at(blob(30, 30), x, PLAZA + 0.1, rt - 26));
        const lamps = ['#ff3c3c', '#ffd23f', '#3cff7a'].map((c, i) => {
          const l = new THREE.Mesh(sphG(5.5, 12), own(new THREE.MeshBasicMaterial({ color: 0x2a2440 }))); l.position.set(x, 122 - i * 14, rt - 17.5); l.userData.dynamic = true; add(l);
          const g = glow(c, 44, 0, false); g.material.userData.own = true; g.position.copy(l.position); g.position.z += 2; add(g);
          return { l, g, c };
        });
        this.lightHeads.push(lamps);
      }
    }

    // tunnels: traffic enters/leaves here; a lamp above each lane mouth warns of incoming cars
    this.tunnelLamps = [];
    for (const sx of [-1, 1]) {
      const x = sx < 0 ? -130 : W + 130, face = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
      add(block(260, 130, rb - rt + 70, th.tunnel, x, 64, (rt + rb) / 2, 10, 1)).receiveShadow = true;
      const mouth = new THREE.Mesh(new THREE.PlaneGeometry(rb - rt - 8, 100), basic(0x0b0618));
      mouth.rotation.y = face; mouth.position.set(x - sx * 130.5, 50, (rt + rb) / 2); add(mouth);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(rb - rt - 30, 240), 30), labelMat(th.street, th.curb, '#ffffff', 512, 64));
      sign.rotation.y = face; sign.position.set(x - sx * 131, 112, (rt + rb) / 2); add(sign);
      for (let i = 0; i < lvl.lanes; i++) {
        if ((S.laneDir(i, lvl.lanes) > 0) !== (sx < 0)) continue; // lanes whose traffic comes OUT of this tunnel
        const z = rt + (i + 0.5) * LH;
        const lamp = new THREE.Mesh(sphG(4.5, 10), own(new THREE.MeshBasicMaterial({ color: 0x3a2a10 })));
        lamp.position.set(x - sx * 131, 94, z); lamp.userData.dynamic = true; add(lamp);
        const g = glow(0xffb020, 60, 0, false); g.material.userData.own = true; g.position.copy(lamp.position); add(g);
        this.tunnelLamps.push({ lane: i, lamp, g, dir: -sx, on: 0 });
      }
    }

    // finish arch with balloons
    for (const x of [24, W - 24]) { add(block(18, 210, 18, th.curb, x, 105 + PLAZA, rt - 34, 5)); add(at(blob(40, 40), x, PLAZA + 0.1, rt - 34)); }
    add(block(W - 20, 30, 14, th.median, W / 2, 214, rt - 34, 6));
    const finTxt = new THREE.Mesh(new THREE.PlaneGeometry(260, 30), labelMat('FINISH', th.median, '#ffffff', 512, 64));
    finTxt.position.set(W / 2, 214, rt - 26.6); add(finTxt);
    this.balloons = [];
    for (let i = 0; i < 20; i++) {
      const b = part(sphG(11, 14), toon(PASTEL[i % PASTEL.length]), 1); b.scale.set(1, 1.2, 1);
      b.userData = { y: 244 + (i % 2) * 10, ph: i * 0.7, dynamic: true }; b.position.set(24 + (i / 19) * (W - 48), b.userData.y, rt - 34); add(b); this.balloons.push(b);
    }

    // background buildings: shared material per tint, UVs scaled so windows keep a constant size
    const winT = windowsTex(night);
    for (const [zBase, scale] of [[-150, 1], [-420, 1.5]]) {
      const far = zBase < -200;
      for (let x = -500; x < W + 500;) {
        const w = rand(100, 170) * scale, h = rand(120, 300) * scale, d = rand(90, 140);
        const tint = this.bg(PASTEL[(Math.random() * PASTEL.length) | 0], far ? 0.2 : 0);
        const mat = cache(mats, `bld${tint}${night}`, () => new THREE.MeshToonMaterial({
          color: tint, map: winT, gradientMap: grad, ...(night ? { emissive: 0xffc860, emissiveMap: winT, emissiveIntensity: 0.9 } : {}),
        }));
        const g = new RoundedBoxGeometry(w, h, d, 2, 4), uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 64, uv.getY(i) * h / 128);
        const b = part(g, mat, far ? 0 : 0.9, !far); b.position.set(x + w / 2, h / 2, zBase - d / 2 - rand(0, 40)); b.receiveShadow = true; add(b);
        add(block(w + 6, 8, d + 6, this.bg(th.curb, far ? 0.2 : 0), x + w / 2, h + 3, b.position.z, 3, 0));
        x += w + rand(14, 50);
      }
    }
    if (lvl.theme === 'beach') {
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(8000, 2400).rotateX(-Math.PI / 2), toon(0x2fc6ff)); sea.position.set(W / 2, -3, wh + 1500); add(sea);
    }
    // trees / cacti / palms, each on a contact shadow
    const tree = (x, z, s = 1) => {
      const t = new THREE.Group(), tint = (c) => this.bg(c, z < -200 ? 0.25 : 0);
      if (lvl.theme === 'desert') {
        t.add(block(16, 64, 16, tint(0x3fae5a), 0, 32, 0, 7)); t.add(block(10, 26, 10, tint(0x3fae5a), 15, 38, 0, 4)); t.add(block(10, 22, 10, tint(0x3fae5a), -15, 30, 0, 4));
      } else if (lvl.theme === 'beach') {
        t.add(at(part(cylG(4, 6, 84, 8), toon(tint(0xb07a4a))), 0, 42, 0));
        for (let i = 0; i < 6; i++) { const l = block(48, 3, 13, tint(0x3fcf6a), Math.cos(i * 1.05) * 19, 84, Math.sin(i * 1.05) * 19, 1.4, 0.8); l.rotation.y = -i * 1.05; l.rotation.z = -0.32; t.add(l); }
      } else {
        t.add(at(part(cylG(5, 7, 28, 8), toon(tint(0x9a6a4a))), 0, 14, 0));
        const leaf = tint(lvl.theme === 'snow' ? 0xf4f8ff : lvl.theme === 'neon' ? 0xff3cac : 0x3fcf6a);
        t.add(at(part(coneG(28, 48, 9), toon(leaf)), 0, 48, 0)); t.add(at(part(coneG(21, 38, 9), toon(leaf)), 0, 74, 0));
      }
      t.add(blob(64, 64));
      t.position.set(x, PLAZA, z); t.scale.setScalar(s); add(t);
    };
    for (let x = -60; x < W + 100; x += rand(130, 210)) tree(x, -96 + rand(-8, 8), rand(0.85, 1.1));
    for (let x = -300; x < W + 300; x += rand(150, 230)) tree(x, -330 + rand(-30, 30), rand(1.1, 1.5));
    for (const x of [-170, -90, W + 90, W + 170]) tree(x, wh + 50 + rand(0, 20), rand(0.9, 1.15));
    // street lamps behind the finish (warm light pools at night)
    for (let x = 90; x < W; x += 205) {
      const z = rt - 58;
      add(block(5, 86, 5, 0x3a3358, x, 43 + PLAZA, z, 2)); add(block(16, 4, 5, 0x3a3358, x + 6, 88, z, 2));
      add(at(new THREE.Mesh(sphG(6, 12), basic(night ? 0xfff0b0 : 0xfffbe8)), x + 12, 84, z));
      add(at(blob(18, 18), x, PLAZA + 0.1, z));
      if (night) { add(at(glow(0xffd36b, 90, 0.85), x + 12, 84, z)); add(at(groundGlow(0xffc860, 140, 110, 0.35), x + 12, PLAZA + 0.2, z + 30)); }
    }

    // dancing crowd (instanced: body, eyes, pupils, shadows = 4 draw calls for everyone)
    const fans = [];
    for (const [z, face] of [[-34, 0], [wh + 34, Math.PI]]) for (let x = 24; x < W - 14; x += 40) fans.push({ x: x + rand(-7, 7), z: z + rand(-5, 5), face, col: FAN_COLS[(Math.random() * 6) | 0], ph: Math.random() });
    this.fans = fans;
    const body = new THREE.InstancedMesh(geo('fan', () => new THREE.CapsuleGeometry(9, 12, 4, 12)), toon(0xffffff), fans.length);
    const eyes = new THREE.InstancedMesh(sphG(3.4, 10), basic(0xffffff), fans.length * 2);
    const pupils = new THREE.InstancedMesh(sphG(1.7, 8), basic(INKC), fans.length * 2);
    const shadows = new THREE.InstancedMesh(blobGeo, blobMat, fans.length);
    const m4 = new THREE.Matrix4();
    fans.forEach((f, i) => { body.setColorAt(i, new THREE.Color(f.col)); m4.makeScale(26, 1, 20).setPosition(f.x, PLAZA + 0.1, f.z); shadows.setMatrixAt(i, m4); });
    body.castShadow = true; this.fanMeshes = [body, eyes, pupils]; add(body); add(eyes); add(pupils); add(shadows);
    for (const z of [-18, wh + 18]) for (const y of [14, 25]) add(block(W + 160, 3.5, 3, 0xffffff, W / 2, y + PLAZA, z, 1.2, 0.7));
    const words = ['GO!', 'HONK', 'DASH', '10/10', 'VIBES', 'W', 'LETS GO', 'NO CAP'];
    this.signs = [];
    fans.forEach((f, i) => {
      if (i % 6 !== 3 || f.face) return; // only the far crowd holds signs, so text always faces the camera
      const s = new THREE.Group();
      s.add(part(rbox(46, 22, 2, 1), toon(0xffffff), 0.8));
      const face = new THREE.Mesh(geo('signface', () => new THREE.PlaneGeometry(42, 18)), labelMat(words[(i / 6 | 0) % words.length], '#ffffff', '#ff3c8e', 256, 110));
      face.position.z = 1.1; s.add(face); s.add(at(part(cylG(1, 1, 22, 6), toon(0x9a6a4a), 0.5), 0, -16, -1));
      s.userData.dynamic = true; this.signs.push([s, f]); add(s);
    });

    // weather
    this.weather = null;
    if (lvl.rain || lvl.theme === 'snow') {
      const n = lvl.rain ? 1500 : 900, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3] = rand(-700, 700); pos[i * 3 + 1] = rand(0, 520); pos[i * 3 + 2] = rand(-700, 500); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(g, own(new THREE.PointsMaterial({ color: lvl.rain ? 0xc8dcff : 0xffffff, size: lvl.rain ? 2.4 : 4.5, transparent: true, opacity: 0.75, depthWrite: false })));
      pts.frustumCulled = false; add(pts); this.weather = { pts, fall: lvl.rain ? 760 : 55, snow: !lvl.rain };
      if (lvl.rain) { // wet road sheen
        const sheen = new THREE.Mesh(new THREE.PlaneGeometry(W + 400, rb - rt).rotateX(-Math.PI / 2), own(new THREE.MeshBasicMaterial({ color: 0x8090ff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false })));
        sheen.position.set(W / 2, 0.2, (rt + rb) / 2); add(sheen);
      }
    }
    this.bake(G);
  }

  /**
   * Static batching: every non-animated mesh in the level is merged into one geometry per
   * material (and shadow flags), so the whole world costs a few dozen draw calls.
   */
  bake(G) {
    G.updateMatrixWorld(true);
    const groups = new Map(), victims = [];
    const walk = (o, dyn) => {
      dyn = dyn || !!o.userData.dynamic;
      if (!dyn && o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.material.transparent) {
        const k = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
        let gr = groups.get(k); if (!gr) groups.set(k, gr = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, geos: [] });
        let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.morphAttributes = {};
        gr.geos.push(g); victims.push(o);
      }
      for (const c of o.children) walk(c, dyn);
    };
    walk(G, false);
    for (const o of victims) {
      o.visible = false; // hidden rather than removed, so children (sprites etc.) keep working
      if (!o.geometry.userData.keep) o.geometry.dispose();
    }
    for (const gr of groups.values()) {
      if (gr.geos.length < 2) { for (const g of gr.geos) g.dispose(); continue; }
      const merged = mergeGeometries(gr.geos, false);
      for (const g of gr.geos) g.dispose();
      if (!merged) continue;
      const m = new THREE.Mesh(merged, gr.mat); m.castShadow = gr.cast; m.receiveShadow = gr.recv; m.matrixAutoUpdate = false;
      G.add(m);
    }
    // groups with a single mesh stay as they were
    for (const o of victims) { const k = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : ''); if (groups.get(k).geos.length < 2) o.visible = true; }
  }

  // ================================================================ vehicles
  wheel(r, w) {
    const wh = part(tyreG(r, w), rubber(), 0); wh.userData.dynamic = true;
    wh.add(new THREE.Mesh(rimG(r, w), chrome()));
    return wh;
  }
  /** Cartoon eyes. Pupils sit on the eye's local -Z; sideways eyes are turned to face +X. */
  eyes(parent, x, y, z, r, sideways) {
    const out = [];
    for (const s of [-1, 1]) {
      const e = part(sphG(r, 24), basic(0xffffff), 0.9, false); e.scale.set(1, 1.15, 0.6);
      if (sideways) { e.position.set(x, y, z + s * r * 1.15); e.rotation.y = -Math.PI / 2; } else e.position.set(x + s * r * 1.15, y, z);
      const p = new THREE.Mesh(sphG(r * 0.5, 20), basic(INKC)); p.position.z = -r * 0.68; p.add(at(new THREE.Mesh(sphG(r * 0.15, 8), basic(0xffffff)), -r * 0.16, r * 0.2, -r * 0.4)); e.add(p);
      e.userData.dynamic = true; parent.add(e); out.push([e, p]);
    }
    return out;
  }
  powerFx(root, col) {
    const u = root.userData;
    u.shield = at(new THREE.Mesh(sphG(40, 24), toon(0x5ae0ff, { transparent: true, opacity: 0.3, depthWrite: false })), 0, 20, 0);
    u.shieldGlow = at(glow(0x5ae0ff, 120, 0.35), 0, 20, 0);
    u.mag = new THREE.Mesh(geo('magring', () => new THREE.TorusGeometry(C.powerups.magnetRadius * 0.5, 1.6, 6, 56).rotateX(Math.PI / 2)), basic(0xff508c, { transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    u.under = groundGlow(col, 110, 110, 0.6);
    u.fire = new THREE.Group();
    for (let i = 0; i < 6; i++) u.fire.add(glow(i % 2 ? 0xff8a3d : 0xffe14d, 34, 0.85));
    for (const k of ['shield', 'shieldGlow', 'mag', 'under', 'fire']) { u[k].visible = false; root.add(u[k]); }
  }

  /** Player car, facing -Z, built from the garage choices. Solid body ≈ the hitbox (C.player × hitboxScale). */
  buildPlayer(info) {
    const col = C.colors[info.colorIdx] || '#ff3cac', car = info.car || 'taxi';
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const bw = 30, d = { l: 46, h: 14, ride: 7, wr: 7.5 };
    if (car === 'monster') { d.ride = 16; d.wr = 13; }
    if (['taxi', 'hotrod', 'disco', 'mini'].includes(car)) d.wr = car === 'mini' ? 5.6 : 6.2;
    if (car === 'mini') d.l = 40;
    if (car === 'hotrod') { d.h = 11; d.l = 50; }
    const shell = !['bubble', 'buggy', 'monster'].includes(car), wx = shell ? axle(d.l, d.wr) : d.l * 0.31;
    const wheels = [];
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const w = this.wheel(d.wr, car === 'monster' ? 10 : 7); w.rotation.z = Math.PI / 2;
      w.position.set(x * (bw / 2 + (car === 'monster' ? 4 : 1.5)), d.wr, z * wx); root.add(w); wheels.push(w);
    }
    const y0 = d.ride + d.h / 2;
    let roof;
    if (car === 'bubble') {
      const b = part(sphG(24, 24), paint(col)); b.scale.set(0.72, 0.6, 1); b.position.y = d.ride + 13; body.add(b);
      body.add(at(part(sphG(14, 20), glass()), 0, d.ride + 24, -2));
      roof = d.ride + 38;
    } else if (car === 'buggy') {
      body.add(block(bw, 8, d.l, paint(col), 0, d.ride + 4, 0, 3));
      for (const x of [-12, 12]) body.add(block(3, 26, 3, chrome(), x, d.ride + 21, 6, 1.2));
      body.add(block(27, 3, 3, chrome(), 0, d.ride + 34, 6, 1.2));
      body.add(block(18, 9, 16, trim(), 0, d.ride + 12, 8, 3));
      roof = d.ride + 36;
    } else {
      const cabH = car === 'mini' ? 16 : 13, sh = y0 + d.h / 2, turn = (g, m, line) => { const o = part(g, m, line); o.rotation.y = Math.PI / 2; body.add(o); return o; };
      const base = car === 'monster' ? d.ride - 1 : 4.5, // the monster's body floats above its wheels
         x0 = -d.l * 0.36, x1 = d.l * (car === 'hotrod' ? 0.1 : 0.2);
      turn(shellG(d.l, bw, base, sh, wx, shell ? d.wr : 0, car === 'hotrod' ? 0.9 : 0.78), paint(col), 0.9);
      turn(cabinG(x0, x1, bw - 4, sh - 2, cabH + 1), glass(), 0.9);
      const r = (cabH + 1) * 0.55, rl = (x1 - r) - (x0 + r * 0.55), rc = ((x1 - r) + (x0 + r * 0.55)) / 2;
      body.add(block(bw - 5, 2.8, rl, paint(col), 0, sh + cabH - 0.6, -rc, 1.3, 0.8));
      for (const x of [-1, 1]) {
        body.add(block(1.6, cabH - 2, 2.2, paint(col), x * (bw / 2 - 2.6), sh + cabH / 2 - 2, -rc + 1, 0.6, 0));    // door pillar
        body.add(block(4, 3, 2.6, paint(col), x * (bw / 2 + 0.8), sh + 1.6, -x1 + 5, 1.1, 0.6));                     // wing mirror
        body.add(at(new THREE.Mesh(rbox(0.6, 1, 4, 0.25), chrome()), x * (bw / 2 + 0.1), sh - 4, 3));                // door handle
      }
      body.add(block(bw - 3, 2.6, 2.4, chrome(), 0, base + 2.6, -d.l / 2 - 0.2, 1.1, 0.5));                          // bumpers
      body.add(block(bw - 3, 2.6, 2.4, chrome(), 0, base + 2.6, d.l / 2 + 0.2, 1.1, 0.5));
      body.add(at(new THREE.Mesh(rbox(9, 3, 0.6, 0.25), basic(0xffffff)), 0, base + 6.2, d.l / 2 + 0.5));            // number plate
      roof = y0 + d.h / 2 + cabH + 2;
    }
    if (car === 'taxi') { // roof sign, and a checker belt along both doors
      body.add(block(18, 7, 7, paint('#ffd21f'), 0, roof + 2.6, 4, 2.4));
      for (const s of [-1, 1]) {
        const t = new THREE.Mesh(geo('taxisign', () => new THREE.PlaneGeometry(16, 5)), labelMat('TAXI', 'none', '#ffffff', 256, 80, true)); t.position.set(0, roof + 2.6, 4 + s * 3.6); if (s < 0) t.rotation.y = Math.PI; body.add(t);
        const belt = new THREE.Mesh(geo('taxibelt', () => { const g = new THREE.PlaneGeometry(13, 3.2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.5); return g; }), basicMap('belt', checkerTex()));
        belt.position.set(s * (bw / 2 + 0.12), y0 + 2.6, 0); belt.rotation.y = s * Math.PI / 2; body.add(belt);
      }
      roof += 7;
    }
    if (car === 'hotrod') { body.add(block(16, 10, 12, chrome(), 0, y0 + 9, -d.l / 2 + 10, 3)); for (const x of [-6, 6]) body.add(block(3, 12, 3, chrome(), x, y0 + 16, -d.l / 2 + 10, 1.2)); }
    if (car === 'disco') { const ball = part(sphG(9, 12), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: grad, emissive: 0x6040a0 })); ball.position.set(0, roof + 8, 2); ball.userData.dynamic = true; body.add(ball); root.userData.disco = ball; roof += 16; }
    if (info.decal && info.decal !== 'none' && car !== 'bubble' && car !== 'buggy') {
      const dc = { stripes: '#ffffff', flames: '#ff8a3d', dots: '#ffffff', bolt: '#ffe14d', checker: '#1b1033', stars: '#ffe14d' }[info.decal] || '#ffffff';
      for (const x of [-4.5, 4.5]) body.add(at(new THREE.Mesh(rbox(3.5, 1, d.l - 4, 0.4), toon(dc)), x, y0 + d.h / 2 + 0.2, 0));
    }
    // face: eyes on the windscreen, grin on the bumper, head + tail lights
    const ey = car === 'bubble' ? d.ride + 24 : car === 'buggy' ? d.ride + 14 : y0 + d.h / 2 + (car === 'hotrod' ? 13 : 7);
    const ly = car === 'buggy' ? d.ride + 4 : y0 + 2; // light height
    const lz = car === 'bubble' ? 20.8 : d.l / 2, lx = car === 'bubble' ? 7 : 10;
    const ez = car === 'bubble' ? -14 : car === 'buggy' ? -2 : -d.l * 0.19 + 0.5;
    root.userData.eyes = this.eyes(body, 0, ey, ez, 4.8, false);
    if (car !== 'bubble') body.add(at(new THREE.Mesh(rbox(14, 2.5, 1.2, 0.5), basic(INKC)), 0, ly - 3, -d.l / 2 - 0.4));
    for (const x of [-lx, lx]) body.add(at(new THREE.Mesh(rbox(7, 4, 1.4, 0.6), basic(0xfff6b0)), x, ly, -lz - 0.3));
    for (const x of [-lx, lx]) body.add(at(new THREE.Mesh(rbox(6, 3, 1.4, 0.6), basic(0xff3c5c)), x, ly, lz + 0.3));
    // roof accessory
    const acc = info.acc || 'none', A = new THREE.Group(); A.position.set(0, roof, 4); body.add(A);
    if (acc === 'crown') { A.add(at(part(cylG(8, 8, 6, 12), paint(0xffc21a)), 0, 3, 0)); for (let i = 0; i < 5; i++) A.add(at(part(coneG(2.4, 6, 6), paint(0xffc21a), 0.8), Math.cos(i * 1.26) * 7, 9, Math.sin(i * 1.26) * 7)); }
    if (acc === 'cone') { A.add(at(part(coneG(8, 22, 14), toon(0xff8a3d)), 0, 11, 0)); A.add(at(new THREE.Mesh(cylG(5.4, 6.6, 3, 14), toon(0xffffff)), 0, 12, 0)); }
    if (acc === 'duck') { A.add(at(part(sphG(8, 14), toon(0xffe14d)), 0, 7, 0)); A.add(at(part(sphG(5.5, 12), toon(0xffe14d)), 0, 16, -4)); A.add(block(4, 2, 5, 0xff8a3d, 0, 15, -9.5, 0.8, 0.6)); }
    if (acc === 'antenna') { A.add(at(new THREE.Mesh(cylG(0.8, 0.8, 26, 6), toon(0x2a2440)), 8, 13, 8)); A.add(at(part(sphG(3.5, 10), toon(0xff3c8e), 0.8), 8, 27, 8)); }
    if (acc === 'spoiler') { A.position.set(0, y0 + 10, d.l / 2 - 4); for (const x of [-9, 9]) A.add(block(2, 10, 2, 0x2a2440, x, 5, 0, 0.8, 0.6)); A.add(block(bw + 6, 3, 9, paint(col), 0, 11, 0, 1.3)); }
    if (acc === 'flag') { A.add(at(new THREE.Mesh(cylG(0.9, 0.9, 34, 6), toon(0xffffff)), -10, 17, 10)); const f = new THREE.Mesh(geo('flagq', () => new THREE.PlaneGeometry(18, 12)), cache(mats, 'flagm', () => new THREE.MeshToonMaterial({ map: checkerTex(), gradientMap: grad, side: THREE.DoubleSide }))); f.position.set(-1, 28, 10); A.add(f); root.userData.flag = f; }
    if (acc === 'propeller') { A.add(at(part(cylG(5, 7, 5, 12), toon(0xff3c8e)), 0, 2, 0)); const p = block(30, 1.5, 4, 0xffe14d, 0, 7, 0, 0.7, 0.7); p.userData.dynamic = true; A.add(p); root.userData.prop = p; }
    if (acc === 'dice') for (const x of [-4, 4]) { const c = block(7, 7, 7, 0xffffff, x, -15, -7, 1.5, 0.8); c.rotation.set(0.5, x, 0.3); A.add(c); }
    bakeLocal(body, `p${car}|${info.colorIdx}|${acc}|${info.decal}`);
    const sh = blob(bw + 26, d.l + 22); root.add(sh);
    Object.assign(root.userData, { wheels, body, top: roof + (acc !== 'none' && acc !== 'spoiler' ? 24 : 4), shadow: sh, sw: bw + 26, sl: d.l + 22 });
    this.powerFx(root, col);
    return root;
  }

  /** Traffic vehicle, facing +X (rotated for left-moving lanes). Solid body ≈ its hitbox (92% × 86%). */
  buildVehicle(v) {
    const spec = C.vehicles[v.type] || C.vehicles.car, root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const L = Math.round(spec.w * 0.94), Wd = Math.round(spec.h * 0.88);
    const ci = v.id % TRAFFIC_COLS.length, col = TRAFFIC_COLS[ci];
    const wheels = [];
    const addWheels = (r, xs, w = 7) => { for (const x of xs) for (const z of [-1, 1]) { const wh = this.wheel(r, w); wh.rotation.order = 'ZXY'; wh.rotation.x = Math.PI / 2; wh.position.set(x, r, z * (Wd / 2 - w / 2 + 2)); root.add(wh); wheels.push(wh); } };
    let top = 30, glowY = 10;
    if (v.type === 'tire') {
      const t = this.wheel(spec.w / 2 - 1, spec.h - 2); t.rotation.order = 'ZXY'; t.rotation.x = Math.PI / 2; t.position.y = spec.w / 2 - 1; body.add(t);
      root.userData.tyre = t; top = spec.w;
    } else if (v.type === 'cart') {
      body.add(block(L - 4, 16, Wd - 4, chrome(), 0, 20, 0, 3));
      body.add(at(new THREE.Mesh(rbox(L - 10, 1, Wd - 10, 0.4), toon(0x6a6488)), 0, 28.3, 0));
      body.add(block(3, 14, Wd - 6, 0xff3c8e, -L / 2, 32, 0, 1.2));
      for (const x of [-10, 10]) for (const z of [-9, 9]) root.add(at(part(sphG(3.6, 10), toon(0x2a2440), 0.8), x, 3.6, z));
      root.userData.eyes = this.eyes(body, L / 2 - 1, 22, 0, 4, true); top = 40;
    } else if (v.type === 'bike') {
      body.add(block(L - 12, 8, 7, paint(col), 0, 14, 0, 3)); addWheels(8, [-L / 2 + 8, L / 2 - 8], 5);
      body.add(at(part(geo('rider', () => new THREE.CapsuleGeometry(7, 8, 4, 10)), toon(0xffe14d)), -2, 28, 0));
      body.add(at(part(sphG(7.5, 14), paint(col)), 0, 42, 0));
      root.userData.eyes = this.eyes(body, 7, 42, 0, 2.6, true); top = 52;
    } else {
      const big = v.type === 'truck' || v.type === 'bus', ride = 7, h = big ? 50 : 16;
      addWheels(big ? 10 : 7, big ? [-L / 2 + 20, L / 2 - 32, L / 2 - 16] : [-axle(L, 7), axle(L, 7)]);
      if (v.type === 'truck') {
        const words = ['MOO', 'PIZZA', 'HONK & CO', 'BEEP BEEP', 'YUM'];
        body.add(block(L - 34, h, Wd, paint(0xf4f1fb), -15, ride + h / 2 + 2, 0, 5));
        const lab = labelMat(words[v.id % words.length], 'none', '#ff3c8e', 512, 128, true);
        for (const s of [-1, 1]) { const pl = new THREE.Mesh(geo(`tl${L}`, () => new THREE.PlaneGeometry(L - 46, 30)), lab); pl.position.set(-15, ride + h / 2 + 2, s * (Wd / 2 + 0.3)); if (s < 0) pl.rotation.y = Math.PI; body.add(pl); }
        body.add(block(30, 36, Wd - 2, paint(col), L / 2 - 16, ride + 20, 0, 5));
        body.add(block(4, 14, Wd - 8, glass(), L / 2 - 1, ride + 28, 0, 1.5, 0.8));
        root.userData.eyes = this.eyes(body, L / 2 + 1.5, ride + 28, 0, 5, true); top = ride + h + 4;
      } else if (v.type === 'bus') {
        const busCol = [0xffd23f, 0xff8a3d, 0x00d4ff][v.id % 3];
        body.add(block(L, h, Wd, paint(busCol), 0, ride + h / 2 + 2, 0, 6));
        for (const z of [-1, 1]) body.add(at(new THREE.Mesh(rbox(L - 26, 14, 1, 0.4), glass()), -6, ride + h - 10, z * (Wd / 2 + 0.2)));
        const num = new THREE.Mesh(geo('busnum', () => new THREE.PlaneGeometry(36, 18).rotateX(-Math.PI / 2)), labelMat('42', '#1b1033', '#ffe14d', 128, 64));
        num.position.set(0, ride + h + 2.2, 0); num.userData.dynamic = true; body.add(num); root.userData.num = num;
        root.userData.eyes = this.eyes(body, L / 2 + 0.5, ride + h - 12, 0, 6, true); top = ride + h + 4;
      } else {
        const sh = ride + h, x0 = -L * 0.34, x1 = L * 0.2, r = 14 * 0.55;
        body.add(part(shellG(L, Wd, 4.5, sh, axle(L, 7), 7), paint(col), 0.9));
        body.add(part(cabinG(x0, x1, Wd - 4, sh - 2, 14), glass(), 0.9));
        body.add(block((x1 - r) - (x0 + r * 0.55), 2.8, Wd - 5, paint(col), ((x1 - r) + (x0 + r * 0.55)) / 2, sh + 11.6, 0, 1.3, 0.8));
        for (const e of [-1, 1]) body.add(block(2.4, 2.6, Wd - 3, chrome(), e * (L / 2 + 0.2), 7, 0, 1.1, 0.5));
        root.userData.eyes = this.eyes(body, L * 0.2, ride + h + 7, 0, 4.5, true);
        body.add(at(new THREE.Mesh(rbox(1.2, 3, 14, 0.4), basic(INKC)), L / 2 + 0.4, ride + 6, 0)); top = ride + h + 16;
      }
      root.userData.tails = [];
      for (const z of [-1, 1]) {
        body.add(at(new THREE.Mesh(rbox(1.6, 5, 7, 0.6), basic(0xfff6b0)), L / 2 + 0.4, ride + 8, z * (Wd / 2 - 6)));
        const tail = at(new THREE.Mesh(rbox(1.6, 4, 6, 0.6), tailOff), -L / 2 - 0.4, ride + 8, z * (Wd / 2 - 6)); tail.userData.dynamic = true; body.add(tail);
        root.userData.tails.push(tail);
      }
      glowY = ride + 8;
    }
    if (this.night && v.type !== 'tire' && v.type !== 'cart') { // headlights: bulbs glow, a soft pool lights the road ahead
      root.add(at(groundGlow(0xfff0a0, 170, 60, 0.45), L / 2 + 80, 0.4, 0));
      if (v.type !== 'bike') for (const z of [-1, 1]) root.add(at(glow(0xfff6c0, 26, 0.9), L / 2 + 2, glowY, z * (Wd / 2 - 6)));
    }
    root.add(blob(L + 20, Wd + 18));
    Object.assign(root.userData, { wheels, body, spec, top });
    bakeLocal(body, `v${v.type}|${ci}|${v.id % 5}|${v.id % 3}`);
    return root;
  }

  // ================================================================ pickups
  buildItem(c) {
    const g = new THREE.Group(), u = g.userData;
    if (c.box) {
      u.mat = new THREE.MeshToonMaterial({ color: 0xff3cac, map: qTex(), gradientMap: grad });
      u.spin = at(part(geo('qcube', () => new THREE.BoxGeometry(26, 26, 26)), u.mat), 0, 26, 0); g.add(u.spin); // plain cube: '?' upright on every face
    } else if (c.star) {
      const sh = new THREE.Shape();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 7 : 16, a = i / 10 * TAU - Math.PI / 2; i ? sh.lineTo(Math.cos(a) * r, -Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, -Math.sin(a) * r); }
      u.spin = at(part(geo('star', () => new THREE.ExtrudeGeometry(sh, { depth: 5, bevelEnabled: true, bevelSize: 1.2, bevelThickness: 1.2, bevelSegments: 2 }).center()), toon(0xffe14d, { emissive: 0x6a4a00 })), 0, 28, 0); g.add(u.spin);
    } else {
      u.spin = new THREE.Group(); u.spin.position.y = 18; g.add(u.spin);
      const coin = part(cylG(9, 9, 3.2, 20), toon(0xffd23f, { emissive: 0x3a2600 }), 1); coin.rotation.x = Math.PI / 2; u.spin.add(coin);
      u.spin.add(new THREE.Mesh(geo('coinface', () => new THREE.CylinderGeometry(5, 5, 3.6, 16).rotateX(Math.PI / 2)), toon(0xffb000)));
    }
    if (c.box || c.star) { u.twinkles = [glow(0xffffff, 12, 0.95, false), glow(0xffffff, 9, 0.95, false)]; for (const t of u.twinkles) g.add(t); }
    if (this.night || c.box || c.star) g.add(u.halo = at(glow(c.box ? 0xff8ad8 : 0xffe14d, c.box || c.star ? 70 : 40, this.night ? 0.5 : 0.3), 0, c.box ? 26 : 22, 0));
    u.shadow = blob(c.box ? 34 : 22, c.box ? 34 : 22); g.add(u.shadow);
    g.position.set(c.x, this.surface(c.y), c.y);
    return g;
  }
  disposeItem(m) {
    this.dyn.remove(m);
    const u = m.userData; if (u.mat) u.mat.dispose(); if (u.twinkles) for (const t of u.twinkles) t.material.dispose();
  }

  // ================================================================ per frame
  render(dt, players, traffic) {
    const R = this.R, g = this.app.game, lvl = g.level && g.level.lvl;
    if (!lvl) return;
    const me = players.find((p) => p.me), st = this.settings;
    // hit-stop: my own crash freezes the world for a beat; combo milestones get a ring burst
    if (me && me.cr && !this.lastCr && !st.reduced) this.hitStop = 0.09;
    if (me) { if ((me.c || 0) > this.lastCombo && me.c >= 3 && !st.reduced) R.ring(me.x, me.y, me.c >= 5 ? '#ff8a3d' : '#7cff6b'); this.lastCombo = me.c || 0; this.lastCr = !!me.cr; }
    if (this.hitStop > 0) { this.hitStop -= dt; dt *= 0.12; }
    R.t += dt; this.t = R.t;
    this.autoQuality(dt);
    const key = `${lvl.n}|${lvl.theme}|${lvl.lanes}|${lvl.rain}|${lvl.lights}`;
    if (key !== this.levelKey) { this.levelKey = key; this.buildLevel(lvl); }
    const focus = players.find((p) => p.id === this.app.focusId()) || players[0];
    this.updateCamera(dt, focus);
    this.updatePlayers(dt, players);
    this.updateTraffic(dt, traffic, focus);
    this.updateItems(dt, g);
    this.updateWorld(dt, g, traffic);
    this.gl.render(this.scene, this.camera);
    this.drawOverlay(dt, players, lvl);
  }

  /** Under 42 fps: fewer pixels, then no reflections, then a smaller shadow map, then contact shadows only. */
  autoQuality(dt) {
    this.perfT = (this.perfT || 0) + dt; this.perfN = (this.perfN || 0) + 1;
    if (this.perfT < 2) return;
    const fps = this.perfN / this.perfT; this.perfT = 0; this.perfN = 0;
    if (fps >= 42) return;
    if (this.pixelRatio > 1) { this.pixelRatio = Math.max(1, this.pixelRatio - 0.5); this.resize(); }
    else if (GLOSS) { // drop reflections: rebuild every vehicle with the cheaper cel-shaded materials
      GLOSS = false;
      for (const e of this.players.values()) this.dyn.remove(e.m); this.players.clear();
      for (const m of this.vehicles.values()) this.dyn.remove(m); this.vehicles.clear();
    }
    else if (this.sun.shadow.mapSize.x > 1024) { this.sun.shadow.mapSize.set(1024, 1024); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    else if (this.gl.shadowMap.enabled) { this.gl.shadowMap.enabled = false; this.sun.castShadow = false; }
    else if (this.pixelRatio > 0.75) { this.pixelRatio = 0.75; this.resize(); }
  }

  /**
   * Framing: the chase camera sits behind and above the focus car, aims ahead of it (toward the
   * finish) and stays inside the road's width so the tunnels never fill the screen.
   * Distance grows with the lane count and on portrait screens.
   */
  updateCamera(dt, focus) {
    const R = this.R;
    R.zoom = R.zoom || 1; R.zoomV = R.zoomV || 0;
    R.zoomV += ((1 - R.zoom) * 60 - R.zoomV * 9) * dt; R.zoom += R.zoomV * dt;
    const fx = focus ? focus.x : W / 2, fy = focus ? focus.y : this.wh / 2, vy = focus ? focus.vy || 0 : 0;
    const aspect = this.camera.aspect, portrait = aspect < 1 ? 1 / aspect : 1;
    const span = (1 + (this.lanes - 4) * 0.08) * Math.min(1.5, 0.75 + portrait * 0.25) / R.zoom;
    const halfView = Math.min(W / 2, 380 * span * Math.max(1, aspect / 1.6));
    const cx = clamp(fx, halfView - 40, W - halfView + 40);
    const aheadZ = clamp(fy - 170 - Math.max(0, -vy) * 0.12, this.rt - 60, this.wh);
    const pos = this.camMode === 0 ? { x: cx * 0.8 + fx * 0.2, y: 300 * span, z: fy + 360 * span } : { x: cx, y: 700 * span, z: fy + 260 * span };
    const look = this.camMode === 0 ? { x: cx, y: 0, z: aheadZ } : { x: cx, y: 0, z: fy - 80 };
    const c = this.cam;
    if (this.settings.reduced || c.pos.distanceTo(this.v3.set(pos.x, pos.y, pos.z)) > 1200) { c.pos.set(pos.x, pos.y, pos.z); c.look.set(look.x, look.y, look.z); }
    smoothDamp(c.pos, pos, c.vp, 0.32, dt); smoothDamp(c.look, look, c.vl, 0.22, dt);
    R.shake = (R.shake || 0) * Math.pow(0.002, dt);
    const sh = R.shake, n = this.t * 47;
    this.camera.position.set(c.pos.x + Math.sin(n) * sh * 0.6, c.pos.y + Math.cos(n * 1.3) * sh * 0.6, c.pos.z);
    this.camera.lookAt(c.look.x + Math.sin(n * 0.7) * sh * 0.3, c.look.y, c.look.z);
    this.sky.position.copy(this.camera.position);
    this.sun.position.set(c.look.x - 320, 760, c.look.z + 300); this.sun.target.position.copy(c.look);
  }

  updatePlayers(dt, players) {
    const R = this.R, st = this.settings, seen = new Set();
    for (const p of players) {
      const info = this.app.playerInfo(p.id); if (!info) continue;
      seen.add(p.id);
      const ikey = [info.car, info.acc, info.decal, info.colorIdx].join();
      let e = this.players.get(p.id);
      if (!e || e.key !== ikey) { if (e) this.dyn.remove(e.m); e = { key: ikey, m: this.buildPlayer(info), head: 0, headV: 0, y: this.surface(p.y) }; this.dyn.add(e.m); this.players.set(p.id, e); }
      const m = e.m, u = m.userData, d = R.pd(p.id);
      // squash/stretch spring (the 2D renderer sets d.sx/d.sy from events)
      d.vsx += ((1 - d.sx) * 180 - d.vsx * 12) * dt; d.vsy += ((1 - d.sy) * 180 - d.vsy * 12) * dt;
      d.sx += d.vsx * dt; d.sy += d.vsy * dt;
      if (d.victory > 0) d.victory = Math.max(0, d.victory - dt * 1.4);
      d.honkT = Math.max(0, d.honkT - dt);
      const vx = p.vx || 0, vy = p.vy || 0, speed = Math.hypot(vx, vy);
      // heading spring with overshoot: the car swings into turns
      let target = Math.abs(vx) < 8 ? 0 : clamp(Math.atan2(vx, Math.max(60, -vy)), -1, 1);
      if (vy > 40) target = clamp(-vx / 400, -0.3, 0.3);
      if (st.reduced) target *= 0.4;
      e.headV += ((target - e.head) * 160 - e.headV * 14) * dt; e.head += e.headV * dt;
      d.spin = p.cr ? (d.spin || 0) + dt * 14 : 0;
      // ground height eases over the curb instead of popping
      e.y += (this.surface(p.y) - e.y) * Math.min(1, dt * 14);
      const air = Math.max(0, p.a || 0), airMax = C.pads.airMs / 1000, hh = air > 0 ? Math.sin(Math.PI * Math.min(1, 1 - air / airMax)) : 0;
      m.position.set(p.x, e.y + hh * 70, p.y);
      m.rotation.set(hh > 0 ? -0.35 * Math.cos(Math.PI * (1 - air / airMax)) : 0, -(p.cr ? d.spin : e.head), 0);
      if (d.victory > 0) { const j = Math.sin((1 - d.victory) * Math.PI); m.position.y += j * 40; m.rotation.x = (1 - d.victory) * TAU; }
      const tiny = p.ti ? C.powerups.tinyScale : 1, sy = Math.max(0.05, d.sy * tiny);
      m.scale.set(d.sx * tiny, sy, d.sx * tiny);
      // contact shadow stays on the ground and softens with height
      const lift = m.position.y - e.y;
      u.shadow.position.y = -lift / sy + 0.15; const ss = 1 - Math.min(0.6, lift / 120); u.shadow.scale.set(u.sw * ss, 1, u.sl * ss);
      // secondary motion: roll into turns, pitch on accel, suspension bob
      u.body.rotation.z = clamp(e.headV * 0.045, -0.2, 0.2);
      u.body.rotation.x = clamp((vy - (e.lastVy ?? vy)) / 260, -0.09, 0.09); e.lastVy = vy;
      u.body.position.y = Math.sin(this.t * 18 + p.x * 0.01) * 0.7 * Math.min(1, speed / 120) + (p.idle ? Math.sin(this.t * 30) * 0.3 : 0);
      for (const w of u.wheels) w.rotation.x += vy * dt / 8;
      if (u.prop) u.prop.rotation.y += dt * (8 + speed / 20);
      if (u.flag) u.flag.rotation.y = Math.sin(this.t * 8) * 0.3;
      if (u.disco) { u.disco.rotation.y += dt * 3; u.disco.material.emissive.setHSL((this.t * 0.5) % 1, 0.8, 0.35); }
      const lx = clamp((vx * Math.cos(e.head) - vy * Math.sin(e.head)) / 400, -1, 1);
      for (const [eye, pu] of u.eyes) { pu.position.x = lx * 2.2; pu.position.y = p.cr ? Math.sin(this.t * 20) * 1.5 : 0.5; eye.scale.y = d.honkT > 0 ? 0.55 : 1.15; }
      // power-ups
      u.shield.visible = u.shieldGlow.visible = !!p.sh; if (p.sh) u.shield.scale.setScalar(1 + Math.sin(this.t * 5) * 0.04);
      u.mag.visible = !!p.mg; if (p.mg) { u.mag.rotation.y += dt * 2; u.mag.scale.setScalar(0.9 + 0.1 * Math.sin(this.t * 6)); u.mag.position.y = 3 - lift / sy; }
      u.under.visible = this.night || !!p.b; u.under.position.y = -lift / sy + 0.3;
      u.fire.visible = (p.c || 0) >= 5 && !st.reduced;
      if (u.fire.visible) u.fire.children.forEach((f, i) => { const a = this.t * 5 + i * 1.05; f.position.set(Math.cos(a) * 22, 16 + Math.sin(this.t * 13 + i) * 6, Math.sin(a) * 28); f.scale.setScalar(26 + Math.random() * 14); });
      m.visible = !(p.iv && Math.floor(this.t * 12) % 2);
      if (p.ds && !st.reduced) this.ghost(p, e, info);
      // particles: drift smoke, boost trail, crash smoke, dust
      if (Math.abs(e.headV) > 4.5 && speed > 120 && !st.reduced && Math.random() < dt * 25) R.puff(p.x - Math.sin(e.head) * 14, p.y + 22, 1, 'rgba(240,236,250,.8)', 9, -vx * 0.2);
      if (p.b && !st.reduced && Math.random() < dt * 45) { const cols = TRAIL_COLS[info.trail] || RAINBOW; R.puff(p.x + rand(-6, 6), p.y + 26, 1, cols[(Math.random() * cols.length) | 0], 8); }
      if (p.cr && Math.random() < dt * 20) R.puff(p.x, p.y, 1, 'rgba(90,80,110,.7)', 12);
      if (!st.reduced && speed > 180 && !this.night && Math.random() < dt * 8) R.puff(p.x + rand(-8, 8), p.y + 24, 1, 'rgba(255,255,255,.55)', 6);
    }
    for (const [id, e] of this.players) if (!seen.has(id)) { this.dyn.remove(e.m); this.players.delete(id); }
    for (const gh of this.ghosts) { gh.life -= dt; gh.m.material.opacity = Math.max(0, gh.life * 1.8); if (gh.life <= 0) { gh.m.visible = false; this.ghostPool.push(gh.m); } }
    this.ghosts = this.ghosts.filter((gh) => gh.life > 0);
  }

  /** Dash afterimage: pooled translucent silhouettes (no per-frame allocations). */
  ghost(p, e, info) {
    if (this.ghosts.length > 20) return;
    let m = this.ghostPool.pop();
    if (!m) { m = new THREE.Mesh(rbox(30, 24, 46, 6), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.dyn.add(m); }
    m.material.color.set(C.colors[info.colorIdx]); m.visible = true;
    m.position.set(p.x, e.m.position.y + 16, p.y); m.rotation.set(0, -e.head, 0);
    this.ghosts.push({ m, life: 0.3 });
  }

  updateTraffic(dt, traffic, focus) {
    const seen = new Set();
    for (const v of traffic) {
      seen.add(v.id);
      let m = this.vehicles.get(v.id);
      if (!m || m.userData.type !== v.type) { if (m) this.dyn.remove(m); m = this.buildVehicle(v); m.userData.type = v.type; this.dyn.add(m); this.vehicles.set(v.id, m); }
      const u = m.userData, dir = v.dir || 1;
      m.position.set(v.x, 0, v.y); m.rotation.y = dir > 0 ? 0 : Math.PI;
      const dy = v.y - (u.lastY ?? v.y); u.lastY = v.y;
      const spd = Math.abs(v.vx), braking = spd < (u.lastSpd ?? spd) - 0.5 || spd < 5; u.lastSpd = spd;
      // lean into lane changes, nose-dip on braking, suspension bounce, shake when honked
      u.body.rotation.x = clamp(dy * 0.6, -0.15, 0.15) * dir + (v.stun ? Math.sin(this.t * 40) * 0.08 : 0);
      u.body.rotation.z = braking && spd > 5 ? -0.04 : 0;
      u.body.position.y = Math.abs(Math.sin(this.t * 14 + v.id)) * (spd > 5 ? 0.8 : 0.2);
      if (u.tails) for (const t of u.tails) t.material = braking ? tailOn : tailOff;
      if (u.num) u.num.rotation.y = dir > 0 ? 0 : Math.PI;
      if (v.type === 'cart') u.body.rotation.y = Math.sin(this.t * 9 + v.id) * 0.12;
      for (const w of u.wheels) w.rotation.z -= spd * dt / 9;
      if (u.tyre) { u.tyre.rotation.z -= spd * dt / 16; u.body.position.y = Math.abs(Math.sin(this.t * 8 + v.id)) * 4; }
      if (u.eyes && focus) { // eyes follow the focus car and widen when it's close
        const dx = (focus.x - v.x) * dir, dz = (focus.y - v.y) * dir, near = Math.hypot(dx, dz) < 110;
        for (const [eye, pu] of u.eyes) { pu.position.x = clamp(dz / 120, -1, 1) * 1.6; pu.position.y = near ? 0 : 0.5; eye.scale.set(near ? 1.25 : 1, near ? 1.45 : 1.15, 0.6); }
      }
    }
    for (const [id, m] of this.vehicles) if (!seen.has(id)) { this.dyn.remove(m); this.vehicles.delete(id); }
  }

  updateItems(dt, g) {
    if (this.coinsRef !== g.coins) {
      for (const m of this.items.values()) this.disposeItem(m); this.items.clear();
      this.coinsRef = g.coins; this.alivePrev = g.coinAlive;
      g.coins.forEach((c, i) => { const m = this.buildItem(c); this.items.set(i, m); this.dyn.add(m); });
      if (this.padGroup) { this.dyn.remove(this.padGroup); for (const pg of this.padMeshes) pg.userData.ring.material.dispose(); }
      this.padGroup = new THREE.Group(); this.padMeshes = [];
      for (const pd of g.pads || []) {
        const r = C.pads.radius, pg = new THREE.Group();
        pg.add(at(part(cylG(r + 4, r + 6, 5, 28), toon(0x1b1033), 0, false), 0, 2.5, 0));
        pg.add(at(part(cylG(r, r + 1, 4, 28), toon(0x2fd07a), 0, false), 0, 6.5, 0));
        pg.add(at(new THREE.Mesh(cylG(r * 0.62, r * 0.62, 1, 24), basic(0x9dffb0)), 0, 8.8, 0));
        const arrow = part(coneG(7, 12, 3), basic(0xffffff), 0.8, false); arrow.rotation.x = -Math.PI / 2; pg.add(arrow);
        const ring = new THREE.Mesh(geo('padring', () => new THREE.TorusGeometry(r, 1.6, 6, 32).rotateX(Math.PI / 2)), new THREE.MeshBasicMaterial({ color: 0x7cff6b, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        pg.add(ring); pg.add(at(groundGlow(0x7cff6b, 90, 90, this.night ? 0.6 : 0.3), 0, 0.5, 0));
        pg.position.set(pd.x, 0, pd.y); pg.userData = { id: pd.id, arrow, ring }; this.padGroup.add(pg); this.padMeshes.push(pg);
      }
      this.dyn.add(this.padGroup);
    }
    for (const [i, m] of this.items) {
      const alive = g.coinAlive[i] === '1', u = m.userData, c = g.coins[i];
      if (!alive && this.alivePrev && this.alivePrev[i] === '1') u.collectT = 0.32; // collect pop
      if (!alive) {
        if (u.collectT > 0) { u.collectT -= dt; const k = 1 - u.collectT / 0.32; m.visible = true; m.scale.setScalar(Math.max(0.01, 1 + k * 0.9 - k * k * 1.8)); m.position.y = this.surface(c.y) + k * 30; u.spin.rotation.y += dt * 30; }
        else m.visible = false;
        continue;
      }
      m.visible = true; m.scale.setScalar(1);
      u.spin.rotation.y += dt * (c.box ? 1.4 : 3.2);
      const bob = Math.sin(this.t * 3 + i) * 3; u.spin.position.y = (c.box ? 26 : c.star ? 28 : 18) + bob;
      m.position.y = this.surface(c.y);
      const bs = (c.box ? 34 : 22) * (1 - bob * 0.03); u.shadow.scale.set(bs, 1, bs);
      if (u.mat) u.mat.color.setHSL((this.t * 0.3) % 1, 0.85, 0.6);
      if (u.twinkles) u.twinkles.forEach((t, k) => { const a = this.t * (2 + k) + k * 3; t.position.set(Math.cos(a) * 20, u.spin.position.y + Math.sin(a * 1.7) * 10, Math.sin(a) * 20); t.material.opacity = 0.5 + 0.5 * Math.sin(this.t * 9 + k * 2); });
      if (u.halo) u.halo.position.y = u.spin.position.y;
    }
    this.alivePrev = g.coinAlive;
    for (const pg of this.padMeshes || []) { // pads pulse to telegraph "jump here", squash when used
      const hit = g.padHit[pg.userData.id] ?? -9, age = this.t - hit, sq = age < 0.4 ? Math.sin(age * 25) * (0.4 - age) : 0;
      pg.scale.set(1 + sq, 1 - sq * 1.5, 1 + sq);
      const ph = (this.t * 1.2 + pg.position.x * 0.01) % 1;
      pg.userData.arrow.position.y = 14 + ph * 16;
      pg.userData.ring.scale.setScalar(1 + ph * 0.7); pg.userData.ring.position.y = 7 + ph * 4; pg.userData.ring.material.opacity = (1 - ph) * 0.8;
    }
    const cones = g.cones || [];
    while (this.coneMeshes.length < cones.length) {
      const c = new THREE.Group();
      c.add(at(part(coneG(10, 28, 14), toon(0xff8a3d)), 0, 16, 0)); c.add(block(22, 3, 22, 0xff8a3d, 0, 1.5, 0, 1.2, 1));
      c.add(at(new THREE.Mesh(cylG(6.3, 7.6, 4, 14), toon(0xffffff)), 0, 17, 0)); c.add(blob(32, 32));
      this.dyn.add(c); this.coneMeshes.push(c);
    }
    this.coneMeshes.forEach((c, i) => { c.visible = i < cones.length; if (c.visible) c.position.set(cones[i][0], 0, cones[i][1]); });
  }

  updateWorld(dt, g, traffic) {
    const st = this.settings;
    const bt = this.app.audio && this.app.audio.beat ? this.app.audio.beat() : null;
    const beat = bt == null ? this.t * 2 : bt, hype = this.R.crowdHype = Math.max(0, (this.R.crowdHype || 0) - dt);
    // crowd bops to the music beat
    const [body, eyes, pupils] = this.fanMeshes, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), e = new THREE.Euler();
    this.fans.forEach((f, i) => {
      const ph = (beat + f.ph) % 1, hop = st.reduced ? 0 : Math.pow(Math.sin(ph * Math.PI), 2) * (hype > 0 ? 16 : 6);
      const sway = st.reduced ? 0 : Math.sin(beat * Math.PI + i) * 0.16;
      e.set(0, f.face, sway); q.setFromEuler(e);
      p.set(f.x, PLAZA + 18 + hop, f.z); m4.compose(p, q, one); body.setMatrixAt(i, m4);
      const fz = f.face ? -1 : 1;
      for (const k of [0, 1]) {
        const ex = f.x + (k ? 4 : -4) + sway * 8;
        p.set(ex, PLAZA + 25 + hop, f.z + fz * 8); m4.compose(p, q, one); eyes.setMatrixAt(i * 2 + k, m4);
        p.set(ex, PLAZA + 25 + hop, f.z + fz * 10.6); m4.compose(p, q, one); pupils.setMatrixAt(i * 2 + k, m4);
      }
    });
    body.instanceMatrix.needsUpdate = eyes.instanceMatrix.needsUpdate = pupils.instanceMatrix.needsUpdate = true;
    for (const [sg, f] of this.signs) {
      const ph = (beat + f.ph) % 1, hop = st.reduced ? 0 : Math.pow(Math.sin(ph * Math.PI), 2) * 8;
      sg.position.set(f.x, PLAZA + 56 + hop, f.z + 2); sg.rotation.z = st.reduced ? 0 : Math.sin(beat * Math.PI) * 0.1;
    }
    for (const b of this.balloons) { const u = b.userData; b.position.y = u.y + Math.sin(beat * Math.PI * 2 + u.ph) * 4; b.rotation.z = Math.sin(this.t + u.ph) * 0.2; }
    if (this.lightHeads && g.light) {
      const s = g.light[0], on = s === 'go' ? 2 : s === 'slow' ? 1 : 0;
      for (const lamps of this.lightHeads) lamps.forEach((L, i) => { const lit = i === on; L.l.material.color.set(lit ? L.c : 0x2a2440); L.g.material.opacity = lit ? 0.9 : 0; });
    }
    // telegraph: a tunnel lamp blinks when a car is about to come out of that lane
    for (const tl of this.tunnelLamps) {
      let warn = false;
      for (const v of traffic) {
        if (Math.floor((v.y - this.rt) / LH) !== tl.lane) continue;
        if (tl.dir > 0 ? v.x < 40 && v.x > -320 : v.x > W - 40 && v.x < W + 320) { warn = true; break; }
      }
      tl.on += ((warn ? 1 : 0) - tl.on) * Math.min(1, dt * 12);
      const blink = warn ? (Math.sin(this.t * 22) > 0 ? 1 : 0.35) : 1;
      tl.lamp.material.color.setRGB(0.23 + 0.77 * tl.on * blink, 0.16 + 0.55 * tl.on * blink, 0.06);
      tl.g.material.opacity = tl.on * blink * 0.95;
    }
    const w = this.weather; // weather volume follows the camera
    if (w && !st.reduced) {
      w.pts.position.set(this.cam.look.x, 0, this.cam.look.z);
      const a = w.pts.geometry.attributes.position, n = a.count;
      for (let i = 0; i < n; i++) { let y = a.getY(i) - w.fall * dt; if (y < 0) y += 520; a.setY(i, y); if (w.snow) a.setX(i, a.getX(i) + Math.sin(this.t + i) * 0.3); }
      a.needsUpdate = true;
    }
  }

  // ================================================================ 2D overlay (effects + HUD)
  project(x, y, h) {
    const v = this.v3.set(x, h, y), dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    if (v.z > 1 || v.x < -1.3 || v.x > 1.3 || v.y < -1.3 || v.y > 1.3) return null;
    const f = (this.ch / 2) / Math.tan(this.camera.fov * Math.PI / 360);
    return [(v.x + 1) / 2 * this.cw, (1 - v.y) / 2 * this.ch, f / dist];
  }

  drawOverlay(dt, players, lvl) {
    const R = this.R, ctx = R.ctx, dpr = R.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, R.cv.width, R.cv.height);
    // draw something authored in 2D world units at a projected 3D point; scale clamped for crispness
    const at2 = (x, y, h, lo, hi, fn) => {
      const s = this.project(x, y, h); if (!s) return;
      const k = clamp(s[2], lo, hi), sx = Math.round(s[0]), sy = Math.round(s[1]);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (sx - x * k), dpr * (sy - y * k));
      fn();
    };
    for (const r of R.rings) {
      r.life -= dt; r.r += dt * 320;
      at2(r.x, r.y, 4, 0.3, 2, () => {
        ctx.globalAlpha = Math.max(0, r.life * 2);
        ctx.strokeStyle = INK; ctx.lineWidth = 9; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.45, 0, 0, TAU); ctx.stroke();
        ctx.strokeStyle = r.color; ctx.lineWidth = 5; ctx.stroke();
      });
    }
    ctx.globalAlpha = 1; R.rings = R.rings.filter((r) => r.life > 0);
    for (const p of R.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt * 0.5;
      if (p.kind === 'puff') { p.h = (p.h ?? 8) + 26 * dt; p.vx *= 0.94; p.vy *= 0.94; p.size += dt * 14; }
      else { p.vh = (p.vh ?? 160) - 460 * dt; p.h = Math.max(0, (p.h ?? 24) + p.vh * dt); if (p.h === 0) p.vh *= -0.3; p.vx *= 0.98; p.rot += p.vr * dt; }
      at2(p.x, p.y, p.h, 0.3, 2, () => {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)) * (p.kind === 'puff' ? 0.7 : 1); ctx.fillStyle = p.c;
        if (p.kind === 'confetti') { ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.kind === 'puff' ? p.size : p.size * 0.6, 0, TAU); ctx.fill(); }
      });
    }
    ctx.globalAlpha = 1; R.particles = R.particles.filter((p) => p.life > 0);
    // name tags: fixed height above each car's roof, constant on-screen size, pixel-snapped
    for (const p of players) {
      const info = this.app.playerInfo(p.id), e = this.players.get(p.id); if (!info || !e) continue;
      at2(p.x, p.y, e.m.position.y + e.m.userData.top * e.m.scale.y + 10, 1.25, 1.25, () => { ctx.translate(0, 44); R.drawTag(ctx, p, info); });
    }
    for (const b of R.bubbles) b.life -= dt; R.bubbles = R.bubbles.filter((b) => b.life > 0);
    for (const t of R.pops) {
      t.life -= dt;
      const age = t.max - t.life, sc = age < 0.15 ? 0.4 + age / 0.15 * 0.9 : 1.3 - Math.min(0.3, age - 0.15);
      at2(t.x, t.y, 60 + age * 50, 0.6, 0.8, () => {
        ctx.translate(t.x, t.y); ctx.rotate(Math.sin(t.x) * 0.12); ctx.scale(sc, sc);
        ctx.globalAlpha = Math.min(1, t.life * 2.5);
        ctx.font = `${t.size}px Bungee, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.strokeText(t.text, 2, 4); ctx.strokeText(t.text, 0, 0);
        ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0);
      });
    }
    ctx.globalAlpha = 1; R.pops = R.pops.filter((t) => t.life > 0);
    // screen-space HUD
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const me = players.find((p) => p.me);
    if (me && me.b && !this.settings.reduced) R.drawSpeedLines(ctx);
    R.drawVignette(ctx, this.th);
    if (R.flashA > 0) { ctx.fillStyle = `rgba(255,255,255,${R.flashA * 0.55})`; ctx.fillRect(0, 0, this.cw, this.ch); R.flashA = Math.max(0, R.flashA - dt * 2.5); }
    if (me && !me.f) this.drawDashChip(ctx, me);
    const g = this.app.game;
    if (lvl.lights && g.light) R.drawLightHud(ctx, g.light);
    R.drawMinimap(ctx, players, this.wh);
  }

  drawDashChip(ctx, me) {
    const ready = !(me.dc > 0.05), f = ready ? 1 : 1 - Math.min(1, me.dc / (C.dash.cooldownMs / 1000));
    const pulse = ready && !this.settings.reduced ? 1 + Math.sin(this.t * 6) * 0.05 : 1;
    ctx.save(); ctx.translate(this.cw - 44, this.ch - 118); ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(27,16,51,.72)'; ctx.beginPath(); ctx.arc(0, 0, 23, 0, TAU); ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.arc(0, 0, 19, 0, TAU); ctx.stroke();
    ctx.strokeStyle = ready ? '#7cff6b' : '#3ce0ff'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + f * TAU); ctx.stroke();
    ctx.globalAlpha = ready ? 1 : 0.5; ctx.font = '18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('💨', 0, 1);
    ctx.restore();
  }
}
