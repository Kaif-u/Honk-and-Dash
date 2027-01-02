/*
 * Shared deterministic helpers: world geometry + player movement.
 * The server runs this authoritatively; the client runs the same code to predict its own car
 * so steering feels instant, then gently reconciles toward the server's truth.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const m = factory(isNode ? require('./config.js') : root.HD_CONFIG);
  if (isNode) module.exports = m;
  else root.HD_SIM = m;
})(typeof self !== 'undefined' ? self : this, function (C) {
  const W = C.world, P = C.player;

  const roadTop = () => W.finishZone;
  const roadBottom = (lanes) => W.finishZone + lanes * W.laneHeight;
  const worldHeight = (lanes) => roadBottom(lanes) + W.startZone;
  const laneY = (i) => W.finishZone + i * W.laneHeight + W.laneHeight / 2;
  /** Top half of lanes flows left (-1), bottom half flows right (+1), like a real two-way road. */
  const laneDir = (i, lanes) => (i < Math.floor(lanes / 2) ? -1 : 1);
  const startY = (lanes) => roadBottom(lanes) + W.startZone * 0.55;
  const startX = (slot) => {
    const order = [3, 4, 2, 5, 1, 6, 0, 7];
    return 150 + order[slot % 8] * 100;
  };

  /**
   * Advance one player by dt seconds. inp = {dx, dy} in [-1, 1].
   *
   * Velocity closes in on the speed you ask for at `grip` per second. That has an exact solution, so one
   * 33 ms server tick and four 8 ms screen frames land on the very same spot: a prediction made on a
   * 60 or 144 Hz screen agrees with the 30 Hz server and never needs pulling back.
   */
  function stepPlayer(p, inp, dt, lanes, rain) {
    let dx = Math.max(-1, Math.min(1, +inp.dx || 0));
    let dy = Math.max(-1, Math.min(1, +inp.dy || 0));
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    const minX = P.w / 2 + 6, maxX = W.width - P.w / 2 - 6;
    const minY = P.h / 2 + 4, maxY = worldHeight(lanes) - P.h / 2 - 4;
    // a step is cut where a dash or a hop ends, so those cover the same distance at any frame rate
    for (let left = dt; left > 1e-7;) {
      let h = left;
      if (p.dashT > 0) h = Math.min(h, p.dashT);
      if (p.airT > 0) h = Math.min(h, p.airT);
      left -= h;
      if (p.dashT > 0) { // a dash holds its speed, then hands over at normal top speed
        p.x += p.vx * h; p.y += p.vy * h;
        if ((p.dashT -= h) < 1e-7) {
          p.dashT = 0;
          const sp = Math.hypot(p.vx, p.vy); if (sp > P.maxSpeed) { p.vx *= P.maxSpeed / sp; p.vy *= P.maxSpeed / sp; }
        }
      } else {
        const air = p.airT > 0;
        const top = P.maxSpeed * (p.boostT > 0 ? P.boostMult : 1) * (air ? C.pads.steer : 1);
        const g = air ? C.pads.airGrip : P.grip * (rain ? C.rainGrip : 1);
        const k = Math.exp(-g * h), wx = dx * top, wy = dy * top;
        p.x += wx * h + (p.vx - wx) * (1 - k) / g;
        p.y += wy * h + (p.vy - wy) * (1 - k) / g;
        p.vx = wx + (p.vx - wx) * k; p.vy = wy + (p.vy - wy) * k;
      }
      if (p.airT > 0 && (p.airT -= h) < 1e-7) p.airT = 0;
      if (p.x < minX) { p.x = minX; p.vx = 0; }
      if (p.x > maxX) { p.x = maxX; p.vx = 0; }
      if (p.y < minY) { p.y = minY; p.vy = 0; }
      if (p.y > maxY) { p.y = maxY; p.vy = 0; }
    }
  }

  /** Dash: a burst in the held direction (straight ahead if none). */
  function applyDash(p, inp) {
    let dx = (inp && +inp.dx) || 0, dy = (inp && +inp.dy) || 0;
    if (!dx && !dy) dy = -1;
    const l = Math.hypot(dx, dy); dx /= l; dy /= l;
    p.vx = dx * C.dash.speed; p.vy = dy * C.dash.speed; p.dashT = C.dash.ms / 1000;
  }

  return { applyDash, roadTop, roadBottom, worldHeight, laneY, laneDir, startY, startX, stepPlayer };
});
