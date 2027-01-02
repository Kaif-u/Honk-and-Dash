/*
 * Materials and textures for the 3D world. Everything is generated here: no image files.
 *
 * The "toy" material draws nearly everything that isn't ground. What a surface is made of is stored per
 * vertex (roughness, metalness, glow, clearcoat), so a car with paint, chrome, rubber, glass, lamps and
 * printed labels is a single draw call, and every car of the same shape is drawn in one go.
 * Movement that used to cost a separate object (wheels, eyes, tail lamps, waving flags, the dancing
 * crowd, spinning coins) happens in the vertex shader.
 *
 * Vertex attributes
 *   color  base colour              aS  roughness, metalness, glow, clearcoat
 *   aUv    place in the label atlas aK  hub.x, hub.y, KIND (labels: middle of the label, KIND)
 * Per instance
 *   iCol   paint colour
 *   iFx    vehicles: wheel angle, brake + 2 × label number, eye look sideways, eye look up
 *          props:    phase 0..1, hop height, sway, spin speed (negative = label number)
 */
import * as THREE from 'three';
import { LABEL_ROW, ATLAS } from './prints3d.js';

export const KIND = { none: 0, wheel: 1, pupil: 2, tail: 3, paint: 4, rainbow: 5, rotor: 6, flag: 7, label: 8, arm: 9 };
export const INKC = 0x1b1033, INK = '#1b1033';
/** Fine speckle and broad stains shared by all ground: keeps it sharp up close and hides the repeat from afar. */
let grainTex = null;
function grain() {
  if (grainTex) return grainTex;
  const s = 256, d = new Uint8Array(s * s * 4), r = rng(5), a = noise(64, 64, 61), b = noise(5, 5, 62), c = noise(17, 17, 63);
  for (let y = 0, i = 0; y < s; y++) for (let x = 0; x < s; x++, i += 4) {
    const u = x / s, v = y / s, q = r(); d[i] = 255 * clamp01(0.5 + (q - 0.5) * 0.55 + (a(u, v) - 0.5) * 0.5 + (q > 0.975 ? 0.35 : q < 0.02 ? -0.35 : 0)); d[i + 1] = 255 * (b(u, v) * 0.6 + c(u, v) * 0.4); d[i + 2] = 128; d[i + 3] = 255;
  }
  const t = grainTex = new THREE.DataTexture(d, s, s); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export const uni = { uTime: { value: 0 }, uBeat: { value: 0 }, uHype: { value: 0 }, uAtlas: { value: null } };

const VERT_HEAD = /* glsl */`
attribute vec3 aK;
uniform float uTime; uniform float uBeat; uniform float uHype;
#ifdef USE_INSTANCING
attribute vec4 iFx;
#endif
bool isKind(float k) { return abs(aK.z - k) < 0.5; }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;
const VERT_NORMAL = /* glsl */`
#ifdef USE_INSTANCING
#ifdef PROP
if (iFx.w > 0.0) objectNormal.xz = turn(uTime * iFx.w + iFx.x * 6.283) * objectNormal.xz;
#else
if (isKind(1.0)) objectNormal.xy = turn(iFx.x) * objectNormal.xy;
#endif
#endif
`;
const VERT_MOVE = /* glsl */`
#ifdef USE_INSTANCING
#ifdef PROP
  if (iFx.w > 0.0) { // pickups: spin and float
    transformed.xz = turn(uTime * iFx.w + iFx.x * 6.283) * transformed.xz;
    transformed.y += sin(uTime * 3.0 + iFx.x * 6.283) * 3.0;
  }
  float beatHop = pow(sin(fract(uBeat + iFx.x) * 3.14159), 2.0) * iFx.y * (1.0 + uHype * 1.6);
  float lean = iFx.y > 0.0 ? sin(uBeat * 3.14159 + iFx.x * 6.283) : sin(uTime * 1.3 + iFx.x * 6.283);
  if (isKind(9.0)) transformed.y += sin(uBeat * 3.14159 + iFx.x * 6.283 + aK.x * 1.5708) * 3.6; // palms up and down, one after the other
  transformed.x += lean * iFx.z * transformed.y;
  transformed.y += beatHop;
#else
  if (isKind(1.0)) transformed.xy = aK.xy + turn(iFx.x) * (transformed.xy - aK.xy);
  else if (isKind(2.0)) { transformed.z += iFx.z; transformed.y += iFx.w; }
  else if (isKind(6.0)) transformed.xz = aK.xy + turn(uTime * 14.0) * (transformed.xz - aK.xy);
  else if (isKind(7.0)) transformed.z += sin(uTime * 9.0 + transformed.x * 0.35) * 0.12 * (aK.x - transformed.x);
#endif
#endif
`;
const VERT_COLOR = /* glsl */`
vS = aS; vAt = aUv;
#ifdef USE_INSTANCING
  if (isKind(4.0) || isKind(9.0)) vColor.rgb *= iCol;
  #ifdef PROP
  if (isKind(8.0)) vAt.y -= -min(0.0, iFx.w) * LABEL_STEP;
  #else
  float labelNo = floor(iFx.y * 0.5 + 0.01);
  if (isKind(8.0)) {
    if (normal.y > 0.5 && instanceMatrix[0][0] < 0.0) vAt = 2.0 * aK.xy - vAt; // roof slogans always read the right way up
    vAt.y -= labelNo * LABEL_STEP;
  }
  if (isKind(3.0)) vS.z = mix(0.12, 1.5, iFx.y - labelNo * 2.0);
  #endif
#endif
if (isKind(5.0)) vColor.rgb = 0.5 + 0.5 * cos(6.283 * (uTime * 0.35 + position.y * 0.012 + vec3(0.0, 0.33, 0.67)));
`;
function patchVertex(sh, prop) {
  Object.assign(sh.uniforms, uni);
  sh.vertexShader = (prop ? '#define PROP\n' : '') + `#define LABEL_STEP ${(LABEL_ROW / ATLAS).toFixed(6)}\n` + sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_NORMAL)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MOVE);
}

/** All materials for one renderer. T = quality tier. */
export class Materials {
  constructor(T) {
    this.T = T; this.all = [];
    // lacquer (a second layer of reflections) is the dearest part of a pixel, so only vehicles get it
    this.toy = this.makeToy(false, true); this.still = this.makeToy(false); this.prop = this.makeToy(true);
    this.ink = this.makeInk(false); this.inkProp = this.makeInk(true);
  }
  keep(m) { this.all.push(m); return m; }
  makeToy(prop, coat = false) {
    const T = this.T, o = { vertexColors: true };
    const m = !T.pbr || (!coat && !T.clearcoat) ? new THREE.MeshLambertMaterial(o)
      : T.clearcoat && coat ? new THREE.MeshPhysicalMaterial({ ...o, clearcoat: 1, clearcoatRoughness: 0.06 })
        : new THREE.MeshStandardMaterial(o);
    m.onBeforeCompile = (sh) => {
      patchVertex(sh, prop);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aS; attribute vec2 aUv; varying vec4 vS; varying vec2 vAt;\n#ifdef USE_INSTANCING\nattribute vec3 iCol;\n#endif')
        .replace('#include <color_vertex>', '#include <color_vertex>\n' + VERT_COLOR);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uAtlas; varying vec4 vS; varying vec2 vAt;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec4 label = texture2D(uAtlas, vAt); diffuseColor.rgb = diffuseColor.rgb * (1.0 - label.a) + label.rgb;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vS.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vS.y;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vS.z;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vS.w;\n#endif');
    };
    m.customProgramCacheKey = () => 'toy' + prop;
    return this.keep(m);
  }
  makeInk(prop) {
    const m = new THREE.MeshBasicMaterial({ color: INKC, side: THREE.BackSide });
    m.onBeforeCompile = (sh) => patchVertex(sh, prop);
    m.customProgramCacheKey = () => 'ink' + prop;
    return this.keep(m);
  }
  /** Ground and buildings: textures with generated bumps. The low tier keeps only the colour. */
  surface(tex, o = {}) {
    const T = this.T, { normalScale = 1, roughness = 1, metalness = 0, emissive, emissiveIntensity = 1, matte = false, grain: fine = null, ...rest } = o;
    const done = (m) => {
      if (!fine || !T.grain) return m; const g = { value: grain() }, k = { value: new THREE.Vector4(...fine) }; // k: speckle scale x, y · strength · stain strength
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uGrain = g; sh.uniforms.uGk = k;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uGrain; uniform vec4 uGk;')
          .replace('#include <map_fragment>', '#include <map_fragment>\nfloat speck = texture2D(uGrain, vMapUv * uGk.xy).r - 0.5; float stain = texture2D(uGrain, vMapUv * 0.19 + 0.37).g - 0.5; diffuseColor.rgb *= (1.0 + speck * uGk.z) * (1.0 + stain * uGk.w);');
      };
      m.customProgramCacheKey = () => 'grain'; return m;
    };
    const glow = tex.glow || emissive ? { emissive: emissive || 0xffffff, emissiveMap: tex.glow || null, emissiveIntensity } : {};
    // dry ground has no visible reflections: the Medium tier keeps its bumps and skips the mirror maths
    if (!T.pbr || (matte && !T.clearcoat)) return done(new THREE.MeshLambertMaterial({ map: tex.map, normalMap: T.bumps ? tex.normal : null, normalScale: new THREE.Vector2(normalScale, normalScale), ...glow, ...rest }));
    return done(new THREE.MeshStandardMaterial({
      map: tex.map, roughness, metalness, roughnessMap: tex.rough || null, metalnessMap: tex.metal ? tex.rough : null,
      normalMap: T.bumps ? tex.normal : null, normalScale: new THREE.Vector2(normalScale, normalScale), ...glow, ...rest,
    }));
  }
  dispose() { for (const m of this.all) m.dispose(); }
}

// ---------------------------------------------------------------- generated surfaces
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function rng(seed) { let a = seed >>> 0; return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Smooth noise that repeats seamlessly: px × py cells across the texture. Returns f(u, v) for u, v in 0..1. */
function noise(px, py, seed) {
  const r = rng(seed), g = new Float32Array(px * py); for (let i = 0; i < g.length; i++) g[i] = r();
  return (u, v) => {
    const x = u * px, y = v * py, x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const xa = x0 % px, xb = (x0 + 1) % px, ya = (y0 % py) * px, yb = ((y0 + 1) % py) * px;
    return mix(mix(g[ya + xa], g[ya + xb], fx), mix(g[yb + xa], g[yb + xb], fx), fy);
  };
}
const rgb = (hex) => { const c = new THREE.Color(hex).convertLinearToSRGB(); return [c.r, c.g, c.b]; };

/**
 * Paint a surface pixel by pixel. fn(u, v, out, rand) sets out.h (height), out.c [r,g,b], out.r (roughness),
 * out.m (metalness), out.g (glow colour or null). Bumps come from the height differences between neighbours.
 */
function bake(T, w, h, bump, fn) {
  const H = new Float32Array(w * h), col = new Uint8Array(w * h * 4), rgh = T.pbr ? new Uint8Array(w * h * 4) : null;
  const out = { h: 0, c: [0, 0, 0], r: 0.9, m: 0, g: null }, r = rng(77); let glow = null, metal = false;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    out.m = 0; out.g = null; fn(x / w, y / h, out, r);
    const k = i * 4; H[i] = out.h;
    col[k] = clamp01(out.c[0]) * 255; col[k + 1] = clamp01(out.c[1]) * 255; col[k + 2] = clamp01(out.c[2]) * 255; col[k + 3] = 255;
    if (rgh) { rgh[k + 1] = clamp01(out.r) * 255; rgh[k + 2] = clamp01(out.m) * 255; rgh[k + 3] = 255; if (out.m) metal = true; }
    if (out.g) { glow = glow || new Uint8Array(w * h * 4); glow[k] = out.g[0] * 255; glow[k + 1] = out.g[1] * 255; glow[k + 2] = out.g[2] * 255; glow[k + 3] = 255; }
  }
  const tex = (data, srgb) => {
    const t = new THREE.DataTexture(data, w, h); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = T.aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  let normal = null;
  if (T.bumps) {
    const n = new Uint8Array(w * h * 4);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const l = H[y * w + (x + w - 1) % w], rt = H[y * w + (x + 1) % w], d = H[((y + h - 1) % h) * w + x], u = H[((y + 1) % h) * w + x];
      const nx = (l - rt) * bump, ny = (d - u) * bump, q = 127.5 / Math.sqrt(nx * nx + ny * ny + 1), k = i * 4;
      n[k] = nx * q + 127.5; n[k + 1] = ny * q + 127.5; n[k + 2] = q + 127.5; n[k + 3] = 255;
    }
    normal = tex(n, false);
  }
  return { map: tex(col, true), normal, rough: rgh ? tex(rgh, false) : null, glow: glow ? tex(glow, true) : null, metal, w, h };
}
export function disposeSurface(t) { for (const k of ['map', 'normal', 'rough', 'glow']) if (t[k]) t[k].dispose(); }

/** Two lanes of asphalt: loose stone, darker tyre tracks, an oil line, hairline cracks, sealed joints. Rain fills the dips with puddles. */
export function roadSurface(T, base, wet) {
  const [r0, g0, b0] = rgb(base), big = noise(5, 3, 3), mid = noise(24, 12, 4), pool = noise(7, 3, 9), warp = noise(9, 6, 12), fine = noise(96, 48, 14), s = T.fine ? 1024 : 512, q = T.pbr ? 1 : 0.7, px = s / 512;
  return bake(T, s, s / 2, T.fine ? 3.4 : 2.6, (u, v, o, R) => {
    const g = R(), m = mid(u, v), lane = (v * 2) % 1, f = fine(u, v);
    const d = (Math.abs(lane - 0.5) - 0.2) / 0.075, track = d > 2.4 || d < -2.4 ? 0 : Math.exp(-d * d), oil = Math.exp(-Math.pow((lane - 0.5) / 0.05, 2)) * big(u, v);
    const w = (warp(u, v) - 0.5), cr = Math.abs(big(u, v) - 0.5 + w * 0.12), crack = cr < 0.006 ? 1 - cr / 0.006 : 0;
    const joint = v < 0.006 || (v > 0.5 && v < 0.506) || Math.abs(u - 0.5 + w * 0.01) < 0.0016 ? 1 : 0; // where two strips were laid
    const puddle = wet ? smooth(0.52, 0.66, pool(u, v) + track * 0.08) : 0;
    const stone = g > 0.955 ? 0.2 : g > 0.9 ? 0.09 : g < 0.07 ? -0.09 : (g - 0.5) * 0.06, warm = g > 0.97 ? 0.05 : 0;
    const l = (stone + (m - 0.5) * 0.09 + (f - 0.5) * 0.07 - track * 0.055 - oil * 0.07 - crack * 0.14 - joint * 0.1) * q, dark = 1 - (wet ? 0.24 + puddle * 0.2 : 0);
    o.c[0] = (r0 + l + warm) * dark; o.c[1] = (g0 + l + warm * 0.6) * dark; o.c[2] = (b0 + l * 1.05) * dark;
    o.h = (g * 0.5 + m * 0.45 + f * 0.5 - crack * 0.9 - joint * 0.8 - track * 0.1) * (1 - puddle * 0.97) * (wet ? 0.6 : 1) / px * 1.3;
    o.r = wet ? mix(0.36 + g * 0.12, 0.05, puddle) : 0.9 - track * 0.2 - oil * 0.35 - (g > 0.96 ? 0.3 : 0);
  });
}
/** Pavement: big slabs with a border of small setts, chipped corners, moss in the joints, the odd cracked slab. */
export function pavingSurface(T, a, b, wet) {
  const A = rgb(a), B = rgb(b), n = noise(16, 16, 21), n2 = noise(40, 40, 22), w1 = noise(12, 12, 23), s = T.fine ? 512 : 256;
  return bake(T, s, s, T.fine ? 3.8 : 3.2, (u, v, o, R) => {
    const x = u * 4, y = v * 4, ix = Math.floor(x), iy = Math.floor(y), id = (ix * 7 + iy * 13) % 16, small = id === 5; // one slab in sixteen was replaced with setts
    const k = small ? 4 : 1, fx = (x * k) % 1, fy = (y * k) % 1, odd = (ix + iy) & 1, C = odd ? A : B, sid = small ? (Math.floor(x * 4) * 5 + Math.floor(y * 4) * 3) % 7 : id;
    const e = Math.min(fx, 1 - fx, fy, 1 - fy) / k, chip = (n2(u, v) - 0.5) * 0.02, joint = smooth(0.004, 0.03, e + chip), tone = (sid % 5 - 2) * 0.014, cx = fx - 0.5 + (w1(u, v) - 0.5) * 0.35, crack = id === 2 && Math.abs(cx + (fy - 0.5) * 0.4) < 0.012 ? 1 : 0;
    const moss = (1 - joint) * smooth(0.5, 0.75, n(u, v)), g = R(), l = tone + (n(u, v) - 0.5) * 0.07 + (n2(u, v) - 0.5) * 0.05 + (g - 0.5) * 0.045 - (1 - joint) * (small ? 0.08 : 0.13) - crack * 0.07, d = wet ? 0.78 : 1;
    o.c[0] = (C[0] + l - moss * 0.03) * d; o.c[1] = (C[1] + l + moss * 0.01) * d; o.c[2] = (C[2] + l - moss * 0.03) * d;
    o.h = (joint * 1.2 - crack * 0.8 + n(u, v) * 0.25 + n2(u, v) * 0.2 + g * 0.1) * (T.fine ? 1.2 : 1); o.r = wet ? mix(0.12, 0.3, joint * n(u, v)) : 0.72 + g * 0.12;
  });
}
/** Brickwork for the tunnels, white so it can be tinted: soot, lime streaks, a few odd bricks. */
export function brickSurface(T, night) {
  const n = noise(14, 14, 71), n2 = noise(40, 40, 72), s = 256, rowH = 1 / 12, id = (a, b) => ((a * 73 + b * 151) % 17) / 17;
  return bake(T, s, s, 2.6, (u, v, o, R) => {
    const row = Math.floor(v / rowH), fy = (v / rowH) % 1, x = u * 6 + (row & 1) * 0.5, fx = x % 1, e = Math.min(fx * 2, (1 - fx) * 2, fy, 1 - fy), m = smooth(0.06, 0.16, e), t = id(Math.floor(x) % 6, row), g = R();
    const l = (0.74 + (t - 0.5) * 0.3 + (n2(u, v) - 0.5) * 0.16 + (g - 0.5) * 0.06) * m + (1 - m) * 0.52 - smooth(0.55, 0.85, n(u, v)) * 0.16;
    o.c[0] = l * (t > 0.85 ? 1.08 : 1); o.c[1] = l * (t > 0.85 ? 0.95 : 1); o.c[2] = l; o.h = m * 1.3 + n2(u, v) * 0.3 + g * 0.08; o.r = 0.9;
  });
}
/** Sea: small waves with foam lines. */
export function waterSurface(T, a, b) {
  const A = rgb(a), B = rgb(b), n = noise(6, 6, 81), n2 = noise(14, 20, 82), s = 256;
  return bake(T, s, s, 2, (u, v, o) => { const w = Math.sin((v * 9 + n(u, v) * 1.6 + n2(u, v) * 0.5) * Math.PI * 2) * 0.5 + 0.5, foam = smooth(0.93, 1, w) * smooth(0.45, 0.7, n2(u, v)); for (let i = 0; i < 3; i++) o.c[i] = mix(mix(A[i], B[i], w * 0.55), 1, foam * 0.8); o.h = w * 2.4 + n2(u, v); o.r = 0.16 + foam * 0.5; });
}
/** The land beyond the road, one recipe per world. */
export function groundSurface(T, theme, a, b, wet) {
  const A = rgb(a), B = rgb(b), n1 = noise(6, 6, 31), n2 = noise(22, 22, 32), n3 = noise(60, 60, 33), s = 256;
  const put = (o, t, l) => { for (let i = 0; i < 3; i++) o.c[i] = mix(A[i], B[i], t) + l; };
  const grid = theme === 'neon' ? [rgb('#ff3cac'), rgb('#00e5ff')] : null;
  return bake(T, s, s, theme === 'snow' ? 1.6 : 2.4, (u, v, o, R) => {
    const g = R(), m = n1(u, v);
    if (theme === 'desert' || theme === 'beach') { // wind ripples
      const q = n2(u, v), some = smooth(0.34, 0.62, n1(v, u)), w = Math.sin((v * 19 + (m - 0.5) * 1.5 + q * 0.9) * Math.PI * 2), rip = 0.5 + w * 0.5 * some, stone = g > 0.9968; // ripples here, smooth sand there
      put(o, clamp01(0.25 + m * 0.6 - rip * 0.14), (g - 0.5) * 0.07 + (q - 0.5) * 0.05 - (stone ? 0.2 : 0)); o.h = rip * 1.1 + g * 0.22 + (stone ? 1.6 : 0); o.r = 0.95;
    } else if (theme === 'snow') { // soft drifts with glints
      put(o, (1 - m) * 0.55 + n2(u, v) * 0.15, (g - 0.5) * 0.02); const glint = g > 0.985;
      o.h = m * 2 + n2(u, v) * 0.7 + (glint ? R() * 1.8 : g * 0.12); o.r = glint ? 0.08 : 0.82; if (glint) put(o, 0, 0.1);
    } else if (grid) { // glowing grid
      const d = Math.min(u, 1 - u, v, 1 - v), line = smooth(0.016, 0.004, d), halo = smooth(0.09, 0, d) * 0.28;
      put(o, m, (g - 0.5) * 0.02); const t = m; o.g = [0, 1, 2].map((i) => clamp01(mix(grid[0][i], grid[1][i], t) * (line + halo)));
      o.h = m * 0.4 + g * 0.1; o.r = 0.35;
    } else { // grass: mown stripes, clumps, blades
      const blade = n3(u, v * 0.5 + 0.001), stripe = Math.sin(u * Math.PI * 4) > 0 ? 0.035 : -0.02;
      put(o, clamp01(m * 0.6 + blade * 0.5), stripe + (blade - 0.5) * 0.14 + (g - 0.5) * 0.06); o.h = blade * 1.5 + g * 0.5; o.r = wet ? 0.6 : 0.95;
      if (g > 0.9978) { const k = g > 0.9992; o.c[0] = 1; o.c[1] = k ? 0.95 : 0.99; o.c[2] = k ? 0.35 : 0.96; } else if (g < 0.02) put(o, 0, -0.16); // daisies, and gaps down to the soil
    }
  });
}
/** A 2 × 4 block of windows: curtains, blinds, plants, somebody watching, an air conditioner. Glass mirrors the sky by day and glows at night. White walls take the building's colour. */
export function windowSurface(T, night) {
  const r = rng(5), lit = Array.from({ length: 8 }, () => r()), what = [0, 1, 2, 3, 1, 4, 0, 2], n = noise(16, 32, 41), n2 = noise(50, 100, 42), k = T.fine ? 2 : 1;
  return bake(T, 128 * k, 256 * k, 2.2, (u, v, o, R) => {
    const x = u * 2, y = v * 4, cx = x % 1, cy = y % 1, id = Math.floor(x) + Math.floor(y) * 2, kind = what[id], g = R(); // cy grows upward
    const inX = cx > 0.2 && cx < 0.8, inY = cy > 0.2 && cy < 0.8, frame = cx > 0.14 && cx < 0.86 && cy > 0.13 && cy < 0.87, bar = Math.abs(cx - 0.5) < 0.025 || Math.abs(cy - 0.56) < 0.02;
    const gx = (cx - 0.2) / 0.6, gy = (cy - 0.2) / 0.6, sill = cx > 0.11 && cx < 0.89 && cy > 0.085 && cy <= 0.135, head = cx > 0.12 && cx < 0.88 && cy >= 0.87 && cy < 0.915, ac = kind === 4 && cx > 0.3 && cx < 0.72 && cy > 0.02 && cy < 0.2;
    if (ac) { const slat = (cy * 90) % 1 < 0.45, fan = Math.hypot((cx - 0.42) * 1.0, (cy - 0.11) * 1) < 0.06, c = fan ? 0.3 : slat ? 0.68 : 0.92; o.c[0] = o.c[1] = c; o.c[2] = c * 1.03; o.h = 2; o.r = 0.6; return; }
    if (inX && inY && !bar) {
      const sky = 0.3 + cy * 0.42, on = lit[id] > 0.4; let c = night ? [0.1, 0.1, 0.2] : [sky * 0.55, sky * 0.82, sky * 1.08], lamp = on && night ? 0.55 + cy * 0.45 : 0, flat = false;
      const fold = 0.85 + 0.15 * Math.sin(gx * 46), curtain = kind === 1 && (gx < 0.3 - gy * 0.1 || gx > 0.7 + gy * 0.1), blind = kind === 2 && gy > 0.42, plant = kind === 3 && gy < 0.42 && Math.hypot(gx - 0.5, (gy - 0.2) * 1.1) < 0.13 + 0.09 * n2(u * 2, v * 2), pot = kind === 3 && gy < 0.1 && Math.abs(gx - 0.5) < 0.1, face = kind === 4 && (Math.hypot(gx - 0.5, gy - 0.36) < 0.15 || (gy < 0.2 && Math.abs(gx - 0.5) < 0.24));
      if (curtain) { c = [0.95 * fold, 0.62 * fold, 0.7 * fold]; flat = true; } else if (blind) { const z = (gy * 16) % 1 < 0.25 ? 0.62 : 0.9; c = [z, z * 0.96, z * 0.86]; flat = true; } else if (pot) { c = [0.78, 0.42, 0.28]; flat = true; } else if (plant) { c = [0.2, 0.55 + 0.2 * g, 0.3]; flat = true; } else if (face) { c = [0.2, 0.16, 0.3]; flat = true; }
      if (lamp) { const cool = lit[id] > 0.85, z = curtain || blind ? 0.75 : plant || face || pot ? 0.15 : 1; o.g = cool ? [0.45 * lamp * z, 0.85 * lamp * z, lamp * z] : [lamp * z, 0.78 * lamp * z, 0.4 * lamp * z]; }
      const glint = !flat && Math.abs((gx + gy * 0.6) % 0.62 - 0.3) < 0.07 && !night ? 0.14 : 0; o.c[0] = c[0] + glint; o.c[1] = c[1] + glint; o.c[2] = c[2] + glint; o.h = 0; o.r = flat ? 0.35 : 0.08; o.m = flat ? 0 : 0.55; return;
    }
    const row = Math.floor(v * 64), bx = (u * 16 + (row & 1) * 0.5) % 1, mortar = (v * 64) % 1 < 0.16 || bx < 0.07, floor = cy < 0.03 ? 0.72 : 1, soot = smooth(0.2, 0, Math.abs(cx - 0.5) - 0.3) * (cy < 0.13 ? 0.12 * (1 - cy / 0.13 * 0.3) : 0);
    let l = (0.9 + (n(u, v) - 0.5) * 0.14 + (n2(u, v) - 0.5) * 0.08 + (g - 0.5) * 0.04 - (mortar ? 0.09 : 0)) * floor - soot; if (frame || head) l = 1; if (sill) l = cy < 0.1 ? 0.66 : 1.02;
    o.c[0] = o.c[1] = o.c[2] = l; o.h = sill || head ? 2 : frame ? 1.4 : (mortar ? 0.7 : 0.95) * floor; o.r = 0.82;
  });
}
/** Road paint with worn edges and scuffs (alpha). */
export function wornPaint(T) {
  const n = noise(20, 20, 51), n2 = noise(6, 6, 52), s = 256, r = rng(9), d = new Uint8Array(s * s * 4);
  for (let y = 0, i = 0; y < s; y++) for (let x = 0; x < s; x++, i += 4) {
    const k = n(x / s, y / s) * 0.6 + n2(x / s, y / s) * 0.25 + r() * 0.3;
    d[i] = d[i + 1] = d[i + 2] = 238 + r() * 17; d[i + 3] = 255 * (1 - 0.75 * smooth(0.68, 0.86, k));
  }
  const t = new THREE.DataTexture(d, s, s); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = T.aniso; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}
/** Sky dome picture: gradient, sun or moon, stars at night. */
export function skyTexture(look) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const c = cv.getContext('2d'), r = rng(3);
  const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, look.top); g.addColorStop(0.3, look.top); g.addColorStop(0.49, look.hor); g.addColorStop(1, look.hor);
  c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
  if (look.night) for (let i = 0; i < 420; i++) { c.globalAlpha = 0.25 + r() * 0.75; c.fillStyle = i % 7 ? '#ffffff' : '#ffd6f4'; const s = r() < 0.92 ? 1.2 : 2.4; c.fillRect(r() * 1024, r() * 235, s, s); }
  c.globalAlpha = 1;
  const sx = 700, sy = look.night ? 150 : 165, sun = c.createRadialGradient(sx, sy, 0, sx, sy, look.night ? 60 : 190);
  sun.addColorStop(0, 'rgba(255,255,255,1)'); sun.addColorStop(look.night ? 0.24 : 0.09, look.night ? 'rgba(255,250,235,1)' : 'rgba(255,250,220,1)'); sun.addColorStop(look.night ? 0.3 : 0.12, 'rgba(255,240,210,.42)'); sun.addColorStop(1, 'rgba(255,240,210,0)');
  if (!look.wet) { c.fillStyle = sun; c.fillRect(0, 0, 1024, 512); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
