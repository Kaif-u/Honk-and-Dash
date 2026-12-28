/*
 * Server-side collision detection. Clients never decide collisions — they only render results.
 */
const C = require('../shared/config.js');
const P = C.player;

function playerBox(p) {
  const k = p.tinyT > 0 ? C.powerups.tinyScale : 1; // tiny power-up shrinks the hitbox too
  const w = P.w * P.hitboxScale * k, h = P.h * P.hitboxScale * k;
  return { x: p.x - w / 2, y: p.y - h / 2, w, h };
}
function vehicleBox(v) {
  // Slightly forgiving on traffic too (rounded corners of the drawings).
  const w = v.w * 0.92, h = v.h * 0.86;
  return { x: v.x - w / 2, y: v.y - h / 2, w, h };
}
function coneBox(c) { return { x: c.x - 11, y: c.y - 13, w: 22, h: 26 }; }
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const expand = (b, d) => ({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d });

/**
 * Check one active player against traffic.
 * Returns {crash: vehicle|cone|null, nearMisses: [vehicleId]}.
 * Near-miss = a vehicle was inside the "close" zone and has now left it without touching us.
 */
function checkTraffic(p, traffic) {
  const hb = playerBox(p);
  const near = expand(hb, C.nearMiss.distance);
  const result = { crash: null, nearMisses: [] };
  for (const c of traffic.cones) if (overlap(hb, coneBox(c))) { result.crash = { kind: 'cone', x: c.x, y: c.y }; return result; }
  const nowNear = new Set();
  for (const v of traffic.vehicles) {
    const vb = vehicleBox(v);
    if (overlap(hb, vb)) { result.crash = { kind: 'vehicle', type: v.type, x: v.x, y: v.y }; return result; }
    if (overlap(near, vb)) nowNear.add(v.id);
  }
  for (const id of p.nearSet) {
    if (!nowNear.has(id) && !p.awarded.has(id)) { p.awarded.add(id); result.nearMisses.push(id); }
  }
  p.nearSet = nowNear;
  return result;
}

/** Players shove each other (no crash, just chaos). Returns pairs that bumped this tick. */
function bumpPlayers(list) {
  const bumps = [];
  const R = P.bumpRadius;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= 2 * R || d === 0) continue;
      const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const ma = a.mass || 1, mb = b.mass || 1; // heavier cars are shoved less
      a.vx -= nx * P.bumpImpulse / ma; a.vy -= ny * P.bumpImpulse / ma;
      b.vx += nx * P.bumpImpulse / mb; b.vy += ny * P.bumpImpulse / mb;
      if (!a.bumpCd && !b.bumpCd) bumps.push([a, b]);
      a.bumpCd = b.bumpCd = 0.3;
    }
  }
  return bumps;
}

module.exports = { checkTraffic, bumpPlayers, playerBox, overlap };
