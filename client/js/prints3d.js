/*
 * Everything that is PRINTED in the 3D world, drawn here with a 2D canvas (no image files):
 *
 *   atlas()       one sheet with vehicle skins (door seams, grilles, rivets, passengers, dirt), rims, faces,
 *                 number plates, slogans and labels. The toy material reads it, so print costs no extra draw call.
 *   streetSheet() things lying on the road and pavement: manholes, oil, skid marks, chalk, painted words.
 *   townSheet()   billboards, shop fronts and message boards.
 *
 * All jokes come from shared/memes.js. Edit that file, not this one.
 */
import * as THREE from 'three';

const M = window.HD_MEMES, INK = '#1b1033', TAU = Math.PI * 2;
export const ROWS = 16, LABEL_ROW = 128, ATLAS = 2048; // label families are stacked LABEL_ROW apart so the shader can pick a row
const LETTERS = 'Bungee, Impact, sans-serif';
const rects = { none: [0.0002, 0.0002, 0.001, 0.001] };
export const rect = (name) => rects[name] || rects.none;
/** Row i of a word list, going round again when the list is short. */
const word = (list, i) => String(list[i % list.length] || '');
function rng(seed) { let a = seed >>> 0; return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- drawing helpers
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const disc = (c, x, y, r, r2 = r) => { c.beginPath(); c.ellipse(x, y, r, r2, 0, 0, TAU); };
/** A pressed seam: dark gap with a lit lower edge. */
function groove(c, w, path, dark = 0.55, light = 0.3) {
  c.lineWidth = w; c.strokeStyle = `rgba(20,10,40,${dark})`; c.beginPath(); path(c); c.stroke();
  c.save(); c.translate(w * 0.75, w * 0.85); c.lineWidth = w * 0.7; c.strokeStyle = `rgba(255,255,255,${light})`; c.beginPath(); path(c); c.stroke(); c.restore();
}
/** Fit a line of text into a box. */
function fit(c, s, x, y, w, h, fill, { ink = 0, align = 'center', family = LETTERS, max = h } = {}) {
  let z = Math.min(h * 0.86, max); c.font = `${z}px ${family}`; const m = c.measureText(s).width; if (m > w) { z *= w / m; c.font = `${z}px ${family}`; }
  c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round'; const tx = align === 'left' ? x : x + w / 2, ty = y + h / 2 + z * 0.06;
  if (ink) { c.lineWidth = z * ink; c.strokeStyle = INK; c.strokeText(s, tx, ty); } c.fillStyle = fill; c.fillText(s, tx, ty);
}
/** Headline over up to three lines, as big as it can be. */
function lines(c, s, x, y, w, h, fill, ink = 0.16) {
  const words = s.split(' '); let best = null;
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    const rows = [], per = s.length / n; let cur = ''; for (const q of words) { if (cur && rows.length < n - 1 && (cur + ' ' + q).length > per + 2) { rows.push(cur); cur = q; } else cur = cur ? cur + ' ' + q : q; } rows.push(cur);
    c.font = `100px ${LETTERS}`; const z = Math.min(...rows.map((t) => 100 * w / c.measureText(t).width), h / rows.length / 0.98); if (!best || z > best.z) best = { z, rows };
  }
  c.font = `${best.z}px ${LETTERS}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  best.rows.forEach((t, i) => { const ty = y + h / 2 + (i - (best.rows.length - 1) / 2) * best.z * 0.98 + best.z * 0.05; if (ink) { c.lineWidth = best.z * ink; c.strokeStyle = INK; c.strokeText(t, x, ty); } c.fillStyle = fill; c.fillText(t, x, ty); });
}
const grad = (c, x0, y0, x1, y1, ...stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, k]) => g.addColorStop(p, k)); return g; };
/** Splashes of road dirt along the bottom edge. */
function dirt(c, L, H, from, r, n = 90) {
  c.fillStyle = grad(c, 0, H * from, 0, H, [0, 'rgba(52,36,40,0)'], [1, 'rgba(52,36,40,.5)']); c.fillRect(0, H * from, L, H);
  for (let i = 0; i < n; i++) { const y = H * (from + (1 - from) * Math.sqrt(r())); c.fillStyle = `rgba(50,36,40,${0.15 + r() * 0.3})`; disc(c, r() * L, y, 0.12 + r() * 0.3); c.fill(); }
}
/** A person seen through glass: head, shoulders, sometimes headphones or a hat. */
function rider(c, x, y, s, r, solid = 0.85) {
  const skin = ['#ffd2a8', '#c98a5e', '#8a5a3c', '#ffb48a', '#9fe0ff', '#c9a6ff'][(r() * 6) | 0], top = ['#ff3c8e', '#ffd21f', '#22d3ff', '#62e65a', '#ff8a3d', '#ffffff'][(r() * 6) | 0];
  c.save(); c.globalAlpha = solid; c.translate(x, y); c.scale(s, s);
  c.fillStyle = top; rr(c, -5, 2, 10, 9, 4); c.fill(); c.fillStyle = skin; disc(c, 0, -2, 3.6, 4); c.fill();
  c.fillStyle = ['#2a1a3a', '#5a3420', '#ffcf6a', '#e0405a'][(r() * 4) | 0]; c.beginPath(); c.arc(0, -3, 3.9, Math.PI, 0); c.fill();
  if (r() < 0.45) { c.strokeStyle = INK; c.lineWidth = 0.9; c.beginPath(); c.arc(0, -2.4, 4.3, Math.PI, 0); c.stroke(); c.fillStyle = INK; disc(c, -4.1, -1.6, 1.1, 1.6); c.fill(); disc(c, 4.1, -1.6, 1.1, 1.6); c.fill(); }
  c.fillStyle = INK; disc(c, -1.3, -1.7, 0.5); c.fill(); disc(c, 1.3, -1.7, 0.5); c.fill(); c.restore();
}
const shine = (c, w, h, a = 0.34) => { c.fillStyle = `rgba(255,255,255,${a})`; for (const [x, k] of [[0.12, 0.13], [0.3, 0.05], [0.62, 0.09]]) { c.beginPath(); c.moveTo(w * x, 0); c.lineTo(w * (x + k), 0); c.lineTo(w * (x + k) - h * 0.5, h); c.lineTo(w * x - h * 0.5, h); c.fill(); } };

// ---------------------------------------------------------------- vehicle skins. Coordinates are model units, nose to the right
/** Side of a car. o: L, H, wx, wr = wheel offset and size; wy = wheel centre from the top; doors, handles = x positions from the middle. */
function carSide(c, w, h, o, seed) {
  const { L, H, wx, wr, wy } = o, r = rng(seed), mid = L / 2; c.scale(w / L, h / H); c.lineCap = 'round';
  c.fillStyle = grad(c, 0, 0, 0, H * 0.4, [0, 'rgba(255,255,255,.34)'], [0.35, 'rgba(255,255,255,.08)'], [1, 'rgba(255,255,255,0)']); c.fillRect(0, 0, L, H * 0.4);
  dirt(c, L, H, 0.52, r);
  for (const s of [-1, 1]) { const x = mid + s * wx; c.fillStyle = 'rgba(20,10,40,.55)'; disc(c, x, wy, wr + 2.9); c.fill(); c.lineWidth = 0.55; c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(x, wy, wr + 3.3, Math.PI * 1.03, -0.1); c.stroke(); }
  for (const [x0, x1] of o.doors) groove(c, 0.42, (q) => { const a = mid + x0, b = mid + x1, lo = H - 3.2; q.moveTo(a, 0); q.lineTo(a, lo - 1); q.quadraticCurveTo(a, lo, a + 1, lo); q.lineTo(b - 1, lo); q.quadraticCurveTo(b, lo, b, lo - 1); q.lineTo(b, 0); });
  // crease, rubbing strip and sill
  groove(c, 0.3, (q) => { q.moveTo(1, 5.4); q.quadraticCurveTo(mid, 4.2, L - 2, 5.6); }, 0.22, 0.34);
  c.fillStyle = 'rgba(28,20,48,.85)'; rr(c, mid - wx + wr + 3.4, H - 6.6, 2 * wx - 2 * wr - 6.8, 1.3, 0.6); c.fill(); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(mid - wx + wr + 4, H - 6.4, 2 * wx - 2 * wr - 8, 0.25);
  c.fillStyle = 'rgba(24,16,40,.7)'; c.fillRect(mid - wx + wr + 3, H - 1.8, 2 * wx - 2 * wr - 6, 1.8);
  for (const x of o.handles) { c.fillStyle = 'rgba(20,10,40,.6)'; rr(c, mid + x - 2.3, 2.5, 4.6, 1.9, 0.9); c.fill(); c.fillStyle = '#eef2ff'; rr(c, mid + x - 2.1, 2.5, 4.2, 0.95, 0.45); c.fill(); c.fillStyle = INK; disc(c, mid + x + 3.2, 3.2, 0.34); c.fill(); }
  if (o.fuel) { groove(c, 0.3, (q) => q.arc(mid + o.fuel, 6, 1.7, 0, TAU)); c.fillStyle = 'rgba(20,10,40,.4)'; c.fillRect(mid + o.fuel + 0.7, 5.7, 0.6, 0.6); }
  c.fillStyle = '#ff9d2e'; rr(c, L - 7.4, 6.6, 2.6, 1.2, 0.5); c.fill(); c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(L - 7, 6.8, 1.6, 0.3);
  if (o.ribs) for (let i = 0; i < 6; i++) groove(c, 0.35, (q) => { q.moveTo(mid + o.ribs[0] + i * 3.6, 4.6); q.lineTo(mid + o.ribs[0] + i * 3.6, 9.2); }, 0.35, 0.3);
  if (o.rail) { c.fillStyle = 'rgba(20,10,40,.6)'; c.fillRect(mid + o.rail[0], 5.3, o.rail[1] - o.rail[0], 0.5); }
  if (o.vent) for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(20,10,40,.6)'; rr(c, mid + o.vent + i * 1.3, 3, 0.7, 3, 0.3); c.fill(); }
  // small dents and scratches: a used car, not a showroom one
  c.lineWidth = 0.16; for (let i = 0; i < 7; i++) { const x = 4 + r() * (L - 8), y = 3 + r() * (H * 0.55); c.strokeStyle = i % 2 ? 'rgba(255,255,255,.4)' : 'rgba(30,20,50,.35)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 1 + r() * 3.5, y + r() - 0.5); c.stroke(); }
}
/** Bonnet, cowl and boot from above. front/back = where the cabin starts and ends. */
function carTop(c, w, h, L, D, front, back, kind) {
  c.scale(w / L, h / D); c.lineCap = 'round'; const f = L / 2 + front, b = L / 2 + back;
  groove(c, 0.4, (q) => { q.moveTo(f + 1, 3.4); q.lineTo(L - 4, 4.4); q.quadraticCurveTo(L - 1.6, D / 2, L - 4, D - 4.4); q.lineTo(f + 1, D - 3.4); });
  for (const s of [-1, 1]) { groove(c, 0.3, (q) => { q.moveTo(f + 3, D / 2 + s * 5.6); q.lineTo(L - 4, D / 2 + s * 3.6); }, 0.16, 0.36); for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(20,10,40,.62)'; rr(c, f + 3 + i * 1.5, D / 2 + s * 8.6 - 1.7, 0.75, 3.4, 0.35); c.fill(); } c.fillStyle = INK; disc(c, f + 1.6, D / 2 + s * 4, 0.45); c.fill(); }
  c.fillStyle = 'rgba(20,10,40,.72)'; c.fillRect(f - 1.5, 2.5, 2.2, D - 5); // cowl under the wipers
  c.fillStyle = '#eef2ff'; disc(c, L - 3.4, D / 2, 1.1); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.25; c.stroke(); fit(c, 'H', L - 4.2, D / 2 - 0.9, 1.6, 1.8, INK);
  if (kind === 'pickup') { c.fillStyle = 'rgba(24,16,40,.55)'; c.fillRect(1.5, 3, b - 3, D - 6); for (let y = 4.5; y < D - 4; y += 2.6) groove(c, 0.3, (q) => { q.moveTo(2, y); q.lineTo(b - 2, y); }, 0.5, 0.16); }
  else if (b > 3) { groove(c, 0.4, (q) => { q.moveTo(b - 1, 3); q.lineTo(1.6, 3.8); q.lineTo(1.6, D - 3.8); q.lineTo(b - 1, D - 3); }); }
}
function carRoof(c, w, h, kind) {
  c.scale(w / 40, h / 30); for (const y of [2.6, 27.4]) { c.fillStyle = 'rgba(20,10,40,.5)'; c.fillRect(0, y - 0.35, 40, 0.7); c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(0, y + 0.4, 40, 0.35); }
  if (kind === 'sun') { c.fillStyle = 'rgba(22,26,60,.88)'; rr(c, 15, 8, 16, 14, 2); c.fill(); c.strokeStyle = 'rgba(20,10,40,.8)'; c.lineWidth = 0.6; c.stroke(); c.save(); rr(c, 15, 8, 16, 14, 2); c.clip(); c.translate(15, 8); shine(c, 16, 14, 0.3); c.restore(); }
  else for (const y of [9, 15, 21]) groove(c, 0.35, (q) => { q.moveTo(5, y); q.lineTo(35, y); }, 0.25, 0.35);
  c.fillStyle = INK; disc(c, 6, 15, 1); c.fill(); c.fillStyle = 'rgba(255,255,255,.35)'; for (const [x, y, s] of [[9, 24, 1.1], [30, 5, 0.8], [33, 25, 0.7]]) { disc(c, x, y, s, s * 0.7); c.fill(); } // aerial base, and what pigeons leave behind
}
/** Car nose: grille, intake, fog lamps, tow eye. */
function carFront(c, w, h, D, H) {
  c.scale(w / D, h / H); const m = D / 2;
  c.fillStyle = '#eef2ff'; rr(c, m - 9.2, 5.4, 18.4, 5.6, 1.6); c.fill(); c.fillStyle = '#17102b'; rr(c, m - 8.6, 6, 17.2, 4.4, 1.2); c.fill();
  c.strokeStyle = '#8b93ad'; c.lineWidth = 0.34; for (let y = 7; y < 10.3; y += 1.1) { c.beginPath(); c.moveTo(m - 8.2, y); c.lineTo(m + 8.2, y); c.stroke(); } for (let x = -7; x <= 7; x += 2) { c.beginPath(); c.moveTo(m + x, 6.1); c.lineTo(m + x, 10.3); c.stroke(); }
  c.fillStyle = '#eef2ff'; disc(c, m, 8.2, 2); c.fill(); fit(c, 'H', m - 1.4, 6.7, 2.8, 3, INK);
  c.fillStyle = 'rgba(20,12,40,.9)'; rr(c, 5, H - 3.6, D - 10, 2.6, 1); c.fill(); for (const s of [-1, 1]) { c.fillStyle = '#ffe9a8'; disc(c, m + s * (m - 4), H - 2.6, 1.15); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.3; c.stroke(); }
  c.lineWidth = 0.3; c.strokeStyle = 'rgba(20,10,40,.5)'; c.beginPath(); c.moveTo(3, 3.4); c.quadraticCurveTo(m, 2.2, D - 3, 3.4); c.stroke(); dirt(c, D, H, 0.7, rng(8), 40);
}
function carBack(c, w, h, D, H) {
  c.scale(w / D, h / H); const m = D / 2;
  groove(c, 0.42, (q) => { q.moveTo(3.4, 0.6); q.lineTo(4.4, H - 6.4); q.lineTo(D - 4.4, H - 6.4); q.lineTo(D - 3.4, 0.6); });
  c.fillStyle = 'rgba(20,10,40,.45)'; rr(c, m - 6.6, 7.2, 13.2, 4.6, 0.8); c.fill(); c.fillStyle = '#eef2ff'; rr(c, m - 3.6, 5.5, 7.2, 1.2, 0.5); c.fill();
  c.fillStyle = 'rgba(20,12,40,.85)'; rr(c, 4, H - 3.4, D - 8, 2.4, 1); c.fill(); for (const s of [-1, 1]) { c.fillStyle = '#ff3b55'; rr(c, m + s * (m - 5) - 1.6, H - 3, 3.2, 1.1, 0.4); c.fill(); } dirt(c, D, H, 0.62, rng(18), 50);
}
function glassSide(c, w, h, seed) { const r = rng(seed); c.scale(w / 40, h / 16); c.fillStyle = 'rgba(14,16,44,.55)'; c.fillRect(0, 9, 40, 7); rider(c, 27, 8.4, 0.95, r); if (r() < 0.8) rider(c, 12, 8.8, 0.9, r, 0.7); c.fillStyle = 'rgba(14,10,34,.95)'; c.fillRect(0, 14.6, 40, 1.4); shine(c, 40, 16); }
function glassFront(c, w, h) { const r = rng(4); c.scale(w / 30, h / 16); c.fillStyle = 'rgba(14,16,44,.6)'; c.fillRect(0, 11, 30, 5); rider(c, 8.5, 8.6, 0.95, r); rider(c, 21.5, 8.8, 0.9, r, 0.75); c.strokeStyle = INK; c.lineWidth = 0.9; c.beginPath(); c.arc(21.5, 15, 3.4, Math.PI, 0); c.stroke(); c.fillStyle = INK; rr(c, 12.6, 1, 4.8, 1.7, 0.7); c.fill(); shine(c, 30, 16, 0.28); c.strokeStyle = INK; c.lineWidth = 0.6; for (const x of [5, 17]) { c.beginPath(); c.moveTo(x, 15.6); c.lineTo(x + 8.5, 12); c.stroke(); } }
function glassBack(c, w, h) { c.scale(w / 30, h / 14); c.fillStyle = 'rgba(14,16,44,.5)'; c.fillRect(0, 9.5, 30, 4.5); c.strokeStyle = 'rgba(255,190,120,.5)'; c.lineWidth = 0.2; for (let y = 2; y < 12; y += 1.7) { c.beginPath(); c.moveTo(3, y); c.lineTo(27, y); c.stroke(); } c.fillStyle = '#b8794a'; disc(c, 9, 10.6, 3, 2); c.fill(); disc(c, 7.4, 8.2, 1.9); c.fill(); c.fillStyle = INK; disc(c, 6.6, 8, 0.35); c.fill(); c.fillStyle = '#ffe14d'; c.save(); c.translate(22, 4); c.rotate(0.2); c.fillRect(-2.2, -2.2, 4.4, 4.4); c.fillStyle = INK; disc(c, -0.8, -0.5, 0.35); c.fill(); disc(c, 0.8, -0.5, 0.35); c.fill(); c.restore(); shine(c, 30, 14, 0.25); }
/** Truck box: pressed ribs, riveted frame, rust and dust. */
function truckSide(c, w, h) {
  c.scale(w / 88, h / 46); const r = rng(21);
  for (let x = 3; x < 86; x += 4.2) { c.fillStyle = 'rgba(60,46,100,.13)'; c.fillRect(x, 3, 1.3, 40); c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x + 1.3, 3, 0.6, 40); }
  c.fillStyle = 'rgba(120,112,160,.9)'; c.fillRect(0, 0, 88, 2.4); c.fillRect(0, 42.5, 88, 3.5); c.fillRect(0, 0, 2.2, 46); c.fillRect(85.8, 0, 2.2, 46);
  for (let x = 2; x < 88; x += 3.5) for (const y of [1.2, 44]) { c.fillStyle = '#e6e2f6'; disc(c, x, y, 0.5); c.fill(); c.fillStyle = 'rgba(30,20,60,.5)'; disc(c, x + 0.15, y + 0.3, 0.28); c.fill(); }
  for (let x = 6; x < 86; x += 13) { c.fillStyle = x % 2 ? '#ff4a3c' : '#ffb13c'; rr(c, x, 42.9, 3.4, 1.4, 0.4); c.fill(); }
  for (let i = 0; i < 9; i++) { const x = r() * 84, y = 3, k = 3 + r() * 9; c.fillStyle = grad(c, 0, y, 0, y + k, [0, 'rgba(150,84,48,.34)'], [1, 'rgba(150,84,48,0)']); c.fillRect(x, y, 0.5 + r() * 0.9, k); } dirt(c, 88, 46, 0.66, r, 120);
}
function truckBack(c, w, h) { c.scale(w / 40, h / 46); c.fillStyle = 'rgba(120,112,160,.75)'; c.fillRect(0, 0, 40, 2); c.fillRect(0, 43, 40, 3); groove(c, 0.6, (q) => { q.moveTo(20, 2); q.lineTo(20, 43); }); for (const s of [-1, 1]) { c.fillStyle = '#9aa2bd'; c.fillRect(20 + s * 7 - 0.5, 3, 1, 39); rr(c, 20 + s * 7 - 2, 24, 4, 2.4, 0.6); c.fill(); for (const y of [7, 22, 37]) { c.fillStyle = '#7d84a0'; rr(c, 20 + s * 17 - 2.2, y, 4.4, 2, 0.6); c.fill(); } } for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#ff3b55'; c.fillRect(i * 4, 39.5, 4, 2.4); } dirt(c, 40, 46, 0.6, rng(3), 70); }
function truckTop(c, w, h) { c.scale(w / 88, h / 40); for (let x = 5; x < 88; x += 7.8) groove(c, 0.5, (q) => { q.moveTo(x, 1); q.lineTo(x, 39); }, 0.16, 0.3); c.fillStyle = 'rgba(60,50,70,.14)'; const r = rng(5); for (let i = 0; i < 14; i++) { disc(c, r() * 88, r() * 40, 2 + r() * 6, 1 + r() * 3); c.fill(); } }
function cabSide(c, w, h) { c.scale(w / 31, h / 38); groove(c, 0.5, (q) => { q.moveTo(7, 3); q.lineTo(7, 30); q.lineTo(27, 30); q.lineTo(27, 3); q.closePath(); }); c.fillStyle = '#eef2ff'; rr(c, 8.6, 19.5, 5, 1.3, 0.5); c.fill(); groove(c, 0.4, (q) => { q.moveTo(7, 24); q.lineTo(27, 24); }, 0.3, 0.3); c.fillStyle = 'rgba(24,16,40,.8)'; for (const y of [32, 35]) { rr(c, 9, y, 12, 1.7, 0.4); c.fill(); } c.fillStyle = '#ff9d2e'; rr(c, 27.8, 20, 2, 1.3, 0.4); c.fill(); dirt(c, 31, 38, 0.6, rng(9), 50); }
function truckFront(c, w, h) { c.scale(w / 39, h / 38); c.fillStyle = '#eef2ff'; rr(c, 8, 20, 23, 10.5, 2); c.fill(); c.fillStyle = '#17102b'; rr(c, 9, 21, 21, 8.5, 1.4); c.fill(); for (let i = 0; i < 5; i++) { c.fillStyle = '#cfd5e6'; rr(c, 9.6, 21.7 + i * 1.65, 19.8, 0.7, 0.3); c.fill(); } c.fillStyle = '#eef2ff'; disc(c, 19.5, 25.3, 2.5); c.fill(); fit(c, 'H', 17.6, 23.3, 3.8, 4, INK); c.fillStyle = 'rgba(24,16,40,.85)'; rr(c, 6, 33, 27, 3, 1); c.fill(); dirt(c, 39, 38, 0.72, rng(10), 50); }
/** Bus flank: doors, panels, vents, wheel arches, a stripe. */
function busSide(c, w, h) {
  c.scale(w / 143, h / 50); const r = rng(33); c.fillStyle = grad(c, 0, 0, 0, 9, [0, 'rgba(255,255,255,.3)'], [1, 'rgba(255,255,255,0)']); c.fillRect(0, 0, 143, 9);
  c.fillStyle = 'rgba(255,255,255,.95)'; c.fillRect(0, 25.6, 143, 2.6); c.fillStyle = 'rgba(27,16,51,.75)'; c.fillRect(0, 28.6, 143, 0.7); c.fillStyle = 'rgba(20,12,44,.78)'; rr(c, 5, 7.2, 121, 17, 3); c.fill();
  for (let x = 18; x < 126; x += 19.5) groove(c, 0.45, (q) => { q.moveTo(x, 29); q.lineTo(x, 47); }, 0.35, 0.28); groove(c, 0.45, (q) => { q.moveTo(2, 42); q.lineTo(141, 42); }, 0.35, 0.28);
  for (const x of [28, 117]) { c.fillStyle = 'rgba(16,8,34,.9)'; disc(c, x, 49, 13); c.fill(); c.lineWidth = 0.8; c.strokeStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(x, 49, 13.6, Math.PI, 0); c.stroke(); }
  for (let i = 0; i < 7; i++) { c.fillStyle = 'rgba(20,10,40,.6)'; rr(c, 4, 31 + i * 1.5, 9, 0.8, 0.3); c.fill(); } groove(c, 0.4, (q) => q.rect(46, 43.4, 12, 4.6), 0.4); groove(c, 0.4, (q) => q.rect(74, 43.4, 16, 4.6), 0.4);
  for (let x = 3; x < 142; x += 3.6) { c.fillStyle = 'rgba(255,255,255,.5)'; disc(c, x, 4.6, 0.42); c.fill(); c.fillStyle = 'rgba(30,20,50,.45)'; disc(c, x + 0.1, 4.9, 0.25); c.fill(); } c.fillStyle = '#ff9d2e'; for (const x of [40, 72, 104, 136]) { rr(c, x, 40, 2.6, 1.1, 0.4); c.fill(); } dirt(c, 143, 50, 0.7, r, 150);
}
function busTop(c, w, h) { c.scale(w / 135, h / 32); for (const x of [6, 129]) groove(c, 0.5, (q) => { q.moveTo(x, 1); q.lineTo(x, 31); }, 0.25, 0.3); for (const y of [3, 29]) groove(c, 0.5, (q) => { q.moveTo(0, y); q.lineTo(135, y); }, 0.25, 0.3); for (const x of [100, 118]) { c.fillStyle = 'rgba(60,50,100,.22)'; rr(c, x - 5, 10, 10, 12, 1.5); c.fill(); groove(c, 0.45, (q) => q.roundRect(x - 5, 10, 10, 12, 1.5)); } const r = rng(6); for (let i = 0; i < 20; i++) { c.fillStyle = 'rgba(70,60,90,.1)'; disc(c, r() * 135, r() * 32, 1 + r() * 7, 1 + r() * 2); c.fill(); } }
function busFront(c, w, h) { c.scale(w / 40, h / 50); c.fillStyle = INK; rr(c, 5, 1.4, 30, 5.4, 1); c.fill(); fit(c, '67 · ' + word(M.shops, 3), 6, 1.6, 28, 5, '#ffb52e'); c.fillStyle = 'rgba(20,12,40,.85)'; rr(c, 7, 31, 26, 4.6, 1.2); c.fill(); c.strokeStyle = '#8b93ad'; c.lineWidth = 0.4; for (let y = 32; y < 35.4; y += 1.1) { c.beginPath(); c.moveTo(7.6, y); c.lineTo(32.4, y); c.stroke(); } groove(c, 0.5, (q) => { q.moveTo(2, 29); q.lineTo(38, 29); }, 0.35); dirt(c, 40, 50, 0.76, rng(14), 50); }
function busBack(c, w, h) { c.scale(w / 40, h / 50); c.fillStyle = 'rgba(30,36,80,.9)'; rr(c, 6, 6, 28, 13, 2); c.fill(); c.save(); rr(c, 6, 6, 28, 13, 2); c.clip(); rider(c, 14, 13.5, 1.1, rng(51)); rider(c, 26, 13.5, 1.1, rng(54)); c.restore(); c.fillStyle = INK; rr(c, 14, 1.2, 12, 4, 0.8); c.fill(); fit(c, '67', 14, 1.2, 12, 4.2, '#ffb52e'); groove(c, 0.5, (q) => q.roundRect(6, 24, 28, 14, 1)); for (let i = 0; i < 8; i++) { c.fillStyle = 'rgba(20,10,40,.62)'; rr(c, 8, 25.6 + i * 1.5, 24, 0.8, 0.3); c.fill(); } dirt(c, 40, 50, 0.6, rng(15), 80); }
function busWindow(c, w, h, i) { const r = rng(60 + i * 7); c.scale(w / 16, h / 14); c.fillStyle = 'rgba(16,18,50,.5)'; c.fillRect(0, 0, 16, 14); if (i !== 2) rider(c, 5, 8.6, 1, r); if (i !== 1) rider(c, 11.4, 9, 0.95, r); c.fillStyle = 'rgba(235,240,255,.5)'; c.fillRect(0, 3.4, 16, 0.5); c.strokeStyle = INK; c.lineWidth = 0.9; c.strokeRect(0.3, 0.3, 15.4, 13.4); shine(c, 16, 14, 0.24); }
/** Alloy wheel, seen from the side. */
function rim(c, w, kind) {
  const R = w / 2; c.translate(R, R); c.scale(R, R); c.fillStyle = '#171226'; disc(c, 0, 0, 1); c.fill(); c.fillStyle = '#5b6078'; disc(c, 0, 0, 0.7); c.fill(); c.strokeStyle = '#3a3f55'; c.lineWidth = 0.05; for (const k of [0.3, 0.45, 0.6]) { disc(c, 0, 0, k); c.stroke(); }
  c.fillStyle = '#ff4a3c'; c.fillRect(0.34, -0.26, 0.26, 0.52); const n = kind === 1 ? 10 : 5;
  if (kind === 2) { c.fillStyle = '#dfe4f2'; disc(c, 0, 0, 0.84); c.fill(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; c.fillStyle = '#2a2440'; disc(c, Math.cos(a) * 0.64, Math.sin(a) * 0.64, 0.11); c.fill(); } }
  else for (let i = 0; i < n; i++) { c.save(); c.rotate(i * TAU / n); c.fillStyle = '#f2f5ff'; c.beginPath(); c.moveTo(0.16, -0.16); c.lineTo(0.9, kind ? -0.08 : -0.2); c.lineTo(0.9, kind ? 0.08 : 0.2); c.lineTo(0.16, 0.16); c.fill(); c.strokeStyle = 'rgba(40,34,70,.65)'; c.lineWidth = 0.035; c.beginPath(); c.moveTo(0.3, 0); c.lineTo(0.84, 0); c.stroke(); c.restore(); }
  c.strokeStyle = '#f2f5ff'; c.lineWidth = 0.1; disc(c, 0, 0, 0.9); c.stroke(); c.strokeStyle = 'rgba(40,34,70,.5)'; c.lineWidth = 0.03; disc(c, 0, 0, 0.84); c.stroke(); c.fillStyle = '#c3cadd'; disc(c, 0, 0, 0.27); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.03; c.stroke();
  for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + 0.6; c.fillStyle = '#4a4f68'; disc(c, Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.045); c.fill(); } c.fillStyle = '#ff3c8e'; disc(c, 0, 0, 0.08); c.fill();
}
/** Tyre: tread blocks across the middle, rings on the walls. */
function tread(c, w, h) { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 0, w, h); for (let i = 0; i < 44; i++) for (let k = 0; k < 4; k++) { c.fillStyle = (i + k) % 2 ? 'rgba(96,90,120,.75)' : 'rgba(64,58,86,.75)'; c.fillRect((i + (k % 2) * 0.5) * w / 44 + 1, h * (0.3 + k * 0.1) + 1, w / 44 - 2.5, h * 0.1 - 2); } c.fillStyle = 'rgba(150,144,176,.4)'; for (const y of [0.14, 0.2, 0.8, 0.86]) c.fillRect(0, h * y, w, 2); }
function lens(c, w) { c.scale(w, w); c.strokeStyle = 'rgba(190,140,40,.55)'; c.lineWidth = 0.03; for (const k of [0.16, 0.28, 0.4]) { disc(c, 0.5, 0.5, k); c.stroke(); } for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(i / 6, 0.1); c.lineTo(i / 6, 0.9); c.stroke(); } c.fillStyle = 'rgba(255,255,255,.95)'; disc(c, 0.36, 0.34, 0.12, 0.08); c.fill(); }
function lampLens(c, w, h) { c.fillStyle = 'rgba(120,0,20,.45)'; for (let x = 0; x < w; x += w / 8) c.fillRect(x, 0, 1.6, h); c.fillRect(0, h * 0.62, w, 2); c.fillStyle = 'rgba(255,255,255,.75)'; c.fillRect(w * 0.1, h * 0.7, w * 0.8, h * 0.2); c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(w * 0.1, h * 0.12, w * 0.5, h * 0.12); }

// ---------------------------------------------------------------- the crowd
function fanFront(c, w, h, v) {
  c.scale(w / 20, h / 30); // body stripes, belly, cheeks, big mouth
  c.fillStyle = 'rgba(255,255,255,.9)'; if (v === 0) { c.fillRect(0, 17, 20, 2); c.fillRect(0, 21, 20, 2); } if (v === 1) { rr(c, 4.5, 15.5, 11, 9, 3); c.fill(); fit(c, '67', 5, 16, 10, 8.4, '#ff3c8e'); } if (v === 2) { c.fillStyle = '#ffe14d'; c.beginPath(); for (let i = 0; i < 10; i++) { const q = i % 2 ? 2.1 : 4.6, a = i * TAU / 10 - Math.PI / 2; c.lineTo(10 + Math.cos(a) * q, 20 + Math.sin(a) * q); } c.fill(); }
  c.fillStyle = 'rgba(255,90,120,.5)'; disc(c, 3.6, 11.4, 1.8, 1.1); c.fill(); disc(c, 16.4, 11.4, 1.8, 1.1); c.fill();
  c.fillStyle = INK; c.beginPath(); c.moveTo(6.6, 11); c.quadraticCurveTo(10, v === 1 ? 11.5 : 10.4, 13.4, 11); c.quadraticCurveTo(10, 17, 6.6, 11); c.fill(); c.fillStyle = '#ff6f9f'; disc(c, 10, 13.4, 1.7, 0.9); c.fill(); c.fillStyle = '#ffffff'; c.fillRect(8.2, 11, 3.6, 0.8);
}
function fanBack(c, w, h, v) { c.scale(w / 20, h / 30); if (v === 0) { c.fillStyle = '#ffffff'; fit(c, '67', 3, 12, 14, 10, '#ffffff', { ink: 0.16 }); } else if (v === 1) { c.fillStyle = '#4a3f7a'; rr(c, 4, 10.5, 12, 13, 3.5); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.7; c.stroke(); c.fillStyle = '#6a5ca8'; rr(c, 5.6, 16.5, 8.8, 5.6, 1.6); c.fill(); c.stroke(); c.fillStyle = '#ffd21f'; c.fillRect(9.4, 16, 1.2, 2.2); } else { c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(0, 17, 20, 2); c.fillRect(0, 21, 20, 2); } }

function drawAtlas(c, k) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, ATLAS * k, ATLAS * k);
  const at = (name, x, y, w, h, draw) => {
    rects[name] = [(x + 1) / ATLAS, 1 - (y + h - 1) / ATLAS, (x + w - 1) / ATLAS, 1 - (y + 1) / ATLAS]; // u0, v0, u1, v1
    c.save(); c.setTransform(k, 0, 0, k, x * k, y * k); c.beginPath(); c.rect(0, 0, w, h); c.clip(); draw(c, w, h); c.restore();
  };
  // families with one row per vehicle or fan
  const TONE = ['#ff3c8e', '#2b6bff', '#ff7a1f', '#12a85a', '#8a3cff', '#e5243b'];
  for (let i = 0; i < ROWS; i++) {
    const y = i * LABEL_ROW;
    at('truck' + i, 0, y, 448, 124, (q, w, h) => { if (i < 10) fit(q, word(M.trucks, i), 12, 6, w - 24, h - 12, TONE[i % 6], { ink: 0.17 }); } /* rows 10-15 stay blank: most trucks are plain */);
    at('sign' + i, 450, y, 256, 124, (q, w, h) => { q.fillStyle = i % 3 === 2 ? '#ffe98a' : '#ffffff'; q.fillRect(0, 0, w, h); q.strokeStyle = 'rgba(80,60,120,.16)'; q.lineWidth = 1.5; for (let x = 14; x < w; x += 15) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } q.strokeStyle = TONE[i % 6]; q.lineWidth = 8; q.strokeRect(6, 6, w - 12, h - 12); fit(q, word(M.signs, i), 16, 14, w - 32, h - 28, TONE[i % 6]); q.fillStyle = 'rgba(200,180,120,.6)'; q.fillRect(-6, -4, 44, 16); q.fillRect(w - 38, -4, 44, 16); });
    at('plate' + i, 708, y, 190, 60, (q, w, h) => { q.fillStyle = INK; q.fillRect(0, 0, w, h); q.fillStyle = i % 2 ? '#fff7cf' : '#ffffff'; rr(q, 4, 4, w - 8, h - 8, 7); q.fill(); q.fillStyle = '#2b6bff'; rr(q, 4, 4, 24, h - 8, 7); q.fill(); q.fillStyle = '#ffe14d'; disc(q, 16, 18, 5); q.fill(); fit(q, word(M.plates, i), 34, 6, w - 46, h - 12, INK); });
    at('sticker' + i, 708, y + 62, 190, 60, (q, w, h) => { q.fillStyle = ['#ffffff', '#ffe14d', '#ff3c8e', '#22d3ff'][i % 4]; rr(q, 2, 2, w - 4, h - 4, 8); q.fill(); fit(q, word(M.stickers, i), 10, 8, w - 20, h - 16, i % 4 === 2 ? '#ffffff' : INK); });
  }
  // everything else is packed shelf by shelf
  let sx = 900, sy = 0, sh = 0;
  const slot = (name, w, h, draw) => { if (sx + w > ATLAS) { sx = 900; sy += sh + 2; sh = 0; } at(name, sx, sy, w, h, draw); sx += w + 2; sh = Math.max(sh, h); if (sy + sh > ATLAS) console.warn('atlas full at', name); };
  slot('bus-side', 572, 200, busSide); slot('bus-top', 572, 136, busTop);
  slot('truck-side', 384, 200, truckSide); slot('truck-back', 174, 200, truckBack); slot('cab-side', 164, 200, cabSide); slot('truck-front', 206, 200, truckFront); slot('bus-front', 104, 130, busFront); slot('bus-back', 100, 125, busBack);
  const sedan = { L: 68, H: 18.5, wx: 22, wr: 7, wy: 16 };
  slot('car-side0', 376, 104, (q, w, h) => carSide(q, w, h, { ...sedan, doors: [[-19, -2], [-2, 14]], handles: [-7, 9], fuel: -22 }, 1));
  slot('car-side1', 376, 104, (q, w, h) => carSide(q, w, h, { ...sedan, doors: [[-24, 1], [1, 16]], handles: [-3.5, 11], rail: [-30, 0], vent: -32, fuel: -28 }, 2));
  slot('car-side2', 376, 104, (q, w, h) => carSide(q, w, h, { ...sedan, doors: [[-3, 15]], handles: [2], ribs: [-27], fuel: -7 }, 3));
  const P = { H: 16.5, wy: 14.8 };
  slot('car-taxi', 376, 104, (q, w, h) => carSide(q, w, h, { ...P, L: 46, wx: 11.8, wr: 6.2, doors: [[-10, -1], [-1, 9]], handles: [-4, 5], fuel: -15 }, 4));
  slot('car-mini', 376, 104, (q, w, h) => carSide(q, w, h, { ...P, L: 41, wx: 9.7, wr: 5.8, doors: [[-6, 8]], handles: [-2], fuel: -13 }, 5));
  slot('car-hotrod', 376, 104, (q, w, h) => carSide(q, w, h, { L: 50, H: 13.5, wx: 13.8, wr: 6.2, wy: 11.8, doors: [[-6, 6]], handles: [-2.5], vent: 15 }, 6));
  slot('car-top0', 320, 156, (q, w, h) => carTop(q, w, h, 68, 33, 13.6, -23)); slot('car-top1', 320, 156, (q, w, h) => carTop(q, w, h, 68, 33, 17.6, -32)); slot('car-top2', 320, 156, (q, w, h) => carTop(q, w, h, 68, 33, 16.3, -4, 'pickup')); slot('?', 156, 156, (q, w, h) => fit(q, '?', 8, 8, w - 16, h - 16, '#ffffff', { ink: 0.18 }));
  slot('car-topp', 280, 180, (q, w, h) => carTop(q, w, h, 46, 30, 9.2, -16.5)); slot('roof0', 200, 150, (q, w, h) => carRoof(q, w, h, 'sun')); slot('roof1', 200, 150, (q, w, h) => carRoof(q, w, h, '')); slot('rim0', 150, 150, (q, w) => rim(q, w, 0)); slot('rim1', 150, 150, (q, w) => rim(q, w, 1)); slot('rim2', 150, 150, (q, w) => rim(q, w, 2));
  slot('car-front', 190, 106, (q, w, h) => carFront(q, w, h, 33, 18.5)); slot('car-back', 190, 106, (q, w, h) => carBack(q, w, h, 33, 18.5)); slot('glass-front', 190, 102, glassFront); slot('glass-back', 190, 90, glassBack); slot('glass0', 180, 84, (q, w, h) => glassSide(q, w, h, 11)); slot('glass1', 180, 84, (q, w, h) => glassSide(q, w, h, 25));
  for (let i = 0; i < 3; i++) slot('pax' + i, 96, 84, (q, w, h) => busWindow(q, w, h, i)); for (let i = 0; i < 3; i++) { slot('fan-front' + i, 120, 160, (q, w, h) => fanFront(q, w, h, i)); slot('fan-back' + i, 120, 160, (q, w, h) => fanBack(q, w, h, i)); }
  slot('tread', 384, 64, tread); slot('truck-top', 384, 120, truckTop); slot('lens', 64, 64, lens); slot('lamp', 64, 40, lampLens);
  // paint jobs from the garage, nose of the car on the right
  const checks = (n, m, a, b) => (q, w, h) => { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const z = (i + j) % 2 ? b : a; if (z) { q.fillStyle = z; q.fillRect(i * w / n, j * h / m, w / n + 0.5, h / m + 0.5); } } }, decal = (name, draw) => slot('d-' + name, 256, 128, draw);
  decal('stripes', (q, w, h) => { q.fillStyle = '#ffffff'; q.fillRect(0, h * 0.24, w, h * 0.17); q.fillRect(0, h * 0.59, w, h * 0.17); });
  decal('dots', (q) => { q.fillStyle = '#ffffff'; for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) { disc(q, 16 + i * 30, 18 + j * 32 + (i % 2) * 15, 9); q.fill(); } });
  decal('checker', checks(12, 6, '#ffffff', INK));
  decal('bolt', (q, w, h) => { q.lineJoin = 'round'; q.lineWidth = 7; q.strokeStyle = INK; q.fillStyle = '#ffe14d'; for (const o of [-8, 108]) { q.beginPath(); [[20, h * 0.5], [78, h * 0.12], [70, h * 0.42], [136, h * 0.36], [72, h * 0.9], [82, h * 0.58]].forEach(([x, y], i) => (i ? q.lineTo(x + o, y) : q.moveTo(x + o, y))); q.closePath(); q.stroke(); q.fill(); } });
  decal('flames', (q, w, h) => { for (const [z, col] of [[1, '#ff3c3c'], [0.78, '#ff8a3d'], [0.52, '#ffe14d']]) { q.fillStyle = col; q.beginPath(); q.moveTo(w, h / 2 - h * 0.5 * z); for (let i = 0; i <= 4; i++) { const y = h / 2 + (i / 4 - 0.5) * h * z; q.quadraticCurveTo(w * 0.8, y - 6, w * (1 - z * (i % 2 ? 0.62 : 0.94)), y); q.quadraticCurveTo(w * 0.7, y + 6, w * 0.78, y + h * z / 9); } q.lineTo(w, h / 2 + h * 0.5 * z); q.fill(); } });
  decal('stars', (q) => { q.fillStyle = '#ffe14d'; q.strokeStyle = INK; q.lineWidth = 3; for (const [x, y, s] of [[34, 36, 20], [96, 88, 25], [150, 32, 18], [212, 78, 27], [30, 100, 13], [206, 22, 12]]) { q.beginPath(); for (let i = 0; i < 10; i++) { const z = i % 2 ? s * 0.45 : s, a = i * Math.PI / 5; q.lineTo(x + Math.cos(a) * z, y + Math.sin(a) * z); } q.closePath(); q.stroke(); q.fill(); } });
  slot('pizza', 128, 128, (q, w) => { q.scale(w / 20, w / 20); q.fillStyle = '#ff8a3d'; q.fillRect(0, 0, 20, 20); q.fillStyle = '#ffffff'; disc(q, 10, 10, 7.6); q.fill(); q.fillStyle = '#ffd25a'; q.beginPath(); q.moveTo(10, 16); q.lineTo(5, 5.6); q.quadraticCurveTo(10, 3, 15, 5.6); q.fill(); q.fillStyle = '#e5533c'; for (const [x, y] of [[8.4, 7.6], [11.8, 8], [10, 11.4]]) { disc(q, x, y, 1.2); q.fill(); } });
  // signs and painted words of the track
  const plain = (s, fg, ink = 0.17) => (q, w, h) => fit(q, s, 8, 4, w - 16, h - 8, fg, { ink });
  for (const s of ['HONK ST', 'DUNE RD', 'FROSTY LN', 'NEON AVE', 'SURF BLVD']) slot(s, 256, 50, plain(s, '#ffffff'));
  slot('FINISH', 300, 60, plain('FINISH', '#ffffff')); slot('START', 300, 78, plain('START', '#ffffff', 0)); slot('TAXI', 150, 56, plain('TAXI', INK, 0)); slot('flag', 120, 80, checks(6, 4, '#ffffff', INK)); slot('checker', 256, 32, checks(16, 2, '#ffffff', INK)); slot('belt', 128, 32, checks(8, 2, INK, '#ffffff'));
  slot('hazard', 256, 32, (q, w, h) => { q.fillStyle = '#ffd23f'; q.fillRect(0, 0, w, h); q.fillStyle = INK; for (let i = -1; i < 9; i++) { q.beginPath(); q.moveTo(i * 32, h); q.lineTo(i * 32 + 16, h); q.lineTo(i * 32 + 32, 0); q.lineTo(i * 32 + 16, 0); q.fill(); } });
  slot('vend', 110, 200, (q, w, h) => { q.fillStyle = '#22315e'; q.fillRect(0, 0, w, h); q.fillStyle = '#fff'; fit(q, 'AURA COLA', 6, 4, w - 12, 24, '#ffe14d'); q.fillStyle = '#dff2ff'; rr(q, 8, 32, 74, 116, 4); q.fill(); for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) { q.fillStyle = ['#ff3c8e', '#22b8ff', '#ffb52e', '#39c46a', '#8a3cff'][(x + y * 2) % 5]; rr(q, 12 + x * 13.6, 36 + y * 22, 9, 16, 2); q.fill(); q.fillStyle = 'rgba(255,255,255,.7)'; q.fillRect(14 + x * 13.6, 38 + y * 22, 2, 11); } q.fillStyle = '#9fb0e0'; rr(q, 88, 40, 15, 30, 3); q.fill(); q.fillStyle = INK; for (let i = 0; i < 6; i++) { disc(q, 92 + (i % 2) * 7, 47 + ((i / 2) | 0) * 8, 2); q.fill(); } q.fillRect(89, 82, 13, 3); rr(q, 12, 160, 66, 24, 4); q.fill(); });
}
let atlasTex = null, atlasKey = 0;
/** The label sheet, 2048 px (1024 on Low). */
export function atlas(T, uni) {
  const size = T.lite ? 1024 : ATLAS; if (atlasTex && atlasKey === size) return atlasTex; if (atlasTex) atlasTex.dispose();
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d'), k = size / ATLAS; drawAtlas(c, k);
  const t = sheetTexture(cv, T); t.premultiplyAlpha = true; whenFontReady(() => { if (atlasTex !== t) return; drawAtlas(c, k); t.needsUpdate = true; });
  atlasTex = t; atlasKey = size; uni.uAtlas.value = t; return t;
}
function sheetTexture(cv, T) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.max(2, T.aniso); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }
/** The lettering font may still be downloading on the first visit: draw again once it is here. */
function whenFontReady(draw) { const F = document.fonts; if (!F || !F.load || F.check('40px Bungee')) return; F.load('40px Bungee').then(draw).catch(() => {}); }

// ---------------------------------------------------------------- things lying on the ground
export const street = {};
/** Transparent sheet of ground decals. night = chalk and paint a little brighter. */
export function streetSheet(T) {
  const S = 1024, k = T.lite ? 0.5 : 1, cv = document.createElement('canvas'); cv.width = cv.height = S * k; const c = cv.getContext('2d');
  const draw = () => {
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, S, S); let x = 0, y = 0, hh = 0; const r = rng(99);
    const put = (name, w, h, f) => { if (x + w > S) { x = 0; y += hh + 4; hh = 0; } street[name] = [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S]; c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); f(w, h); c.restore(); x += w + 4; hh = Math.max(hh, h); if (y + hh > S) console.warn('street sheet full at', name); };
    const worn = (w, h, n, big = 3) => { c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < n; i++) { c.globalAlpha = 0.3 + r() * 0.7; disc(c, r() * w, r() * h, 0.6 + r() * big, 0.5 + r() * big * 0.6); c.fill(); } c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; };
    const blot = (w, h, col, n) => { for (let i = 0; i < n; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 0.3, s = (0.08 + r() * 0.16) * w, px = w / 2 + Math.cos(a) * d * w, py = h / 2 + Math.sin(a) * d * h, g = c.createRadialGradient(px, py, 0, px, py, s); g.addColorStop(0, col); g.addColorStop(0.6, col); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); } };
    // words: as wide as they need to be
    const words = [...M.road, M.island]; words.forEach((s, i) => put(i < M.road.length ? 'road' + i : 'island', 330, 84, (w, h) => { fit(c, s, 6, 4, w - 12, h - 8, '#ffffff'); worn(w, h, 260); }));
    for (const v of [0, 1]) put('manhole' + v, 110, 110, (w) => { c.translate(w / 2, w / 2); c.fillStyle = 'rgba(12,8,24,.9)'; disc(c, 0, 0, 54); c.fill(); c.fillStyle = v ? '#5d5a6e' : '#54586c'; disc(c, 0, 0, 47); c.fill(); c.strokeStyle = 'rgba(16,10,30,.85)'; c.lineWidth = 3; for (const q of [40, 24]) { disc(c, 0, 0, q); c.stroke(); } for (let i = 0; i < 16; i++) { c.save(); c.rotate(i * TAU / 16); c.fillStyle = 'rgba(150,154,180,.9)'; rr(c, 27, -4, 10, 8, 2); c.fill(); c.restore(); } fit(c, v ? '67' : 'H&D', -15, -12, 30, 24, '#b9bdd2'); c.fillStyle = '#15101f'; for (const a of [0.8, 4]) { disc(c, Math.cos(a) * 43.5, Math.sin(a) * 43.5, 3.4); c.fill(); } });
    put('drain', 150, 60, (w, h) => { c.fillStyle = '#6b6f84'; rr(c, 0, 0, w, h, 6); c.fill(); c.fillStyle = '#0d0818'; for (let i = 0; i < 9; i++) { rr(c, 8 + i * 15.2, 8, 9, h - 16, 4); c.fill(); } c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 2; c.strokeRect(2, 2, w - 4, h - 4); });
    put('oil', 170, 120, (w, h) => blot(w, h, 'rgba(8,4,18,.34)', 16)); put('oil2', 120, 120, (w, h) => { blot(w, h, 'rgba(8,4,18,.3)', 12); for (const [col, q] of [['rgba(255,90,200,.28)', 26], ['rgba(90,220,255,.28)', 19], ['rgba(255,230,90,.25)', 12]]) { c.strokeStyle = col; c.lineWidth = 6; disc(c, w / 2, h / 2, q, q * 0.7); c.stroke(); } });
    put('patch', 210, 120, (w, h) => { c.fillStyle = 'rgba(16,10,30,.62)'; c.beginPath(); c.moveTo(8, 12); c.lineTo(w - 12, 6); c.lineTo(w - 6, h - 12); c.lineTo(12, h - 6); c.fill(); c.strokeStyle = 'rgba(6,2,14,.85)'; c.lineWidth = 6; c.stroke(); for (let i = 0; i < 420; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.3)'; c.fillRect(14 + r() * (w - 30), 12 + r() * (h - 26), 2, 2); } });
    put('crack', 260, 120, (w, h) => { const go = (px, py, a, n, lw) => { c.lineWidth = lw; c.strokeStyle = 'rgba(6,2,16,.8)'; c.beginPath(); c.moveTo(px, py); for (let i = 0; i < n; i++) { a += (r() - 0.5) * 1.1; px += Math.cos(a) * 13; py += Math.sin(a) * 9; c.lineTo(px, py); if (r() < 0.22 && lw > 1.5) { c.stroke(); go(px, py, a + (r() < 0.5 ? 1 : -1), 5, lw * 0.6); c.lineWidth = lw; c.beginPath(); c.moveTo(px, py); } } c.stroke(); }; go(6, h / 2, 0, 19, 3.2); });
    put('skid', 420, 60, (w, h) => { for (const q of [0.22, 0.78]) { c.strokeStyle = grad(c, 0, 0, w, 0, [0, 'rgba(6,2,14,0)'], [0.35, 'rgba(6,2,14,.5)'], [0.9, 'rgba(6,2,14,.62)'], [1, 'rgba(6,2,14,0)']); c.lineWidth = 11; c.beginPath(); c.moveTo(0, h * q + 5); c.quadraticCurveTo(w * 0.6, h * q + 4, w, h * q - 5); c.stroke(); } worn(w, h, 260, 1.6); });
    put('hop', 96, 300, (w, h) => { c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 4; const box = (px, py, n) => { c.strokeRect(px, py, 40, 40); fit(c, n, px, py, 40, 40, ['#ff9ecb', '#ffe98a', '#9fe8ff'][n.length ? n.charCodeAt(0) % 3 : 0]); }; box(28, 254, '1'); box(28, 210, '2'); box(6, 166, '3'); box(50, 166, '4'); box(28, 122, '5'); box(6, 78, '6'); box(50, 78, '7'); c.beginPath(); c.arc(48, 74, 42, Math.PI, 0); c.closePath(); c.stroke(); worn(w, h, 220, 1.6); });
    put('doodle', 180, 130, (w, h) => { c.lineWidth = 5; c.lineCap = 'round'; c.strokeStyle = '#ff9ecb'; disc(c, 50, 62, 36); c.stroke(); c.strokeStyle = '#ffffff'; disc(c, 38, 54, 4); c.stroke(); disc(c, 62, 54, 4); c.stroke(); c.beginPath(); c.arc(50, 66, 16, 0.2, 2.9); c.stroke(); c.strokeStyle = '#ffe98a'; for (let i = 0; i < 9; i++) { const a = i * TAU / 9; c.beginPath(); c.moveTo(50 + Math.cos(a) * 44, 62 + Math.sin(a) * 44); c.lineTo(50 + Math.cos(a) * 56, 62 + Math.sin(a) * 56); c.stroke(); } fit(c, '6 7 ?', 104, 40, 72, 46, '#9fe8ff'); worn(w, h, 200, 1.6); });
    put('paws', 200, 60, () => { c.fillStyle = 'rgba(60,40,60,.5)'; for (let i = 0; i < 6; i++) { const px = 16 + i * 33, py = i % 2 ? 18 : 42; disc(c, px, py, 7, 6); c.fill(); for (let q = -1; q <= 1; q++) { disc(c, px + 9, py + q * 6, 2.8); c.fill(); } } });
    put('tactile', 120, 120, (w, h) => { c.fillStyle = '#ffce3a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { c.fillStyle = 'rgba(120,70,10,.5)'; disc(c, 11.5 + i * 20, 12.5 + j * 20, 6.5); c.fill(); c.fillStyle = '#ffe58a'; disc(c, 10 + i * 20, 10 + j * 20, 6); c.fill(); } c.strokeStyle = 'rgba(90,50,10,.55)'; c.lineWidth = 3; c.strokeRect(0, 0, w, h); });
    for (let i = 0; i < 4; i++) put('litter' + i, 46, 46, () => { c.translate(23, 23); c.rotate(i * 1.3); if (i < 2) { c.fillStyle = i ? '#e8923c' : '#9ccf5a'; c.beginPath(); c.moveTo(-17, 0); c.quadraticCurveTo(0, -15, 17, 0); c.quadraticCurveTo(0, 15, -17, 0); c.fill(); c.strokeStyle = 'rgba(70,40,10,.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-19, 0); c.lineTo(14, 0); c.stroke(); } else if (i === 2) { c.fillStyle = '#ffffff'; rr(c, -12, -8, 22, 16, 3); c.fill(); c.fillStyle = '#ff5c5c'; c.fillRect(-5, -8, 6, 16); c.fillStyle = '#d8dcea'; disc(c, 11, 0, 4, 8); c.fill(); } else { c.fillStyle = '#d9d3ea'; c.beginPath(); for (let q = 0; q < 9; q++) { const a = q * TAU / 9, s = 9 + (q * 37 % 7); c.lineTo(Math.cos(a) * s, Math.sin(a) * s); } c.fill(); } });
    for (let i = 0; i < 2; i++) put('gum' + i, 60, 60, () => { for (let q = 0; q < 7; q++) { c.fillStyle = ['rgba(60,46,80,.4)', 'rgba(255,150,190,.55)', 'rgba(60,46,80,.3)'][q % 3]; disc(c, 8 + r() * 44, 8 + r() * 44, 2 + r() * 3.4, 2 + r() * 2.6); c.fill(); } });
  };
  draw(); const t = sheetTexture(cv, T); whenFontReady(() => { draw(); t.needsUpdate = true; }); return t;
}

// ---------------------------------------------------------------- billboards, shops, message boards
/** Small original doodles for the billboards, drawn in a 200 x 200 box. */
const PICTURES = {
  monkey(c) { // a baby monkey holding on to a plush toy
    const fur = '#a8693e', face = '#ffd9b0'; c.lineWidth = 6; c.strokeStyle = INK;
    c.beginPath(); c.moveTo(150, 170); c.quadraticCurveTo(196, 150, 178, 104); c.lineWidth = 16; c.strokeStyle = INK; c.stroke(); c.lineWidth = 8; c.strokeStyle = fur; c.stroke(); c.lineWidth = 6; c.strokeStyle = INK;
    for (const x of [34, 166]) { c.fillStyle = face; disc(c, x, 74, 21); c.fill(); c.stroke(); } c.fillStyle = fur; disc(c, 100, 158, 52, 44); c.fill(); c.stroke(); disc(c, 100, 76, 62, 56); c.fill(); c.stroke(); c.fillStyle = face; disc(c, 100, 88, 46, 36); c.fill();
    c.fillStyle = '#fff'; for (const x of [80, 120]) { disc(c, x, 76, 14, 16); c.fill(); c.stroke(); } c.fillStyle = INK; for (const x of [84, 116]) { disc(c, x, 80, 7); c.fill(); } c.fillStyle = '#fff'; for (const x of [86, 118]) { disc(c, x, 77, 2.4); c.fill(); } c.lineWidth = 4; c.beginPath(); c.arc(100, 116, 10, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
    c.lineWidth = 6; c.fillStyle = '#ff9ecb'; disc(c, 100, 164, 26, 24); c.fill(); c.stroke(); for (const x of [82, 118]) { disc(c, x, 140, 9); c.fill(); c.stroke(); } c.fillStyle = INK; disc(c, 92, 160, 3); c.fill(); disc(c, 108, 160, 3); c.fill(); c.strokeStyle = INK; c.lineWidth = 20; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(100 + s * 50, 146); c.quadraticCurveTo(100 + s * 46, 184, 100 + s * 18, 176); c.stroke(); } c.strokeStyle = fur; c.lineWidth = 11; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(100 + s * 50, 146); c.quadraticCurveTo(100 + s * 46, 184, 100 + s * 18, 176); c.stroke(); }
  },
  penguin(c) { // one small penguin walking away toward very large mountains
    c.fillStyle = '#8fb4ee'; c.beginPath(); c.moveTo(0, 150); c.lineTo(50, 50); c.lineTo(84, 110); c.lineTo(132, 20); c.lineTo(200, 150); c.fill(); c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(50, 50); c.lineTo(34, 84); c.lineTo(52, 76); c.lineTo(64, 84); c.fill(); c.beginPath(); c.moveTo(132, 20); c.lineTo(108, 68); c.lineTo(130, 56); c.lineTo(156, 70); c.fill(); c.fillStyle = '#f2f7ff'; c.fillRect(0, 148, 200, 52);
    c.fillStyle = 'rgba(80,110,170,.35)'; for (let i = 0; i < 6; i++) { disc(c, 112 - i * 3 + (i % 2) * 8, 196 - i * 6, 3.4, 1.6); c.fill(); } c.strokeStyle = INK; c.lineWidth = 5; c.fillStyle = '#2b2350'; disc(c, 100, 128, 21, 29); c.fill(); c.stroke(); disc(c, 100, 98, 15, 14); c.fill(); c.stroke(); c.fillStyle = '#ff9d2e'; disc(c, 90, 158, 9, 4); c.fill(); disc(c, 111, 156, 9, 4); c.fill(); c.lineWidth = 9; c.strokeStyle = '#2b2350'; c.beginPath(); c.moveTo(80, 118); c.lineTo(67, 142); c.moveTo(120, 118); c.lineTo(133, 142); c.stroke();
  },
  hands(c) { // the up-and-down palms
    for (const [x, y, n, col] of [[52, 92, '6', '#ffd2a8'], [148, 62, '7', '#c98a5e']]) { fit(c, n, x - 40, y - 62, 80, 66, '#ffe14d', { ink: 0.2 }); c.fillStyle = col; c.strokeStyle = INK; c.lineWidth = 6; rr(c, x - 36, y + 14, 72, 24, 12); c.fill(); c.stroke(); for (let i = 0; i < 4; i++) { rr(c, x - 36 + i * 18, y + 4, 16, 24, 8); c.fill(); c.stroke(); } rr(c, x - 16, y + 34, 32, 70, 6); c.fill(); c.stroke(); } c.strokeStyle = '#ffffff'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(98, 130); c.lineTo(98, 92); c.moveTo(90, 102); c.lineTo(98, 92); c.lineTo(106, 102); c.moveTo(112, 92); c.lineTo(112, 130); c.moveTo(104, 120); c.lineTo(112, 130); c.lineTo(120, 120); c.stroke();
  },
  cone(c) { // a traffic cone with far too much presence
    for (let i = 4; i; i--) { c.fillStyle = `rgba(255,225,77,${0.12 + (4 - i) * 0.1})`; disc(c, 100, 104, 34 + i * 17, 42 + i * 15); c.fill(); } c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = '#ff7a2a'; rr(c, 36, 166, 128, 18, 6); c.fill(); c.stroke(); c.beginPath(); c.moveTo(88, 26); c.lineTo(112, 26); c.lineTo(148, 166); c.lineTo(52, 166); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(72, 110); c.lineTo(128, 110); c.lineTo(136, 138); c.lineTo(64, 138); c.fill(); c.fillStyle = INK; rr(c, 62, 66, 36, 22, 8); c.fill(); rr(c, 102, 66, 36, 22, 8); c.fill(); c.fillRect(94, 70, 12, 6); c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(70, 70, 10, 4); c.fillRect(110, 70, 10, 4); c.lineWidth = 4; c.beginPath(); c.moveTo(92, 98); c.quadraticCurveTo(104, 102, 114, 94); c.stroke();
  },
  gym(c) { // a tiny car lifting a bus-sized barbell
    c.strokeStyle = INK; c.lineWidth = 7; c.beginPath(); c.moveTo(10, 50); c.lineTo(190, 50); c.stroke(); for (const x of [22, 178]) { c.fillStyle = '#8a3cff'; rr(c, x - 13, 12, 26, 76, 8); c.fill(); c.stroke(); } c.lineWidth = 12; c.beginPath(); c.moveTo(66, 128); c.lineTo(58, 54); c.moveTo(134, 128); c.lineTo(142, 54); c.stroke(); c.lineWidth = 6; c.fillStyle = '#ffd21f'; rr(c, 46, 120, 108, 46, 16); c.fill(); c.stroke(); rr(c, 64, 92, 72, 36, 12); c.fill(); c.stroke(); c.fillStyle = '#fff'; for (const x of [86, 114]) { disc(c, x, 110, 11, 12); c.fill(); c.stroke(); } c.fillStyle = INK; disc(c, 88, 106, 5); c.fill(); disc(c, 112, 106, 5); c.fill(); for (const x of [68, 132]) { disc(c, x, 168, 15); c.fill(); } c.fillStyle = '#9fe8ff'; for (const [x, y] of [[38, 108], [164, 104], [172, 126]]) { c.beginPath(); c.moveTo(x, y - 11); c.quadraticCurveTo(x + 9, y + 4, x, y + 7); c.quadraticCurveTo(x - 9, y + 4, x, y - 11); c.fill(); } c.beginPath(); c.arc(100, 142, 9, Math.PI, 0); c.stroke();
  },
  duck(c) { // headphones on, world off
    c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = '#ffdc3a'; disc(c, 94, 146, 62, 40); c.fill(); c.stroke(); disc(c, 112, 78, 46, 44); c.fill(); c.stroke(); c.fillStyle = '#ff7a2a'; rr(c, 148, 78, 40, 18, 9); c.fill(); c.stroke(); c.lineWidth = 8; for (const x of [106, 136]) { c.beginPath(); c.moveTo(x - 9, 70); c.lineTo(x + 9, 70); c.stroke(); } c.lineWidth = 15; c.beginPath(); c.arc(108, 76, 50, Math.PI * 1.02, -0.3); c.stroke(); c.strokeStyle = '#ff3c8e'; c.lineWidth = 7; c.beginPath(); c.arc(108, 76, 50, Math.PI * 1.02, -0.3); c.stroke(); c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = '#ff3c8e'; rr(c, 52, 62, 26, 42, 11); c.fill(); c.stroke(); c.fillStyle = '#ffc61f'; c.beginPath(); c.ellipse(78, 146, 32, 20, -0.2, 0, TAU); c.fill(); c.stroke(); fit(c, '♪', 20, 14, 40, 44, '#ffffff'); fit(c, '♫', 160, 16, 36, 40, '#ffffff');
  },
  grass(c) { const r = rng(12); c.fillStyle = '#7a4f35'; c.fillRect(0, 156, 200, 44); c.lineCap = 'round'; for (let i = 0; i < 90; i++) { c.strokeStyle = ['#2f9d5e', '#43c46f', '#7be08f'][i % 3]; c.lineWidth = 5; const x = r() * 200, h = 24 + r() * 46; c.beginPath(); c.moveTo(x, 162); c.quadraticCurveTo(x + 4, 162 - h * 0.6, x + (r() - 0.5) * 30, 162 - h); c.stroke(); } c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = '#ffd2a8'; rr(c, 84, -20, 34, 90, 10); c.fill(); c.stroke(); for (const [x, h] of [[66, 42], [82, 56], [99, 58], [116, 50]]) { rr(c, x, 50, 17, h, 8); c.fill(); c.stroke(); } rr(c, 62, 40, 74, 30, 14); c.fill(); c.stroke(); c.strokeStyle = '#ffe14d'; for (const [a, b] of [[40, 90], [160, 84], [34, 118]]) { c.beginPath(); c.moveTo(a, b); c.lineTo(a + (a > 100 ? 14 : -14), b - 9); c.stroke(); } },
  party(c) { const r = rng(20), cols = ['#ff3c8e', '#ffe14d', '#22d3ff', '#7cff6b', '#ff8a3d']; for (const [x, y, n, s] of [[58, 52, 12, 44], [150, 44, 10, 34]]) for (let i = 0; i < n; i++) { const a = i * TAU / n; c.strokeStyle = cols[i % 5]; c.lineWidth = 5; c.beginPath(); c.moveTo(x + Math.cos(a) * s * 0.35, y + Math.sin(a) * s * 0.35); c.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); c.stroke(); } for (let i = 0; i < 40; i++) { c.fillStyle = cols[i % 5]; c.save(); c.translate(r() * 200, 60 + r() * 130); c.rotate(r() * 6); c.fillRect(-4, -2, 8, 4); c.restore(); } c.strokeStyle = INK; c.lineWidth = 6; c.fillStyle = '#ffe14d'; c.beginPath(); c.moveTo(40, 150); c.quadraticCurveTo(100, 196, 166, 132); c.lineTo(156, 120); c.quadraticCurveTo(100, 166, 52, 138); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#7a4f35'; disc(c, 162, 126, 7); c.fill(); },
};
export const town = {};
const BOARD_COLS = [['#ff7eb6', '#ffd6e8'], ['#3f6fd8', '#bcd4ff'], ['#7a2ff0', '#c39bff'], ['#12324f', '#2f7f9c'], ['#ff6b35', '#ffc06a'], ['#0f8f86', '#7fe6cf'], ['#1f9a57', '#aef0a0'], ['#1c1550', '#6a3fd0']];
/** Billboards (8), shop fronts (8) and message boards (6) on one opaque sheet. */
export function townSheet(T) {
  const W = 2048, H = 1024, k = T.lite ? 0.5 : 1, cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k; const c = cv.getContext('2d');
  const put = (name, x, y, w, h, f) => { town[name] = [(x + 2) / W, 1 - (y + h - 2) / H, (x + w - 2) / W, 1 - (y + 2) / H]; c.save(); c.setTransform(k, 0, 0, k, x * k, y * k); c.beginPath(); c.rect(0, 0, w, h); c.clip(); f(w, h); c.restore(); };
  const draw = () => {
    for (let i = 0; i < 8; i++) put('board' + i, (i % 4) * 512, (i >> 2) * 256, 512, 256, (w, h) => {
      const [big, small, pic] = M.billboards[i % M.billboards.length], [a, b] = BOARD_COLS[i]; c.fillStyle = grad(c, 0, 0, w, h, [0, a], [1, b]); c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.1)'; for (let q = -6; q < 14; q += 2) { c.beginPath(); c.moveTo(372, 128); c.arc(372, 128, 520, q * 0.2, q * 0.2 + 0.2); c.fill(); }
      c.save(); c.translate(296, 26); c.scale(1.03, 1.03); (PICTURES[pic] || PICTURES.duck)(c); c.restore();
      lines(c, String(big), 24, 18, 262, 172, '#ffffff'); fit(c, String(small), 24, 200, 270, 34, '#ffffff', { align: 'left', family: 'Fredoka, Verdana, sans-serif' }); c.strokeStyle = 'rgba(20,10,40,.5)'; c.lineWidth = 2; for (const x of [170.6, 341.3]) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } // paper joins
    });
    for (let i = 0; i < 8; i++) put('shop' + i, i * 256, 512, 256, 256, (w, h) => shop(c, w, h, i));
    for (let i = 0; i < 6; i++) put('led' + i, (i % 2) * 1024, 772 + ((i / 2) | 0) * 80, 1020, 76, (w, h) => { c.fillStyle = '#120a22'; c.fillRect(0, 0, w, h); fit(c, '▸ ' + word(M.tunnels, i) + ' ◂', 20, 8, w - 40, h - 16, ['#ffb52e', '#7cff6b', '#ff6fae'][i % 3], { max: 60 }); c.fillStyle = 'rgba(10,4,20,.5)'; for (let x = 0; x < w; x += 6) c.fillRect(x, 0, 1.7, h); for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 1.7); });
  };
  draw(); const t = sheetTexture(cv, T); whenFontReady(() => { draw(); t.needsUpdate = true; }); return t;
}
function shop(c, w, h, i) {
  const r = rng(i * 31 + 7), A = ['#ff5c7a', '#8a5cff', '#c98a4a', '#2fb8a8', '#ff8a3d', '#3f8fff', '#35b56a', '#e5533c'][i], dark = '#241a3d';
  c.fillStyle = '#f3ecdf'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(120,90,110,.25)'; for (let y = 0; y < h; y += 12) for (let x = (y / 12 % 2) * 14; x < w; x += 28) c.fillRect(x, y, 1.5, 12); for (let y = 0; y < h; y += 12) c.fillRect(0, y, w, 1.5);
  c.fillStyle = dark; rr(c, 8, 8, w - 16, 54, 8); c.fill(); c.fillStyle = A; rr(c, 12, 12, w - 24, 46, 6); c.fill(); fit(c, word(M.shops, i), 20, 14, w - 40, 42, '#ffffff', { ink: 0.16 });
  // window with things for sale, door, awning
  const glass = (x, y, gw, gh) => { c.fillStyle = dark; c.fillRect(x - 5, y - 5, gw + 10, gh + 10); c.fillStyle = grad(c, 0, y, 0, y + gh, [0, '#ffe9b8'], [1, '#ffc77a']); c.fillRect(x, y, gw, gh); };
  glass(16, 104, 140, 110); for (let s = 0; s < 2; s++) { c.fillStyle = '#9a6a42'; c.fillRect(16, 150 + s * 52, 140, 7); for (let q = 0; q < 6; q++) { const x = 30 + q * 22, y = 150 + s * 52, col = ['#ff3c8e', '#22b8ff', '#ffb52e', '#39c46a', '#8a3cff', '#ff6a3c'][(q + s + i) % 6]; c.fillStyle = col; if (i % 4 === 0) { disc(c, x, y - 6, 9, 6); c.fill(); } else if (i % 4 === 1) { rr(c, x - 5, y - 24, 10, 24, 4); c.fill(); } else if (i % 4 === 2) { rr(c, x - 7, y - 14, 14, 14, 3); c.fill(); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.arc(x + 8, y - 7, 4, -1.5, 1.5); c.stroke(); } else { c.beginPath(); c.arc(x, y - 2, 9, Math.PI, 0); c.fill(); c.fillRect(x - 12, y - 4, 24, 4); } } }
  c.save(); c.beginPath(); c.rect(16, 104, 140, 110); c.clip(); c.translate(16, 104); shine(c, 140, 110, 0.35); c.restore();
  glass(178, 104, 58, 140); c.fillStyle = 'rgba(40,26,60,.5)'; c.fillRect(178, 200, 58, 44); c.fillStyle = '#eef2ff'; c.fillRect(184, 168, 5, 26); c.fillStyle = A; rr(c, 192, 124, 32, 18, 4); c.fill(); fit(c, r() < 0.7 ? 'OPEN' : 'BRB', 194, 125, 28, 16, '#ffffff'); c.fillStyle = 'rgba(60,40,60,.35)'; c.fillRect(0, 226, 172, 30);
  for (let q = 0; q < 12; q++) { c.fillStyle = q % 2 ? '#ffffff' : A; c.beginPath(); c.moveTo(q * w / 12, 68); c.lineTo((q + 1) * w / 12, 68); c.lineTo((q + 1) * w / 12, 92); c.arc((q + 0.5) * w / 12, 92, w / 24, 0, Math.PI); c.fill(); } c.fillStyle = 'rgba(20,10,40,.28)'; c.fillRect(0, 103, w, 7); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(0, 68, w, 4);
}
