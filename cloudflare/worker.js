/*
 * Cloudflare version of server/server.js. Cloudflare serves the static files (dist/) itself;
 * this Worker only handles the /ws connection and passes it to one Durable Object, which
 * runs the same RoomManager as the Node server.
 */
import { DurableObject } from 'cloudflare:workers';
import { RoomManager } from '../server/rooms.js';

const PING_MS = 5000, DEAD_MS = 12000, MAX_BYTES = 4096, MAX_PER_SEC = 120;

/** The few Socket.IO server features rooms.js uses, on top of plain WebSockets. */
class Hub {
  constructor() { this.sockets = { sockets: new Map() }; this.rooms = new Map(); this.beat = 0; }

  to(code) {
    const emit = (ev, data) => {
      const room = this.rooms.get(code); if (!room) return;
      const text = JSON.stringify([ev, data]);
      for (const s of room) s.raw(text);
    };
    return { emit, volatile: { emit } };
  }

  add(ws) {
    const hub = this, handlers = {};
    let seen = Date.now(), windowStart = seen, count = 0;
    const s = {
      id: crypto.randomUUID(),
      raw(text) { try { ws.send(text); } catch { s.drop(); } },
      emit(ev, data) { s.raw(JSON.stringify([ev, data])); },
      on(ev, f) { handlers[ev] = f; },
      join(code) { if (!hub.rooms.has(code)) hub.rooms.set(code, new Set()); hub.rooms.get(code).add(s); },
      leave(code) { const r = hub.rooms.get(code); if (r && r.delete(s) && !r.size) hub.rooms.delete(code); },
      drop() {
        if (!hub.sockets.sockets.delete(s.id)) return;
        for (const code of [...hub.rooms.keys()]) s.leave(code);
        try { ws.close(1000); } catch { /* already closed */ }
        if (handlers.disconnect) handlers.disconnect();
        if (!hub.sockets.sockets.size) { clearInterval(hub.beat); hub.beat = 0; }
      },
      check(now) { if (now - seen > DEAD_MS) s.drop(); else s.raw('"#ping"'); },
    };
    ws.addEventListener('message', (e) => {
      const now = seen = Date.now();
      if (now - windowStart > 1000) { windowStart = now; count = 0; }
      if (++count > MAX_PER_SEC || typeof e.data !== 'string' || e.data.length > MAX_BYTES) return s.drop();
      let m; try { m = JSON.parse(e.data); } catch { return s.drop(); }
      if (!Array.isArray(m) || m[0] === 'disconnect' || !Object.hasOwn(handlers, m[0])) return;
      const arg = m[1] === null ? undefined : m[1];
      try { handlers[m[0]](arg, m.length > 2 ? (v) => s.raw(JSON.stringify(['#ack', m[2], v])) : undefined); }
      catch (err) { console.error('message error', m[0], err); }
    });
    ws.addEventListener('close', () => s.drop());
    ws.addEventListener('error', () => s.drop());
    this.sockets.sockets.set(s.id, s);
    if (!this.beat) this.beat = setInterval(() => { const now = Date.now(); for (const c of [...this.sockets.sockets.values()]) c.check(now); }, PING_MS);
    return s;
  }
}

export class GameServer extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.hub = new Hub(); this.manager = new RoomManager(this.hub); }

  fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.manager.handle(this.hub.add(server));
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return Response.json({ ok: true });
    if (url.pathname !== '/ws') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
    const origin = req.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Wrong origin', { status: 403 });
    return env.GAME.get(env.GAME.idFromName('main')).fetch(req);
  },
};
