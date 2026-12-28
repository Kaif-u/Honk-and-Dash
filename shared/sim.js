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
   * Integrate one player step. inp = {dx, dy} in [-1, 1].
   * Acceleration + exponential friction gives a snappy-but-slidy feel; rain lowers grip.
   */
  function stepPlayer(p, inp, dt, lanes, rain, car) {
    // car = a playerCars entry (stats); missing = neutral. Rain lowers grip for everyone.
    const cm = car || { accelMul: 1, speedMul: 1, frictionMul: 1 };
    const ga = (rain ? C.rainGrip.accel : 1) * cm.accelMul;
    const gf = (rain ? C.rainGrip.friction : 1) * cm.frictionMul;
    let max = P.maxSpeed * cm.speedMul * (p.boostT > 0 ? P.boostMult : 1);
    // dash and jump-pad hops may exceed the normal top speed while they last
    if (p.dashT > 0) { p.dashT = Math.max(0, p.dashT - dt); max = Math.max(max, C.dash.speed); }
    if (p.airT > 0) { p.airT = Math.max(0, p.airT - dt); max = Math.max(max, C.pads.launch); }
    let dx = Math.max(-1, Math.min(1, +inp.dx || 0));
    let dy = Math.max(-1, Math.min(1, +inp.dy || 0));
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    p.vx += dx * P.accel * ga * dt;
    p.vy += dy * P.accel * ga * dt;
    const k = Math.exp(-P.friction * gf * dt);
    p.vx *= k; p.vy *= k;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > max) { p.vx *= max / sp; p.vy *= max / sp; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const minX = P.w / 2 + 6, maxX = W.width - P.w / 2 - 6;
    const minY = P.h / 2 + 4, maxY = worldHeight(lanes) - P.h / 2 - 4;
    if (p.x < minX) { p.x = minX; p.vx = 0; }
    if (p.x > maxX) { p.x = maxX; p.vx = 0; }
    if (p.y < minY) { p.y = minY; p.vy = 0; }
    if (p.y > maxY) { p.y = maxY; p.vy = 0; }
  }

  /** Dash: a burst in the held direction (straight ahead if none). */
  function applyDash(p, inp) {
    let dx = +inp.dx || 0, dy = +inp.dy || 0;
    if (!dx && !dy) dy = -1;
    const l = Math.hypot(dx, dy); dx /= l; dy /= l;
    p.vx = dx * C.dash.speed; p.vy = dy * C.dash.speed; p.dashT = C.dash.ms / 1000;
  }

  return { applyDash, roadTop, roadBottom, worldHeight, laneY, laneDir, startY, startX, stepPlayer };
});
