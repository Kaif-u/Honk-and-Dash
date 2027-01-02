/*
 * Effects for the 3D world. Each class is one draw call and allocates nothing while playing.
 *   Quads      soft contact shadows and glows (rebuilt each frame, or once for things that never move)
 *   Particles  a fixed pool; the CPU writes a particle once, the vertex shader moves it for the rest of its life
 *   Weather    rain with splashes, or snow, entirely in the shader
 */
import * as THREE from 'three';

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), QI = [0, 1, 2, 0, 2, 3];
function quadGeo() { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3)); g.setIndex(QI); g.instanceCount = 0; return g; }
const attr = (g, name, n, size, usage = THREE.DynamicDrawUsage) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(usage); g.setAttribute(name, a); return a; };
/** Premultiplied output: alpha 0 with colour adds light, alpha 1 covers. One blend mode does both. */
const BLEND = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const COLORS = new Map();
/** '#rrggbb', 0xrrggbb or 'rgba(…)' -> cached linear colour. */
export function col(c) { let v = COLORS.get(c); if (!v) { v = new THREE.Color(typeof c === 'string' ? c.replace(/rgba\(([^,]+,[^,]+,[^,]+),[^)]+\)/, 'rgb($1)') : c); COLORS.set(c, v); } return v; }

export class Quads {
  /** shadow = dark, soft-edged and slightly square, to sit under wheels; otherwise additive light. */
  constructor(max, shadow) {
    this.max = max; this.n = 0;
    const g = this.g = quadGeo();
    this.p = attr(g, 'aP', max, 4); this.s = attr(g, 'aSz', max, 3); this.c = attr(g, 'aC', max, 3);
    this.m = new THREE.ShaderMaterial({
      ...BLEND, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: /* glsl */`attribute vec4 aP; attribute vec3 aSz; attribute vec3 aC; varying vec2 vQ; varying vec4 vC;
        void main() { vQ = position.xy; vC = vec4(pow(aC, vec3(0.4545)), aP.w); vec3 w = aP.xyz; vec4 mv;
          if (aSz.z > 0.5) { mv = viewMatrix * vec4(w + vec3(position.x * aSz.x, 0.0, -position.y * aSz.y), 1.0); }
          else { mv = viewMatrix * vec4(w, 1.0); mv.xy += position.xy * aSz.xy; mv.z += 6.0; }
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: shadow
        ? /* glsl */`varying vec2 vQ; varying vec4 vC; void main() { vec2 q = vQ * vQ; float a = (1.0 - smoothstep(0.38, 1.0, pow(dot(q, q), 0.25))) * vC.a; gl_FragColor = vec4(vC.rgb * a, a); }`
        : /* glsl */`varying vec2 vQ; varying vec4 vC; void main() { float d = 1.0 - length(vQ); if (d <= 0.0) discard; float a = (d * d * 0.7 + pow(d, 6.0) * 0.5) * vC.a; gl_FragColor = vec4(vC.rgb * a, 0.0); }`,
    });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = shadow ? 1 : 6; this.mesh.matrixAutoUpdate = false;
  }
  begin() { this.n = 0; }
  /** flat = lying on the ground, otherwise facing the camera. w, h are half sizes. */
  add(x, y, z, w, h, c, alpha, flat) {
    if (this.n >= this.max || alpha <= 0.004) return;
    const i = this.n++, P = this.p.array, S = this.s.array, K = this.c.array, a = i * 4, b = i * 3;
    P[a] = x; P[a + 1] = y; P[a + 2] = z; P[a + 3] = alpha; S[b] = w; S[b + 1] = h; S[b + 2] = flat ? 1 : 0; K[b] = c.r; K[b + 1] = c.g; K[b + 2] = c.b;
  }
  end() {
    const n = this.n; this.g.instanceCount = n; this.mesh.visible = n > 0; if (!n) return;
    for (const a of [this.p, this.s, this.c]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
  dispose() { this.g.dispose(); this.m.dispose(); }
}

export const FX = { puff: 0, dot: 1, confetti: 2, star: 3, heart: 4, ring: 5, bubble: 6, streak: 7 };
export class Particles {
  constructor(max) {
    this.max = max; this.i = 0; this.lo = max; this.hi = 0; this.t = 0;
    const g = this.g = quadGeo(); g.instanceCount = max;
    this.a = attr(g, 'aA', max, 4); this.b = attr(g, 'aB', max, 4); this.c = attr(g, 'aC', max, 4); this.d = attr(g, 'aD', max, 4);
    this.a.array.fill(-1e4); this.uT = { value: 0 };
    this.m = new THREE.ShaderMaterial({
      ...BLEND, uniforms: { uT: this.uT },
      // aA: position, birth · aB: velocity, life · aC: colour, kind · aD: size, growth, gravity, spin
      vertexShader: /* glsl */`attribute vec4 aA, aB, aC, aD; uniform float uT; varying vec2 vQ; varying vec4 vC; varying float vK; varying float vF;
        void main() {
          float age = uT - aA.w, f = age / aB.w; vK = aC.w; vF = f; vQ = position.xy;
          if (age < 0.0 || f >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec4(0.0); return; }
          bool ring = abs(vK - 5.0) < 0.5; float drag = ring ? 0.0 : 2.2, k = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
          vec3 p = aA.xyz + aB.xyz * k; p.y += 0.5 * aD.z * age * age; if (!ring) p.y = max(p.y, 1.5);
          float s = aD.x + aD.y * (ring ? 1.0 - pow(1.0 - f, 2.5) : age), fade = 1.0 - f * f;
          vC = vec4(pow(aC.rgb, vec3(0.4545)), fade); vec4 mv;
          if (ring) mv = viewMatrix * vec4(p + vec3(position.x, 0.0, position.y) * s, 1.0);
          else {
            mv = viewMatrix * vec4(p, 1.0); vec2 q = position.xy;
            if (abs(vK - 2.0) < 0.5) { q.y *= 0.55 * abs(cos(age * aD.w * 1.7)) + 0.08; }
            if (abs(vK - 7.0) < 0.5) { vec3 v = mat3(viewMatrix) * (aB.xyz * exp(-drag * age)); vec2 d = normalize(v.xy + vec2(1e-4)); q = d * q.x * s * 3.4 + vec2(-d.y, d.x) * q.y * s * 0.45; mv.xy += q; }
            else { float a = aD.w * age, c = cos(a), n = sin(a); mv.xy += mat2(c, n, -n, c) * q * s; }
          }
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`varying vec2 vQ; varying vec4 vC; varying float vK; varying float vF;
        void main() { float d = length(vQ), a = 1.0, add = 0.0; vec3 c = vC.rgb;
          if (vK < 0.5) { a = smoothstep(1.0, 0.35, d) * 0.55; c *= 0.92 + 0.16 * vQ.y; }
          else if (vK < 1.5) { a = smoothstep(1.0, 0.2, d); add = 0.75; }
          else if (vK < 2.5) { a = 1.0; c *= 0.85 + 0.3 * step(0.0, vQ.x + vQ.y); }
          else if (vK < 3.5) { vec2 q = abs(vQ); a = smoothstep(0.34, 0.2, pow(q.x + 0.001, 0.5) * pow(q.y + 0.001, 0.5) + d * 0.18); add = 0.6; }
          else if (vK < 4.5) { vec2 q = vQ * 1.25; q.y += 0.15; float h = pow(q.x * q.x + q.y * q.y - 0.45, 3.0) - q.x * q.x * q.y * q.y * q.y; a = h < 0.0 ? 1.0 : 0.0; }
          else if (vK < 5.5) { float w = mix(0.16, 0.05, vF); a = smoothstep(w, w * 0.35, abs(d - (1.0 - w))); add = 0.45; }
          else if (vK < 6.5) { a = d > 1.0 ? 0.0 : 0.12 + smoothstep(0.16, 0.05, abs(d - 0.86)) * 0.8 + smoothstep(0.2, 0.1, length(vQ - vec2(-0.35, 0.4))) * 0.9; }
          else { a = smoothstep(1.0, 0.1, abs(vQ.x)) * smoothstep(1.0, 0.3, abs(vQ.y)); add = 0.8; }
          a *= vC.a; if (a < 0.01) discard; gl_FragColor = vec4(c * a, a * (1.0 - add)); }`,
    });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; this.mesh.matrixAutoUpdate = false;
  }
  add(kind, x, y, z, vx, vy, vz, c, life, size, grow = 0, gravity = 0, spin = 0) {
    const i = this.i; this.i = (i + 1) % this.max; const k = i * 4, A = this.a.array, B = this.b.array, K = this.c.array, D = this.d.array;
    A[k] = x; A[k + 1] = y; A[k + 2] = z; A[k + 3] = this.t; B[k] = vx; B[k + 1] = vy; B[k + 2] = vz; B[k + 3] = life;
    K[k] = c.r; K[k + 1] = c.g; K[k + 2] = c.b; K[k + 3] = kind; D[k] = size; D[k + 1] = grow; D[k + 2] = gravity; D[k + 3] = spin;
    if (i < this.lo) this.lo = i; if (i >= this.hi) this.hi = i + 1;
  }
  update(t) {
    this.t = this.uT.value = t;
    if (this.hi <= this.lo) return;
    for (const a of [this.a, this.b, this.c, this.d]) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * 4, (this.hi - this.lo) * 4); a.needsUpdate = true; }
    this.lo = this.max; this.hi = 0;
  }
  dispose() { this.g.dispose(); this.m.dispose(); }
}

export class Weather {
  /** kind: 'rain' | 'snow'. Drops live in a box that wraps around the camera, so they stay put in the world as it moves. */
  constructor(kind, n, road) {
    const rain = kind === 'rain', g = quadGeo(); g.instanceCount = n;
    const s = attr(g, 'aR', n, 4, THREE.StaticDrawUsage); for (let i = 0; i < s.array.length; i++) s.array[i] = Math.random();
    this.u = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uRoad: { value: new THREE.Vector2(road[0], road[1]) } };
    this.m = new THREE.ShaderMaterial({
      ...BLEND, uniforms: this.u,
      vertexShader: rain ? /* glsl */`attribute vec4 aR; uniform float uT; uniform vec3 uC; uniform vec2 uRoad; varying vec2 vQ; varying float vA; varying float vK;
        void main() { vQ = position.xy; vec4 mv;
          if (aR.w < 0.72) { vK = 0.0; vA = 0.16 + aR.z * 0.2; // falling drops
            vec3 p; p.x = mod(aR.x * 1500.0 - uC.x, 1500.0) - 750.0 + uC.x; p.z = mod(aR.z * 1300.0 - uC.z, 1300.0) - 760.0 + uC.z;
            p.y = mod(aR.y * 560.0 - uT * (780.0 + aR.x * 260.0), 560.0); p.x += p.y * 0.1;
            p.y += position.y * 13.0; p.x += position.y * 1.3; mv = viewMatrix * vec4(p, 1.0); mv.x += position.x * 0.55;
          } else { vK = 1.0; // splash rings on the ground
            float c = uT * 2.4 + aR.x * 9.0, f = fract(c), r = floor(c); vec2 h = fract(sin(vec2(dot(vec2(aR.y, r), vec2(127.1, 311.7)), dot(vec2(aR.z, r), vec2(269.5, 183.3)))) * 43758.5);
            vec3 p = vec3(uC.x + (h.x - 0.5) * 1150.0, 0.8, uC.z + 60.0 + (h.y - 0.6) * 760.0); if (p.z < uRoad.x || p.z > uRoad.y) p.y = 3.6;
            vA = (1.0 - f) * 0.5; p.xz += position.xy * (1.5 + f * 8.0); mv = viewMatrix * vec4(p, 1.0); }
          gl_Position = projectionMatrix * mv; }`
        : /* glsl */`attribute vec4 aR; uniform float uT; uniform vec3 uC; varying vec2 vQ; varying float vA; varying float vK;
        void main() { vQ = position.xy; vK = 2.0; vA = 0.9; vec3 p;
          float x = aR.x * 1500.0 + sin(uT * 0.7 + aR.w * 6.28) * 22.0; p.x = mod(x - uC.x, 1500.0) - 750.0 + uC.x; p.z = mod(aR.z * 1300.0 - uC.z, 1300.0) - 760.0 + uC.z;
          p.y = mod(aR.y * 560.0 - uT * (38.0 + aR.w * 34.0), 560.0); vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * (1.3 + aR.w * 1.8); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`varying vec2 vQ; varying float vA; varying float vK;
        void main() { float a, d = length(vQ); if (vK < 0.5) a = 1.0 - abs(vQ.y); else if (vK < 1.5) a = smoothstep(0.35, 0.1, abs(d - 0.75)); else a = smoothstep(1.0, 0.4, d);
          a *= vA; if (a < 0.01) discard; vec3 c = vK > 1.5 ? vec3(1.0) : vec3(0.72, 0.84, 1.0); gl_FragColor = vec4(c * a, a * 0.8); }`,
    });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.matrixAutoUpdate = false; this.g = g;
  }
  update(t, look) { this.u.uT.value = t % 1000; this.u.uC.value.copy(look); }
  dispose() { this.g.dispose(); this.m.dispose(); }
}
