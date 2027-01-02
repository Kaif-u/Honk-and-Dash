// World scenery for each theme. The static parts (ground, road paint, buildings, trees...) are
// painted once per level into a big offscreen canvas; animated parts are drawn every frame.
import { INK, shade, rr, softShadow, sparkle } from './sprites.js';
const C = window.HD_CONFIG, S = window.HD_SIM;
const W = C.world.width;
const TAU = Math.PI * 2;
const TUN = 150; // how far the road continues into the tunnel structures on each side

export const THEMES = {
  city: {
    street: 'HONK ST', ground: '#6cc070', ground2: '#4f9e5b', walk: '#d9c9f2', walk2: '#bba6e0', curb: '#ff3cac', road: '#3d3757', line: '#ffe14d',
    median: '#ffb400', tunnel: '#8a80b0', night: false, clouds: true, vignette: 'rgba(40,10,70,.45)',
  },
  desert: {
    street: 'DUNE RD', ground: '#f2b96e', ground2: '#e09a52', walk: '#f7d9a6', walk2: '#e8bf80', curb: '#ff6b3d', road: '#5b4a57', line: '#ffffff',
    median: '#ffd23f', tunnel: '#d98a5a', night: false, clouds: true, vignette: 'rgba(110,40,10,.4)',
  },
  snow: {
    street: 'FROSTY LN', ground: '#f3f7ff', ground2: '#d6e2fb', walk: '#e2ebff', walk2: '#c3d2f2', curb: '#00b8e6', road: '#4a5478', line: '#bff3ff',
    median: '#ffd23f', tunnel: '#9fb3df', night: false, clouds: true, vignette: 'rgba(30,50,110,.4)',
  },
  neon: {
    street: 'NEON AVE', ground: '#140b2b', ground2: '#21104a', walk: '#2a1b55', walk2: '#1d1240', curb: '#ff3cac', road: '#120d26', line: '#00e5ff',
    median: '#ff3cac', tunnel: '#2e1f5e', night: true, clouds: false, vignette: 'rgba(5,0,20,.7)',
  },
  beach: {
    street: 'SURF BLVD', ground: '#f8dc98', ground2: '#ebc477', walk: '#fff0c9', walk2: '#f3d79c', curb: '#2bd9a0', road: '#4b5474', line: '#ffffff',
    median: '#ffd23f', tunnel: '#ffb27a', night: false, clouds: true, vignette: 'rgba(0,60,90,.35)',
  },
};

function rng(seed) { let a = seed >>> 0; return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ell = (c, x, y, rx, ry, r = 0) => { c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), r, 0, TAU); };
const inkS = (c, lw = 2) => { c.lineWidth = lw; c.strokeStyle = INK; c.stroke(); };

// ---------------------------------------------------------------- pattern tiles
function tile(size, res, draw) {
  const cv = document.createElement('canvas'); cv.width = cv.height = Math.round(size * res);
  const c = cv.getContext('2d'); c.scale(res, res); draw(c, size);
  return cv;
}
function pattern(ctx, cv, res) {
  const p = ctx.createPattern(cv, 'repeat');
  if (p.setTransform) p.setTransform(new DOMMatrix().scale(1 / res));
  return p;
}
function asphaltTile(th, res, night) {
  return tile(96, res, (c, n) => {
    const r = rng(7);
    c.fillStyle = th.road; c.fillRect(0, 0, n, n);
    for (let i = 0; i < 700; i++) {
      c.fillStyle = r() < 0.5 ? shade(th.road, 0.12 + r() * 0.1, 0.8) : shade(th.road, -0.25, 0.8);
      const s = r() < 0.9 ? 1 : 2; c.fillRect(r() * n, r() * n, s, s);
    }
    if (night) for (let i = 0; i < 18; i++) { c.fillStyle = r() < 0.5 ? 'rgba(0,229,255,.35)' : 'rgba(255,60,172,.35)'; c.fillRect(r() * n, r() * n, 1, 1); }
  });
}
function pavingTile(th, res) {
  return tile(48, res, (c, n) => {
    const r = rng(3);
    c.fillStyle = th.walk2; c.fillRect(0, 0, n, n);
    const bw = 24, bh = 12;
    for (let row = 0; row < 4; row++) for (let col = -1; col < 3; col++) {
      const x = col * bw + (row % 2) * (bw / 2), y = row * bh;
      c.fillStyle = shade(th.walk, (r() - 0.5) * 0.12);
      rr(c, x + 1, y + 1, bw - 2, bh - 2, 2.5); c.fill();
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x + 2, y + 1.5, bw - 5, 1.2);
    }
  });
}
function groundTile(theme, th, res) {
  return tile(128, res, (c, n) => {
    const r = rng(11);
    c.fillStyle = th.ground; c.fillRect(0, 0, n, n);
    if (theme === 'city') { // lawn: blotches + grass tufts
      for (let i = 0; i < 26; i++) { c.fillStyle = r() < 0.5 ? shade(th.ground, 0.08, 0.6) : shade(th.ground, -0.1, 0.5); ell(c, r() * n, r() * n, 6 + r() * 14, 4 + r() * 8); c.fill(); }
      c.strokeStyle = shade(th.ground, -0.25, 0.8); c.lineWidth = 1.1;
      for (let i = 0; i < 40; i++) { const x = r() * n, y = r() * n; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 1.5, y - 3.5); c.moveTo(x + 1.5, y); c.lineTo(x + 2.5, y - 3); c.stroke(); }
      for (let i = 0; i < 4; i++) { const x = r() * n, y = r() * n; c.fillStyle = ['#fff', '#ffe14d', '#ff7ac6'][i % 3]; for (let k = 0; k < 5; k++) { ell(c, x + Math.cos(k * 1.26) * 1.6, y + Math.sin(k * 1.26) * 1.6, 1.1, 1.1); c.fill(); } }
    } else if (theme === 'desert' || theme === 'beach') { // sand ripples and speckles
      c.strokeStyle = shade(th.ground, -0.12, 0.7); c.lineWidth = 1.4;
      for (let y = 6; y < n; y += 16) { c.beginPath(); for (let x = 0; x <= n; x += 8) c.lineTo(x, y + Math.sin((x / n) * TAU * 2 + y) * 3); c.stroke(); }
      for (let i = 0; i < 160; i++) { c.fillStyle = r() < 0.5 ? shade(th.ground, -0.2, 0.7) : 'rgba(255,255,255,.6)'; c.fillRect(r() * n, r() * n, 1.2, 1.2); }
    } else if (theme === 'snow') {
      for (let i = 0; i < 20; i++) { c.fillStyle = shade(th.ground2, 0, 0.45); ell(c, r() * n, r() * n, 8 + r() * 16, 4 + r() * 6); c.fill(); }
      for (let i = 0; i < 50; i++) { c.fillStyle = r() < 0.3 ? '#9ee7ff' : '#ffffff'; c.fillRect(r() * n, r() * n, 1.4, 1.4); }
    } else { // neon grid
      c.strokeStyle = 'rgba(180,107,255,.35)'; c.lineWidth = 1;
      for (let k = 0; k <= n; k += 32) { c.beginPath(); c.moveTo(k + 0.5, 0); c.lineTo(k + 0.5, n); c.moveTo(0, k + 0.5); c.lineTo(n, k + 0.5); c.stroke(); }
      for (let i = 0; i < 30; i++) { c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(r() * n, r() * n, 1, 1); }
    }
  });
}

// ---------------------------------------------------------------- props (top-down)
function shadowBlob(c, x, y, rx, ry, a = 0.3) { c.fillStyle = `rgba(18,6,40,${a})`; ell(c, x + rx * 0.25, y + ry * 0.45, rx, ry * 0.8); c.fill(); }
function tree(c, x, y, r, col) {
  shadowBlob(c, x + 4, y + 6, r, r);
  const blobs = [[0, 0, 1], [-0.45, -0.2, 0.62], [0.42, -0.25, 0.6], [0.1, 0.4, 0.62], [-0.3, 0.35, 0.5]];
  for (const [bx, by, br] of blobs) { ell(c, x + bx * r, y + by * r, br * r, br * r); c.fillStyle = col; c.fill(); inkS(c, 1.8); }
  for (const [bx, by, br] of blobs) { ell(c, x + bx * r, y + by * r, br * r * 0.98, br * r * 0.98); c.fillStyle = col; c.fill(); }
  for (const [bx, by, br] of blobs) { ell(c, x + bx * r - br * r * 0.25, y + by * r - br * r * 0.3, br * r * 0.45, br * r * 0.35); c.fillStyle = shade(col, 0.25); c.fill(); }
  for (let k = 0; k < 3; k++) { ell(c, x + (k - 1) * r * 0.4, y + r * 0.1 + (k % 2) * r * 0.2, 2, 2); c.fillStyle = '#ff5a8a'; c.fill(); }
}
function pine(c, x, y, r, snowy) {
  shadowBlob(c, x + 5, y + 8, r, r * 0.9);
  for (const [k, col] of [[1, '#2f7d5e'], [0.72, '#3e9970'], [0.42, '#56b585']]) {
    c.beginPath(); for (let i = 0; i < 16; i++) { const a = i * TAU / 16 + k, rad = (i % 2 ? 0.62 : 1) * r * k; c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
    c.closePath(); c.fillStyle = col; c.fill(); inkS(c, 1.5);
    if (snowy) { c.fillStyle = '#ffffff'; for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + k + 0.2; ell(c, x + Math.cos(a) * r * k * 0.75, y + Math.sin(a) * r * k * 0.75, r * 0.12 * k + 1, r * 0.08 * k + 1, a); c.fill(); } }
  }
  ell(c, x, y, 2.5, 2.5); c.fillStyle = '#ffe14d'; c.fill(); inkS(c, 1);
}
function palm(c, x, y, r, rot = 0) {
  shadowBlob(c, x + 6, y + 8, r * 0.9, r * 0.8, 0.25);
  for (let i = 0; i < 7; i++) {
    const a = rot + i * TAU / 7, ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
    c.beginPath(); c.moveTo(x, y);
    c.quadraticCurveTo(x + Math.cos(a - 0.35) * r * 0.6, y + Math.sin(a - 0.35) * r * 0.6, ex, ey);
    c.quadraticCurveTo(x + Math.cos(a + 0.35) * r * 0.6, y + Math.sin(a + 0.35) * r * 0.6, x, y);
    c.fillStyle = i % 2 ? '#2fa35a' : '#3fbf6a'; c.fill(); inkS(c, 1.4);
    c.beginPath(); c.moveTo(x, y); c.lineTo(ex * 0.9 + x * 0.1, ey * 0.9 + y * 0.1); c.strokeStyle = '#1f7a40'; c.lineWidth = 1; c.stroke();
  }
  for (let k = 0; k < 3; k++) { ell(c, x + Math.cos(k * 2.1) * 3, y + Math.sin(k * 2.1) * 3, 3, 3); c.fillStyle = '#8b5a2b'; c.fill(); inkS(c, 1); }
}
function cactus(c, x, y, r) {
  shadowBlob(c, x + 4, y + 5, r, r * 0.8, 0.28);
  c.beginPath(); for (let i = 0; i < 16; i++) { const rad = (i % 2 ? 0.55 : 1) * r; c.lineTo(x + Math.cos(i * TAU / 16) * rad, y + Math.sin(i * TAU / 16) * rad); }
  c.closePath(); c.fillStyle = '#3fae6a'; c.fill(); inkS(c, 1.6);
  ell(c, x - r * 0.2, y - r * 0.2, r * 0.35, r * 0.3); c.fillStyle = '#6fd08e'; c.fill();
  if (r > 9) { ell(c, x, y, 3, 3); c.fillStyle = '#ff7ac6'; c.fill(); inkS(c, 1); }
}
function rock(c, x, y, r, col) {
  shadowBlob(c, x + 3, y + 4, r, r * 0.7, 0.3);
  c.beginPath(); for (let i = 0; i < 7; i++) { const a = i * TAU / 7, rad = r * (0.75 + ((i * 37) % 5) / 14); c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad * 0.8); }
  c.closePath(); c.fillStyle = col; c.fill(); inkS(c, 1.6);
  ell(c, x - r * 0.25, y - r * 0.25, r * 0.35, r * 0.2); c.fillStyle = 'rgba(255,255,255,.35)'; c.fill();
}
function umbrella(c, x, y, r, a, b) {
  shadowBlob(c, x + 8, y + 10, r, r * 0.8, 0.25);
  for (let i = 0; i < 8; i++) { c.beginPath(); c.moveTo(x, y); c.arc(x, y, r, i * TAU / 8, (i + 1) * TAU / 8); c.closePath(); c.fillStyle = i % 2 ? a : b; c.fill(); }
  ell(c, x, y, r, r); inkS(c, 1.8); ell(c, x, y, 2.5, 2.5); c.fillStyle = '#fff'; c.fill(); inkS(c, 1);
}
function towel(c, x, y, rot, a) {
  c.save(); c.translate(x, y); c.rotate(rot);
  rr(c, -9, -16, 18, 32, 2); c.fillStyle = '#fff'; c.fill(); inkS(c, 1.3);
  c.fillStyle = a; for (let k = -16; k < 16; k += 8) c.fillRect(-9, k, 18, 4);
  rr(c, -9, -16, 18, 32, 2); inkS(c, 1.3); c.restore();
}
function snowman(c, x, y) {
  shadowBlob(c, x + 4, y + 6, 13, 11, 0.22);
  ell(c, x, y, 12, 12); c.fillStyle = '#fff'; c.fill(); inkS(c, 1.6);
  ell(c, x - 1, y - 3, 8, 8); c.fillStyle = '#fff'; c.fill(); inkS(c, 1.4);
  ell(c, x - 2, y - 5, 5, 5); c.fillStyle = '#2b2346'; c.fill(); inkS(c, 1.2);
  c.beginPath(); c.moveTo(x + 4, y - 3); c.lineTo(x + 12, y - 1); c.lineTo(x + 4, y); c.closePath(); c.fillStyle = '#ff8a3d'; c.fill(); inkS(c, 1);
  c.strokeStyle = '#e8343f'; c.lineWidth = 3; c.beginPath(); c.arc(x - 1, y - 3, 8, 0.3, 1.4); c.stroke();
}
function bench(c, x, y, col) {
  shadowBlob(c, x + 3, y + 4, 18, 6, 0.3);
  rr(c, -18 + x, y - 5, 36, 10, 2); c.fillStyle = col; c.fill(); inkS(c, 1.4);
  c.strokeStyle = shade(col, -0.35); c.lineWidth = 1; for (const k of [-1.5, 1.5]) { c.beginPath(); c.moveTo(x - 17, y + k); c.lineTo(x + 17, y + k); c.stroke(); }
}
function hydrant(c, x, y) {
  shadowBlob(c, x + 2, y + 3, 6, 5, 0.3);
  ell(c, x, y, 6, 6); c.fillStyle = '#e8343f'; c.fill(); inkS(c, 1.4);
  ell(c, x, y, 3, 3); c.fillStyle = '#ff7a85'; c.fill(); inkS(c, 1);
  rr(c, x - 9, y - 2, 18, 4, 2); c.fillStyle = '#c42d38'; c.fill(); inkS(c, 1);
}
function lampPost(c, x, y, night) {
  shadowBlob(c, x + 6, y + 6, 6, 4, 0.3);
  ell(c, x, y, 4.5, 4.5); c.fillStyle = '#3a3150'; c.fill(); inkS(c, 1.3);
  rr(c, x - 1.5, y - 1.5, 16, 3, 1.5); c.fillStyle = '#3a3150'; c.fill();
  ell(c, x + 15, y, 5, 4); c.fillStyle = night ? '#fff6c2' : '#e8e3f5'; c.fill(); inkS(c, 1.3);
}
function planter(c, x, y, col) {
  shadowBlob(c, x + 3, y + 4, 12, 12, 0.3);
  rr(c, x - 11, y - 11, 22, 22, 4); c.fillStyle = '#9a8cc0'; c.fill(); inkS(c, 1.5);
  tree(c, x, y, 9, col);
}

// ---------------------------------------------------------------- the top band, per theme
function topBand(c, theme, th, r, x0, x1, y0) {
  const yb = -8; // bottom of the band (top edge of the finish sidewalk is y = 0)
  if (theme === 'city' || theme === 'neon') {
    const neon = theme === 'neon';
    let x = x0;
    const roofs = neon ? ['#2a1b55', '#331f63', '#241449', '#3a2470'] : ['#ffb3c7', '#b9a6ff', '#9fe3ff', '#ffe08a', '#ffc49b', '#b8f2c2'];
    while (x < x1) {
      const bw = 90 + r() * 90, by = yb - 10 - r() * 40, col = roofs[Math.floor(r() * roofs.length)];
      const top = y0 - 20, path = () => rr(c, x, top, bw, by - top, 6);
      softShadow(c, path, 6, 12, 10, 0.45);
      for (let i = 12; i > 0; i -= 1) { c.save(); c.translate(0, i); path(); c.fillStyle = shade(col, -0.45); c.fill(); c.restore(); }
      // windows on the visible wall
      c.save(); c.beginPath(); c.rect(x, by, bw, 12); c.clip();
      for (let wx = x + 6; wx < x + bw - 8; wx += 12) { c.fillStyle = neon ? (r() < 0.5 ? '#00e5ff' : '#ff3cac') : r() < 0.4 ? '#ffe98a' : '#3d3168'; c.fillRect(wx, by + 3, 7, 6); }
      c.restore();
      c.save(); c.translate(0, 12); path(); inkS(c, 2); c.restore();
      path(); c.fillStyle = col; c.fill(); inkS(c, 2.2);
      // parapet
      rr(c, x + 4, top + 4, bw - 8, by - top - 8, 4); c.lineWidth = 3; c.strokeStyle = shade(col, -0.12); c.stroke();
      // roof details
      const cy = (top + by) / 2, kind = Math.floor(r() * 5);
      if (neon) {
        c.save(); c.shadowBlur = 14; const nc = r() < 0.5 ? '#ff3cac' : '#00e5ff'; c.shadowColor = nc; c.strokeStyle = nc; c.lineWidth = 3;
        if (kind < 2) { c.font = 'bold 22px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeText(['HONK', '24/7', 'DASH', 'VROOM', 'BEEP'][Math.floor(r() * 5)], x + bw / 2, by - 24); }
        else if (kind < 4) { c.beginPath(); c.arc(x + bw / 2, by - 26, 14, 0, TAU); c.stroke(); c.beginPath(); c.moveTo(x + bw / 2 - 7, by - 26); c.lineTo(x + bw / 2 + 8, by - 26); c.lineTo(x + bw / 2 + 2, by - 32); c.stroke(); }
        else { rr(c, x + 14, by - 40, bw - 28, 26, 6); c.stroke(); }
        c.restore();
      } else if (kind === 0) { // water tower
        const wx = x + bw * 0.3;
        softShadow(c, () => { c.beginPath(); c.arc(wx, by - 30, 14, 0, TAU); }, 6, 8, 6, 0.4);
        c.beginPath(); c.arc(wx, by - 30, 14, 0, TAU); c.fillStyle = '#c98a5a'; c.fill(); inkS(c, 1.8);
        c.beginPath(); c.arc(wx, by - 30, 9, 0, TAU); c.strokeStyle = '#8b5a2b'; c.lineWidth = 2; c.stroke();
        c.beginPath(); c.moveTo(wx, by - 44); c.lineTo(wx + 4, by - 30); c.lineTo(wx, by - 30); c.closePath(); c.fillStyle = '#e8b07a'; c.fill();
      } else if (kind === 1) { // rooftop garden
        rr(c, x + 10, by - 50, bw - 20, 38, 6); c.fillStyle = '#6cc070'; c.fill(); inkS(c, 1.5);
        for (let k = 0; k < 3; k++) tree(c, x + 22 + k * (bw - 44) / 2, by - 31, 9, ['#3fae6a', '#56b585', '#2f9d5e'][k]);
      } else if (kind === 2) { // helipad
        c.beginPath(); c.arc(x + bw / 2, by - 30, 18, 0, TAU); c.fillStyle = '#4a4268'; c.fill(); inkS(c, 1.8);
        c.font = 'bold 20px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffe14d'; c.fillText('H', x + bw / 2, by - 29);
      } else if (kind === 3) { // solar panels
        for (let k = 0; k < Math.floor((bw - 20) / 22); k++) { rr(c, x + 10 + k * 22, by - 46, 18, 26, 2); c.fillStyle = '#2b3f8a'; c.fill(); inkS(c, 1.3); c.strokeStyle = '#6e8de0'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x + 19 + k * 22, by - 46); c.lineTo(x + 19 + k * 22, by - 20); c.moveTo(x + 10 + k * 22, by - 33); c.lineTo(x + 28 + k * 22, by - 33); c.stroke(); }
      } else { // AC units and a skylight
        for (let k = 0; k < 2; k++) { const ax = x + 14 + k * 26; rr(c, ax, by - 36, 20, 16, 2); c.fillStyle = '#eef0f8'; c.fill(); inkS(c, 1.4); c.beginPath(); c.arc(ax + 10, by - 28, 5, 0, TAU); c.fillStyle = '#3a3150'; c.fill(); }
        rr(c, x + bw - 42, by - 44, 28, 22, 3); c.fillStyle = '#9fdcff'; c.fill(); inkS(c, 1.4);
      }
      x += bw + 10 + r() * 14;
    }
    // a hedge / fence along the edge of the sidewalk
    c.fillStyle = neon ? '#ff3cac' : '#3fae6a';
    if (neon) { c.save(); c.shadowColor = '#ff3cac'; c.shadowBlur = 10; c.fillRect(x0, yb + 2, x1 - x0, 3); c.restore(); }
    else for (let hx = x0; hx < x1; hx += 14) { ell(c, hx, yb + 3, 9, 6); c.fillStyle = hx % 28 ? '#3fae6a' : '#4fbe78'; c.fill(); inkS(c, 1.2); }
  } else if (theme === 'desert') {
    for (let i = 0; i < 9; i++) { // mesas: stacked plateaus with contour rings
      const mx = x0 + r() * (x1 - x0), my = y0 + 40 + r() * (yb - y0 - 100), mr = 60 + r() * 80;
      const pts = Array.from({ length: 11 }, (_, k) => 0.75 + r() * 0.35);
      for (let L = 0; L < 4; L++) {
        const k = 1 - L * 0.2;
        c.beginPath(); pts.forEach((p, j) => { const a = j * TAU / 11; c.lineTo(mx + Math.cos(a) * mr * p * k, my + Math.sin(a) * mr * p * k * 0.65); }); c.closePath();
        if (L === 0) softShadow(c, () => { c.beginPath(); pts.forEach((p, j) => { const a = j * TAU / 11; c.lineTo(mx + Math.cos(a) * mr * p, my + Math.sin(a) * mr * p * 0.65); }); c.closePath(); }, 8, 12, 10, 0.35);
        c.fillStyle = ['#c8643a', '#d97a45', '#e89356', '#f2aa6a'][L]; c.fill(); inkS(c, 1.6);
      }
    }
    for (let i = 0; i < 26; i++) cactus(c, x0 + r() * (x1 - x0), y0 + 20 + r() * (yb - y0 - 30), 6 + r() * 7);
    for (let i = 0; i < 14; i++) rock(c, x0 + r() * (x1 - x0), y0 + 20 + r() * (yb - y0 - 30), 4 + r() * 6, '#b98a6a');
  } else if (theme === 'snow') {
    // frozen lake
    const lx0 = x0 + 120, lx1 = x1 - 120, ly0 = y0 + 20, ly1 = yb - 40;
    const lake = () => { c.beginPath(); for (let k = 0; k <= 40; k++) { const u = k / 40, x = lx0 + (lx1 - lx0) * u; c.lineTo(x, ly1 + Math.sin(u * 17) * 8); } c.lineTo(lx1, ly0); c.lineTo(lx0, ly0); c.closePath(); };
    lake(); const g = c.createLinearGradient(0, ly0, 0, ly1); g.addColorStop(0, '#7fc8ef'); g.addColorStop(1, '#c4ecff'); c.fillStyle = g; c.fill(); inkS(c, 2.2);
    c.save(); lake(); c.clip();
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.6;
    for (let i = 0; i < 12; i++) { const x = lx0 + r() * (lx1 - lx0), y = ly0 + r() * (ly1 - ly0); c.beginPath(); c.ellipse(x, y, 30 + r() * 50, 10 + r() * 16, r(), 0, Math.PI * (1 + r())); c.stroke(); } // skate marks
    c.strokeStyle = 'rgba(40,90,150,.5)'; c.lineWidth = 1;
    for (let i = 0; i < 8; i++) { let x = lx0 + r() * (lx1 - lx0), y = ly0 + r() * (ly1 - ly0); c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 20; c.lineTo(x, y); } c.stroke(); } // cracks
    c.restore();
    for (let i = 0; i < 12; i++) pine(c, x0 + r() * 110, y0 + 30 + r() * (yb - y0 - 50), 14 + r() * 8, true);
    for (let i = 0; i < 12; i++) pine(c, x1 - r() * 110, y0 + 30 + r() * (yb - y0 - 50), 14 + r() * 8, true);
    snowman(c, lx0 + 60, ly1 + 22); snowman(c, lx1 - 90, ly1 + 24);
  } else if (theme === 'beach') {
    const shore = yb - 70;
    c.fillStyle = '#20a5d8'; c.fillRect(x0, y0 - 40, x1 - x0, shore - y0 + 40);
    const g = c.createLinearGradient(0, y0, 0, shore); g.addColorStop(0, '#0b6fb0'); g.addColorStop(0.7, '#1fb2e0'); g.addColorStop(1, '#6fe3ef');
    c.fillStyle = g; c.fillRect(x0, y0 - 40, x1 - x0, shore - y0 + 40);
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2;
    for (let i = 0; i < 40; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (shore - y0 - 20); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 8, y - 5, x + 16, y); c.stroke(); }
    // wet sand
    c.fillStyle = '#e6c27f'; c.beginPath(); c.moveTo(x0, shore); for (let x = x0; x <= x1; x += 20) c.lineTo(x, shore + 10 + Math.sin(x * 0.03) * 5); c.lineTo(x1, shore); c.closePath(); c.fill();
    // floating ring + a boat
    ell(c, x0 + 300, y0 + 70, 12, 12); c.lineWidth = 6; c.strokeStyle = '#ff5a5f'; c.stroke(); inkS(c, 1);
    c.save(); c.translate(x1 - 340, y0 + 90); rr(c, -26, -10, 52, 20, 10); c.fillStyle = '#ffffff'; c.fill(); inkS(c, 1.8); rr(c, -10, -6, 20, 12, 4); c.fillStyle = '#ff7ac6'; c.fill(); inkS(c, 1.2); c.restore();
    for (let i = 0; i < 10; i++) {
      const x = x0 + 60 + i * (x1 - x0 - 120) / 9 + (r() - 0.5) * 30, y = shore + 32 + r() * 14;
      if (i % 3 === 0) umbrella(c, x, y, 18, ['#ff3cac', '#00c2a8', '#ffb400'][i % 3], '#fff');
      else if (i % 3 === 1) towel(c, x, y, 0.3 + r() * 0.6, ['#3d7cff', '#ff8a3d', '#b46bff'][i % 3]);
      else { c.save(); c.translate(x, y); c.rotate(r()); ell(c, 0, 0, 22, 6); c.fillStyle = '#ffe14d'; c.fill(); inkS(c, 1.4); c.fillStyle = '#ff3cac'; c.fillRect(-2, -6, 4, 12); c.restore(); }
    }
  }
}

// ---------------------------------------------------------------- side and bottom fillers
function scatter(c, theme, r, x, y) {
  const k = r();
  if (theme === 'city') { if (k < 0.75) tree(c, x, y, 14 + r() * 10, ['#3fae6a', '#56b585', '#2f9d5e', '#7cc95a'][Math.floor(r() * 4)]); else bench(c, x, y, '#ff8a3d'); }
  else if (theme === 'desert') { if (k < 0.55) cactus(c, x, y, 7 + r() * 8); else rock(c, x, y, 5 + r() * 9, '#b98a6a'); }
  else if (theme === 'snow') { if (k < 0.85) pine(c, x, y, 13 + r() * 9, true); else snowman(c, x, y); }
  else if (theme === 'neon') {
    c.save(); const col = k < 0.5 ? '#ff3cac' : '#00e5ff'; c.shadowColor = col; c.shadowBlur = 12; c.strokeStyle = col; c.lineWidth = 2.5;
    if (k < 0.33) { c.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 16, y + Math.sin(a) * 16); } c.stroke(); }
    else if (k < 0.66) { c.strokeRect(x - 12, y - 12, 24, 24); }
    else { c.beginPath(); c.arc(x, y, 10, 0, TAU); c.stroke(); }
    c.restore();
  } else { if (k < 0.6) palm(c, x, y, 20 + r() * 8, r() * 6); else umbrella(c, x, y, 14, '#ff7ac6', '#fff'); }
}

// ---------------------------------------------------------------- the road itself
function road(c, lvl, th, res, theme) {
  const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes), LH = C.world.laneHeight, worldH = S.worldHeight(lvl.lanes);
  const r = rng(lvl.lanes * 31 + theme.length);
  // sidewalks (finish and start) with paving pattern
  c.fillStyle = pattern(c, pavingTile(th, res), res);
  c.fillRect(-TUN - 40, 0, W + TUN * 2 + 80, rt); c.fillRect(-TUN - 40, rb, W + TUN * 2 + 80, worldH - rb);
  // asphalt
  c.fillStyle = pattern(c, asphaltTile(th, res, th.night), res);
  c.fillRect(-TUN - 40, rt, W + TUN * 2 + 80, rb - rt);
  // worn tyre tracks in every lane
  for (let i = 0; i < lvl.lanes; i++) {
    if (i === lvl.island) continue;
    const y = S.laneY(i);
    for (const o of [-11, 11]) { const g = c.createLinearGradient(0, y + o - 5, 0, y + o + 5); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(10,4,25,.1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(-TUN, y + o - 5, W + TUN * 2, 10); }
  }
  // lane lines: dashed between same-direction lanes, a double line at the centre
  const mid = Math.floor(lvl.lanes / 2);
  for (let i = 1; i < lvl.lanes; i++) {
    const y = rt + i * LH;
    if (i === lvl.island || i === lvl.island + 1) continue; // the kerb is the line here
    if (i === mid) {
      c.fillStyle = th.median;
      if (th.night) { c.save(); c.shadowColor = th.median; c.shadowBlur = 10; }
      c.fillRect(-TUN, y - 5, W + TUN * 2, 3); c.fillRect(-TUN, y + 2, W + TUN * 2, 3);
      if (th.night) c.restore();
    } else {
      if (th.night) { c.save(); c.shadowColor = th.line; c.shadowBlur = 8; }
      c.fillStyle = th.line;
      for (let x = -TUN + 10; x < W + TUN; x += 64) rr(c, x, y - 2.5, 34, 5, 2), c.fill();
      if (th.night) c.restore();
    }
  }
  // road edge lines
  c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(-TUN, rt + 5, W + TUN * 2, 3); c.fillRect(-TUN, rb - 8, W + TUN * 2, 3);
  // painted direction arrows and words
  c.save(); c.globalAlpha = 0.22; c.fillStyle = '#ffffff';
  for (let i = 0; i < lvl.lanes; i++) {
    if (i === lvl.island) continue;
    const d = S.laneDir(i, lvl.lanes), y = S.laneY(i);
    for (const x of [120, W - 120]) { c.save(); c.translate(x + (i % 2) * 40, y); c.scale(d, 1); c.beginPath(); c.moveTo(-22, -3); c.lineTo(6, -3); c.lineTo(6, -9); c.lineTo(20, 0); c.lineTo(6, 9); c.lineTo(6, 3); c.lineTo(-22, 3); c.closePath(); c.fill(); c.restore(); }
  }
  c.restore();
  // crosswalk on traffic-light levels
  if (lvl.lights) {
    const cx = C.lights.crosswalkX, cw = C.lights.crosswalkW;
    c.fillStyle = 'rgba(255,255,255,.88)';
    for (let x = cx - cw / 2 + 4; x < cx + cw / 2 - 4; x += 16) rr(c, x, rt + 10, 10, rb - rt - 20, 2), c.fill();
    c.fillStyle = 'rgba(255,255,255,.9)';
    c.fillRect(cx - cw / 2 - 16, rt + 10, 5, (rb - rt) / 2 - 14); c.fillRect(cx + cw / 2 + 11, (rt + rb) / 2 + 4, 5, (rb - rt) / 2 - 14);
  }
  // the safe island: kerbs, grass, flowers
  const isl = lvl.island > 0 ? rt + lvl.island * LH : 0;
  if (isl) {
    c.fillStyle = pattern(c, pavingTile(th, res), res); c.fillRect(-TUN - 40, isl, W + TUN * 2 + 80, LH);
    c.fillStyle = pattern(c, groundTile(theme, th, res), res); c.fillRect(-TUN - 40, isl + 15, W + TUN * 2 + 80, LH - 30);
    if (!th.night) for (let i = 0; i < 60; i++) { ell(c, r() * W, isl + 19 + r() * (LH - 38), 2.6, 2.6); c.fillStyle = ['#ffffff', '#ff7ac6', '#ffe14d'][i % 3]; c.fill(); }
    c.save(); c.globalAlpha = 0.5; c.fillStyle = '#ffffff'; c.font = 'bold 22px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const x of [W * 0.25, W * 0.75]) c.fillText(window.HD_MEMES.island, x, isl + LH / 2 + 1); c.restore();
  }
  // curbs: lifted kerb stones with alternating paint
  for (const [y, dir] of isl ? [[rt, -1], [isl, 1], [isl + LH, -1], [rb, 1]] : [[rt, -1], [rb, 1]]) {
    for (let x = -TUN - 40; x < W + TUN + 40; x += 20) {
      const kx = Math.floor((x + TUN + 40) / 20);
      c.fillStyle = kx % 2 ? '#ffffff' : th.curb;
      c.fillRect(x, dir < 0 ? y - 7 : y, 20, 7);
    }
    c.fillStyle = 'rgba(18,6,40,.45)'; c.fillRect(-TUN - 40, dir < 0 ? y : y + 7, W + TUN * 2 + 80, dir < 0 ? 4 : 2);
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(-TUN - 40, dir < 0 ? y - 7 : y, W + TUN * 2 + 80, 1.5);
  }
  // puddles on rainy levels
  if (lvl.rain) for (let i = 0; i < 9; i++) {
    const x = r() * W, y = rt + 12 + r() * (rb - rt - 24);
    ell(c, x, y, 18 + r() * 22, 6 + r() * 5); c.fillStyle = 'rgba(160,210,255,.28)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(x - 4, y - 1, 8, 2, 0, Math.PI, TAU); c.stroke();
  }

  // ---- finish line: chequered strip + big painted FINISH
  for (let x = 0; x < W; x += 12) for (let k = 0; k < 2; k++) { c.fillStyle = ((x / 12 + k) % 2) ? '#1b1033' : '#ffffff'; c.fillRect(x, rt - 30 + k * 12, 12, 12); }
  c.strokeStyle = INK; c.lineWidth = 2; c.strokeRect(0, rt - 30, W, 24);
  c.save(); c.font = 'bold 46px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.globalAlpha = 0.55; c.lineWidth = 6; c.strokeStyle = INK; c.strokeText('FINISH', W / 2, 44);
  const fg = c.createLinearGradient(0, 24, 0, 64); fg.addColorStop(0, '#fff36b'); fg.addColorStop(1, '#ff8a3d'); c.fillStyle = fg; c.fillText('FINISH', W / 2, 44);
  c.restore();
  // ---- start grid: a numbered box for every player slot
  const sy = S.startY(lvl.lanes);
  c.save(); c.setLineDash([7, 5]); c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.45)';
  c.font = 'bold 13px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let s = 0; s < 8; s++) {
    const x = S.startX(s);
    rr(c, x - 24, sy - 32, 48, 64, 8); c.stroke();
    c.fillStyle = th.night ? 'rgba(255,255,255,.6)' : 'rgba(27,16,51,.45)'; c.fillText(String(s + 1), x, sy + 40);
  }
  c.restore();
  c.save(); c.globalAlpha = th.night ? 0.5 : 0.3; c.fillStyle = th.night ? '#ffffff' : INK; c.font = 'bold 18px Bungee, Impact, sans-serif'; c.textAlign = 'center';
  c.fillText('START', W / 2, worldH - 8); c.restore();
  // street furniture on the sidewalks (kept to the far edges so it never hides a car)
  if (theme !== 'neon') { planter(c, 20, rt - 50, '#3fae6a'); planter(c, W - 20, rt - 50, '#3fae6a'); }
  return { rt, rb, worldH };
}

/** Tunnels / overpasses at both road ends: the traffic enters and leaves through them. */
function tunnels(c, lvl, th) {
  const rt = S.roadTop(), rb = S.roadBottom(lvl.lanes);
  for (const side of [-1, 1]) {
    const x = side < 0 ? -TUN - 60 : W, w = TUN + 60, y = rt - 34, h = rb - rt + 68;
    const path = () => rr(c, x, y, w, h, 6);
    softShadow(c, path, side * -10, 14, 14, 0.55);
    for (let i = 14; i > 0; i -= 1) { c.save(); c.translate(0, i); path(); c.fillStyle = shade(th.tunnel, -0.5); c.fill(); c.restore(); }
    c.save(); c.translate(0, 14); path(); inkS(c, 2.2); c.restore();
    path(); const g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(side < 0 ? 0 : 1, shade(th.tunnel, -0.1)); g.addColorStop(side < 0 ? 1 : 0, shade(th.tunnel, 0.2));
    c.fillStyle = g; c.fill(); inkS(c, 2.4);
    // concrete seams
    c.strokeStyle = shade(th.tunnel, -0.25); c.lineWidth = 1.5;
    for (let yy = y + 30; yy < y + h; yy += 40) { c.beginPath(); c.moveTo(x + 6, yy); c.lineTo(x + w - 6, yy); c.stroke(); }
    // hazard stripes along the road-facing lip
    const lipX = side < 0 ? x + w - 14 : x;
    c.save(); c.beginPath(); c.rect(lipX, y, 14, h); c.clip();
    c.fillStyle = '#ffd23f'; c.fillRect(lipX, y, 14, h);
    c.fillStyle = INK; for (let yy = y - 20; yy < y + h + 20; yy += 16) { c.beginPath(); c.moveTo(lipX, yy); c.lineTo(lipX + 14, yy + 8); c.lineTo(lipX + 14, yy + 16); c.lineTo(lipX, yy + 8); c.closePath(); c.fill(); }
    c.restore(); c.beginPath(); c.rect(lipX, y, 14, h); inkS(c, 2);
    // planters and a street sign on top
    const mx = x + w / 2 - side * 6;
    for (let yy = y + 26; yy < y + h - 20; yy += 70) {
      rr(c, mx - 22, yy, 44, 30, 6); c.fillStyle = shade(th.tunnel, -0.18); c.fill(); inkS(c, 1.5);
      if (th.night) { c.save(); c.shadowBlur = 10; c.shadowColor = '#00e5ff'; c.strokeStyle = '#00e5ff'; c.lineWidth = 2; rr(c, mx - 18, yy + 4, 36, 22, 4); c.stroke(); c.restore(); }
      else for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(mx - 12 + k * 12, yy + 15, 7, 0, TAU); c.fillStyle = ['#3fae6a', '#56b585', '#2f9d5e'][k]; c.fill(); inkS(c, 1.2); c.beginPath(); c.arc(mx - 13 + k * 12, yy + 13, 2, 0, TAU); c.fillStyle = '#ff7ac6'; c.fill(); }
    }
    // street-name sign
    c.save(); c.translate(mx, y + h / 2); c.rotate(side * Math.PI / 2);
    rr(c, -62, -13, 124, 26, 5); c.fillStyle = '#1f8a5b'; c.fill(); inkS(c, 2); rr(c, -58, -9, 116, 18, 3); c.strokeStyle = '#ffffff'; c.lineWidth = 1.5; c.stroke();
    c.font = 'bold 14px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffffff'; c.fillText(th.street, 0, 1);
    c.restore();
  }
}

// ---------------------------------------------------------------- public API
export class Scenery {
  constructor() { this.key = ''; this.layer = null; this.tw = []; this.gulls = []; this.t = 0; }

  get theme() { return THEMES[this.themeName] || THEMES.city; }

  /** Rebuild the static layer when the level, theme or resolution changes. */
  ensure(lvl, res) {
    res = Math.max(0.75, Math.min(1.5, Math.round(res * 4) / 4));
    const key = `${lvl.lanes}|${lvl.theme}|${lvl.lights ? 1 : 0}|${lvl.rain ? 1 : 0}|${res}|${this.fontsOk ? 1 : 0}`;
    if (key === this.key) return;
    this.key = key; this.themeName = lvl.theme; this.lvl = lvl;
    const th = this.theme, worldH = S.worldHeight(lvl.lanes);
    const x0 = -700, x1 = W + 700, y0 = -480, y1 = worldH + 480;
    const cv = this.layer ? this.layer.cv : document.createElement('canvas');
    cv.width = Math.ceil((x1 - x0) * res); cv.height = Math.ceil((y1 - y0) * res);
    const c = cv.getContext('2d');
    c.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = pattern(c, groundTile(lvl.theme, th, res), res); c.fillRect(x0, y0, x1 - x0, y1 - y0);
    const r = rng(lvl.lanes * 977 + lvl.theme.length * 13);
    // fillers on the sides and below the start
    for (let i = 0; i < 70; i++) {
      const side = r() < 0.5 ? -1 : 1, x = side < 0 ? x0 + 30 + r() * (-TUN - 90 - x0) : W + TUN + 90 + r() * (x1 - W - TUN - 120);
      scatter(c, lvl.theme, r, x, y0 + 30 + r() * (y1 - y0 - 60));
    }
    for (let i = 0; i < 26; i++) scatter(c, lvl.theme, r, -TUN + r() * (W + TUN * 2), worldH + 40 + r() * (y1 - worldH - 70));
    topBand(c, lvl.theme, th, r, x0, x1, y0);
    c.fillStyle = th.night ? 'rgba(8,3,20,.35)' : 'rgba(40,20,80,.16)';
    c.fillRect(x0, y0, x1 - x0, -y0); c.fillRect(x0, worldH, x1 - x0, y1 - worldH);
    c.fillRect(x0, 0, -TUN - 60 - x0, worldH); c.fillRect(W + TUN + 60, 0, x1 - W - TUN - 60, worldH);
    road(c, lvl, th, res, lvl.theme);
    tunnels(c, lvl, th);
    this.layer = { cv, x0, y0, w: x1 - x0, h: y1 - y0 };
    // decorative movers
    const rr2 = rng(5);
    this.tw = Array.from({ length: lvl.theme === 'desert' ? 3 : 0 }, () => ({ x: rr2() * W, y: rr2() < 0.5 ? 20 + rr2() * 60 : worldH - 60 + rr2() * 40, v: 40 + rr2() * 50, s: 0.8 + rr2() * 0.5 }));
    this.gulls = Array.from({ length: lvl.theme === 'beach' ? 5 : lvl.theme === 'city' ? 3 : 0 }, () => ({ x: rr2() * W, y: -200 + rr2() * (worldH + 200), v: 30 + rr2() * 40, ph: rr2() * 6 }));
    this.balloons = Array.from({ length: 13 }, (_, i) => ({ c: ['#ff3cac', '#00e5ff', '#ffe14d', '#7cff6b', '#b46bff', '#ff8a3d'][i % 6], ph: i * 1.7 }));
  }

  /** Copy only the part of the pre-painted world that is on screen. */
  drawStatic(ctx, view) {
    const L = this.layer; if (!L) return;
    const k = L.cv.width / L.w;
    const x0 = Math.max(L.x0, Math.floor(view.x0)), y0 = Math.max(L.y0, Math.floor(view.y0));
    const x1 = Math.min(L.x0 + L.w, Math.ceil(view.x1)), y1 = Math.min(L.y0 + L.h, Math.ceil(view.y1));
    if (x1 <= x0 || y1 <= y0) return;
    ctx.drawImage(L.cv, (x0 - L.x0) * k, (y0 - L.y0) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
  }

  /** Animated things under the vehicles. */
  drawUnder(ctx, t, game) {
    const lvl = this.lvl, rt = S.roadTop(), rb = S.roadBottom(lvl.lanes);
    if (this.themeName === 'beach') { // foam line sliding up and down the shore
      const shore = -8 - 70, k = Math.sin(t * 0.9) * 6;
      ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-700, shore - 6 + k);
      for (let x = -700; x <= W + 700; x += 16) ctx.lineTo(x, shore + k + Math.sin(x * 0.05 + t * 2) * 3);
      for (let x = W + 700; x >= -700; x -= 16) ctx.lineTo(x, shore + k - 5 + Math.sin(x * 0.05 + t * 2 + 1) * 2);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    if (lvl.lights && game && game.light) { // crosswalk tint follows the signal
      const st = game.light[0], walk = st === 'walk' || st === 'hurry', cx = C.lights.crosswalkX, cw = C.lights.crosswalkW;
      ctx.fillStyle = walk ? 'rgba(124,255,107,.18)' : 'rgba(255,82,82,.14)';
      ctx.fillRect(cx - cw / 2, rt, cw, rb - rt);
    }
  }

  /** Animated things above the vehicles. */
  drawOver(ctx, t, dt, game) {
    const lvl = this.lvl, th = this.theme, rt = S.roadTop(), rb = S.roadBottom(lvl.lanes), worldH = S.worldHeight(lvl.lanes);
    // darkness at the tunnel mouths so cars fade in and out
    for (const side of [-1, 1]) {
      const x = side < 0 ? 0 : W, g = ctx.createLinearGradient(x, 0, x - side * 70, 0);
      g.addColorStop(0, 'rgba(10,4,25,.75)'); g.addColorStop(1, 'rgba(10,4,25,0)');
      ctx.fillStyle = g; ctx.fillRect(side < 0 ? 0 : W - 70, rt, 70, rb - rt);
    }
    // tumbleweeds bouncing along the sidewalks
    for (const w of this.tw) {
      w.x += w.v * dt; if (w.x > W + 200) w.x = -200;
      const by = w.y - Math.abs(Math.sin(t * 4 + w.v)) * 8;
      ctx.save(); ctx.translate(w.x, by); ctx.rotate(t * w.v / 12);
      ctx.fillStyle = 'rgba(18,6,40,.2)'; ctx.beginPath(); ctx.ellipse(3, w.y - by + 8, 10 * w.s, 4 * w.s, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#a7743f'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.ellipse(0, 0, 11 * w.s, (4 + k) * w.s, k, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
    // traffic lights
    if (lvl.lights && game) {
      const st = game.light ? game.light[0] : 'go', cx = C.lights.crosswalkX + C.lights.crosswalkW / 2 + 30;
      for (const py of [rt - 46, rb + 40]) this.lightPole(ctx, cx, py, st, t);
    }
    // balloon garland over the finish line
    const n = this.balloons.length, xa = -30, xb = W + 30;
    ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i <= 40; i++) { const u = i / 40, x = xa + (xb - xa) * u, y = 6 + Math.sin(u * Math.PI) * 22; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const b = this.balloons[i], u = (i + 0.5) / n, x = xa + (xb - xa) * u + Math.sin(t * 1.6 + b.ph) * 2.5, y = 6 + Math.sin(u * Math.PI) * 22 - 4 + Math.sin(t * 2.2 + b.ph) * 2;
      ctx.fillStyle = 'rgba(18,6,40,.22)'; ctx.beginPath(); ctx.ellipse(x + 5, y + 10, 8, 6, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y, 8, 9.5, 0, 0, TAU); ctx.fillStyle = b.c; ctx.fill(); inkS(ctx, 1.6);
      ctx.beginPath(); ctx.ellipse(x - 2.6, y - 3.2, 2.4, 3.2, -0.5, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill();
    }
    for (const px of [xa, xb]) { // posts
      ctx.fillStyle = 'rgba(18,6,40,.3)'; ctx.beginPath(); ctx.ellipse(px + 6, 12, 8, 5, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(px, 6, 7, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill(); inkS(ctx, 2);
      ctx.beginPath(); ctx.arc(px, 6, 3.5, 0, TAU); ctx.fillStyle = '#ff3cac'; ctx.fill();
    }
    // lamp glow pools at night
    if (th.night) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let x = 40; x < W; x += 460) for (const [lx, ly] of [[x + 15, 12], [x + 115, worldH - 14]]) {
        const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, 70); g.addColorStop(0, 'rgba(255,220,150,.35)'); g.addColorStop(1, 'rgba(255,220,150,0)');
        ctx.fillStyle = g; ctx.fillRect(lx - 70, ly - 70, 140, 140);
      }
      ctx.restore();
    }
    // seagulls / pigeons gliding across
    for (const b of this.gulls) {
      b.x += b.v * dt; if (b.x > W + 400) { b.x = -400; b.y = -250 + Math.random() * (worldH + 250); }
      const flap = Math.sin(t * 9 + b.ph) * 5;
      ctx.fillStyle = 'rgba(18,6,40,.18)'; ctx.beginPath(); ctx.ellipse(b.x + 30, b.y + 40, 9, 3, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = this.themeName === 'beach' ? '#ffffff' : '#6d6896'; ctx.lineWidth = 3.4; ctx.beginPath();
      ctx.moveTo(b.x - 11, b.y - flap); ctx.quadraticCurveTo(b.x - 5, b.y - 6, b.x, b.y); ctx.quadraticCurveTo(b.x + 5, b.y - 6, b.x + 11, b.y - flap); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
    }
  }

  lightPole(ctx, x, y, st, t) {
    const walk = st === 'walk' || (st === 'hurry' && Math.floor(t * 6) % 2);
    const red = st === 'go' || (st === 'slow' && Math.floor(t * 6) % 2);
    ctx.fillStyle = 'rgba(18,6,40,.35)'; rr(ctx, x - 10, y - 22, 32, 56, 8); ctx.fill();
    rr(ctx, x - 14, y - 28, 28, 56, 8); ctx.fillStyle = '#2b2346'; ctx.fill(); inkS(ctx, 2);
    rr(ctx, x - 11, y - 25, 22, 50, 6); ctx.fillStyle = '#ffd23f'; ctx.fill();
    for (const [on, col, off, yy] of [[red, '#ff4d6d', '#5a1828', y - 12], [walk, '#7cff6b', '#1d4a1d', y + 12]]) {
      ctx.save(); if (on) { ctx.shadowColor = col; ctx.shadowBlur = 22; }
      ctx.beginPath(); ctx.arc(x, yy, 8.5, 0, TAU); ctx.fillStyle = on ? col : off; ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.arc(x, yy, 8.5, 0, TAU); inkS(ctx, 1.6);
      if (on) { ctx.beginPath(); ctx.arc(x - 3, yy - 3, 2.4, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); }
    }
  }
}

export { sparkle };
