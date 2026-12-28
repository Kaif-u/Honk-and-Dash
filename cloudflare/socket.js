/*
 * Browser side of the Cloudflare version: a small stand-in for the Socket.IO client.
 * It is served as /socket.io/socket.io.js, so the game code is the same on every host.
 * Wire format (JSON): client -> [event, arg, ackId?]   server -> [event, arg] | ["#ack", id, value] | "#ping"
 */
(function (root) {
  root.io = function (url, opts) {
    if (typeof url === 'object' || !url) { opts = url; url = root.location.origin; }
    opts = opts || {};
    const min = opts.reconnectionDelay || 1000, max = opts.reconnectionDelayMax || 5000;
    const handlers = {}, acks = new Map();
    let ws = null, queue = [], delay = min, ackId = 0, closed = false, lastSeen = 0, retry = 0;
    const fire = (ev, arg) => (handlers[ev] || []).forEach((f) => f(arg));
    const send = (m) => ws.send(JSON.stringify(m));

    function open() {
      clearTimeout(retry);
      const w = ws = new WebSocket(url.replace(/^http/, 'ws') + '/ws');
      lastSeen = Date.now();
      w.onopen = () => {
        if (w !== ws) return;
        socket.connected = true; delay = min; lastSeen = Date.now();
        fire('connect');
        const q = queue; queue = []; q.forEach(send);
      };
      w.onmessage = (e) => {
        if (w !== ws) return;
        lastSeen = Date.now();
        const m = JSON.parse(e.data);
        if (m === '#ping') w.send('"#pong"');
        else if (m[0] === '#ack') { const f = acks.get(m[1]); acks.delete(m[1]); if (f) f(m[2]); }
        else fire(m[0], m[1]);
      };
      w.onclose = () => { if (w === ws) down(); };
    }
    function down() {
      const was = socket.connected, old = ws;
      ws = null; socket.connected = false; acks.clear();
      if (old) try { old.close(); } catch (e) { /* already closed */ }
      if (was) fire('disconnect');
      if (!closed) { retry = setTimeout(open, delay * (0.75 + Math.random() * 0.5)); delay = Math.min(max, delay * 2); }
    }
    // The server pings every 5 s. Silence means the connection died without telling us.
    const watch = setInterval(() => { if (ws && Date.now() - lastSeen > 12000) down(); }, 1000);

    const socket = {
      connected: false,
      on(ev, f) { (handlers[ev] = handlers[ev] || []).push(f); return socket; },
      emit(ev, arg, ack) {
        if (typeof arg === 'function') { ack = arg; arg = undefined; }
        const m = [ev, arg === undefined ? null : arg];
        if (ack) { if (!socket.connected) return socket; acks.set(++ackId, ack); m.push(ackId); }
        if (socket.connected) send(m); else if (queue.length < 50) queue.push(m);
        return socket;
      },
      volatile: { emit(ev, arg) { if (socket.connected) send([ev, arg]); } },
      disconnect() { closed = true; clearInterval(watch); clearTimeout(retry); if (ws) down(); return socket; },
    };
    open();
    return socket;
  };
})(typeof window !== 'undefined' ? window : globalThis);
