// Graphics quality: High, Low, or Auto (measures real frame times and steps down until it runs well).
//
//          pixels        smoothing  cars              world              shadows      particles
//   high   up to 1.5x    yes        clearcoat paint   textured, bumpy    2048 px      all
//   med    up to 1.25x   yes        glossy paint      textured, bumpy    1024 px      most
//   low    1x            no         simple shading    simple shading     round blobs  few
export const TIERS = {
  high: { name: 'high', dpr: 1.5, aa: true, pbr: true, clearcoat: true, bumps: true, shadow: 2048, fx: 1, seg: 2, props: 1, fine: true, grain: true, overlayDpr: 1.5, aniso: 8, outline: true, clouds: true },
  med: { name: 'med', dpr: 1.25, aa: true, pbr: true, clearcoat: false, bumps: true, shadow: 1024, fx: 0.7, seg: 1, props: 0.8, grain: true, overlayDpr: 1.25, aniso: 2, outline: true, clouds: true },
  low: { name: 'low', dpr: 1, aa: false, pbr: false, clearcoat: false, bumps: false, shadow: 0, fx: 0.35, seg: 1, lite: true, props: 0.55, overlayDpr: 1, aniso: 1, outline: true, clouds: false },
};
const KEY = 'hd_gfx_v1', RETRY_DAYS = 3;
const SCALES = [1, 0.85, 0.72, 0.6];  // before giving up a level, Auto first draws fewer pixels
const WINDOW = 90;                    // frames per measurement,
const LONGEST = 2500;                 // or this many ms if that comes first: a very slow device must not wait for 90 frames

const phone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
const today = () => Math.floor(Date.now() / 86400000);

/** A first guess from what the browser tells us. Measurements correct it within seconds. */
function guess() {
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl'), x = gl && gl.getExtension('WEBGL_debug_renderer_info');
    gpu = gl ? String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none';
    const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
  } catch (e) { /* keep '' */ }
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
  if (/swiftshader|llvmpipe|software|basic render|^none$/i.test(gpu)) return 'low';
  if (cores <= 2 || mem <= 2 || /mali-[gt]?[1-6]\d\b|mali-4|adreno.*\b[1-5]\d\d\b|powervr/i.test(gpu)) return 'low';
  if (phone() || cores <= 4 || mem <= 4 || /intel|iris|uhd|hd graphics|radeon\(tm\) graphics|vega \d\b/i.test(gpu)) return 'med';
  return 'high';
}

export class Quality {
  constructor(app) {
    this.app = app; this.times = new Float32Array(WINDOW); this.sorted = new Float32Array(WINDOW);
    document.addEventListener('visibilitychange', () => { this.last = 0; this.n = 0; });
    this.choose(app.ui.settings.quality);
  }

  /** mode: 'auto' | 'high' | 'low' */
  choose(mode, picked = false) {
    this.mode = mode === 'high' || mode === 'low' ? mode : 'auto';
    this.scale = 0; this.n = 0; this.last = 0; this.slow = 0; this.next = null; this.skip = 120; this.before = 0; this.useless = 0;
    let level = this.mode;
    if (level === 'auto') {
      let m = null; try { m = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* first visit */ }
      if (picked || !m || !TIERS[m.tier] || today() - m.day > RETRY_DAYS) { level = guess(); if (picked) try { localStorage.removeItem(KEY); } catch (e) { /* fine */ } }
      else { level = m.tier; this.scale = Math.min(SCALES.length - 1, m.scale | 0); }
    }
    this.set(level);
  }
  set(level) {
    const T = TIERS[level]; this.level = level;
    this.tier = { ...T, dpr: !phone() ? T.dpr : this.mode === 'low' ? 1 : level === 'low' ? 1.2 : 1.5 }; // phones start sharp enough for the small print; Auto lowers this if they struggle
    if (this.app.renderer) { this.app.renderer.maxDpr = T.overlayDpr; this.app.renderer.resize(); }
    if (this.app.r3d) this.app.swapRenderer(this.tier);
    this.skip = 120; this.n = 0;
  }
  pixelRatio() { return Math.min(window.devicePixelRatio || 1, this.tier.dpr) * SCALES[this.scale]; }
  label() { return this.mode === 'auto' ? `Auto: using ${{ high: 'High', med: 'Medium', low: 'Low' }[this.level]} on this device` : ''; }

  /** Called after each 3D frame with the browser's own timestamp. */
  frame(t, snap) {
    // a heavier step waits for a moment when nobody is steering
    if (this.next && (!snap || snap.ph !== 'playing' || (this.app.game.me() || {}).cr || (this.app.game.me() || {}).f)) { const l = this.next; this.next = null; this.scale = 0; this.set(l); this.store(); return; }
    const d = t - this.last, first = !this.last; this.last = t;
    if (first || d > 1000 || this.mode !== 'auto') return;           // tab was away
    if (this.skip > 0) { this.skip -= Math.max(1, d / 16.7); return; } // loading and shader warm-up don't count (about 2 s)
    if (!this.n) this.sum = 0;
    this.times[this.n++] = d; this.sum += d;
    const n = this.n; if (n < WINDOW && (n < 8 || this.sum < LONGEST)) return;
    this.n = 0; this.sorted.fill(1e9); for (let i = 0; i < n; i++) this.sorted[i] = this.times[i];
    this.sorted.sort();
    const typical = this.sorted[n >> 1], rough = this.sorted[Math.floor(n * 0.9)];
    // some devices cap the frame rate (battery saver). If two steps down changed nothing, stop taking quality away.
    if (this.before) { this.useless = typical > this.before * 0.93 ? this.useless + 1 : 0; this.before = 0; }
    if (this.useless >= 2) return;
    const bad = typical > 21 || rough > 34;                          // under ~48 fps, or 1 frame in 10 under 30
    this.slow = bad ? this.slow + 1 : 0;
    if (this.slow >= 2 || (bad && typical > 40)) { this.slow = 0; this.before = typical; this.down(); }
  }
  /** One step lighter. Fewer pixels happens at once; a new level waits its turn (see frame), with fewer pixels until then. */
  down() {
    if (this.level !== 'low' && this.scale > 0 && !this.next) this.next = this.level === 'high' ? 'med' : 'low';
    if (this.scale < SCALES.length - 1) { this.scale++; this.skip = 30; if (this.app.r3d) this.app.r3d.resize(); }
    if (!this.next) this.store();
  }
  store() { try { localStorage.setItem(KEY, JSON.stringify({ tier: this.level, scale: this.scale, day: today() })); } catch (e) { /* fine */ } }
}
