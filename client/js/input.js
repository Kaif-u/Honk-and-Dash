// Keyboard, touch and gamepad -> a single {dx, dy} axis + action callbacks.
// Input buffering: a tap shorter than BUFFER_MS still counts as held for BUFFER_MS,
// so quick taps between frames/ticks are never lost.
const BUFFER_MS = 120;
const KEYMAP = {
  ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
};

export class Input {
  constructor(app) {
    this.app = app;
    this.keys = { l: 0, r: 0, u: 0, d: 0 };       // pressed-at timestamps (0 = up)
    this.released = { l: 0, r: 0, u: 0, d: 0 };   // release timestamps
    this.touchSteer = new Map();                    // pointerId -> -1/1
    this.btnHeld = { u: false, d: false };
    this.burst = { u: 0, d: 0 };                    // swipe "go" bursts until timestamp
    this.pad = { dx: 0, dy: 0, prev: [] };
    this.bindKeys(); this.bindTouch();
  }

  bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = KEYMAP[e.code];
      if (k) { if (!this.keys[k]) this.keys[k] = performance.now(); e.preventDefault(); return; }
      if (e.repeat) return;
      const a = this.app;
      if (e.code === 'Space') { e.preventDefault(); a.honk(); }
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyX') { e.preventDefault(); a.dash(); }
      else if (e.code === 'Escape' || e.code === 'KeyP') a.ui.togglePause();
      else if (e.code === 'KeyR') a.ui.toggleWheel();
      else if (e.code === 'KeyM') a.ui.toggleMute();
      else if (/^Digit[1-8]$/.test(e.code) && a.ui.wheelOpen) a.ui.sendEmoji(+e.code.slice(5) - 1);
      else if (e.code === 'Tab' && a.spectator) { e.preventDefault(); a.cycleSpectate(1); }
    });
    addEventListener('keyup', (e) => {
      const k = KEYMAP[e.code];
      if (k) { this.released[k] = performance.now(); this.keys[k] = 0; }
    });
    addEventListener('blur', () => { for (const k in this.keys) this.keys[k] = 0; this.touchSteer.clear(); });
  }

  held(k, now) {
    if (this.keys[k]) return true;
    // buffered: released recently but the press was shorter than the buffer window
    return now - this.released[k] < BUFFER_MS;
  }

  bindTouch() {
    const cv = document.getElementById('game');
    const starts = new Map();
    cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.app.ui.showTouch(true);
      if (this.app.spectator) { this.app.cycleSpectate(e.clientX < innerWidth / 2 ? -1 : 1); return; }
      starts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      this.touchSteer.set(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1);
    });
    cv.addEventListener('pointermove', (e) => {
      const s = starts.get(e.pointerId); if (!s) return;
      const dy = e.clientY - s.y, dx = e.clientX - s.x;
      if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        // Swipe: a short forward/back burst; steering for this finger is cancelled.
        this.burst[dy < 0 ? 'u' : 'd'] = performance.now() + 380;
        this.touchSteer.delete(e.pointerId); starts.delete(e.pointerId);
      }
    });
    const end = (e) => { starts.delete(e.pointerId); this.touchSteer.delete(e.pointerId); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    const hold = (id, key) => {
      const el = document.getElementById(id);
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.btnHeld[key] = true; try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ } });
      const up = () => { this.btnHeld[key] = false; this.burst[key] = Math.max(this.burst[key], performance.now() + BUFFER_MS); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    hold('tUp', 'u'); hold('tDown', 'd');
    document.getElementById('tHorn').addEventListener('pointerdown', (e) => { e.preventDefault(); this.app.honk(); });
    document.getElementById('tDash').addEventListener('pointerdown', (e) => { e.preventDefault(); this.app.dash(); });
    document.getElementById('tEmoji').addEventListener('pointerdown', (e) => { e.preventDefault(); this.app.ui.toggleWheel(); });
  }

  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find((p) => p && p.connected);
    if (!gp) { this.pad.dx = this.pad.dy = 0; return; }
    const dz = (v) => (Math.abs(v) < 0.3 ? 0 : v);
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    this.pad.dx = dz(gp.axes[0] || 0) || (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    this.pad.dy = dz(gp.axes[1] || 0) || (b(13) ? 1 : 0) - (b(12) ? 1 : 0);
    const edge = (i) => b(i) && !this.pad.prev[i];
    if (edge(0)) this.app.honk();
    if (edge(1)) this.app.dash();
    if (edge(2)) this.app.ui.sendEmoji(Math.floor(Math.random() * 8));
    if (edge(9)) this.app.ui.togglePause();
    this.pad.prev = gp.buttons.map((x) => x.pressed);
  }

  axes() {
    const now = performance.now();
    this.pollGamepad();
    let dx = (this.held('r', now) ? 1 : 0) - (this.held('l', now) ? 1 : 0);
    let dy = (this.held('d', now) ? 1 : 0) - (this.held('u', now) ? 1 : 0);
    for (const v of this.touchSteer.values()) dx += v;
    if (this.btnHeld.u || now < this.burst.u) dy -= 1;
    if (this.btnHeld.d || now < this.burst.d) dy += 1;
    dx += this.pad.dx; dy += this.pad.dy;
    return { dx: Math.max(-1, Math.min(1, dx)), dy: Math.max(-1, Math.min(1, dy)) };
  }
}
