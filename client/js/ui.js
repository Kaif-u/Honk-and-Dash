// DOM screens, settings, HUD, lobby, level card, results, emoji wheel, toasts.
import { drawPlayerCar, INK } from './sprites.js';
import * as Streak from './streak.js';
const C = window.HD_CONFIG;
const $ = (id) => document.getElementById(id);
const DEFAULT_PROFILE_KEYS = ['name', 'color', 'car', 'acc', 'horn'];
const DEFAULTS = { muted: false, music: 0.5, sfx: 0.8, shake: true, reduced: false, colorblind: false, fps: false, view3d: true };

export class UI {
  constructor(app) {
    this.app = app;
    this.settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hd_settings') || '{}') };
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && localStorage.getItem('hd_settings') === null) this.settings.reduced = true;
    this.profile = { name: '', color: Math.floor(Math.random() * 8), car: 'taxi', acc: 'none', horn: 'parp', decal: 'none', trail: 'rainbow', ...JSON.parse(localStorage.getItem('hd_profile') || '{}') };
    this.paused = false; this.wheelOpen = false; this.prevScreen = 'scrTitle'; this.hudTick = 0;
    // a locked streak prize can't stay selected (e.g. after storage was cleared)
    const lockedOut = (list, id) => { const it = list.find((x) => x.id === id); return it && it.unlock && !Streak.isUnlocked(it.unlock); };
    if (lockedOut(C.playerCars, this.profile.car)) this.profile.car = 'taxi';
    if (lockedOut(C.trails, this.profile.trail)) this.profile.trail = 'rainbow';
    this.bind(); this.applySettings();
    for (const id of ['bmacTitle', 'bmacRes']) if ($(id)) $(id).href = C.BMAC_URL;
    this.renderStreakTitle();
  }

  // ---------- screens ----------
  show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    this.current = id;
    if (id === 'scrTitle') this.renderStreakTitle();
  }

  // ---------- daily streak ----------
  pills(st) {
    const out = [];
    const pill = (txt, cls = '') => { const s = document.createElement('span'); s.className = 'pill ' + cls; s.textContent = txt; out.push(s); };
    pill(st.current > 0 ? `🔥 ${st.current}-day streak` : '🔥 No streak yet', 'fire');
    if (st.freezes) pill(`❄️ ${st.freezes} freeze${st.freezes > 1 ? 's' : ''}`);
    if (st.wallet) pill(`🪙 ${st.wallet}`);
    return out;
  }
  note(text) { const n = document.createElement('div'); n.className = 'note'; n.textContent = text; return n; }
  renderStreakTitle() {
    const el = $('streakTitle'); if (!el) return;
    const st = Streak.status(); el.innerHTML = '';
    el.append(...this.pills(st));
    if (st.broken) el.append(this.note(`Welcome back! Your best streak was ${st.best} day${st.best === 1 ? '' : 's'}. Finish a run to start a new one.`));
    else if (st.playedToday) el.append(this.note('Today counted ✔ See you tomorrow!'));
    else if (st.atRisk) el.append(this.note('Finish a run today. A streak freeze will cover the day you missed ❄️'));
    else if (st.current > 0) el.append(this.note('Finish a run today to keep it going!'));
    else el.append(this.note('Finish a run on different days to build a streak and unlock prizes.'));
  }
  renderStreakResults(res) {
    const el = $('streakRes'); if (!el) return;
    const st = Streak.status(); el.innerHTML = '';
    el.append(...this.pills(st));
    if (res) {
      if (res.wasBroken) el.append(this.note(`Welcome back! Your best streak was ${res.prevBest} day${res.prevBest === 1 ? '' : 's'}. Day 1 of a new one starts now.`));
      if (res.usedFreezes) el.append(this.note(`❄️ A streak freeze covered the day you missed.`));
      for (const r of res.rewards) { const d = document.createElement('div'); d.className = 'reward'; d.textContent = '🎁 ' + r; el.append(d); }
      if (res.newFreeze) el.append(this.note('❄️ You earned a streak freeze for playing 7 days!'));
    } else if (st.playedToday) el.append(this.note('Today already counts toward your streak ✔'));
    else el.append(this.note('Cross the finish line in a run to count today.'));
  }
  hideScreens() { document.querySelectorAll('.screen').forEach((s) => s.classList.add('hidden')); this.current = null; }
  toast(msg, ms = 2200) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('show'), ms);
  }

  bind() {
    const a = this.app;
    const go = (id) => () => { a.audio.init(); a.audio.pop(); this.prevScreen = this.current || 'scrTitle'; this.show(id); };
    $('btnPlay').onclick = () => { a.audio.init(); a.startSolo(); };
    $('btnMulti').onclick = go('scrMulti');
    $('btnGarage').onclick = () => { go('scrGarage')(); this.startGarage(); };
    $('btnMultiGarage').onclick = () => { go('scrGarage')(); this.startGarage(); };
    $('btnGarageDone').onclick = () => { a.audio.pop(); const back = this.prevScreen && this.prevScreen !== 'scrGarage' ? this.prevScreen : 'scrTitle'; this.show(back); this.prevScreen = 'scrTitle'; this.renderMini(); };
    $('btnTestHonk').onclick = () => { a.audio.init(); const h = C.hornStyles.find((x) => x.id === this.profile.horn) || C.hornStyles[0]; a.audio.honk(h.pitch, 0.8); this.gar.honk = 0.7; this.gar.sq = 1.3; };
    $('btnTestBoost').onclick = () => { a.audio.init(); a.audio.star(); this.gar.boost = 2.5; };
    $('btnHow').onclick = go('scrHow');
    $('btnSettings').onclick = go('scrSettings');
    document.querySelectorAll('.back').forEach((b) => { if (b.id !== 'btnLeave') b.onclick = () => { a.audio.pop(); this.show(this.prevScreen === this.current ? 'scrTitle' : this.prevScreen); this.prevScreen = 'scrTitle'; if (this.paused) this.show('scrPause'); }; });

    // Multiplayer menu
    $('inName').value = this.profile.name;
    $('inName').oninput = () => { this.profile.name = $('inName').value.slice(0, 12); this.saveProfile(); };
    this.renderColors();
    this.renderCustom();
    const mp = (mode, extra = {}) => () => { a.audio.init(); a.net.join({ mode, ...this.customMsg(), ...extra }); };
    $('btnQuick').onclick = mp('quick');
    $('btnCreate').onclick = mp('create');
    $('btnJoin').onclick = () => { const code = $('inCode').value.trim().toUpperCase(); if (code.length < 4) return this.toast('Enter a room code'); mp('join', { room: code })(); };
    $('btnWatch').onclick = () => { const code = $('inCode').value.trim().toUpperCase(); mp('spectate', { room: code })(); };
    $('inCode').onkeydown = (e) => { if (e.key === 'Enter') $('btnJoin').click(); };

    // Lobby
    $('btnReady').onclick = () => { const me = a.myLobby(); a.net.emit('ready', !(me && me.ready)); a.audio.pop(); };
    $('btnStart').onclick = () => a.net.emit('start', { level: +$('inStartLvl').value || 1 });
    $('btnLeave').onclick = () => a.quitToTitle();
    $('btnCopy').onclick = () => {
      const url = location.origin + location.pathname + '?room=' + a.code;
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => this.toast('Link copied! Send it to friends 🚗'), () => this.toast(url, 5000));
    };

    // Settings
    const s = this.settings;
    $('setMute').checked = s.muted; $('setMusic').value = s.music; $('setSfx').value = s.sfx;
    $('setShake').checked = s.shake; $('setReduced').checked = s.reduced; $('setCB').checked = s.colorblind; $('setFps').checked = s.fps; $('set3d').checked = s.view3d;
    const upd = () => {
      Object.assign(s, { muted: $('setMute').checked, music: +$('setMusic').value, sfx: +$('setSfx').value, shake: $('setShake').checked,
        reduced: $('setReduced').checked, colorblind: $('setCB').checked, fps: $('setFps').checked, view3d: $('set3d').checked });
      this.applySettings();
    };
    ['setMute', 'setMusic', 'setSfx', 'setShake', 'setReduced', 'setCB', 'setFps', 'set3d'].forEach((id) => { $(id).oninput = upd; $(id).onchange = upd; });

    // HUD + pause
    $('btnMute').onclick = () => this.toggleMute();
    $('btnPause').onclick = () => this.togglePause();
    $('btnResume').onclick = () => this.togglePause(false);
    $('btnPauseSettings').onclick = () => { this.prevScreen = 'scrPause'; this.show('scrSettings'); };
    $('btnEndGame').onclick = () => { a.net.emit('endgame'); this.togglePause(false); };
    $('btnQuit').onclick = () => a.quitToTitle();
    $('btnAgain').onclick = () => { a.net.emit('again'); a.audio.pop(); };
    $('btnResQuit').onclick = () => a.quitToTitle();
    $('btnTipOk').onclick = () => { $('tip').classList.add('hidden'); localStorage.setItem('hd_seenTip', '1'); };

    // Emoji wheel
    const wheel = $('emojiWheel');
    C.emojis.forEach((e, i) => {
      const b = document.createElement('button');
      const ang = (i / C.emojis.length) * Math.PI * 2 - Math.PI / 2;
      b.style.left = 120 + Math.cos(ang) * 82 - 28 + 'px'; b.style.top = 120 + Math.sin(ang) * 82 - 28 + 'px';
      b.innerHTML = e + `<small>${i + 1}</small>`;
      b.onpointerdown = (ev) => { ev.preventDefault(); this.sendEmoji(i); };
      wheel.appendChild(b);
    });

    if (matchMedia('(pointer: coarse)').matches) this.showTouch(true);
  }

  renderColors() {
    const wrap = $('colorPick'); wrap.innerHTML = '';
    const taken = new Set((this.app.lobby ? this.app.lobby.players : []).filter((p) => p.id !== this.app.pid).map((p) => p.colorIdx));
    C.colors.forEach((c, i) => {
      const b = document.createElement('button');
      b.style.background = c; b.className = (i === this.profile.color ? 'sel' : '') + (taken.has(i) ? ' taken' : '');
      if (this.settings.colorblind) b.textContent = C.shapes[i];
      b.onclick = () => { this.profile.color = i; this.saveProfile(); this.renderColors(); this.renderCustom(); this.syncProfile(); };
      wrap.appendChild(b);
    });
  }

  customMsg() { const p = this.profile; return { name: p.name, color: p.color, car: p.car, acc: p.acc, horn: p.horn, decal: p.decal, trail: p.trail }; }

  /** Garage pickers. Every change is saved and sent to the room live. */
  renderCustom() {
    const pick = (id, list, key, render, sound) => {
      const wrap = $(id); if (!wrap) return; wrap.innerHTML = '';
      for (const item of list) {
        const b = document.createElement('button');
        b.className = this.profile[key] === item.id ? 'sel' : '';
        b.append(...render(item));
        if (item.unlock && !Streak.isUnlocked(item.unlock)) {
          b.classList.add('locked'); b.prepend(document.createTextNode('🔒 ')); b.title = item.unlockText;
          b.onclick = () => { this.app.audio.init(); this.app.audio.pop(); this.toast(`🔒 ${item.name}: ${item.unlockText} to unlock`); };
          wrap.appendChild(b); continue;
        }
        b.onclick = () => {
          this.profile[key] = item.id; this.saveProfile(); this.renderCustom(); this.syncProfile(); this.app.audio.init();
          if (sound) sound(item); else this.app.audio.pop();
          if (this.gar) { this.gar.sq = 1.25; if (key === 'trail') this.gar.boost = 2; }
        };
        wrap.appendChild(b);
      }
    };
    const col = C.colors[this.profile.color];
    pick('carPick', C.playerCars, 'car', (car) => {
      const cv = document.createElement('canvas'); cv.width = 112; cv.height = 124; cv.style.width = '56px'; cv.style.height = '62px';
      this.drawCarPreview(cv, { ...this.profile, car: car.id, acc: 'none' }, 2);
      const nm = document.createElement('b'); nm.textContent = car.name;
      return [cv, nm];
    }, () => this.app.audio.boing && this.app.audio.boing());
    const chip = (emoji) => (x) => [document.createTextNode((emoji[x.id] || '') + ' ' + x.name)];
    pick('decalPick', C.decals, 'decal', chip({ none: '⬜', stripes: '🏁', flames: '🔥', dots: '🔴', bolt: '⚡', checker: '♟️', stars: '⭐' }));
    pick('accPick', C.accessories, 'acc', chip({ none: '🚫', antenna: '📡', spoiler: '🪽', dice: '🎲', flag: '🏳️', crown: '👑', duck: '🦆', propeller: '🚁', cone: '🚧' }));
    pick('trailPick', C.trails, 'trail', chip({ rainbow: '🌈', fire: '🔥', hearts: '💖', bubbles: '🫧', stars: '✨', confetti: '🎊' }));
    pick('hornPick', C.hornStyles, 'horn', (h) => [document.createTextNode('📯 ' + h.name)], (h) => { this.app.audio.honk(h.pitch || 1, 0.6); if (this.gar) this.gar.honk = 0.6; });
    const car = C.carById(this.profile.car);
    if ($('garageName')) { $('garageName').textContent = car.name; $('garageBlurb').textContent = car.blurb; }
    if ($('garageStats')) {
      const bar = (label, v, lo, hi) => `<div class="stat"><span>${label}</span><i><b style="width:${Math.round(Math.max(0.08, Math.min(1, (v - lo) / (hi - lo))) * 100)}%;background:${col}"></b></i></div>`;
      $('garageStats').innerHTML = bar('Speed', car.speedMul, 0.8, 1.15) + bar('Zip', car.accelMul, 0.75, 1.35) + bar('Grip', 2 - car.frictionMul, 0.75, 1.3) + bar('Heft', car.mass, 0.6, 1.7);
    }
    this.renderMini();
  }

  renderMini() {
    const cv = $('multiPreview'); if (!cv) return;
    this.drawCarPreview(cv, this.profile, 1);
    $('multiCarName').textContent = C.carById(this.profile.car).name;
  }

  /** Still portrait of a car, using the same drawing as the game. */
  drawCarPreview(cv, prof, k = 1) {
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const s = Math.min(cv.width / 46, cv.height / 60);
    ctx.save(); ctx.translate(cv.width / 2, cv.height / 2 - 2 * k); ctx.scale(s, s);
    drawPlayerCar(ctx, { car: prof.car, acc: prof.acc, decal: prof.decal, color: C.colors[prof.color], t: 0.5, vx: 0, vy: 0 });
    ctx.restore();
  }

  /** Animated turntable in the garage. */
  startGarage() {
    this.renderCustom();
    this.gar = { t: 0, honk: 0, boost: 0, sq: 1, vsq: 0, trail: [] };
    const cv = $('garageCv'), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = 320 * dpr; cv.height = 320 * dpr;
    let last = performance.now(); const mine = this.gar;
    const loop = (now) => {
      if (this.current !== 'scrGarage' || this.gar !== mine) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const g = this.gar; g.t += dt; g.honk = Math.max(0, g.honk - dt); g.boost = Math.max(0, g.boost - dt);
      g.vsq += ((1 - g.sq) * 160 - g.vsq * 11) * dt; g.sq += g.vsq * dt;
      const ctx = cv.getContext('2d'), P = this.profile, col = C.colors[P.color];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, 320, 320);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // spotlight + turntable
      const sp = ctx.createRadialGradient(160, 170, 10, 160, 170, 170); sp.addColorStop(0, 'rgba(255,255,255,.18)'); sp.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sp; ctx.fillRect(0, 0, 320, 320);
      ctx.fillStyle = 'rgba(18,6,40,.5)'; ctx.beginPath(); ctx.ellipse(166, 178, 122, 122, 0, 0, Math.PI * 2); ctx.fill();
      const tt = ctx.createLinearGradient(0, 40, 0, 290); tt.addColorStop(0, '#4a3a8a'); tt.addColorStop(1, '#241a4d');
      ctx.fillStyle = tt; ctx.beginPath(); ctx.ellipse(160, 170, 122, 122, 0, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke();
      ctx.save(); ctx.translate(160, 170); ctx.rotate(g.t * 0.5);
      for (let i = 0; i < 24; i++) { ctx.rotate(Math.PI / 12); ctx.fillStyle = i % 2 ? col : '#ffffff'; ctx.globalAlpha = 0.85; ctx.fillRect(108, -3, 10, 6); }
      ctx.globalAlpha = 1; ctx.restore();
      ctx.beginPath(); ctx.ellipse(160, 170, 100, 100, 0, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.stroke();
      // the car spins slowly on the turntable
      const ang = g.t * 0.6, s = 3.1;
      ctx.save(); ctx.translate(160, 170); ctx.rotate(ang);
      if (g.boost > 0) { // trail spirals out behind the car
        g.trail.push({ x: 0, y: 30 * s / 3.1, t: this.app.renderer.t, a: ang }); if (g.trail.length > 22) g.trail.shift();
      } else if (g.trail.length) g.trail.shift();
      ctx.save(); ctx.scale(s, s);
      const n = g.trail.length, pts = g.trail.map((p, i) => ({ x: Math.sin(p.t * 7) * 3, y: 27 + (n - i) * 2.4, t: p.t }));
      this.app.renderer.drawTrail(ctx, pts, P.trail || 'rainbow', col);
      ctx.scale(g.sq, 2 - g.sq);
      drawPlayerCar(ctx, { car: P.car, acc: P.acc, decal: P.decal, color: col, t: g.t, vx: Math.sin(g.t * 1.3) * 120, vy: -60, boost: g.boost > 0, honk: g.honk > 0, blinkSeed: 0 });
      ctx.restore(); ctx.restore();
      if (g.honk > 0) { // HONK! comic word
        ctx.save(); ctx.translate(250, 70); ctx.rotate(-0.2); const k = 1 + (0.7 - g.honk) * 0.5; ctx.scale(k, k);
        ctx.font = '28px Bungee, Impact, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.strokeText('HONK!', 0, 0); ctx.fillStyle = '#ffe14d'; ctx.fillText('HONK!', 0, 0); ctx.restore();
      }
    };
    requestAnimationFrame(loop);
  }

  syncProfile() {
    if (this.app.code) this.app.net.emit('profile', this.customMsg());
  }

  saveProfile() { localStorage.setItem('hd_profile', JSON.stringify(this.profile)); }
  applySettings() {
    localStorage.setItem('hd_settings', JSON.stringify(this.settings));
    this.app.audio.apply(this.settings);
    $('btnMute').textContent = this.settings.muted ? '🔇' : '🔊';
    $('fps').classList.toggle('hidden', !this.settings.fps);
    document.body.classList.toggle('reduced', this.settings.reduced);
  }
  toggleMute() { this.settings.muted = !this.settings.muted; $('setMute').checked = this.settings.muted; this.applySettings(); this.toast(this.settings.muted ? 'Muted 🔇' : 'Sound on 🔊', 900); }
  showTouch(on) { this.touch = on; $('touch').classList.toggle('hidden', !on || !this.app.inGame || this.app.spectator); }

  togglePause(force) {
    const a = this.app;
    if (!a.inGame) return;
    this.paused = force === undefined ? !this.paused : force;
    if (this.paused) {
      this.show('scrPause');
      $('pauseNote').textContent = a.solo ? '' : 'Multiplayer keeps going — the road waits for no one!';
      $('btnEndGame').classList.toggle('hidden', !(a.solo || a.isHost()));
    } else this.hideScreens();
    if (a.solo) a.net.emit('pause', this.paused);
  }

  toggleWheel(force) {
    if (!this.app.code || this.app.spectator) return;
    this.wheelOpen = force === undefined ? !this.wheelOpen : force;
    $('emojiWheel').classList.toggle('hidden', !this.wheelOpen);
  }
  sendEmoji(i) { this.app.net.emit('emoji', i); this.toggleWheel(false); }

  // ---------- lobby ----------
  renderLobby(m) {
    const a = this.app;
    $('lobbyCode').textContent = m.code;
    const ul = $('lobbyList'); ul.innerHTML = '';
    for (const p of m.players) {
      const li = document.createElement('li');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = C.colors[p.colorIdx]; dot.textContent = C.shapes[p.slot % 8];
      const carName = C.carById(p.car).name;
      const nm = document.createElement('span'); nm.textContent = (p.id === m.hostId ? '👑 ' : '') + p.name + ' · ' + carName + (p.id === a.pid ? ' (you)' : '') + (p.connected ? '' : ' 💤');
      const st = document.createElement('span'); st.className = 'st' + (p.ready ? ' ok' : ''); st.textContent = p.ready ? 'READY!' : 'not ready';
      li.append(dot, nm, st); ul.appendChild(li);
    }
    const host = a.isHost(), me = m.players.find((p) => p.id === a.pid);
    document.querySelectorAll('.host-only').forEach((e) => e.classList.toggle('hidden', !host));
    $('btnReady').textContent = me && me.ready ? '✋ NOT READY' : "I'M READY!";
    const allReady = m.players.every((p) => p.ready || p.id === m.hostId);
    $('lobbyHint').textContent = host
      ? (allReady ? 'Everyone ready — hit START!' : 'You can start anytime (waiting players will join in).')
      : 'Waiting for the host to start… ' + (m.spectators ? `(${m.spectators} watching)` : '');
    $('inStartLvl').value = m.startLevel;
    if (this.current === 'scrMulti') this.renderColors();
  }

  // ---------- level card / countdown ----------
  showLevelCard(n, lvl) {
    $('lcSmall').textContent = n === 1 ? 'GET READY!' : 'LEVEL UP!';
    $('lcLevel').textContent = 'LEVEL ' + n;
    const ul = $('lcNews'); ul.innerHTML = '';
    for (const t of lvl.news || []) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
    $('lcCount').textContent = '3';
    $('levelCard').classList.remove('hidden');
    if (!localStorage.getItem('hd_seenTip') && !this.app.spectator) $('tip').classList.remove('hidden');
  }
  setCount(text) { const el = $('lcCount'); if (el.textContent !== text) { el.textContent = text; el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); } }
  hideLevelCard() { $('levelCard').classList.add('hidden'); }

  // ---------- HUD ----------
  setHud(on) {
    $('hud').classList.toggle('hidden', !on);
    $('specBanner').classList.toggle('hidden', !this.app.spectator);
    this.showTouch(this.touch);
  }

  updateHud(snap, players) {
    if (!snap) return;
    const a = this.app, me = snap.p.find((p) => p.id === a.pid);
    $('hudLevel').textContent = snap.lv;
    $('hudTimer').textContent = Math.ceil(snap.tm);
    $('hudTimer').style.color = snap.tm < 10 ? '#ff5252' : '';
    if (me) {
      $('hudScore').textContent = me.s;
      const ct = 'x' + me.c;
      if ($('hudCombo').textContent !== ct) { $('hudCombo').textContent = ct; const w = $('hudComboWrap'); w.classList.remove('pop'); void w.offsetWidth; w.classList.add('pop'); }
      $('hudComboWrap').classList.remove('hidden');
    } else $('hudComboWrap').classList.add('hidden');
    const hu = snap.hu > 0 && snap.ph === 'playing';
    $('hurryBanner').classList.toggle('hidden', !hu);
    if (hu) $('hurryT').textContent = Math.ceil(snap.hu);
    // scoreboard
    const list = [...snap.p].sort((x, y) => y.s - x.s);
    const ol = $('scoreboard'); ol.innerHTML = '';
    for (const p of list) {
      const info = a.playerInfo(p.id); if (!info) continue;
      const li = document.createElement('li');
      li.className = (p.id === a.pid ? 'me' : '') + (p.on ? '' : ' off');
      const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = C.colors[info.colorIdx]; if (this.settings.colorblind) sw.textContent = C.shapes[info.slot % 8];
      const nm = document.createElement('span'); nm.textContent = info.name + (p.f ? ' 🏁' : p.cr ? ' 💥' : '');
      const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = p.s;
      li.append(sw, nm, sc); ol.appendChild(li);
    }
    if (a.spectator) { const t = a.playerInfo(a.focusId()); $('specName').textContent = t ? t.name : '—'; }
  }

  // ---------- results ----------
  showResults(r) {
    const a = this.app;
    this.show('scrResults');
    $('resTitle').textContent = `GAME OVER · LEVEL ${r.level}`;
    const pod = $('podium'); pod.innerHTML = '';
    const order = [1, 0, 2], heights = [110, 80, 60];
    for (const i of order) {
      const p = r.list[i]; if (!p) continue;
      const d = document.createElement('div'); d.className = 'pod';
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = p.name;
      const pt = document.createElement('div'); pt.className = 'pt'; pt.textContent = p.score;
      const bar = document.createElement('div'); bar.className = 'bar'; bar.style.height = heights[i] + 'px'; bar.style.background = C.colors[p.colorIdx]; bar.textContent = ['🥇', '🥈', '🥉'][i];
      d.append(nm, pt, bar); pod.appendChild(d);
    }
    const aw = $('awards'); aw.innerHTML = '';
    for (const w of r.awards) {
      const d = document.createElement('div'); d.className = 'award';
      const b = document.createElement('b'); b.textContent = w.icon + ' ' + w.title;
      d.append(b, document.createTextNode(`${w.name} · ${w.value}`)); aw.appendChild(d);
    }
    const ol = $('resList'); ol.innerHTML = '';
    for (const p of r.list) {
      const li = document.createElement('li');
      li.textContent = `${p.name} — ${p.score} pts · 🏁${p.finishes} · 🪙${p.coins} · 😎${p.nearMisses} · 💥${p.crashes} · best combo x${p.bestCombo}`;
      ol.appendChild(li);
    }
    this.renderStreakResults(a.streakResult); a.streakResult = null;
    const canAgain = a.solo || a.isHost();
    $('btnAgain').disabled = !canAgain || a.spectator;
    $('btnAgain').textContent = canAgain ? '🔁 PLAY AGAIN' : 'Waiting for host…';
  }
}
