// DOM screens, settings, HUD, lobby, level card, results, emoji wheel, toasts.
const C = window.HD_CONFIG;
const $ = (id) => document.getElementById(id);
const DEFAULTS = { muted: false, music: 0.5, sfx: 0.8, shake: true, reduced: false, colorblind: false, fps: false };

export class UI {
  constructor(app) {
    this.app = app;
    this.settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hd_settings') || '{}') };
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && localStorage.getItem('hd_settings') === null) this.settings.reduced = true;
    this.profile = { name: '', color: Math.floor(Math.random() * 8), ...JSON.parse(localStorage.getItem('hd_profile') || '{}') };
    this.paused = false; this.wheelOpen = false; this.prevScreen = 'scrTitle'; this.hudTick = 0;
    this.bind(); this.applySettings();
  }

  // ---------- screens ----------
  show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    this.current = id;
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
    $('btnHow').onclick = go('scrHow');
    $('btnSettings').onclick = go('scrSettings');
    document.querySelectorAll('.back').forEach((b) => { if (b.id !== 'btnLeave') b.onclick = () => { a.audio.pop(); this.show(this.prevScreen === this.current ? 'scrTitle' : this.prevScreen); this.prevScreen = 'scrTitle'; if (this.paused) this.show('scrPause'); }; });

    // Multiplayer menu
    $('inName').value = this.profile.name;
    $('inName').oninput = () => { this.profile.name = $('inName').value.slice(0, 12); this.saveProfile(); };
    this.renderColors();
    const mp = (mode, extra = {}) => () => { a.audio.init(); a.net.join({ mode, name: this.profile.name, color: this.profile.color, ...extra }); };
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
    $('setShake').checked = s.shake; $('setReduced').checked = s.reduced; $('setCB').checked = s.colorblind; $('setFps').checked = s.fps;
    const upd = () => {
      Object.assign(s, { muted: $('setMute').checked, music: +$('setMusic').value, sfx: +$('setSfx').value, shake: $('setShake').checked,
        reduced: $('setReduced').checked, colorblind: $('setCB').checked, fps: $('setFps').checked });
      this.applySettings();
    };
    ['setMute', 'setMusic', 'setSfx', 'setShake', 'setReduced', 'setCB', 'setFps'].forEach((id) => { $(id).oninput = upd; $(id).onchange = upd; });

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
      b.onclick = () => { this.profile.color = i; this.saveProfile(); this.renderColors(); if (this.app.pid) this.app.net.emit('profile', { color: i, name: this.profile.name }); };
      wrap.appendChild(b);
    });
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
      const nm = document.createElement('span'); nm.textContent = (p.id === m.hostId ? '👑 ' : '') + p.name + (p.id === a.pid ? ' (you)' : '') + (p.connected ? '' : ' 💤');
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
    const canAgain = a.solo || a.isHost();
    $('btnAgain').disabled = !canAgain || a.spectator;
    $('btnAgain').textContent = canAgain ? '🔁 PLAY AGAIN' : 'Waiting for host…';
  }
}
