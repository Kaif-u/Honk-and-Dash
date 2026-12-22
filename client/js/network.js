// Socket.IO wrapper. The client only sends inputs; everything else comes from the server.
// Reconnect: the server-issued token is kept in sessionStorage (per tab), so a dropped
// connection or a page reload within 20 s reclaims the same car.
export class Net {
  constructor(app) {
    this.app = app;
    this.rtt = 60;
    this.session = JSON.parse(sessionStorage.getItem('hd_session') || 'null'); // {room, token}
    this.socket = io({ autoConnect: true, reconnectionDelay: 500, reconnectionDelayMax: 2000 });
    const s = this.socket;
    s.on('connect', () => {
      // Auto-rejoin after a network blip (or reload) if we were in a room.
      if (this.session && this.session.token) this.hello({ mode: 'rejoin' });
    });
    s.on('disconnect', () => app.ui.toast('Connection lost… reconnecting 🔌'));
    s.on('joined', (m) => {
      if (m.token) this.saveSession({ room: m.code, token: m.token });
      else this.saveSession(null);
      app.onJoined(m);
    });
    s.on('err', (m) => {
      if (this.pendingRejoin) { this.saveSession(null); this.pendingRejoin = false; }
      app.ui.toast(m.msg);
    });
    s.on('lobby', (m) => app.onLobby(m));
    s.on('level', (m) => app.onLevel(m));
    s.on('snap', (m) => app.game.onSnap(m));
    s.on('ev', (m) => app.onEvents(m.ev));
    s.on('results', (m) => app.onResults(m));
    setInterval(() => this.ping(), 2000);
    this.lastInput = { dx: 9, dy: 9 }; this.lastSent = 0;
  }

  saveSession(v) { this.session = v; sessionStorage.setItem('hd_session', JSON.stringify(v)); }

  hello(opts) {
    const msg = { ...opts };
    if (this.session) { msg.token = this.session.token; msg.room = msg.room || this.session.room; }
    this.pendingRejoin = opts.mode === 'rejoin';
    this.socket.emit('hello', msg);
  }
  /** Explicitly join a new room (forgets the previous session). */
  join(opts) { this.saveSession(null); this.socket.emit('hello', opts); }

  ping() {
    const t = performance.now();
    this.socket.emit('ping2', t, () => { const r = performance.now() - t; this.rtt = this.rtt * 0.7 + r * 0.3; });
  }

  /** Send input when it changes, plus a 10 Hz heartbeat. */
  sendInput(inp) {
    const now = performance.now();
    if (inp.dx === this.lastInput.dx && inp.dy === this.lastInput.dy && now - this.lastSent < 100) return;
    this.lastInput = inp; this.lastSent = now;
    this.socket.volatile.emit('input', inp);
  }
  emit(ev, data) { this.socket.emit(ev, data); }
  leave() { this.socket.emit('leave'); this.saveSession(null); }
}
