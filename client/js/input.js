// Keyboard, touch and gamepad -> one {dx, dy} direction + action presses.
//
// Keyboard: hold-to-move from real key state (never the browser's key repeat). The newest key wins, so
// going from left to right turns at once. A quick tap counts as TAP_MS so it can't slip between frames.
// Touch: the whole road is the stick. Direction is read while the finger is still moving, a finger can
// change direction without lifting, a flick keeps going for a moment, and a tap nudges forward.
const C = window.HD_CONFIG;
const TAP_MS = C.input.tapMs;
const KEYMAP = {
  ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
};
// several keys each: small laptop keyboards can't report every three-key combination
const HORN = new Set(['Space', 'KeyH']), DASH = new Set(['ShiftLeft', 'ShiftRight', 'KeyX', 'KeyE', 'KeyK']);

const START = 12;      // px a finger moves before it counts as a direction (about 2 mm)
const REACH = 24;      // the stick's centre follows the finger at this distance, so a turn is a short move
const FLICK_MS = 170;  // a quick swipe drives for at least this long
const STILL = { dx: 0, dy: 0 };

/** Nearest of 8 directions. A finger near the border between two keeps the one it has. */
function snap8(x, y, prev) {
  const a = Math.atan2(y, x);
  if (prev && (prev.dx || prev.dy)) {
    let d = Math.abs(a - Math.atan2(prev.dy, prev.dx)); if (d > Math.PI) d = Math.PI * 2 - d;
    if (d < 0.55) return prev;
  }
  const k = Math.round(a / (Math.PI / 4));
  return { dx: Math.round(Math.cos(k * Math.PI / 4)), dy: Math.round(Math.sin(k * Math.PI / 4)) };
}

export class Input {
  constructor(app) {
    this.app = app;
    this.down = new Map();                              // key code -> direction, for keys held right now
    this.pressed = { l: 0, r: 0, u: 0, d: 0 };          // when each direction was last pressed
    this.until = { l: 0, r: 0, u: 0, d: 0 };            // short taps stay on until then
    this.fingers = [];                                  // fingers on the road; the newest one steers
    this.burst = { dir: STILL, until: 0 };              // what a flick or tap leaves behind
    this.pad = { dx: 0, dy: 0, prev: [] };
    this.out = { dx: 0, dy: 0 };
    this.bindKeys(); this.bindTouch(); this.stopBrowserGestures();
  }

  // ---------- keyboard ----------
  bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'range') return;
      const a = this.app, k = KEYMAP[e.code];
      if (k) {
        if (a.inGame) e.preventDefault();
        if (!this.down.has(e.code)) { this.down.set(e.code, k); this.pressed[k] = performance.now(); }
        return;
      }
      if (HORN.has(e.code) || DASH.has(e.code)) {
        if (!a.playing()) return;
        e.preventDefault();
        if (!e.repeat) a.press(HORN.has(e.code) ? 'horn' : 'dash');
        return;
      }
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') a.ui.togglePause();
      else if (e.code === 'KeyR') a.ui.toggleWheel();
      else if (e.code === 'KeyM') a.ui.toggleMute();
      else if (/^Digit[1-8]$/.test(e.code) && a.ui.wheelOpen) a.ui.sendEmoji(+e.code.slice(5) - 1);
      else if (e.code === 'Tab' && a.spectator) { e.preventDefault(); a.cycleSpectate(1); }
    });
    addEventListener('keyup', (e) => {
      const k = this.down.get(e.code);
      if (!k) return;
      this.down.delete(e.code);
      this.until[k] = this.pressed[k] + TAP_MS; // only matters if the press was shorter than that
    });
    const letGo = () => { this.down.clear(); this.fingers.length = 0; this.burst.until = 0; this.drawStick(); };
    addEventListener('blur', letGo);
    document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
  }

  held(k, now) {
    for (const v of this.down.values()) if (v === k) return true;
    return now < this.until[k];
  }
  /** -1, 0 or 1. With both keys down the newest press wins. */
  axis(neg, pos, now) {
    const n = this.held(neg, now), p = this.held(pos, now);
    if (n && p) return this.pressed[pos] >= this.pressed[neg] ? 1 : -1;
    return p ? 1 : n ? -1 : 0;
  }

  // ---------- touch ----------
  bindTouch() {
    const cv = document.getElementById('game');
    this.stick = document.getElementById('stick'); this.knob = document.getElementById('knob');
    cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      this.app.ui.showTouch(true);
      if (!this.app.inGame) return;
      if (this.app.spectator) { this.app.cycleSpectate(e.clientX < innerWidth / 2 ? -1 : 1); return; }
      const now = performance.now();
      this.fingers.push({ id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, px: 0, py: 0, t: now, dir: null });
      this.drawStick();
    });
    cv.addEventListener('pointermove', (e) => {
      const f = this.fingers.find((q) => q.id === e.pointerId); if (!f) return;
      f.x = e.clientX; f.y = e.clientY;
      // pulling back a little from the furthest point means "the other way": turn around right there
      if (f.dir && f.dir !== STILL) {
        const back = ((f.px - f.x) * f.dir.dx + (f.py - f.y) * f.dir.dy) / Math.hypot(f.dir.dx, f.dir.dy);
        if (back <= 0) { f.px = f.x; f.py = f.y; } else if (back >= START) { f.ox = f.px; f.oy = f.py; f.dir = null; }
      }
      let dx = f.x - f.ox, dy = f.y - f.oy, d = Math.hypot(dx, dy);
      if (d >= START) {
        const was = f.dir; f.dir = snap8(dx, dy, was); if (f.dir !== was) { f.px = f.x; f.py = f.y; }
        if (!was) this.app.buzz(6);
        if (d > REACH) { f.ox = f.x - dx / d * REACH; f.oy = f.y - dy / d * REACH; }
      } else if (f.dir && d < START * 0.5) f.dir = STILL; // back to the middle: stop, but keep the finger
      this.drawStick();
    });
    const end = (e) => {
      const i = this.fingers.findIndex((q) => q.id === e.pointerId); if (i < 0) return;
      const f = this.fingers.splice(i, 1)[0], now = performance.now();
      if (e.type === 'pointerup' && !this.fingers.length) {
        if (!f.dir && now - f.t < 260) this.burst = { dir: { dx: 0, dy: -1 }, until: now + 110 };       // tap: nudge forward
        else if (f.dir && now - f.t < FLICK_MS) this.burst = { dir: f.dir, until: f.t + FLICK_MS };     // flick
      }
      this.drawStick();
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    for (const [id, act] of [['tHorn', 'horn'], ['tDash', 'dash']]) {
      const el = document.getElementById(id), up = () => el.classList.remove('down');
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('down'); this.app.press(act); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, up);
    }
    document.getElementById('tEmoji').addEventListener('pointerdown', (e) => { e.preventDefault(); this.app.ui.toggleWheel(); });
  }

  /** The ring appears where the thumb lands, the dot shows where the car is being told to go. */
  drawStick() {
    const f = this.fingers[this.fingers.length - 1];
    this.stick.classList.toggle('on', !!f);
    if (!f) return;
    this.stick.style.transform = `translate(${f.ox}px,${f.oy}px)`;
    const d = f.dir, l = d && (d.dx || d.dy) ? 30 / Math.hypot(d.dx, d.dy) : 0;
    this.knob.style.transform = `translate(${l ? d.dx * l : 0}px,${l ? d.dy * l : 0}px)`;
  }

  /** No scrolling, pull-to-refresh, pinch or long-press menus while driving. Menus still scroll. */
  stopBrowserGestures() {
    const stop = (e) => { if (this.app.inGame && e.cancelable && !(e.target.closest && e.target.closest('.screen'))) e.preventDefault(); };
    document.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('contextmenu', stop);
    document.addEventListener('dblclick', stop);
    for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault());
  }

  // ---------- gamepad ----------
  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null; for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { this.pad.dx = this.pad.dy = 0; return; }
    const st = (v) => (Math.abs(v) < 0.3 ? 0 : Math.round(v * 4) / 4); // steps, so a resting thumb doesn't flood the network
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    this.pad.dx = st(gp.axes[0] || 0) || (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    this.pad.dy = st(gp.axes[1] || 0) || (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
    const edge = (i) => b(i) && !this.pad.prev[i];
    if (edge(0)) this.app.press('horn');
    if (edge(1)) this.app.press('dash');
    if (edge(2)) this.app.ui.sendEmoji(Math.floor(Math.random() * 8));
    if (edge(9)) this.app.ui.togglePause();
    for (let i = 0; i < gp.buttons.length; i++) this.pad.prev[i] = gp.buttons[i].pressed;
  }

  /** The direction asked for right now. Reuses one object: copy it if you keep it. */
  axes() {
    const now = performance.now(), o = this.out;
    this.pollGamepad();
    o.dx = this.axis('l', 'r', now); o.dy = this.axis('u', 'd', now);
    if (!o.dx && !o.dy) {
      const f = this.fingers[this.fingers.length - 1], t = f && f.dir ? f.dir : now < this.burst.until ? this.burst.dir : STILL;
      o.dx = t.dx; o.dy = t.dy;
    }
    if (!o.dx && !o.dy) { o.dx = this.pad.dx; o.dy = this.pad.dy; }
    return o;
  }
}
