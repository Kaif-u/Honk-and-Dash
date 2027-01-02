/*
 * Models for the 3D world, built from code. A Kit collects shapes with their surface, then bakes them into
 * one mesh (plus one ink-outline mesh). Vehicles are built with the nose at +X, wheels on Y = 0.
 *
 * Art rules: rounded toy shapes, glossy paint, one ink outline of constant thickness on anything that matters
 * in play, softer unlined scenery behind it. Fine detail (seams, grilles, rivets, faces) is not modelled but
 * printed: a "skin" wraps drawings from prints3d.js around a shape, which costs nothing extra to draw.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { KIND } from './mats3d.js';
import { rect } from './prints3d.js';

const C = window.HD_CONFIG, TAU = Math.PI * 2;
const M4 = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3();

// surface: roughness, metalness, glow, clearcoat
export const S = {
  paint: [0.36, 0.05, 0.07, 1], glass: [0.07, 0.75, 0, 1], chrome: [0.16, 1, 0, 0.3], rubber: [0.86, 0, 0, 0], trim: [0.5, 0.1, 0, 0.2],
  plastic: [0.42, 0, 0.04, 0.4], matte: [0.88, 0, 0, 0], soft: [0.95, 0, 0.05, 0], lamp: [0.3, 0, 0.75, 0], glow: [0.5, 0, 1, 0], window: [0.1, 0.3, 0.06, 1], rim: [0.3, 0.55, 0.06, 0.3], stone: [0.8, 0, 0, 0], eye: [0.2, 0, 0.32, 0.8], black: [1, 0, 0, 0], gold: [0.26, 0.5, 0.3, 0.8], print: [0.55, 0, 0.12, 0.2],
};

/**
 * Wrap drawings around a shape by the way each face points. skin: {side, top, front, back} = label names for
 * faces toward ±Z, +Y, +X, -X. {face, rear} = front (+Z) and back halves of something round.
 * depth = how far in from the nose or tail a sloping face may still belong to it (share of the length).
 */
function project(g, skin) {
  const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2).fill(0.0006), LIM = 0.7, depth = skin.depth || 0.16; g.computeBoundingBox();
  const b = g.boundingBox, x0 = b.min.x, y0 = b.min.y, z0 = b.min.z, sx = b.max.x - x0, sy = b.max.y - y0, sz = b.max.z - z0, A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); D.fromBufferAttribute(p, i + 2); const cx = (A.x + B.x + D.x) / 3; B.sub(A); D.sub(A); N.crossVectors(B, D).normalize();
    let name = null, f = null;
    if (skin.face) { if (Math.abs(N.y) < 0.93) { name = N.z >= 0 ? skin.face : skin.rear; f = N.z >= 0 ? (x, y) => [(x - x0) / sx, (y - y0) / sy] : (x, y) => [1 - (x - x0) / sx, (y - y0) / sy]; } }
    else if (Math.abs(N.z) > LIM) { name = skin.side; f = (x, y) => [(x - x0) / sx, (y - y0) / sy]; }
    else if (N.y > LIM) { name = skin.top; f = (x, y, z) => [(x - x0) / sx, 1 - (z - z0) / sz]; }
    else if (N.x > LIM && cx > b.max.x - depth * sx) { name = skin.front; f = (x, y, z) => [1 - (z - z0) / sz, (y - y0) / sy]; }
    else if (N.x < -LIM && cx < x0 + depth * sx) { name = skin.back; f = (x, y, z) => [(z - z0) / sz, (y - y0) / sy]; }
    if (!name) continue; const R = rect(name);
    for (let k = i; k < i + 3; k++) { const [u, v] = f(p.getX(k), p.getY(k), p.getZ(k)); uv[k * 2] = R[0] + (R[2] - R[0]) * u; uv[k * 2 + 1] = R[1] + (R[3] - R[1]) * v; }
  }
  return uv;
}

export class Kit {
  /** T = quality tier. ao = [height, strength]: darkens the foot of everything, like dirt and bounce shadow. */
  constructor(T, { line = 1.15, ao = null } = {}) { this.T = T; this.parts = []; this.hulls = []; this.line = line; this.ao = ao; }

  /** Add a geometry (consumed). o: x y z rx ry rz sx sy sz, kind, hub [x, y], line, uv (label name), skin (see project) */
  add(g, color, surf, o = {}) {
    let skin = null; if (o.skin) { if (g.index) { const q = g.toNonIndexed(); g.dispose(); g = q; } skin = project(g, o.skin); }
    E.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); Q.setFromEuler(E); P.set(o.x || 0, o.y || 0, o.z || 0); SC.set(o.sx || 1, o.sy || 1, o.sz || 1);
    M4.compose(P, Q, SC); if (o.under || this.under) M4.premultiply(o.under || this.under);
    const n = g.attributes.position.count, line = o.line ?? this.line, kind = o.kind || 0, hub = o.hub || [0, 0];
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.index) { const ix = new Uint32Array(n); for (let i = 0; i < n; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
    g.applyMatrix4(M4);
    if (line > 0 && this.T.outline) {
      let h = new THREE.BufferGeometry(); h.setAttribute('position', g.attributes.position.clone()); h.setIndex(g.index.clone());
      h = mergeVertices(h, 1e-2); h.computeVertexNormals();
      const p = h.attributes.position, q = h.attributes.normal, k = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { p.setXYZ(i, p.getX(i) + q.getX(i) * line, p.getY(i) + q.getY(i) * line, p.getZ(i) + q.getZ(i) * line); k[i * 3] = hub[0]; k[i * 3 + 1] = hub[1]; k[i * 3 + 2] = kind; }
      h.deleteAttribute('normal'); h.setAttribute('aK', new THREE.BufferAttribute(k, 3)); this.hulls.push(h);
    }
    const c = new THREE.Color(color), col = new Float32Array(n * 3), s = new Float32Array(n * 4), k = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const R = rect(o.uv || 'none'), src = o.uv ? g.attributes.uv : null, pos = g.attributes.position; if (kind === KIND.label) { hub[0] = (R[0] + R[2]) / 2; hub[1] = (R[1] + R[3]) / 2; }
    for (let i = 0; i < n; i++) {
      let f = o.shade || 1; if (this.ao) f *= 1 - this.ao[1] * Math.pow(1 - Math.min(1, Math.max(0, pos.getY(i)) / this.ao[0]), 2);
      col[i * 3] = c.r * f; col[i * 3 + 1] = c.g * f; col[i * 3 + 2] = c.b * f; s.set(surf, i * 4);
      k[i * 3] = hub[0]; k[i * 3 + 1] = hub[1]; k[i * 3 + 2] = kind;
      if (skin) { uv[i * 2] = skin[i * 2]; uv[i * 2 + 1] = skin[i * 2 + 1]; continue; }
      uv[i * 2] = src ? R[0] + (R[2] - R[0]) * src.getX(i) : R[0]; uv[i * 2 + 1] = src ? R[1] + (R[3] - R[1]) * src.getY(i) : R[1];
    }
    g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 4)); g.setAttribute('aK', new THREE.BufferAttribute(k, 3)); g.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
    this.parts.push(g); return this;
  }
  box(w, h, d, color, surf, o = {}) {
    const r = Math.min(o.r ?? 2.5, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    return this.add(r < (this.T.lite ? 2.3 : 0.45) ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, o.big ? this.T.seg : 1, r), color, surf, o);
  }
  ball(r, color, surf, o = {}) { const s = o.seg || (r > 9 ? 14 : 9); return this.add(new THREE.SphereGeometry(r, s, Math.max(5, Math.round(s * 0.6))), color, surf, o); }
  tube(rt, rb, h, color, surf, o = {}) { return this.add(new THREE.CylinderGeometry(rt, rb, h, o.seg || 10), color, surf, o); }
  cone(r, h, color, surf, o = {}) { return this.add(new THREE.ConeGeometry(r, h, o.seg || 9), color, surf, o); }
  /** Build the next parts as a group standing at x, y, z and turned by ry. */
  at(x, y, z, ry, build) { this.under = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z); build(this); this.under = null; return this; }
  /** Flat print. Lies in the XY plane facing +Z before rotation. */
  print(w, h, name, color, surf, o = {}) { return this.add(new THREE.PlaneGeometry(w, h), color, surf, { line: 0, uv: name, ...o }); }

  bake() {
    // big shapes first: only they go into the shadow map (see shadowPart). Bolts, mirrors and bulbs cast nothing you could see.
    const big = [], small = []; for (const g of this.parts) { g.computeBoundingSphere(); (g.boundingSphere.radius > 6.5 && g.attributes.aK.getZ(0) !== KIND.wheel ? big : small).push(g); g.boundingSphere = null; }
    const body = mergeGeometries([...big, ...small], false), ink = this.hulls.length ? mergeGeometries(this.hulls, false) : null;
    body.userData.cast = big.reduce((n, g) => n + g.index.count, 0);
    for (const g of this.parts) g.dispose(); for (const g of this.hulls) g.dispose();
    this.parts = this.hulls = null; return { body, ink };
  }
}

/** One model drawn many times. Slots are filled from 0 each frame, or once for scenery. */
/** Draw only the big parts of a baked model into the shadow map. */
export function shadowPart(mesh) {
  const g = mesh.geometry, n = g.userData.cast; if (!n) return;
  mesh.onBeforeShadow = () => g.setDrawRange(0, n); mesh.onAfterShadow = () => g.setDrawRange(0, Infinity);
}
export class Batch {
  constructor(model, mats, max, { prop = false, cast = true, receive = false, still = false, coat = false } = {}) {
    this.max = max; this.n = 0; this.model = model; this.still = still;
    const use = still ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage;
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3).setUsage(use); this.fx = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(use);
    model.body.setAttribute('iCol', this.col); model.body.setAttribute('iFx', this.fx);
    const m = this.mesh = new THREE.InstancedMesh(model.body, prop ? mats.prop : coat ? mats.toy : mats.still, max); m.renderOrder = coat ? -4 : -2; m.castShadow = cast; if (cast) shadowPart(m); m.receiveShadow = receive; m.frustumCulled = false; m.instanceMatrix.setUsage(use);
    this.group = new THREE.Group(); this.group.add(m);
    if (model.ink) { model.ink.setAttribute('iFx', this.fx); const k = this.ink = new THREE.InstancedMesh(model.ink, prop ? mats.inkProp : mats.ink, max); k.instanceMatrix = m.instanceMatrix; k.frustumCulled = false; k.renderOrder = m.renderOrder; this.group.add(k); }
    this.end();
  }
  begin() { this.n = 0; }
  /** Returns the slot, or -1 when full. */
  add(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    if (this.n >= this.max) return -1;
    const i = this.n++; this.place(i, x, y, z, ry, rx, rz, sx, sy, sz); return i;
  }
  place(i, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    E.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E); P.set(x, y, z); SC.set(sx, sy, sz); M4.compose(P, Q, SC); M4.toArray(this.mesh.instanceMatrix.array, i * 16);
  }
  paint(i, c) { const a = this.col.array, k = i * 3; a[k] = c.r; a[k + 1] = c.g; a[k + 2] = c.b; }
  set(i, a, b, c, d) { const f = this.fx.array, k = i * 4; f[k] = a; f[k + 1] = b; f[k + 2] = c; f[k + 3] = d; }
  end() {
    this.mesh.count = this.n; if (this.ink) this.ink.count = this.n; this.group.visible = this.n > 0; if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = this.col.needsUpdate = this.fx.needsUpdate = true;
  }
  dispose() { this.mesh.dispose(); this.model.body.dispose(); if (this.model.ink) this.model.ink.dispose(); }
}

// ---------------------------------------------------------------- shared shapes
const BEVEL = 1.6;
/** Furthest-out wheel position whose arch still fits inside a body of length L. */
const axle = (L, wr) => L / 2 - BEVEL * 2 - wr - 1.8;
/** Car body: side profile with wheel arches, bonnet and boot, extruded across the width. */
function shellG(T, L, w, base, shoulder, wx, wr, hood = 0.82) {
  const b = BEVEL, x = L / 2 - b, y0 = base + b, y1 = shoulder - b, ar = wr + 1 + b, hy = y0 + (y1 - y0) * hood, s = new THREE.Shape();
  s.moveTo(-x + 1, y0);
  if (wr > 0) for (const c of [-wx, wx]) { const dy = Math.max(0, y0 - wr), hx = Math.sqrt(Math.max(1, ar * ar - dy * dy)); s.lineTo(c - hx, y0); s.absarc(c, wr, ar, Math.PI - Math.asin(dy / ar), Math.asin(dy / ar), true); }
  s.lineTo(x - 1, y0); s.quadraticCurveTo(x + 0.6, y0 + 1, x, hy - 2); s.quadraticCurveTo(x - 0.5, hy, x - 4, hy + 0.4);
  s.quadraticCurveTo(L * 0.22, y1 - 0.6, L * 0.12, y1); s.lineTo(-L * 0.3, y1); s.quadraticCurveTo(-x + 1, y1, -x, y1 - 3); s.quadraticCurveTo(-x - 0.5, y0 + 3, -x + 1, y0);
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: T.seg, curveSegments: 4 + T.seg });
  g.translate(0, 0, -(w - 2 * b) / 2); return toCreasedNormals(g, 0.8);
}
/** Tapered cabin: x0/x1 = rear/front at the base, narrower at the roof. */
function cabinG(T, x0, x1, w, y0, h, rake = 0.55) {
  const b = 1.6, s = new THREE.Shape(), r = h * rake;
  s.moveTo(x0 + b, y0); s.lineTo(x1 - b, y0); s.lineTo(x1 - b - r, y0 + h - b); s.lineTo(x0 + b + r * 0.55, y0 + h - b); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: T.seg });
  g.translate(0, 0, -(w - 2 * b) / 2); return toCreasedNormals(g, 0.7);
}
/** Tyre with printed tread and a printed alloy rim. side = +1 / -1: only the outside gets a rim. */
function wheel(k, x, r, z, w, side, rim = 'rim0') {
  const o = { hub: [x, r], kind: KIND.wheel, x, y: r, z, line: 0 }, seg = k.T.lite ? 12 : 12 + k.T.seg * 3; // the sides nobody can see are left out
  const pts = (k.T.lite ? [[0.6, -0.5], [1, -0.4], [1, 0.4], [0.7, 0.5], [0, 0.36]] : [[0.9, -0.5], [1, -0.34], [1, 0.34], [0.9, 0.5], [0.7, 0.5], [0.66, 0.34]]).map(([a, b]) => new THREE.Vector2(a * r, b * w));
  k.add(toCreasedNormals(new THREE.LatheGeometry(pts, seg), 0.7), 0x2b2636, S.rubber, { ...o, rx: side * Math.PI / 2, uv: k.T.lite ? undefined : 'tread' });
  k.add(new THREE.CircleGeometry(r * 0.69, seg), 0x8d93a6, S.rim, { ...o, z: z + side * w * 0.4, ry: side > 0 ? 0 : Math.PI, uv: rim });
}
/** Cartoon eyes looking along +X. Pupils follow the game through the shader. */
function eyes(k, x, y, r, gap = 1.15, lids = null) {
  for (const s of [-1, 1]) {
    k.ball(r, 0xffffff, S.eye, { x, y, z: s * r * gap, sx: 0.62, sy: 1.15, seg: 12, line: 0.8 });
    k.ball(r * 0.52, 0x1b1033, S.eye, { x: x + r * 0.44, y: y + 0.4, z: s * r * gap, sx: 0.5, seg: 9, line: 0, kind: KIND.pupil });
    k.ball(r * 0.17, 0xffffff, S.glow, { x: x + r * 0.68, y: y + r * 0.3, z: s * r * gap + r * 0.16, seg: 6, line: 0, kind: KIND.pupil });
    if (lids) k.add(new THREE.SphereGeometry(r * 1.1, 18, 6, 0, TAU, 0, Math.PI * 0.4), lids, S.paint, { x, y, z: s * r * gap, rz: 0.24, sx: 0.68, sy: 1.15, line: 0, kind: lids === 0xffffff ? KIND.paint : 0 });
  }
}
const PAINT = { kind: KIND.paint }, W = 0xffffff;

// ---------------------------------------------------------------- traffic (paint comes from iCol)
/** key -> builder. The renderer picks a key per vehicle. Solid bodies match the hitbox in shared/config.js. */
export const TRAFFIC = {
  car0: (T) => sedan(T, 0), car1: (T) => sedan(T, 1), car2: (T) => sedan(T, 2), truck, bus, bike, cart, tire,
};
export const trafficKey = (v) => (v.type === 'car' ? 'car' + v.id % 3 : v.type);

/** 0 = saloon, 1 = van, 2 = pickup */
function sedan(T, kind) {
  const k = new Kit(T, { ao: [12, 0.3] }), sp = C.vehicles.car, L = Math.round(sp.w * 0.94), D = Math.round(sp.h * 0.88), sh = 23, wx = axle(L, 7), more = !T.lite;
  for (const x of [-wx, wx]) for (const s of [-1, 1]) wheel(k, x, 7, s * (D / 2 - 2), 6, s, kind === 2 ? 'rim2' : 'rim' + kind);
  k.add(shellG(T, L, D, 4.5, sh, wx, 7, kind === 1 ? 0.92 : 0.8), W, S.paint, { ...PAINT, skin: { side: 'car-side' + kind, top: 'car-top' + kind, front: 'car-front', back: 'car-back' } });
  const [x0, x1, ch, rake] = [[-L * 0.34, L * 0.2, 14, 0.55], [-L * 0.47, L * 0.26, 20, 0.3], [-L * 0.06, L * 0.24, 14, 0.5]][kind];
  k.add(cabinG(T, x0, x1, D - 4, sh - 2, ch, rake), 0x5b86b8, S.glass, { line: 1, skin: { side: 'glass' + (kind & 1), front: 'glass-front', back: 'glass-back', depth: 0.62 } });
  const r = ch * rake, r0 = x0 + r * 0.55, r1 = x1 - r, rx = (r0 + r1) / 2;
  k.box(r1 - r0 + 1, 2.8, D - 5, W, S.paint, { ...PAINT, x: rx, y: sh + ch - 2.4, r: 1.3, line: 0.8, big: 1, skin: { top: kind ? 'roof1' : 'roof0' } });
  for (const s of [-1, 1]) {
    k.box(2.2, ch - 3, 1.2, W, S.paint, { ...PAINT, x: rx - 1, y: sh + ch / 2 - 2.5, z: s * (D / 2 - 2.7), r: 0.4, line: 0 });
    k.box(2.8, 3.2, 4, W, S.paint, { ...PAINT, x: x1 - 4, y: sh + 1.6, z: s * (D / 2 + 1), r: 1, line: 0.4 });
    if (more) { k.box(0.5, 2.4, 3, 0xbfe0ff, S.chrome, { x: x1 - 5.5, y: sh + 1.7, z: s * (D / 2 + 1), r: 0, line: 0 }); k.box(0.8, 5, 5, 0x1b1526, S.rubber, { x: -wx - 9, y: 4.6, z: s * (D / 2 - 2.6), r: 0, line: 0 }); } // mirror glass, mud flap
  }
  if (more) { k.tube(1.3, 1.3, 4, 0xe8ecf4, S.chrome, { x: -L / 2 - 1.2, y: 5, z: 8, rz: Math.PI / 2, seg: 8, line: 0.3 }); k.tube(0.25, 0.4, 13, 0x1b1033, S.trim, { x: r0 + 4, y: sh + ch + 5, z: 0, rz: 0.35, seg: 5, line: 0 }); }
  if (kind === 1) { // roof rack with somebody's whole life on it
    for (const s of [-1, 1]) k.box(L * 0.46, 1.1, 1.1, 0xe8ecf4, S.chrome, { x: -L * 0.12, y: sh + ch + 0.6, z: s * 10, r: 0, line: 0 }); if (more) for (const x of [-20, -8, 4]) k.box(1.1, 1.1, 21, 0xe8ecf4, S.chrome, { x, y: sh + ch + 0.6, r: 0, line: 0 });
    k.box(16, 6, 13, 0xc98a55, S.matte, { x: -L * 0.24, y: sh + ch + 4.4, z: -2, r: 1.4, line: 0.8 }); k.box(12, 4, 15, 0x3f8fd0, S.plastic, { x: L * 0.02, y: sh + ch + 3.2, r: 1.2, line: 0.8 }); if (more) { k.tube(2.4, 2.4, 17, 0xff7eb6, S.soft, { x: -L * 0.24, y: sh + ch + 9.4, z: -2, rx: Math.PI / 2, seg: 9, line: 0.6 }); for (const x of [-20, -13]) k.box(0.7, 6.6, 13.6, 0x3a2a20, S.matte, { x, y: sh + ch + 4.4, z: -2, r: 0, line: 0 }); }
  }
  if (kind === 2) { for (const [x, z, h, c] of [[-20, 5, 9, 0xd99b5c], [-13, -6, 7, 0xc98a4a], [-24, -6, 5, 0xe0aa6c]]) k.box(10, h, 10, c, S.matte, { x, y: sh + h / 2 - 1, z, r: 1, line: 0.8 }); if (more) { k.cone(3.4, 9, 0xff7a2a, S.plastic, { x: -12, y: sh + 4.5, z: 7, seg: 10, line: 0.5 }); k.tube(4.4, 4.4, 3, 0x24202e, S.rubber, { x: -25, y: sh + 3, z: 8, seg: 12, rx: 0.5, line: 0.5 }); for (const s of [-1, 1]) k.tube(0.8, 0.8, 14, 0xe8ecf4, S.chrome, { x: -5.4, y: sh + 6, z: s * 11, seg: 6, line: 0 }); k.tube(0.8, 0.8, 23, 0xe8ecf4, S.chrome, { x: -5.4, y: sh + 12.6, rx: Math.PI / 2, seg: 6, line: 0 }); } }
  ends(k, L, D, 15); eyes(k, L * (kind === 1 ? 0.27 : 0.2), sh + 7, 4.6);
  return k.bake();
}
/** Bumpers, number plates, headlamps and tail lamps shared by everything with a bonnet. */
function ends(k, L, D, y, low = 7) {
  for (const e of [-1, 1]) { k.box(2.4, 2.8, D - 3, 0xe8ecf4, S.chrome, { x: e * (L / 2 + 0.2), y: low, r: 1.1, line: 0.5 }); k.print(11, 3.5, 'plate0', W, S.print, { x: e * (L / 2 + 1.7), y: low + (e < 0 ? 4.4 : 0), ry: e * Math.PI / 2, kind: KIND.label }); }
  for (const s of [-1, 1]) {
    k.ball(3.1, 0xfff3b8, S.glow, { x: L / 2 - 0.2, y, z: s * (D / 2 - 5.5), sx: 0.5, seg: 9, line: 0.6, skin: k.T.lite ? null : { front: 'lens', depth: 1 } });
    k.box(1.6, 4, 6, 0xff1f45, S.lamp, { x: -L / 2 - 0.3, y, z: s * (D / 2 - 5.5), r: 0.6, line: 0.5, kind: KIND.tail, skin: { back: 'lamp', depth: 1 } });
  }
}
function truck(T) {
  const k = new Kit(T, { ao: [16, 0.3] }), sp = C.vehicles.truck, L = Math.round(sp.w * 0.94), D = Math.round(sp.h * 0.88), cx = -15, top = 61, more = !T.lite;
  for (const x of [-L / 2 + 18, -L / 2 + 40, L / 2 - 18]) for (const s of [-1, 1]) wheel(k, x, 10, s * (D / 2 - 2), 8, s, 'rim2');
  k.box(L - 6, 6, D - 10, 0x2a2440, S.trim, { y: 12, r: 1, line: 0 });
  k.box(L - 36, 46, D, 0xf7f4ff, S.plastic, { x: cx, y: 38, r: 2.4, big: 1, skin: { side: 'truck-side', back: 'truck-back' } });
  k.box(L - 36, 3, D + 0.9, W, S.paint, { ...PAINT, x: cx, y: 17.4, r: 1, line: 0 }); k.box(L - 38, 3, D - 3, W, S.paint, { ...PAINT, x: cx, y: top + 1, r: 1, line: 0.8, skin: { top: 'truck-top' } });
  for (const s of [-1, 1]) k.print(L - 46, 21.6, 'truck0', 0xf7f4ff, S.print, { x: cx, y: 39, z: s * (D / 2 + 0.3), ry: s > 0 ? 0 : Math.PI, kind: KIND.label });
  k.box(31, 38, D - 1, W, S.paint, { ...PAINT, x: L / 2 - 16, y: 27, r: 4, big: 1, skin: { side: 'cab-side', front: 'truck-front' } });
  k.box(4, 14, D - 7, 0x5b86b8, S.glass, { x: L / 2 - 1.2, y: 36, r: 1.6, line: 0.8, skin: { front: 'glass-front', depth: 1 } });
  for (const s of [-1, 1]) {
    k.print(14, 12, 'pax' + (s > 0 ? 1 : 2), 0x5b86b8, S.window, { x: L / 2 - 14, y: 37, z: s * (D / 2 - 0.3), ry: s > 0 ? 0 : Math.PI }); k.tube(1.6, 1.6, 26, 0xe8ecf4, S.chrome, { x: L / 2 - 33, y: 55, z: s * (D / 2 - 5), seg: 8, line: 0.5 });
    k.box(2.4, 7, 2.6, 0x2a2440, S.trim, { x: L / 2 - 3.4, y: 39, z: s * (D / 2 + 2.4), r: 0.8, line: 0.5 });
    if (more) { k.tube(4, 4, 15, 0xc8cede, S.chrome, { x: 9, y: 12, z: s * (D / 2 - 3.4), rz: Math.PI / 2, seg: 10, line: 0.5 }); k.box(1, 10, 9, 0x1b1526, S.rubber, { x: -L / 2 + 5, y: 8, z: s * (D / 2 - 4.4), r: 0, line: 0 }); for (const x of [-34, -6]) k.box(22, 1, 1, 0xd6dbe8, S.chrome, { x: x + 2, y: 9, z: s * (D / 2 + 0.2), r: 0, line: 0 }); }
  }
  k.box(7, 5, D - 10, 0xffc53a, S.lamp, { x: L / 2 - 16, y: 48, r: 1.8, line: 0.7 }); if (more) for (const z of [-12, -4, 4, 12]) k.ball(1.5, 0xfff3b8, S.glow, { x: L / 2 - 11.6, y: 48, z, seg: 6, line: 0 });
  ends(k, L, D, 19, 10); eyes(k, L / 2 + 0.6, 36.5, 4.9);
  return k.bake();
}
function bus(T) {
  const k = new Kit(T, { ao: [16, 0.3] }), sp = C.vehicles.bus, L = Math.round(sp.w * 0.94), D = Math.round(sp.h * 0.88), more = !T.lite;
  for (const x of [-L / 2 + 28, L / 2 - 26]) for (const s of [-1, 1]) wheel(k, x, 10, s * (D / 2 - 1), 8, s, 'rim2');
  k.box(L, 50, D, W, S.paint, { ...PAINT, y: 34, r: 5, big: 1, skin: { side: 'bus-side', front: 'bus-front', back: 'bus-back' } });
  k.box(L - 8, 4, D - 8, 0xf4f1fb, S.plastic, { y: 60, r: 1.6, line: 0.8, skin: { top: 'bus-top' } });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.print(16, 14, 'pax' + (i * 2 + (s > 0 ? 0 : 1)) % 3, 0x5b86b8, S.window, { x: -L / 2 + 20 + i * 19.5, y: 43.5, z: s * (D / 2 + 0.15), ry: s > 0 ? 0 : Math.PI });
  k.box(3, 20, D - 7, 0x5b86b8, S.glass, { x: L / 2 - 0.6, y: 43, r: 1.4, line: 0.8, skin: { front: 'glass-front', depth: 1 } });
  k.box(22, 6, 18, 0xdcd6f0, S.plastic, { x: 42, y: 64, r: 2, line: 0.8, skin: null }); if (more) for (let i = 0; i < 5; i++) k.box(1.2, 0.8, 14, 0x8f88b0, S.matte, { x: 34 + i * 4, y: 67.2, r: 0, line: 0 });
  for (const s of [-1, 1]) { k.box(1.4, 9, 1.4, 0x2a2440, S.trim, { x: L / 2 + 2.4, y: 50, z: s * (D / 2 - 1), rz: -0.5, r: 0, line: 0 }); k.box(2, 8, 4, 0x2a2440, S.trim, { x: L / 2 + 5, y: 46, z: s * (D / 2 + 0.6), r: 0.8, line: 0.5 }); }
  ends(k, L, D, 18, 10); eyes(k, L / 2 + 0.9, 45, 5.8);
  return k.bake();
}
function bike(T) {
  const k = new Kit(T), L = Math.round(C.vehicles.bike.w * 0.94), r = 7.5, more = !T.lite;
  for (const x of [-L / 2 + r, L / 2 - r]) { wheel(k, x, r, 0, 4.4, 1, 'rim1'); wheel(k, x, r, -0.1, 4.2, -1, 'rim1'); }
  k.box(L - 17, 7, 6, W, S.paint, { ...PAINT, y: 14, r: 2.6, rz: 0.06 }); k.box(11, 3, 7, 0x2a2440, S.trim, { x: -7, y: 19, r: 1.2, line: 0 });
  k.tube(0.9, 0.9, 14, 0xe8ecf4, S.chrome, { x: 13, y: 15, rz: 0.4, seg: 6, line: 0 }); k.tube(0.9, 0.9, 16, 0x2a2440, S.trim, { x: 10, y: 22, rx: Math.PI / 2, seg: 6, line: 0 });
  k.tube(1.3, 1.8, 14, 0xe8ecf4, S.chrome, { x: -11, y: 9, z: 4.4, rz: Math.PI / 2 - 0.1, seg: 7, line: 0 });
  if (more) { k.box(9, 6, 7, 0x8d93a6, S.chrome, { x: 1, y: 9, r: 1, line: 0 }); for (const s of [-1, 1]) { k.box(1, 2.6, 3.6, 0x2a2440, S.trim, { x: 10, y: 27, z: s * 8, r: 0, line: 0.3 }); k.tube(0.4, 0.4, 5, 0x2a2440, S.trim, { x: 10, y: 24.5, z: s * 7.6, seg: 5, line: 0 }); } }
  k.box(11, 11, 12, 0xff8a3d, S.plastic, { x: -14.5, y: 27, r: 1.2, line: 0.9, skin: { side: 'pizza', top: 'pizza', back: 'pizza' } });
  k.add(new THREE.CapsuleGeometry(6, 8, 3, 9), 0x3a3158, S.matte, { x: -2, y: 28, rz: -0.35 }); if (more) k.box(1.6, 12, 9, 0xffe14d, S.lamp, { x: -5.4, y: 30, rz: -0.35, r: 0, line: 0 });
  for (const s of [-1, 1]) { k.add(new THREE.CapsuleGeometry(2, 10, 2, 7), 0x3a3158, S.matte, { x: 4, y: 28, z: s * 5.5, rz: 1.1, line: 0 }); k.add(new THREE.CapsuleGeometry(2.4, 9, 2, 7), 0x2f4a86, S.matte, { x: 0, y: 17, z: s * 5, rz: 0.5, line: 0 }); if (more) { k.box(5.4, 2.6, 3, 0xffffff, S.plastic, { x: 3, y: 11, z: s * 5.4, r: 0.8, line: 0 }); k.ball(2, 0xffe14d, S.soft, { x: 9.4, y: 23.6, z: s * 5.8, seg: 6, line: 0 }); } }
  k.ball(7.6, W, S.paint, { ...PAINT, x: 1, y: 41, seg: 12 }); k.box(3, 5.5, 11, 0x1b1033, S.glass, { x: 6.8, y: 41, r: 1.4, line: 0 }); k.box(13, 0.8, 3, 0xffffff, S.paint, { x: 0, y: 48.4, r: 0, line: 0 });
  k.ball(2.2, 0xfff3b8, S.glow, { x: L / 2 - 4, y: 17, seg: 8, line: 0.5 }); k.box(1.6, 3, 4, 0xff1f45, S.lamp, { x: -L / 2 + 1, y: 17, r: 0.5, line: 0, kind: KIND.tail });
  return k.bake();
}
function cart(T) {
  const k = new Kit(T), L = Math.round(C.vehicles.cart.w * 0.94), D = Math.round(C.vehicles.cart.h * 0.88), wire = { r: 0, line: 0 };
  for (const x of [-10, 10]) for (const s of [-1, 1]) k.tube(3.4, 3.4, 2.4, 0x2a2440, S.rubber, { x, y: 3.4, z: s * 9, rx: Math.PI / 2, seg: 10, line: 0.6, kind: KIND.wheel, hub: [x, 3.4] });
  k.box(L - 4, 2, D - 5, 0xcfd5e6, S.chrome, { y: 9, r: 0.8, line: 0.6 }); k.box(L - 2, 2.4, D - 1, 0xe8ecf4, S.chrome, { y: 30, r: 1, line: 0.9 });
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box(1.1, 18, 1.1, 0xe8ecf4, S.chrome, { ...wire, x: -L / 2 + 4 + i * (L - 8) / 5, y: 21, z: s * (D / 2 - 2) });
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) k.box(1.1, 18, 1.1, 0xe8ecf4, S.chrome, { ...wire, x: s * (L / 2 - 2), y: 21, z: -D / 2 + 4 + i * (D - 8) / 3 });
  k.box(L - 6, 12, D - 6, 0x8f86b8, S.matte, { y: 17, r: 1, line: 0 });
  for (const [x, z, c, r] of [[-6, -5, 0xff5c5c, 5.5], [4, 5, 0xffb03a, 5.5], [5, -5, 0x7bd66b, 5], [-6, 5, 0xffe14d, 4.6]]) k.ball(r, c, S.plastic, { x, y: 28, z, seg: 9, line: 0.8 });
  k.box(2.6, 13, D - 6, 0xff3c8e, S.plastic, { x: -L / 2, y: 34, r: 1.1, line: 0.9 }); eyes(k, L / 2 - 0.4, 23, 3.9);
  return k.bake();
}
function tire(T) {
  const k = new Kit(T), r = C.vehicles.tire.w / 2 - 1, w = C.vehicles.tire.h - 4;
  wheel(k, 0, r, 0, w, 1); k.tube(r * 1.0, r * 1.0, w * 0.7, 0x24202e, S.rubber, { x: 0, y: r, rx: Math.PI / 2, seg: 18, kind: KIND.wheel, hub: [0, r] });
  const n = T.lite ? 8 : 14; for (let i = 0; i < n; i++) { const a = i * TAU / n; k.box(3.2, 2, w * 0.72, 0x3a3548, S.rubber, { x: Math.cos(a) * r, y: r + Math.sin(a) * r, rz: a + Math.PI / 2, r: 0, line: 0, kind: KIND.wheel, hub: [0, r] }); }
  return k.bake();
}

// ---------------------------------------------------------------- player cars
/** Built from the garage choices. Returns {body, ink, top, len}. */
export function playerCar(T, info) {
  const k = new Kit(T, { ao: [10, 0.28] }), car = info.car || 'taxi', B = 30;
  const d = { L: 46, h: 14, ride: 7, wr: 6.2 };
  if (car === 'monster') { d.ride = 16; d.wr = 13; } if (car === 'mini') { d.L = 41; d.wr = 5.8; } if (car === 'hotrod') { d.h = 11; d.L = 50; } if (car === 'bubble' || car === 'buggy') d.wr = 7.5;
  const L = d.L, shell = !['bubble', 'buggy', 'monster'].includes(car), wx = shell ? axle(L, d.wr) : L * 0.31, sh = d.ride + d.h, big = car === 'monster';
  for (const x of [-wx, wx]) for (const s of [-1, 1]) wheel(k, x, car === 'hotrod' && x < 0 ? d.wr + 1.4 : d.wr, s * (B / 2 + (big ? 3 : shell ? -1.2 : 1.5)), big ? 9 : 6, s, big ? 'rim2' : car === 'mini' ? 'rim1' : 'rim0');
  let roof, face, lampY = d.ride + d.h / 2 + 2, lampX = L / 2, lampZ = 10, deck = null;
  if (car === 'bubble') {
    k.ball(24, W, S.paint, { ...PAINT, y: d.ride + 12, sx: 1, sy: 0.56, sz: 0.72, seg: 18 });
    k.ball(15, 0x79aede, S.glass, { x: 2, y: d.ride + 22, seg: 16, sy: 0.95 }); k.tube(11.5, 12.5, 2.4, 0xe8ecf4, S.chrome, { x: 2, y: d.ride + 21, seg: 16, line: 0 });
    roof = d.ride + 36; face = [14.5, d.ride + 24]; lampX = 20.5; lampZ = 7; lampY = d.ride + 11;
  } else if (car === 'buggy') {
    k.box(L, 8, B - 6, W, S.paint, { ...PAINT, y: d.ride + 4, r: 3, big: 1 }); k.box(15, 6, B - 8, W, S.paint, { ...PAINT, x: L / 2 - 9, y: d.ride + 9, r: 2.6 });
    const bar = 0xe8ecf4; for (const s of [-1, 1]) { k.tube(1.4, 1.4, 27, bar, S.chrome, { x: -8, y: d.ride + 20, z: s * 11, seg: 7, line: 0.7 }); k.tube(1.4, 1.4, 27, bar, S.chrome, { x: 5, y: d.ride + 20, z: s * 11, rz: 0.42, seg: 7, line: 0.7 }); k.tube(1.4, 1.4, 15, bar, S.chrome, { x: -2, y: d.ride + 33, z: s * 11, rz: Math.PI / 2, seg: 7, line: 0.7 }); k.tube(1.4, 1.4, 16, bar, S.chrome, { x: -14, y: d.ride + 16, z: s * 11, rz: -0.7, seg: 7, line: 0.7 }); }
    k.tube(1.4, 1.4, 22, bar, S.chrome, { x: -8, y: d.ride + 33, rx: Math.PI / 2, seg: 7, line: 0.7 }); k.box(13, 11, 17, 0x2a2440, S.trim, { x: -7, y: d.ride + 12, r: 3 });
    k.box(9, 8, 14, 0xb9c0d4, S.chrome, { x: -L / 2 + 4, y: d.ride + 11, r: 2, line: 0.8 }); roof = d.ride + 34; face = [4, d.ride + 17]; lampY = d.ride + 9; lampZ = 7;
  } else {
    const ch = car === 'mini' ? 16 : 13, base = big ? d.ride - 1 : 4.5, x0 = -L * 0.36, x1 = L * (car === 'hotrod' ? 0.1 : 0.2), r = (ch + 1) * 0.55, r0 = x0 + r * 0.55, r1 = x1 - r;
    k.add(shellG(T, L, B, base, sh, wx, shell ? d.wr : 0, car === 'hotrod' ? 0.9 : 0.78), W, S.paint, { ...PAINT, skin: { side: car === 'mini' ? 'car-mini' : car === 'hotrod' ? 'car-hotrod' : 'car-taxi', top: 'car-topp', front: 'car-front', back: 'car-back' } });
    k.add(cabinG(T, x0, x1, B - 4, sh - 2, ch + 1), 0x5b86b8, S.glass, { line: 1, skin: { side: 'glass1', front: 'glass-front', back: 'glass-back', depth: 0.62 } });
    k.box(r1 - r0 + 1, 2.8, B - 5, W, S.paint, { ...PAINT, x: (r0 + r1) / 2, y: sh + ch - 0.6, r: 1.3, line: 0.8, big: 1, skin: { top: 'roof1' } });
    for (const s of [-1, 1]) {
      k.box(2.2, ch - 2, 1.6, W, S.paint, { ...PAINT, x: (r0 + r1) / 2 - 1, y: sh + ch / 2 - 2, z: s * (B / 2 - 2.6), r: 0.6, line: 0 });
      k.box(2.6, 3, 4, W, S.paint, { ...PAINT, x: x1 - 5, y: sh + 1.6, z: s * (B / 2 + 0.8), r: 1.1, line: 0.5 });
      k.box(0.5, 2, 2.8, 0xbfe0ff, S.chrome, { x: x1 - 6.5, y: sh + 1.7, z: s * (B / 2 + 0.9), r: 0, line: 0 });
      k.tube(1.5, 1.5, 4, 0xe8ecf4, S.chrome, { x: -L / 2 - 0.6, y: base + 1.4, z: s * 7.5, rz: Math.PI / 2, seg: 8, line: 0.4 });
    }
    for (const e of [-1, 1]) k.box(2.4, 2.8, B - 3, 0xe8ecf4, S.chrome, { x: e * (L / 2 + 0.2), y: base + 3.2, r: 1.1, line: 0.5 });
    k.print(13, 4.1, 'plate0', W, S.print, { x: -L / 2 - 0.6, y: base + 7.6, ry: -Math.PI / 2, kind: KIND.label }); k.print(10, 3.2, 'plate0', W, S.print, { x: L / 2 + 1.6, y: base + 3.2, ry: Math.PI / 2, kind: KIND.label });
    for (const x of [-7, 3]) k.box(0.6, 0.8, 11, 0x1b1033, S.trim, { x: x1 - 1.4 - (x > 0 ? 0.3 : 0), y: sh + 1.6, z: x, rx: 0.12, r: 0, line: 0 }); // wipers
    roof = sh + ch + 1.6; face = [x1 - 3.5, sh + 6.5]; deck = { sh, r0, r1, x1, x0, ch, y1: sh, hy: base + (sh - base) * (car === 'hotrod' ? 0.9 : 0.78) };
    if (car === 'mini') for (const s of [-1, 1]) k.box(L * 0.3, 0.6, 4.5, W, S.paint, { x: L * 0.31, y: sh - 1.4, z: s * 5, rz: -0.13, r: 0, line: 0 });
  }
  // paint job: printed on roof, bonnet and boot (bubble and buggy wear it as a band)
  const dec = info.decal && info.decal !== 'none' ? 'd-' + info.decal : null;
  if (dec && deck) {
    const q = { kind: KIND.paint }, tilt = -Math.atan2(deck.y1 - deck.hy - 1, L * 0.3), band = (x, y, len, a) => k.add(new THREE.PlaneGeometry(len, B - 7).rotateX(-Math.PI / 2), W, S.paint, { ...q, uv: dec, x, y, rz: a, line: 0 });
    band((deck.r0 + deck.r1) / 2, roof - 0.35, deck.r1 - deck.r0, 0); band(L * 0.31, (deck.y1 + deck.hy) / 2 + 0.9, L * 0.32, tilt); band(-L * 0.42, deck.sh + 0.15, L * 0.1, 0);
  } else if (dec) k.add(new THREE.PlaneGeometry(14, B - 10).rotateX(-Math.PI / 2), W, S.paint, { kind: KIND.paint, uv: dec, x: car === 'bubble' ? -17 : L / 2 - 9, y: car === 'bubble' ? d.ride + 21.6 : d.ride + 12.4, rz: car === 'bubble' ? 0.5 : 0, line: 0 });
  if (car === 'taxi') {
    k.box(8, 7, 18, 0xffcf1f, S.lamp, { x: -4, y: roof + 3, r: 2.4 }); for (const s of [-1, 1]) k.print(16, 5.6, 'TAXI', 0xffcf1f, S.lamp, { x: -4 + s * 4.15, y: roof + 3, ry: s * Math.PI / 2 });
    for (const s of [-1, 1]) k.print(L * 0.5, 3.2, 'belt', W, S.print, { x: -1, y: d.ride + d.h / 2 + 1.6, z: s * (B / 2 + 0.25), ry: s > 0 ? 0 : Math.PI }); roof += 7;
  }
  if (car === 'hotrod') { k.box(12, 9, 14, 0xd6dbe8, S.chrome, { x: L * 0.3, y: sh + 2, r: 2.4 }); k.box(9, 4, 9, 0xff3c3c, S.paint, { x: L * 0.3, y: sh + 8.6, r: 1.4, line: 0.8 }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.tube(1.3, 1.3, 8, 0xe8ecf4, S.chrome, { x: L * 0.2 + i * 4, y: d.ride + 5, z: s * (B / 2 + 1.5), rx: s * 0.7, seg: 7, line: 0.4 }); }
  if (big) { k.box(4, 5, B - 6, 0xffc53a, S.lamp, { x: 1, y: roof + 2, r: 1.8, line: 0.8 }); for (const x of [-wx, wx]) k.tube(2, 2, B, 0x2a2440, S.trim, { x, y: d.wr, rx: Math.PI / 2, seg: 8, line: 0 }); roof += 4; }
  if (car === 'disco') { k.add(new THREE.IcosahedronGeometry(9, 1), W, [0.14, 0.9, 0.5, 1], { x: -3, y: roof + 9, kind: KIND.rainbow }); k.tube(2.4, 3.4, 3, 0xe8ecf4, S.chrome, { x: -3, y: roof, seg: 9, line: 0 }); roof += 17; }
  for (const s of [-1, 1]) {
    k.ball(3.2, 0xfff3b8, S.glow, { x: lampX - 0.2, y: lampY, z: s * lampZ, sx: 0.5, seg: 10, line: 0.6, skin: { front: 'lens', depth: 1 } });
    k.box(1.6, 3.6, 6.4, 0xff1f45, S.lamp, { x: -(car === 'bubble' ? 21.5 : L / 2) - 0.2, y: lampY, z: s * lampZ, r: 0.7, line: 0.5, kind: KIND.tail, skin: { back: 'lamp', depth: 1 } });
  }
  eyes(k, face[0], face[1], 4.8, 1.12, W);
  // roof accessory
  const a = info.acc || 'none', x = -4, y = roof, col = { gold: 0xffc21a };
  if (a === 'crown') { k.tube(8.4, 7.6, 6, col.gold, S.gold, { x, y: y + 3, seg: 14 }); for (let i = 0; i < 5; i++) { const q = i * TAU / 5; k.cone(2.6, 7, col.gold, S.gold, { x: x + Math.cos(q) * 7, y: y + 9, z: Math.sin(q) * 7, seg: 6, line: 0.8 }); k.ball(1.5, 0xff3c8e, S.lamp, { x: x + Math.cos(q) * 7, y: y + 13, z: Math.sin(q) * 7, seg: 6, line: 0 }); } }
  if (a === 'cone') { k.box(17, 2, 17, 0xff7a2a, S.plastic, { x, y: y + 1, r: 0.8 }); k.cone(7.6, 21, 0xff7a2a, S.plastic, { x, y: y + 12, seg: 14 }); k.tube(4, 5.4, 4, 0xffffff, S.plastic, { x, y: y + 12, seg: 14, line: 0 }); }
  if (a === 'duck') { k.ball(8, 0xffdc3a, S.plastic, { x, y: y + 6.5, sx: 1.2, sy: 0.9 }); k.ball(5.6, 0xffdc3a, S.plastic, { x: x + 5, y: y + 15 }); k.box(5, 2, 4.4, 0xff7a2a, S.plastic, { x: x + 11, y: y + 14, r: 0.8, line: 0.6 }); for (const s of [-1, 1]) k.ball(1, 0x1b1033, S.eye, { x: x + 9, y: y + 16.6, z: s * 2.8, seg: 6, line: 0 }); k.cone(3, 6, 0xffdc3a, S.plastic, { x: x - 9, y: y + 9, rz: 0.9, seg: 7, line: 0.7 }); }
  if (a === 'antenna') { k.tube(0.6, 0.8, 26, 0x2a2440, S.trim, { x: -10, y: y + 12, z: 8, seg: 6, line: 0 }); k.ball(3.6, 0xff3c8e, S.lamp, { x: -10, y: y + 26, z: 8, line: 0.8 }); }
  if (a === 'spoiler') { for (const s of [-1, 1]) k.box(3, 10, 2, 0x2a2440, S.trim, { x: -L / 2 + 4, y: sh + 4, z: s * 9, r: 0.6, line: 0.5 }); k.box(9, 2.6, B + 6, W, S.paint, { ...PAINT, x: -L / 2 + 3, y: sh + 10, r: 1.2, rz: 0.12 }); }
  if (a === 'flag') { k.tube(0.8, 0.9, 34, 0xffffff, S.chrome, { x: -10, y: y + 15, z: -9, seg: 6, line: 0 }); const g = new THREE.PlaneGeometry(20, 13, 6, 1), back = g.clone(); back.index.array.reverse(); for (const f of [g, back]) k.add(f, W, S.soft, { x: -20, y: y + 25, z: -9, uv: 'flag', kind: KIND.flag, hub: [-10, 0], line: 0 }); }
  if (a === 'propeller') { k.ball(8, 0xff3c8e, S.plastic, { x, y: y + 1, sy: 0.6 }); k.tube(1, 1, 7, 0xffffff, S.chrome, { x, y: y + 7, seg: 6, line: 0 }); for (const q of [0, Math.PI / 2]) k.box(30, 1.2, 4.4, q ? 0x3ce0ff : 0xffe14d, S.plastic, { x, y: y + 10, ry: q, r: 0.5, line: 0.6, kind: KIND.rotor, hub: [x, 0] }); }
  if (a === 'dice') for (const s of [-1, 1]) { k.box(7.5, 7.5, 7.5, 0xffffff, S.plastic, { x: -L / 2 - 1, y: sh + 5 - (s > 0 ? 2 : 0), z: s * 4.6, rx: s * 0.4, ry: 0.5, r: 1.4, line: 0.8 }); k.ball(1.2, 0xff3c8e, S.black, { x: -L / 2 - 4.8, y: sh + 5 - (s > 0 ? 2 : 0), z: s * 4.6, seg: 6, line: 0 }); }
  const m = k.bake(); m.top = roof + (a === 'none' || a === 'spoiler' || a === 'dice' ? 3 : a === 'flag' || a === 'antenna' ? 32 : 24); m.len = L; m.tail = car === 'bubble' ? 21 : L / 2; return m;
}

// ---------------------------------------------------------------- pickups and props (drawn with the "prop" material)
export const PROPS = {
  coin(T) { const k = new Kit(T, { line: 1 }); k.tube(9, 9, 3, 0xffc61f, S.gold, { rx: Math.PI / 2, seg: 18 }); k.tube(6.4, 6.4, 3.7, 0xffdf55, S.gold, { rx: Math.PI / 2, seg: 16, line: 0 }); k.box(2.6, 7, 4.3, 0xe89a00, S.gold, { r: 0, line: 0 }); return k.bake(); },
  star(T) {
    const k = new Kit(T), s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 7.4 : 16, a = i / 10 * TAU + Math.PI / 2; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 4, bevelEnabled: true, bevelSize: 1.6, bevelThickness: 2, bevelSegments: 2 }).center(); k.add(g, 0xffd21f, [0.25, 0.5, 0.35, 1]);
    for (const e of [-1, 1]) for (const q of [-1, 1]) k.ball(1.5, 0x1b1033, S.eye, { x: q * 3.4, y: 1.5, z: e * 4, sy: 1.5, seg: 6, line: 0 }); return k.bake();
  },
  box(T) {
    const k = new Kit(T), s = 26, o = { kind: KIND.rainbow }; k.box(s, s, s, W, S.plastic, { ...o, r: 4, big: 1 });
    for (let i = 0; i < 4; i++) k.print(20, 20, '?', W, S.plastic, { ...o, x: Math.sin(i * Math.PI / 2) * (s / 2 + 0.25), z: Math.cos(i * Math.PI / 2) * (s / 2 + 0.25), ry: i * Math.PI / 2 });
    return k.bake();
  },
  cone(T) { const k = new Kit(T); k.box(21, 3, 21, 0xff7a2a, S.plastic, { y: 1.5, r: 1 }); k.cone(9, 27, 0xff7a2a, S.plastic, { y: 16, seg: 14 }); k.tube(5.2, 6.8, 5, 0xffffff, S.lamp, { y: 15, seg: 14, line: 0 }); return k.bake(); },
  arrow(T) { const k = new Kit(T, { line: 1 }), s = new THREE.Shape(); [[-3.6, 0], [3.6, 0], [3.6, 9], [9.5, 9], [0, 20], [-9.5, 9], [-3.6, 9]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); k.add(new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }), 0xf2fff4, [0.4, 0, 0.6, 0.4], { z: -1.5, rx: -0.3 }); return k.bake(); },
  pad(T) { const r = C.pads.radius, k = new Kit(T, { line: 0 }); k.tube(r + 3, r + 6, 4, 0x2a2440, S.trim, { y: 2, seg: 24 }); k.tube(r, r + 1, 4, 0x1fc46a, S.plastic, { y: 5, seg: 24 }); k.tube(r * 0.72, r * 0.8, 2.4, 0x8dffa6, S.lamp, { y: 7.4, seg: 22 }); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; k.box(4, 2, 4, 0xffd23f, S.lamp, { x: Math.cos(a) * (r + 2.4), y: 4.6, z: Math.sin(a) * (r + 2.4), ry: -a, r: 0.5 }); } return k.bake(); },
  /** v = 0 cap and team shirt, 1 bobble hat and backpack, 2 headphones */
  fan(T, v = 0) {
    const k = new Kit(T, { line: 0, ao: [12, 0.35] }), n = T.lite ? 0 : 1, ARM = (s) => ({ kind: KIND.arm, hub: [s, 0] });
    k.add(new THREE.CapsuleGeometry(8.6, 12, 2 + n, 8 + n * 3), W, S.soft, { ...PAINT, y: 17, skin: { face: 'fan-front' + v, rear: 'fan-back' + v } });
    for (const s of [-1, 1]) {
      k.add(new THREE.CapsuleGeometry(2.2, 7, 1, 5 + n), W, S.soft, { ...ARM(s), x: s * 10, y: 20, z: 4, rz: s * 1.1, rx: 0.9 }); k.ball(2.9, W, S.soft, { ...ARM(s), x: s * 13, y: 22.4, z: 8, seg: 6, sy: 0.6 }); // palms up
      k.ball(3.5, 0xffffff, S.eye, { x: s * 3.7, y: 24, z: 7.3, seg: 7 + n }); k.ball(1.8, 0x1b1033, S.eye, { x: s * 3.5, y: 23.8, z: 10, seg: 5 + n });
      if (n) { k.ball(3, 0x3a2f63, S.plastic, { x: s * 4, y: 2, z: 2, seg: 5, sy: 0.7, sz: 1.5 }); k.ball(0.6, 0xffffff, S.glow, { x: s * 3.5 + 0.7, y: 24.7, z: 11.6, seg: 4 }); }
    }
    if (v === 0) { k.add(new THREE.SphereGeometry(8.9, 10, 4, 0, TAU, 0, Math.PI * 0.42), 0xff3c8e, S.soft, { y: 23.6 }); k.box(12, 1.2, 8, 0xff3c8e, S.soft, { y: 28.2, z: 9, rx: 0.18, r: 0 }); if (n) k.ball(1.2, 0xffffff, S.soft, { y: 32.6, seg: 5 }); }
    if (v === 1) { k.add(new THREE.SphereGeometry(9.1, 10, 4, 0, TAU, 0, Math.PI * 0.4), 0x3f8fff, S.soft, { y: 23.6 }); k.tube(9.1, 9.1, 3, 0xffffff, S.soft, { y: 27, seg: 12 }); k.ball(3, 0xffffff, S.soft, { y: 34, seg: 7 }); }
    if (v === 2) { k.add(new THREE.TorusGeometry(9.6, 1.2, 4 + n, 10, Math.PI), 0x2a2440, S.trim, { y: 24 }); for (const s of [-1, 1]) k.ball(3.2, 0xffd21f, S.plastic, { x: s * 9.6, y: 23, seg: 8, sx: 0.6 }); }
    return k.bake();
  },
  sign(T) { const k = new Kit(T, { line: 0.8 }); k.box(48, 24, 2, 0xffffff, S.plastic, { y: 22, r: 0.8 }); for (const e of [0, Math.PI]) k.print(46, 22.3, 'sign0', W, S.print, { y: 22, z: e ? -1.2 : 1.2, ry: e, kind: KIND.label }); k.tube(1, 1, 24, 0x9a6a4a, S.matte, { y: 0, z: -1, seg: 6, line: 0 }); return k.bake(); },
  /** A baby monkey that will not let go of its plush toy. */
  monkey(T) {
    const k = new Kit(T, { line: 0.7, ao: [12, 0.3] }), fur = 0xa8693e, skin = 0xffd9b0; k.ball(9, fur, S.soft, { y: 9, sy: 1.1, seg: 11 }); k.ball(9.6, fur, S.soft, { y: 25, sy: 0.92, seg: 12 }); k.ball(7.4, skin, S.soft, { y: 23.6, z: 3.6, sy: 0.82, seg: 11, line: 0 });
    for (const s of [-1, 1]) { k.ball(3.6, skin, S.soft, { x: s * 9.6, y: 26, sz: 0.5, seg: 8 }); k.ball(2.5, 0xffffff, S.eye, { x: s * 3.4, y: 25.6, z: 9.2, seg: 8, line: 0.4 }); k.ball(1.4, 0x1b1033, S.eye, { x: s * 3, y: 25.2, z: 11.1, seg: 7, line: 0 }); k.add(new THREE.CapsuleGeometry(2.1, 9, 2, 7), fur, S.soft, { x: s * 7.4, y: 12, z: 6, rz: s * 0.9, rx: 0.7 }); k.ball(3, fur, S.soft, { x: s * 5, y: 2.4, z: 5, seg: 7 }); k.ball(1.9, 0xff9ecb, S.soft, { x: s * 3.6, y: 17.4, z: 10, seg: 6, line: 0.4 }); }
    k.box(3.4, 0.9, 1, 0x1b1033, S.black, { y: 20.2, z: 10.2, r: 0, line: 0 }); k.ball(5.4, 0xff9ecb, S.soft, { y: 12, z: 10, seg: 10 }); for (const s of [-1, 1]) k.ball(0.7, 0x1b1033, S.eye, { x: s * 1.8, y: 13.4, z: 14.9, seg: 5, line: 0 }); k.add(new THREE.TorusGeometry(6, 1.3, 5, 10, Math.PI * 1.3), fur, S.soft, { x: -9, y: 9, z: -7, ry: 1.2, line: 0.5 });
    return k.bake();
  },
  /** Walks toward the mountains. Will not explain. */
  penguin(T) {
    const k = new Kit(T, { line: 0.7, ao: [10, 0.25] }), b = 0x2b2350; k.ball(8, b, S.soft, { y: 11, sy: 1.35, seg: 11 }); k.ball(6.8, 0xffffff, S.soft, { y: 10, z: 2.4, sy: 1.25, seg: 10, line: 0 }); k.ball(6, b, S.soft, { y: 25, seg: 10 }); k.cone(1.7, 4.6, 0xff9d2e, S.plastic, { y: 24.4, z: 7, rx: Math.PI / 2, seg: 6, line: 0.4 });
    for (const s of [-1, 1]) { k.ball(1.9, 0xffffff, S.eye, { x: s * 2.6, y: 26.4, z: 4.8, seg: 7, line: 0 }); k.ball(1, 0x1b1033, S.eye, { x: s * 2.5, y: 26.4, z: 6.3, seg: 6, line: 0 }); k.ball(4, b, S.soft, { x: s * 8.2, y: 12, sx: 0.35, sy: 1.7, rz: s * 0.25, seg: 7 }); k.ball(3, 0xff9d2e, S.plastic, { x: s * 3.6, y: 1.3, z: 2.4, sy: 0.4, sz: 1.4, seg: 7, line: 0.4 }); }
    return k.bake();
  },
  pigeon(T) { const k = new Kit(T, { line: 0.5 }), g = 0x8f97b5; k.ball(4, g, S.soft, { y: 4.6, sx: 0.9, sy: 0.85, sz: 1.4, seg: 7 }); k.ball(2.3, 0x6a7296, S.soft, { y: 8.6, z: 4, seg: 6 }); k.cone(0.7, 2, 0xffb13c, S.plastic, { y: 8.3, z: 6.8, rx: Math.PI / 2, seg: 4, line: 0 }); k.box(4, 0.8, 5, 0x5b6284, S.soft, { y: 5, z: -6.4, rx: 0.25, r: 0, line: 0 }); for (const s of [-1, 1]) { k.ball(0.5, 0xff7a2a, S.eye, { x: s * 1.9, y: 9, z: 4.9, seg: 4, line: 0 }); k.box(0.5, 2.6, 0.5, 0xff6f6f, S.matte, { x: s * 1.3, y: 1.3, r: 0, line: 0 }); } return k.bake(); },
  /** What grows on the island. Low enough to drive over. */
  tuft(T, theme) {
    const k = new Kit(T, { line: 0, ao: [5, 0.45] }), n = T.lite ? 4 : 8, pal = { city: [0x3fbf63, 0x79e08c], desert: [0xb9a25a, 0xd9c27a], snow: [0xe8f2ff, 0xbcd6ff], neon: [0xff3cac, 0x00e5ff], beach: [0x7fd06a, 0xe8d28a] }[theme] || [0x3fbf63, 0x79e08c], surf = theme === 'neon' ? S.glow : S.soft;
    for (let i = 0; i < n; i++) { const a = i * 2.4, d = 1 + (i % 4) * 1.3, h = 5 + (i * 37 % 5); k.add(new THREE.ConeGeometry(0.95, h, 3), pal[i & 1], surf, { x: Math.cos(a) * d, y: h / 2 - 0.4, z: Math.sin(a) * d, rz: -Math.cos(a) * 0.4, rx: Math.sin(a) * 0.4 }); } return k.bake();
  },
  flower(T) { const k = new Kit(T, { line: 0 }); k.box(0.7, 6, 0.7, 0x3fae5a, S.soft, { y: 3, r: 0 }); for (let i = 0; i < 5; i++) { const a = i * TAU / 5; k.ball(1.9, W, S.soft, { ...PAINT, x: Math.cos(a) * 2.1, y: 7, z: Math.sin(a) * 2.1, sy: 0.45, seg: 5 }); } k.ball(1.4, 0xffd21f, S.soft, { y: 7.5, seg: 5 }); return k.bake(); },
  balloon(T) { const k = new Kit(T, { line: 0.9 }); k.ball(11, W, [0.16, 0, 0.12, 1], { ...PAINT, sy: 1.18, seg: 12 }); k.cone(2.4, 3, W, S.plastic, { ...PAINT, y: -14, seg: 6, line: 0 }); return k.bake(); },
  lamp(T, night) {
    const k = new Kit(T, { line: 0.6, ao: [20, 0.3] }), m = 0x3a3358; k.tube(3.6, 5, 7, m, S.trim, { y: 3.5, seg: 10 }); k.tube(1.7, 2.3, 84, m, S.trim, { y: 44, seg: 8 }); k.tube(1.4, 1.4, 17, m, S.trim, { x: 7, y: 86, rz: Math.PI / 2 - 0.2, seg: 7 });
    k.tube(3, 7, 5, m, S.trim, { x: 14, y: 86, seg: 10 }); k.ball(4.6, night ? 0xfff0b0 : 0xfffbe8, night ? S.glow : S.plastic, { x: 14, y: 83, seg: 9, line: 0 }); return k.bake();
  },
  cloud(T) { const k = new Kit(T, { line: 0 }); for (const [x, y, z, r] of [[0, 0, 0, 60], [55, -8, 10, 44], [-58, -10, 5, 46], [22, 24, -12, 44], [-26, 20, 8, 40], [96, -18, 0, 26], [-98, -20, 6, 28]]) k.add(new THREE.IcosahedronGeometry(r, 1), W, S.soft, { ...PAINT, x, y, z, sy: 0.72 }); return k.bake(); },
};
/** Two trees per world. tint(c) pushes a colour toward the horizon. */
export function trees(T, theme, tint) {
  const mk = (f) => { const k = new Kit(T, { line: theme === 'neon' ? 0 : 0.7, ao: [30, 0.35] }); f(k); return k.bake(); }, leaf = (k, r, c, o) => k.add(new THREE.IcosahedronGeometry(r, 1), tint(c), S.soft, o);
  if (theme === 'desert') return [
    mk((k) => { const g = tint(0x3f9e58); k.add(new THREE.CapsuleGeometry(8, 52, 3, 9), g, S.matte, { y: 32 }); for (const s of [-1, 1]) { k.add(new THREE.CapsuleGeometry(4.6, 9, 3, 8), g, S.matte, { x: s * 11, y: 30 + s * 4, rz: Math.PI / 2 }); k.add(new THREE.CapsuleGeometry(4.6, 15, 3, 8), g, S.matte, { x: s * 17, y: 40 + s * 4 }); } k.ball(4.4, 0xff5ca8, S.soft, { y: 67, seg: 7, line: 0 }); }),
    mk((k) => { for (const [x, z, r, c] of [[0, 0, 19, 0xc98256], [21, 6, 12, 0xb5714a], [-17, 8, 10, 0xd99768]]) k.add(new THREE.DodecahedronGeometry(r, 0), tint(c), S.matte, { x, y: r * 0.55, z, sy: 0.85, ry: x }); k.ball(8, tint(0x5fae62), S.matte, { x: -30, y: 6, seg: 8 }); }),
  ];
  if (theme === 'beach') return [
    mk((k) => { let x = 0; for (let i = 0; i < 6; i++) { x = Math.pow(i / 5, 2) * 13; k.tube(4.4 - i * 0.3, 5.2 - i * 0.3, 16, tint(i % 2 ? 0xb88455 : 0xa77447), S.matte, { x, y: 7 + i * 14.5, rz: -0.06 * i, seg: 8, line: i ? 0.5 : 0.7 }); } for (let i = 0; i < 7; i++) { const a = i * TAU / 7; for (const [r, y, q, w] of [[13, 91, 0.12, 13], [31, 85, 0.62, 10]]) k.box(23, 1.6, w, tint(0x35bf62), S.soft, { x: x + Math.cos(a) * r, y, z: Math.sin(a) * r, ry: -a, rz: -q, r: 0.7, line: 0.5 }); } for (let i = 0; i < 3; i++) k.ball(4.2, 0x7a4a2a, S.matte, { x: x + Math.cos(i * 2.1) * 6, y: 84, z: Math.sin(i * 2.1) * 6, seg: 7, line: 0 }); }),
    mk((k) => { k.tube(1.6, 1.6, 58, 0xffffff, S.plastic, { y: 29, seg: 7 }); for (let i = 0; i < 8; i++) { const g = new THREE.ConeGeometry(36, 17, 1, 1, false, i * TAU / 8, TAU / 8); k.add(g, i % 2 ? 0xff4f7e : 0xffffff, S.soft, { y: 60, line: 0 }); } k.box(34, 3, 13, 0x3ce0ff, S.soft, { x: 26, y: 5, r: 1.2 }); }),
  ];
  if (theme === 'neon') return [
    mk((k) => { k.tube(2.4, 3.4, 34, 0x3a2470, S.trim, { y: 17, seg: 7 }); for (const [r, y] of [[24, 46], [18, 66], [11, 83]]) k.add(new THREE.ConeGeometry(r, 26, 6), 0xff3cac, [0.3, 0.2, 0.42, 1], { y }); }),
    mk((k) => { k.tube(2.4, 3.4, 40, 0x3a2470, S.trim, { y: 20, seg: 7 }); k.add(new THREE.OctahedronGeometry(23, 0), 0x00d9ff, [0.2, 0.3, 0.38, 1], { y: 62, sy: 1.35 }); }),
  ];
  if (theme === 'snow') return [0, 1].map((v) => mk((k) => { k.tube(4, 6, 22, tint(0x8a6248), S.matte, { y: 11, seg: 8 }); const n = v ? 3 : 4; for (let i = 0; i < n; i++) { const r = 30 - i * (22 / n), y = 32 + i * 19; k.cone(r, 30, tint(0x2f8f78), S.matte, { y, seg: 9 }); k.cone(r * 0.82, 19, 0xffffff, [0.6, 0, 0.12, 0], { y: y + 7.2, seg: 9, line: 0 }); } }));
  return [
    mk((k) => { k.tube(4, 6, 34, tint(0x8f6547), S.matte, { y: 17, seg: 8 }); leaf(k, 24, 0x43b863, { y: 54 }); leaf(k, 17, 0x57cf74, { x: 13, y: 66, z: 6 }); leaf(k, 16, 0x3aa858, { x: -14, y: 60, z: -4 }); leaf(k, 13, 0x6ee08a, { x: -2, y: 76, z: 4 }); }),
    mk((k) => { k.tube(3.4, 5, 30, tint(0x8f6547), S.matte, { y: 15, seg: 8 }); leaf(k, 19, 0x36b37a, { y: 48, sy: 1.5 }); leaf(k, 13, 0x4fd192, { y: 70, sy: 1.4 }); k.ball(3, 0xff6f6f, S.soft, { x: 13, y: 50, z: 12, seg: 6, line: 0 }); k.ball(3, 0xff6f6f, S.soft, { x: -9, y: 60, z: 13, seg: 6, line: 0 }); }),
  ];
}
