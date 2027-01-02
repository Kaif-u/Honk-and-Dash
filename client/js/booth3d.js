/*
 * The garage turntable: the very car you will drive, in 3D, drawn into a small picture for the garage screen.
 * It borrows the main 3D canvas for a moment before the street is drawn over it, so no second 3D canvas is needed.
 */
import * as THREE from 'three';
import { Kit, Batch, S, playerCar } from './models3d.js';
import { KIND } from './mats3d.js';
import { Particles, FX, col } from './fx3d.js';

const SIZE = 244, PX = 2; // CSS size of the round window in the garage, and how sharp it is

export class Booth {
  constructor(R, trails) {
    this.R = R; this.trails = trails; this.want = null; this.key = ''; this.car = null; this.trail = 0;
    this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = SIZE * PX; this.ctx = this.cv.getContext('2d'); this.ready = false;
    const s = this.scene = new THREE.Scene(), bg = document.createElement('canvas'); bg.width = bg.height = 128;
    const c = bg.getContext('2d'), g = c.createRadialGradient(64, 54, 4, 64, 64, 84); g.addColorStop(0, '#7a68d8'); g.addColorStop(0.55, '#43348c'); g.addColorStop(1, '#1d1444'); c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    this.bg = new THREE.CanvasTexture(bg); this.bg.colorSpace = THREE.SRGBColorSpace; s.background = this.bg;
    s.add(new THREE.HemisphereLight(0xe6e0ff, 0x4a3a80, R.T.pbr ? 1.1 : 1.6)); const sun = new THREE.DirectionalLight(0xfff2dc, 2.6); sun.position.set(-60, 120, 90); const rim = new THREE.DirectionalLight(0xff8ad8, 1.4); rim.position.set(80, 50, -90); s.add(sun, rim);
    this.cam = new THREE.PerspectiveCamera(30, 1, 10, 600); this.cam.position.set(0, 78, 158); this.cam.lookAt(0, 20, 0);
    // turntable with a ring of lamps in the colour of the car
    const k = new Kit(R.T, { line: 0.6 }); k.tube(42, 44, 5, 0x3a2f63, S.plastic, { y: -3.2, seg: 40 }); k.tube(38, 38, 1, 0x57489c, S.plastic, { y: -0.4, seg: 40, line: 0 }); k.tube(20, 20, 0.6, 0x6d5cc0, S.plastic, { y: 0.1, seg: 32, line: 0 });
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; k.box(6, 1.6, 2, 0xffffff, i % 2 ? [0.3, 0, 0.5, 1] : S.lamp, { x: Math.cos(a) * 40, y: 0, z: Math.sin(a) * 40, ry: -a + Math.PI / 2, r: 0, line: 0, kind: i % 2 ? KIND.paint : 0 }); }
    this.stand = new Batch(k.bake(), R.mats, 1, { cast: false }); s.add(this.stand.group);
    this.parts = new Particles(140); s.add(this.parts.mesh);
  }

  /** want = { info, color, angle, squash, boost, honk }, renewed by the garage every frame it is open. */
  draw(dt, t) {
    const w = this.want, R = this.R, gl = R.gl; if (!w || performance.now() - w.at > 900) return;
    const key = [w.info.car, w.info.acc, w.info.decal].join();
    if (key !== this.key) { if (this.car) { this.scene.remove(this.car.group); this.car.dispose(); } this.key = key; this.model = playerCar(R.T, w.info); this.car = new Batch(this.model, R.mats, 1, { coat: true, cast: false }); this.scene.add(this.car.group); }
    if (R.T.pbr) { this.scene.environment = R.reflections(R.look, R.th.road); this.scene.environmentIntensity = 0.55; }
    const paint = col(w.color), C = this.car, B = this.stand, q = w.squash, wheel = -t * (w.boost ? 16 : 0);
    B.begin(); B.add(0, 0, 0, w.angle); B.paint(0, paint); B.end();
    C.begin(); C.add(0, w.boost ? Math.abs(Math.sin(t * 22)) * 1.2 : 0, 0, w.angle, 0, w.boost ? 0.05 : 0, q, 2 - q, q); C.paint(0, paint); C.set(0, wheel, 0, Math.sin(t * 0.9) * 1.1, Math.sin(t * 0.6) * 0.5); C.end();
    if (w.boost) { // show off the trail
      const [cs, kind] = this.trails[w.info.trail] || this.trails.rainbow, dx = -Math.cos(w.angle), dz = Math.sin(w.angle); this.trail += dt * 34;
      while (this.trail > 1) { this.trail--; const n = () => (Math.random() - 0.5) * 18; this.parts.add(kind, dx * this.model.tail + n() * 0.6, 9 + n() * 0.4, dz * this.model.tail + n() * 0.6, dx * 70 + n(), 10 + n(), dz * 70 + n(), cs[(Math.random() * cs.length) | 0], 0.7, kind === FX.dot ? 4 : 5, 0, kind === FX.confetti ? -90 : 10, n()); }
    }
    this.parts.update(t);
    const pr = gl.getPixelRatio(), cv = gl.domElement, s = Math.min(SIZE * PX / pr, R.cw, R.ch), px = Math.floor(s * pr);
    gl.setViewport(0, 0, s, s); gl.setScissor(0, 0, s, s); gl.setScissorTest(true); gl.render(this.scene, this.cam);
    this.ctx.drawImage(cv, 0, cv.height - px, px, px, 0, 0, SIZE * PX, SIZE * PX); this.ready = true;
    gl.setScissorTest(false); gl.setViewport(0, 0, R.cw, R.ch);
  }
  dispose() { this.bg.dispose(); this.stand.dispose(); if (this.car) this.car.dispose(); this.parts.dispose(); }
}
