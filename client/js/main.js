// App bootstrap: wires network events to game state, effects, audio and UI; runs the frame loop.
import { recordRun } from './streak.js';
import { Net } from './network.js';
import { Game } from './game.js';
import { Renderer } from './renderer.js';
import { Input } from './input.js';
import { AudioFX } from './audio.js';
import { UI } from './ui.js';
import * as Wallet from './wallet.js';
import { Quality } from './quality.js';

const C = window.HD_CONFIG;
const M = window.HD_MEMES, any = (list) => list[(Math.random() * list.length) | 0]; // words to edit live in shared/memes.js
const BUF = C.input.bufferMs;
const STILL = { dx: 0, dy: 0 }, NONE = [];

class App {
  constructor() {
    this.pid = null; this.code = null; this.lobby = null; this.spectator = false; this.solo = false;
    this.inGame = false; this.specIdx = 0; this.lastCount = '';
    this.want = { dash: 0, horn: 0 };              // pressed a touch early: fires when ready, until this time
    this.tally = { coins: 0, finishes: 0, nearMisses: 0 }; // this run so far, banked if we leave early
    this.audio = new AudioFX();
    this.ui = new UI(this);
    this.quality = new Quality(this);
    this.game = new Game(this);
    this.renderer = new Renderer(this, document.getElementById('game')); this.renderer.maxDpr = this.quality.tier.overlayDpr; this.renderer.resize();
    this.input = new Input(this);
    this.net = new Net(this);
    this.ui.show('scrTitle');

    // Shareable link: ?room=ABC123 jumps straight to joining.
    const q = new URLSearchParams(location.search).get('room');
    if (q && !(this.net.session && this.net.session.room === q.toUpperCase())) {
      document.getElementById('inCode').value = q.toUpperCase();
      this.ui.show('scrMulti');
      this.ui.toast('Pick a name & color, then hit JOIN!');
    }
    addEventListener('pointerdown', () => this.audio.init(), { once: true });
    addEventListener('keydown', () => this.audio.init(), { once: true });

    this.last = performance.now(); this.frames = 0; this.fpsT = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- helpers ----------
  myLobby() { return this.lobby && this.lobby.players.find((p) => p.id === this.pid); }
  isHost() { return this.lobby && this.lobby.hostId === this.pid; }
  playerInfo(id) { return this.lobby && this.lobby.players.find((p) => p.id === id); }
  focusId() {
    if (!this.spectator) return this.pid;
    const ps = this.game.latest ? this.game.latest.p : [];
    if (!ps.length) return null;
    return ps[((this.specIdx % ps.length) + ps.length) % ps.length].id;
  }
  cycleSpectate(d) { this.specIdx += d; }
  isMe(pid) { return pid === this.pid; }

  startSolo() { this.net.join({ ...this.ui.customMsg(), mode: 'solo', name: this.ui.profile.name || 'You' }); }

  // ---------- actions ----------
  playing() { return this.inGame && !this.spectator && !this.ui.paused; }
  buzz(ms) { if (this.ui.settings.haptics && this.ui.touch && navigator.vibrate) navigator.vibrate(ms); }

  /** Horn or dash pressed. Early presses are remembered for a moment instead of being lost. */
  press(what) {
    if (!this.playing()) return;
    const now = performance.now();
    this.want[what] = now + BUF; this.fire(now);
    if (!this.want[what]) return;                                   // it went off
    const g = this.game, left = (what === 'dash' ? g.dashAt : g.hornAt) - now;
    if (left > BUF) { this.want[what] = 0; this.ui.deny(what); }
  }
  fire(now) {
    const g = this.game, W = this.want;
    if (W.dash) {
      if (now > W.dash) W.dash = 0;
      else if (g.canDash(now)) {
        W.dash = 0;
        const a = this.input.axes(), dir = a.dx || a.dy ? { dx: a.dx, dy: a.dy } : { dx: 0, dy: -1 };
        this.net.sendDash(dir, g.clock); g.dash(dir, now);
        this.showDash({ pid: this.pid, x: g.pred.x + g.off.x, y: g.pred.y + g.off.y, vx: g.pred.vx, vy: g.pred.vy });
        this.ui.fired('dash'); this.buzz(14);
      }
    }
    if (W.horn) {
      if (now > W.horn) W.horn = 0;
      else if (g.canHonk(now)) {
        W.horn = 0; g.hornSent = now; g.hornAt = now + C.horn.cooldownMs;
        this.net.emit('horn');
        const me = g.me(), at = g.pred ? { x: g.pred.x + g.off.x, y: g.pred.y + g.off.y } : me;
        this.showHonk({ pid: this.pid, x: at.x, y: at.y });
        this.ui.fired('horn'); this.buzz(20);
      }
    }
  }
  showDash(e) { this.renderer.dashFx(e); if (e.pid === this.pid) { this.audio.whoosh(); this.renderer.punch(-0.05); this.renderer.pop(e.x, e.y + 34, any(M.dash), '#ffffff', 15); } }
  showHonk(e) {
    const R = this.renderer, info = this.playerInfo(e.pid), mine = e.pid === this.pid;
    R.ring(e.x, e.y, info ? C.colors[info.colorIdx] : '#fff'); R.squash(e.pid, 1.25, 0.8); R.honked(e.pid);
    R.pop(e.x, e.y - 40, 'HONK!', '#ffe14d', mine ? 24 : 18);
    const horn = C.hornStyles.find((h) => h.id === (info && info.horn)) || C.hornStyles[0];
    this.audio.honk(horn.pitch, mine ? 1 : 0.6); // each player's chosen horn sound
  }

  quitToTitle() {
    // leaving mid-run: keep the coins picked up so far
    if (this.inGame && this.tally.coins + this.tally.finishes + this.tally.nearMisses) { const g = Wallet.bank(null, this.tally); if (g.total) this.ui.toast(`🪙 +${g.total} saved`); }
    this.clearTally();
    this.net.leave();
    this.pid = this.code = this.lobby = null; this.inGame = false; this.spectator = false; this.solo = false;
    this.ui.paused = false;
    this.game.reset(); this.audio.stopMusic(); this.ui.hideLevelCard(); this.ui.setHud(false); this.ui.toggleWheel(false);
    history.replaceState(null, '', location.pathname);
    this.ui.show('scrTitle');
  }

  clearTally() { this.tally.coins = this.tally.finishes = this.tally.nearMisses = 0; }

  // ---------- network handlers ----------
  onJoined(m) {
    this.pid = m.pid; this.code = m.code; this.spectator = m.spectator; this.solo = m.solo;
    if (!this.solo) history.replaceState(null, '', '?room=' + m.code);
    if (m.spectator) this.ui.toast('Spectating room ' + m.code + ' 👀');
  }

  onLobby(m) {
    this.lobby = m;
    if (m.phase === 'lobby') {
      this.inGame = false; this.ui.setHud(false); this.ui.hideLevelCard(); this.audio.stopMusic();
      if (!this.solo) { this.ui.show('scrLobby'); this.ui.renderLobby(m); }
    }
  }

  onLevel(m) {
    this.game.onLevel(m);
    this.inGame = true; this.want.dash = this.want.horn = 0;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // Space must honk, not press the last menu button
    if (!this.ui.paused) this.ui.hideScreens();
    this.ui.setHud(true);
    this.ui.showLevelCard(m.n, m.lvl);
    this.lastCount = '';
    this.audio.init(); this.audio.setLevel(m.n); this.audio.startMusic(m.n);
    if (m.n > 1) this.audio.fanfare();
  }

  onResults(r) {
    this.inGame = false; this.ui.paused = false;
    this.ui.setHud(false); this.ui.hideLevelCard(); this.ui.toggleWheel(false);
    const mine = r.list.find((p) => p.id === this.pid);
    this.clearTally();
    this.ui.showResults(r, mine ? Wallet.bank(r.run, mine) : null);
    this.audio.stopMusic(); this.audio.finish();
  }

  onEvents(evs) {
    const R = this.renderer, A = this.audio;
    const name = (pid) => (this.playerInfo(pid) || {}).name || 'Someone';
    for (const e of evs) {
      const mine = e.pid === this.pid;
      switch (e.k) {
        case 'crash':
          R.burst(e.x, e.y, mine ? 40 : 24, ['#ff3cac', '#ffe14d', '#00e5ff', '#7cff6b', '#fff']);
          R.burst(e.x, e.y, 16, ['#ffd23f', '#ff8a3d'], 'spark', 380);
          R.pop(e.x, e.y - 20, e.word, '#ff3cac', mine ? 40 : 30);
          if (mine) { R.pop(e.x + 30, e.y + 20, e.pts, '#ff5252', 22); R.addShake(14); R.flash(0.4); R.punch(0.12); this.buzz(60); } else R.addShake(3);
          R.squash(e.pid, 1.5, 0.6); A.crash();
          break;
        case 'coin':
          R.burst(e.x, e.y, 8, ['#ffd23f', '#fff6b0'], 'spark', 140);
          if (mine) { R.pop(e.x, e.y - 14, '+' + e.pts, '#ffe14d', 20); A.coin(); this.tally.coins++; this.buzz(8); }
          break;
        case 'star':
          R.burst(e.x, e.y, 30, ['#ff3cac', '#ffe14d', '#00e5ff', '#7cff6b', '#b46bff']);
          R.pop(e.x, e.y - 20, mine ? 'BOOST!' : '⭐', '#7cff6b', 34); A.star(); if (mine) { R.flash(0.2); R.punch(-0.08); }
          break;
        case 'near':
          if (mine) { this.tally.nearMisses++; const w = M.near[Math.min(e.combo, M.near.length) - 1] || 'SWEET!'; R.pop(e.x, e.y - 30, e.combo > 1 ? `${w} x${e.combo}` : w, '#00e5ff', 22 + Math.min(e.combo, 8) * 1.5); A.near(e.combo); R.squash(e.pid, 0.85, 1.2); R.punch(0.04 + Math.min(e.combo, 6) * 0.01); }
          break;
        case 'honk': if (!mine || this.spectator) this.showHonk(e); break;   // our own was shown the moment we pressed
        case 'dash': if (!mine || this.spectator) this.showDash(e); break;
        case 'ghost':
          R.pop(e.x, e.y - 34, `${any(M.ghost)} +${e.pts}`, '#b46bff', mine ? 26 : 18);
          R.burst(e.x, e.y, 10, ['#b46bff', '#ffffff', '#00e5ff'], 'spark', 200);
          if (mine) A.near(3);
          break;
        case 'jump':
          R.padHit(e.id); R.pop(e.x, e.y - 30, 'BOING!', '#7cff6b', mine ? 26 : 18); A.boing();
          if (mine) R.punch(-0.08);
          break;
        case 'land':
          R.puff(e.x, e.y + 20, 8, 'rgba(255,255,255,.8)', 9); R.squash(e.pid, 1.35, 0.7); if (mine) R.addShake(4);
          break;
        case 'box': {
          const label = { shield: '🛡️ SHIELD!', magnet: '🧲 MAGNET!', tiny: '🤏 TINY MODE!', star: '⭐ BOOST!' }[e.kind];
          R.burst(e.x, e.y, 26, ['#ff3cac', '#ffe14d', '#00e5ff', '#7cff6b', '#b46bff']);
          R.pop(e.x, e.y - 26, label, '#ffe14d', mine ? 30 : 20); R.ring(e.x, e.y, '#ffe14d');
          if (mine) { A.reveal(); R.flash(0.15); } else A.pop();
          break;
        }
        case 'shield':
          R.burst(e.x, e.y, 24, ['#00e5ff', '#ffffff', '#9ee7ff'], 'spark', 320); R.ring(e.x, e.y, '#00e5ff');
          R.pop(e.x, e.y - 30, 'SAVED!', '#00e5ff', mine ? 30 : 20); A.shieldPop(); if (mine) { R.addShake(8); R.flash(0.25); }
          break;
        case 'bump':
          R.squash(e.a, 1.3, 0.75); R.squash(e.b, 1.3, 0.75); R.pop(e.x, e.y - 20, 'BUMP!', '#ff8a3d', 20);
          R.burst(e.x, e.y, 6, ['#fff'], 'spark', 160); A.bump();
          break;
        case 'island':
          R.puff(e.x, e.y + 16, 8, 'rgba(160,240,150,.8)', 9); if (mine) { R.pop(e.x, e.y - 30, `${M.island_reached} +${e.pts}`, '#7cff6b', 24); A.pop(); this.buzz(10); }
          break;
        case 'finish':
          R.burst(e.x, e.y, mine ? 60 : 25, ['#ff3cac', '#ffe14d', '#00e5ff', '#7cff6b', '#b46bff']);
          R.pop(e.x, e.y + 30, (e.first ? any(M.finish) : 'FINISH!') + ' +' + e.pts, '#7cff6b', mine ? 34 : 22);
          R.victory(e.pid); R.cheer(e.x);
          if (mine) {
            A.finish(); R.punch(0.1); this.tally.finishes++;
            // the first finished run of the day counts toward the daily streak
            const res = recordRun();
            if (res) { this.streakResult = res; this.ui.toast(`🔥 ${res.current}-day streak!` + (res.rewards.length ? ' 🎁 Prize waiting on the results screen' : ''), 2600); }
          } else if (e.first) this.ui.toast(`${name(e.pid)} crossed first! HURRY!`);
          break;
        case 'respawn': if (mine) A.boing(); R.squash(e.pid, 0.6, 1.4); break;
        case 'levelend': if (e.cleared) { this.ui.toast(M.clear); } else { this.ui.toast(M.timeUp); A.sad(); } break;
        case 'go': this.ui.setCount('GO!'); A.beep(true); setTimeout(() => this.ui.hideLevelCard(), 600); break;
        case 'emoji': R.bubble(e.pid, C.emojis[e.e]); A.pop(); if (!this.inGame) this.ui.toast(`${name(e.pid)}: ${C.emojis[e.e]}`, 1200); break;
        case 'drop': this.ui.toast(`${e.name} lost connection 💤 (20s to return)`); break;
        case 'rejoin': this.ui.toast(`${e.name} is back! 🙌`); break;
        case 'leave': this.ui.toast(`${e.name} left`); break;
      }
    }
  }

  // ---------- frame loop ----------
  frame(t) {
    // Always schedule the next frame, even if something below throws, so the game never freezes.
    requestAnimationFrame((tt) => this.frame(tt));
    try { this.step(t); } catch (e) { console.error(e); }
  }

  /** Three.js is not part of the first page load: it arrives a moment later, for the street behind the menus, or when a run starts. */
  load3d() {
    this.r3dLoading = true;
    import('./renderer3d.js').then(({ Renderer3D }) => {
      try { this.r3d = new Renderer3D(this, this.renderer, this.quality.tier); this.Renderer3D = Renderer3D; }
      catch (e) { console.warn('3D unavailable', e); this.ui.settings.view3d = false; this.ui.toast('3D not supported here, using 2D'); }
    }).catch((e) => { console.warn('3D failed to load', e); this.ui.settings.view3d = false; });
  }
  /** Antialiasing can only be chosen when the 3D canvas is created, so a new quality level means a new renderer. */
  swapRenderer(tier) {
    const old = this.r3d; if (!old) return;
    const mode = old.camMode; old.dispose(); this.r3d = null;
    try { this.r3d = new this.Renderer3D(this, this.renderer, tier); this.r3d.camMode = mode; } catch (e) { console.warn(e); this.ui.settings.view3d = false; }
  }

  step(t) {
    const real = Math.max(0, (t - this.last) / 1000), dt = Math.min(0.1, real); this.last = t;
    const now = performance.now();
    let inp = STILL;
    if (this.playing()) { inp = this.input.axes(); this.fire(now); }
    if (this.code && !this.spectator) this.net.sendInput(inp, this.game.clock);
    this.game.update(real, inp);
    const snap = this.game.latest;
    if (snap && this.inGame && snap.ph === 'countdown') {
      const n = String(Math.max(1, Math.ceil(snap.cd)));
      if (n !== this.lastCount) { this.lastCount = n; this.ui.setCount(n); this.audio.beep(false); }
    }
    const players = this.inGame ? this.game.playerViews() : NONE;
    const traffic = this.inGame ? this.game.trafficViews(dt) : NONE;
    // behind the menus the 3D street starts once the page has settled, and not on slow devices or with data saver on
    const menu3d = !this.inGame && this.quality.level !== 'low' && now > 1600 && !(navigator.connection || {}).saveData;
    const want3d = this.ui.settings.view3d && (this.inGame ? this.game.level : menu3d);
    if (want3d && !this.r3d && !this.r3dLoading) this.load3d();
    const use3d = !!(want3d && this.r3d);
    if (this.r3d && this.r3d.active !== use3d) this.r3d.setActive(use3d);
    const demo = use3d && !this.inGame ? this.renderer.demoScene(Math.min(dt, 0.05), true) : null; if (use3d && this.inGame) this.renderer.demo = null;
    if (use3d) { this.r3d.render(dt, demo ? demo.players : players, demo ? demo.traffic : traffic, demo); this.quality.frame(t, snap); } else this.renderer.render(Math.min(dt, 0.05), players, traffic);
    if (this.inGame) this.ui.updateActs(now);
    this.ui.hudTick += dt;
    if (this.inGame && this.ui.hudTick > 0.1) { this.ui.hudTick = 0; this.ui.updateHud(snap); }
    this.frames++; this.fpsT += real;
    if (this.fpsT >= 0.5) { if (this.ui.settings.fps) this.ui.showFps(Math.round(this.frames / this.fpsT)); this.frames = 0; this.fpsT = 0; }
  }
}

window.app = new App();
