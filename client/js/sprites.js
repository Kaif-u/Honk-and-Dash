// Honk & Dash vehicle art. Everything is painted with canvas code, no image files.
//
// Style: "toy slab" cartoon seen from above. Every body has
//   - a soft drop shadow,
//   - a darker side wall (the body is lifted a few px so it reads as a solid toy),
//   - a lit top face with a cel-shade band and a glossy highlight,
//   - a chunky ink outline,
//   - googly eyes, because everything on this road is alive.
//
// Static parts are painted once into an offscreen canvas at 3x resolution and then stamped
// with drawImage. Only things that move (eyes, flags, propellers, flames, tyre tread) are
// drawn live each frame, which keeps 60 fps on phones.
const C = window.HD_CONFIG;
const TAU = Math.PI * 2;
export const INK = '#1b1033';
const RES = 2; // sprites are painted at 2x and stamped; plenty for the zoom levels we use

// ---------------------------------------------------------------- colour helpers
export function hsl2hex(h, s, l) {
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function rgb(c) {
  if (c[0] !== '#') return [128, 128, 128];
  if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  const n = parseInt(c.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255];
}
/** Lighten (amt > 0) or darken (amt < 0) a hex colour. Darkening also shifts toward purple for a richer cartoon shadow. */
export function shade(c, amt, a = 1) {
  const [r, g, b] = rgb(c);
  const f = amt >= 0 ? (v) => v + (255 - v) * amt : (v, tint) => v * (1 + amt) + tint * -amt;
  const out = amt >= 0 ? [f(r), f(g), f(b)] : [f(r, 40), f(g, 10), f(b, 70)];
  return `rgba(${out.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')},${a})`;
}
export function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const ell = (ctx, x, y, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU); };
const ink = (ctx, lw = 2) => { ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke(); };
const fill = (ctx, c) => { ctx.fillStyle = c; ctx.fill(); };

// ---------------------------------------------------------------- sprite cache
const cache = new Map();
if (typeof document !== 'undefined' && document.fonts) {
  // Text on trucks uses Bungee: repaint the cache once the web font arrives.
  document.fonts.ready.then(() => cache.clear());
  document.fonts.addEventListener && document.fonts.addEventListener('loadingdone', () => cache.clear());
}
export function sprite(key, w, h, draw, pad = 16) {
  let s = cache.get(key);
  if (s) return s;
  if (cache.size > 500) cache.clear();
  const cw = w + pad * 2, ch = h + pad * 2;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(cw * RES); cv.height = Math.ceil(ch * RES);
  const c = cv.getContext('2d');
  c.scale(RES, RES); c.translate(cw / 2, ch / 2);
  c.lineJoin = 'round'; c.lineCap = 'round';
  draw(c);
  s = { cv, w: cw, h: ch };
  cache.set(key, s);
  return s;
}
export const stamp = (ctx, s) => ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);

/** A blurred drop shadow of `path`, offset by (dx, dy) world units, without drawing the shape itself. */
export function softShadow(ctx, path, dx = 3, dy = 6, blur = 5, alpha = 0.42) {
  const m = ctx.getTransform(), sx = Math.hypot(m.a, m.b) || 1, flip = Math.sign(m.a) || 1;
  ctx.save();
  ctx.shadowColor = `rgba(18,6,40,${alpha})`;
  ctx.shadowBlur = blur * sx;
  ctx.shadowOffsetX = 4000 * m.a + dx * sx * flip * flip;
  ctx.shadowOffsetY = dy * sx;
  ctx.translate(-4000, 0); path(); ctx.fillStyle = '#000'; ctx.fill();
  ctx.restore();
}
/** Text that stays readable even when the sprite is mirrored. */
function label(ctx, str, x, y, size, color, opt = {}) {
  const flip = Math.sign(ctx.getTransform().a) || 1;
  ctx.save(); ctx.translate(x, y); ctx.scale(flip, 1); if (opt.rot) ctx.rotate(opt.rot);
  ctx.font = `${opt.weight || ''} ${size}px ${opt.font || 'Bungee, Impact, sans-serif'}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (opt.stroke) { ctx.lineWidth = opt.stroke; ctx.strokeStyle = opt.strokeColor || INK; ctx.strokeText(str, 0, 0); }
  ctx.fillStyle = color; ctx.fillText(str, 0, size * 0.04);
  ctx.restore();
}

/**
 * The toy-slab look: side wall, lit top, cel band, gloss, ink outline.
 * path() must trace the top face; lift is how tall the body looks.
 */
function slab(ctx, path, color, o = {}) {
  const lift = o.lift ?? 5, lw = o.ink ?? 2.4, hh = o.hh ?? 20;
  // side wall
  for (let i = lift; i > 0; i -= 1) { ctx.save(); ctx.translate(0, i); path(); fill(ctx, shade(color, -0.5)); ctx.restore(); }
  ctx.save(); ctx.translate(0, lift); path(); ink(ctx, lw); ctx.restore();
  // lit top face
  path();
  const g = ctx.createLinearGradient(0, -hh, 0, hh);
  g.addColorStop(0, shade(color, 0.32)); g.addColorStop(0.45, color); g.addColorStop(1, shade(color, -0.12));
  fill(ctx, g);
  ctx.save(); path(); ctx.clip();
  if (o.cel !== false) { // hard cel-shade band across the lower part
    ctx.beginPath(); ctx.moveTo(-400, hh * 0.32); ctx.lineTo(400, hh * 0.02); ctx.lineTo(400, 400); ctx.lineTo(-400, 400); ctx.closePath();
    fill(ctx, shade(color, -0.2, 0.75));
  }
  if (o.decal) o.decal(ctx);
  if (o.gloss !== false) { // glossy highlight stripe and a specular dot
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.moveTo(-400, -hh * 0.62); ctx.lineTo(400, -hh * 0.82); ctx.lineTo(400, -hh * 0.62); ctx.lineTo(-400, -hh * 0.42); ctx.closePath();
    fill(ctx, '#ffffff');
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  path(); ink(ctx, lw);
}
function glass(ctx, path, o = {}) {
  path();
  const g = ctx.createLinearGradient(o.x0 ?? -10, o.y0 ?? -10, o.x1 ?? 10, o.y1 ?? 10);
  g.addColorStop(0, '#effcff'); g.addColorStop(0.35, '#8fdcff'); g.addColorStop(0.7, '#3d7fc4'); g.addColorStop(1, '#22306b');
  fill(ctx, g);
  ctx.save(); path(); ctx.clip(); ctx.globalAlpha = 0.7; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-30, 6); ctx.lineTo(10, -30); ctx.moveTo(-24, 14); ctx.lineTo(16, -22); ctx.stroke(); ctx.restore();
  path(); ink(ctx, o.lw ?? 1.6);
}
/** A tyre poking out from under a body, seen from above. */
function tyre(ctx, x, y, w, h, o = {}) {
  rr(ctx, x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.38);
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g.addColorStop(0, '#2a2338'); g.addColorStop(0.5, '#4a4160'); g.addColorStop(1, '#16111f');
  fill(ctx, g); ink(ctx, 1.6);
  ctx.save(); rr(ctx, x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.38); ctx.clip();
  ctx.strokeStyle = '#100b18'; ctx.lineWidth = o.knobby ? 2.2 : 1.2;
  if (o.across) for (let i = -w / 2 + 2; i < w / 2; i += o.knobby ? 4 : 3) { ctx.beginPath(); ctx.moveTo(x + i, y - h / 2); ctx.lineTo(x + i + 1.5, y + h / 2); ctx.stroke(); }
  else for (let i = -h / 2 + 2; i < h / 2; i += o.knobby ? 4 : 3) { ctx.beginPath(); ctx.moveTo(x - w / 2, y + i); ctx.lineTo(x + w / 2, y + i + 1.5); ctx.stroke(); }
  ctx.restore();
}
function chrome(ctx, path, lw = 1.4) {
  path(); const g = ctx.createLinearGradient(0, -6, 0, 6);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#b9c2d8'); g.addColorStop(0.55, '#6d7390'); g.addColorStop(1, '#e4e9f5');
  fill(ctx, g); ink(ctx, lw);
}
function lamp(ctx, x, y, r, color = '#fff6c2', glow = '#ffe98a') {
  ctx.save(); ctx.shadowColor = glow; ctx.shadowBlur = r * 2 * RES; ell(ctx, x, y, r, r); fill(ctx, color); ctx.restore();
  ell(ctx, x, y, r, r); ink(ctx, 1.2);
  ell(ctx, x - r * 0.3, y - r * 0.3, r * 0.35, r * 0.35); fill(ctx, '#ffffff');
}

// ---------------------------------------------------------------- eyes
/**
 * Cartoon eye. look = [-1..1, -1..1]; mood: normal | angry | sleepy | shifty | happy | x | spiral | star
 * up = the direction of the eye's "top" (for side-facing traffic the top is screen-up).
 */
export function eye(ctx, x, y, r, mood = 'normal', look = [0, 0], lidColor = '#ffd23f', t = 0, blink = 0) {
  ctx.save(); ctx.translate(x, y);
  if (mood === 'happy') { // ^ shaped closed eyes
    ctx.beginPath(); ctx.moveTo(-r * 0.9, r * 0.25); ctx.quadraticCurveTo(0, -r * 1.1, r * 0.9, r * 0.25);
    ctx.lineWidth = r * 0.55; ctx.strokeStyle = INK; ctx.stroke(); ctx.restore(); return;
  }
  ell(ctx, 0, 0, r, r * 1.08); fill(ctx, '#ffffff'); ink(ctx, Math.max(1.1, r * 0.28));
  if (mood === 'x') {
    ctx.strokeStyle = INK; ctx.lineWidth = r * 0.34; const k = r * 0.5;
    ctx.beginPath(); ctx.moveTo(-k, -k); ctx.lineTo(k, k); ctx.moveTo(k, -k); ctx.lineTo(-k, k); ctx.stroke(); ctx.restore(); return;
  }
  if (mood === 'spiral') {
    ctx.strokeStyle = INK; ctx.lineWidth = r * 0.18; ctx.beginPath();
    for (let a = 0; a < 12; a += 0.3) { const rad = a / 12 * r * 0.85; ctx.lineTo(Math.cos(a + t * 10) * rad, Math.sin(a + t * 10) * rad); }
    ctx.stroke(); ctx.restore(); return;
  }
  const px = look[0] * r * 0.38, py = look[1] * r * 0.38;
  ell(ctx, px, py, r * 0.56, r * 0.6); fill(ctx, mood === 'star' ? '#ff3cac' : INK);
  ell(ctx, px - r * 0.2, py - r * 0.24, r * 0.2, r * 0.2); fill(ctx, '#ffffff');
  if (mood === 'star') { ell(ctx, px + r * 0.18, py + r * 0.2, r * 0.1, r * 0.1); fill(ctx, '#fff'); }
  // eyelids
  ctx.save(); ell(ctx, 0, 0, r, r * 1.08); ctx.clip();
  const lid = (y0, slant) => {
    ctx.beginPath(); ctx.moveTo(-r * 1.3, -r * 1.3); ctx.lineTo(r * 1.3, -r * 1.3); ctx.lineTo(r * 1.3, y0 + slant); ctx.lineTo(-r * 1.3, y0 - slant); ctx.closePath();
    fill(ctx, lidColor); ctx.beginPath(); ctx.moveTo(-r * 1.3, y0 - slant); ctx.lineTo(r * 1.3, y0 + slant); ink(ctx, r * 0.24);
  };
  const b = Math.max(0, Math.min(1, blink));
  if (b > 0) lid(-r + b * 2.1 * r, 0);
  else if (mood === 'sleepy') lid(-r * 0.05, 0);
  else if (mood === 'angry') lid(-r * 0.45, look[0] >= 0 ? r * 0.35 : -r * 0.35);
  else if (mood === 'worried') lid(-r * 0.55, look[0] >= 0 ? -r * 0.3 : r * 0.3);
  ctx.restore();
  ctx.restore();
}

// ================================================================= TRAFFIC
// All traffic faces +x inside these functions; the cache key includes the direction and the
// sprite is mirrored at paint time (text is counter-mirrored by label()).
const MOODS = ['normal', 'angry', 'sleepy', 'shifty', 'worried', 'normal', 'angry'];
const PALETTE = ['#ff5a5f', '#ffb400', '#00c2a8', '#3d7cff', '#b46bff', '#ff7ac6', '#7bd35b', '#ff8a3d', '#4dd2ff', '#f4f1ff'];
const trafficColor = (v) => PALETTE[(v.id * 7 + 3) % PALETTE.length];
const moodOf = (v) => MOODS[(v.id * 5) % MOODS.length];
const variantOf = (v, n) => ((v.id * 13) >>> 0) % n;

function trafficEyes() { /* eyes are drawn live in drawTraffic so they can react */ }
function trafficEyesLive(ctx, x, sep, r, mood, lid) {
  const look = mood === 'shifty' ? [0.3, 0.9] : [1, 0];
  eye(ctx, x, -sep, r, mood, look, lid); eye(ctx, x, sep, r, mood, look, lid);
}

const TRAFFIC = {
  // --- cars: sedan, wagon with luggage, round beetle with a flower, pickup with a giant duck
  car(ctx, w, h, col, variant, mood) {
    const hw = w / 2, hh = h / 2;
    const bodyPath = variant === 2
      ? () => { ctx.beginPath(); ctx.moveTo(-hw + 6, -hh); ctx.bezierCurveTo(hw * 0.4, -hh - 1, hw + 3, -hh + 2, hw, 0); ctx.bezierCurveTo(hw + 3, hh - 2, hw * 0.4, hh + 1, -hw + 6, hh); ctx.bezierCurveTo(-hw - 2, hh, -hw - 2, -hh, -hw + 6, -hh); ctx.closePath(); }
      : () => { ctx.beginPath(); ctx.moveTo(-hw + 9, -hh); ctx.lineTo(hw - 14, -hh); ctx.quadraticCurveTo(hw, -hh + 1, hw, -hh + 13); ctx.lineTo(hw, hh - 13); ctx.quadraticCurveTo(hw, hh - 1, hw - 14, hh); ctx.lineTo(-hw + 9, hh); ctx.quadraticCurveTo(-hw, hh, -hw, hh - 9); ctx.lineTo(-hw, -hh + 9); ctx.quadraticCurveTo(-hw, -hh, -hw + 9, -hh); ctx.closePath(); };
    softShadow(ctx, bodyPath, 3, 7, 6);
    for (const x of [-w * 0.3, w * 0.28]) for (const s of [-1, 1]) tyre(ctx, x, s * (hh - 1), 15, 8);
    // side mirrors
    for (const s of [-1, 1]) { ell(ctx, w * 0.12, s * (hh + 2), 3, 2.4); fill(ctx, shade(col, -0.2)); ink(ctx, 1.3); }
    slab(ctx, bodyPath, col, { lift: 5, hh });
    // bumpers / lights
    for (const s of [-1, 1]) {
      lamp(ctx, hw - 4, s * (hh - 6), 3.2);
      rr(ctx, -hw - 1, s * (hh - 6) - 3, 4, 6, 1.5); fill(ctx, '#ff3355'); ink(ctx, 1);
    }
    if (variant === 3) { // pickup: short cab, open bed with a rubber duck
      const roof = () => rr(ctx, -2, -hh + 5, 18, h - 10, 6);
      roof(); fill(ctx, shade(col, 0.15)); ink(ctx, 1.6);
      glass(ctx, () => { ctx.beginPath(); ctx.moveTo(16, -hh + 6); ctx.lineTo(25, -hh + 9); ctx.lineTo(25, hh - 9); ctx.lineTo(16, hh - 6); ctx.closePath(); });
      trafficEyes(ctx, 21, 6.5, 4.6, mood, shade(col, 0.1));
      rr(ctx, -hw + 3, -hh + 4, 32, h - 8, 4); fill(ctx, shade(col, -0.45)); ink(ctx, 1.6);
      for (let i = -hw + 8; i < -hw + 34; i += 6) { ctx.beginPath(); ctx.moveTo(i, -hh + 5); ctx.lineTo(i, hh - 5); ctx.strokeStyle = shade(col, -0.6); ctx.lineWidth = 1; ctx.stroke(); }
      duck(ctx, -hw + 19, 0, 1.15);
      return;
    }
    const roofX = variant === 2 ? -15 : -17, roofW = variant === 2 ? 30 : 34;
    const roof = () => rr(ctx, roofX, -hh + 5, roofW, h - 10, variant === 2 ? 12 : 7);
    // windshield + rear window wrap around the roof
    glass(ctx, () => { ctx.beginPath(); ctx.moveTo(roofX + roofW - 4, -hh + 5); ctx.lineTo(roofX + roofW + 9, -hh + 8); ctx.quadraticCurveTo(roofX + roofW + 12, 0, roofX + roofW + 9, hh - 8); ctx.lineTo(roofX + roofW - 4, hh - 5); ctx.closePath(); });
    glass(ctx, () => { ctx.beginPath(); ctx.moveTo(roofX + 3, -hh + 5); ctx.lineTo(roofX - 6, -hh + 8); ctx.quadraticCurveTo(roofX - 8, 0, roofX - 6, hh - 8); ctx.lineTo(roofX + 3, hh - 5); ctx.closePath(); });
    roof(); const rg = ctx.createLinearGradient(0, -hh, 0, hh); rg.addColorStop(0, shade(col, 0.4)); rg.addColorStop(1, shade(col, -0.05)); fill(ctx, rg); ink(ctx, 1.8);
    ctx.save(); roof(); ctx.clip(); ctx.globalAlpha = 0.5; rr(ctx, roofX + 3, -hh + 7, roofW - 6, 4, 2); fill(ctx, '#fff'); ctx.restore();
    trafficEyes(ctx, roofX + roofW + 3.5, 7, 5, mood, shade(col, 0.25));
    if (variant === 1) { // luggage rack with suitcases
      ctx.strokeStyle = '#3a3150'; ctx.lineWidth = 1.4; rr(ctx, roofX + 2, -hh + 7, roofW - 16, h - 14, 2); ctx.stroke();
      const bags = [['#ff8a3d', -10, -7, 13, 9], ['#4dd2ff', -9, 3, 10, 8], ['#b46bff', 1, -6, 8, 11]];
      for (const [c, x, y, bw, bh] of bags) { rr(ctx, roofX + 17 + x, y, bw, bh, 2); fill(ctx, c); ink(ctx, 1.3); rr(ctx, roofX + 17 + x + bw / 2 - 2, y - 1.5, 4, 2, 1); ink(ctx, 1); }
      ctx.strokeStyle = '#3a3150'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(roofX + 6, -hh + 6); ctx.lineTo(roofX + 6, hh - 6); ctx.stroke();
    } else if (variant === 2) { // beetle: a daisy on the roof
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; ell(ctx, -1 + Math.cos(a) * 5, Math.sin(a) * 5, 3.4, 2, a); fill(ctx, '#ffffff'); ink(ctx, 1); }
      ell(ctx, -1, 0, 3.2, 3.2); fill(ctx, '#ffcf33'); ink(ctx, 1.2);
    } else { // sedan: roof stripe + a little shark-fin antenna
      rr(ctx, roofX + 2, -2.5, roofW - 4, 5, 2); fill(ctx, '#ffffffcc');
      ctx.beginPath(); ctx.moveTo(roofX + 3, 0); ctx.lineTo(roofX + 8, -1.6); ctx.lineTo(roofX + 8, 1.6); ctx.closePath(); fill(ctx, INK);
    }
  },

  // --- trucks: PIZZA delivery, MOO cow-print, HONK CO. horns
  truck(ctx, w, h, col, variant, mood) {
    const hw = w / 2, hh = h / 2, cabL = 36, trL = w - cabL - 5;
    const trailer = () => rr(ctx, -hw, -hh, trL, h, 6);
    const cab = () => { ctx.beginPath(); ctx.moveTo(hw - cabL, -hh + 3); ctx.lineTo(hw - 10, -hh + 3); ctx.quadraticCurveTo(hw, -hh + 3, hw, -hh + 13); ctx.lineTo(hw, hh - 13); ctx.quadraticCurveTo(hw, hh - 3, hw - 10, hh - 3); ctx.lineTo(hw - cabL, hh - 3); ctx.closePath(); };
    softShadow(ctx, () => rr(ctx, -hw, -hh, w, h, 8), 3, 8, 7);
    for (const x of [-hw + 14, -hw + 30, hw - cabL - 22, hw - 14]) for (const s of [-1, 1]) tyre(ctx, x, s * (hh - 1), 13, 8);
    // hitch
    rr(ctx, hw - cabL - 8, -4, 10, 8, 2); fill(ctx, '#3a3150'); ink(ctx, 1.2);
    const trCol = variant === 0 ? '#fff4e0' : variant === 1 ? '#ffffff' : col;
    slab(ctx, trailer, trCol, {
      lift: 7, hh, decal: (c) => {
        if (variant === 0) { // checker border + pizza
          for (let x = -hw; x < -hw + trL; x += 6) for (const y of [-hh, hh - 6]) { if (((x + hw) / 6 + (y > 0 ? 1 : 0)) % 2 < 1) { c.fillStyle = '#e8343f'; c.fillRect(x, y, 6, 6); } }
        } else if (variant === 1) { // cow spots
          c.fillStyle = INK;
          for (const [x, y, rx, ry, rt] of [[-48, -9, 9, 6, 0.4], [-20, 10, 7, 5, -0.3], [-2, -12, 6, 7, 0.9], [-36, 12, 5, 4, 0], [10, 6, 4, 5, 0.2], [-58, 8, 4, 4, 0]]) {
            c.beginPath(); for (let a = 0; a < TAU; a += 0.6) { const k = 1 + Math.sin(a * 3 + x) * 0.18; c.lineTo(x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k); } c.closePath(); c.save(); c.rotate(rt * 0.05); c.fill(); c.restore();
          }
        } else { // diagonal hazard stripes at the back
          c.save(); c.beginPath(); c.rect(-hw, -hh, 10, h); c.clip();
          for (let y = -hh - 20; y < hh + 10; y += 8) { c.beginPath(); c.moveTo(-hw, y); c.lineTo(-hw + 10, y + 10); c.lineTo(-hw + 10, y + 14); c.lineTo(-hw, y + 4); c.fillStyle = '#ffd23f'; c.fill(); }
          c.restore();
        }
      },
    });
    const mid = -hw + trL / 2;
    if (variant === 0) {
      // a pizza slice
      ctx.save(); ctx.translate(mid - 26, 0);
      ctx.beginPath(); ctx.moveTo(-11, -13); ctx.quadraticCurveTo(0, -17, 11, -13); ctx.lineTo(0, 14); ctx.closePath(); fill(ctx, '#ffc44d'); ink(ctx, 1.6);
      ctx.beginPath(); ctx.moveTo(-11, -13); ctx.quadraticCurveTo(0, -17, 11, -13); ctx.lineTo(10, -10); ctx.quadraticCurveTo(0, -14, -10, -10); ctx.closePath(); fill(ctx, '#d9822b');
      for (const [x, y] of [[-3, -6], [4, -4], [0, 3]]) { ell(ctx, x, y, 2.4, 2.4); fill(ctx, '#e8343f'); ink(ctx, 0.8); }
      ctx.restore();
      label(ctx, 'PIZZA', mid + 12, 0, 14, '#e8343f', { stroke: 3, strokeColor: '#fff' });
      label(ctx, 'HOT!', mid + 12, 13, 6, INK);
    } else if (variant === 1) {
      label(ctx, 'MOO', mid + 6, 1, 17, '#ff7ac6', { stroke: 4, strokeColor: INK });
      // tail swishing off the back
      ctx.beginPath(); ctx.moveTo(-hw, 4); ctx.quadraticCurveTo(-hw - 8, 8, -hw - 7, 14); ink(ctx, 1.8);
      ell(ctx, -hw - 7, 15, 2.2, 2.8); fill(ctx, INK);
    } else {
      // horn logo
      ctx.save(); ctx.translate(mid - 22, 0);
      ctx.beginPath(); ctx.moveTo(-9, -3); ctx.lineTo(4, -9); ctx.lineTo(4, 9); ctx.lineTo(-9, 3); ctx.closePath(); fill(ctx, '#ffd23f'); ink(ctx, 1.4);
      rr(ctx, -13, -3, 5, 6, 1.5); fill(ctx, '#ff3cac'); ink(ctx, 1.2);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; for (const k of [7, 11]) { ctx.beginPath(); ctx.arc(4, 0, k, -0.6, 0.6); ctx.stroke(); }
      ctx.restore();
      label(ctx, 'HONK', mid + 10, -4, 12, '#ffffff', { stroke: 3 });
      label(ctx, '& CO.', mid + 10, 9, 7, '#ffffff', { stroke: 2 });
    }
    // roof lights on the trailer
    for (const s of [-1, 1]) { lamp(ctx, -hw + 3, s * (hh - 4), 1.8, '#ffb000', '#ffb000'); }
    // cab
    slab(ctx, cab, col, { lift: 6, hh });
    rr(ctx, hw - cabL + 2, -hh + 7, 14, h - 14, 4); fill(ctx, shade(col, 0.2)); ink(ctx, 1.6); // air deflector
    glass(ctx, () => { ctx.beginPath(); ctx.moveTo(hw - 18, -hh + 6); ctx.lineTo(hw - 6, -hh + 9); ctx.quadraticCurveTo(hw - 3, 0, hw - 6, hh - 9); ctx.lineTo(hw - 18, hh - 6); ctx.closePath(); });
    trafficEyes(ctx, hw - 11, 8, 5.5, mood, shade(col, 0.2));
    chrome(ctx, () => rr(ctx, hw - cabL + 3, -hh - 2, 6, 6, 3)); // exhaust stack
    for (const s of [-1, 1]) lamp(ctx, hw - 3, s * (hh - 8), 2.8);
  },

  // --- the 42 bus: AC unit, roof hatches, window rows, sleepy driver eyes
  bus(ctx, w, h, col, variant, mood) {
    const hw = w / 2, hh = h / 2;
    const body = () => rr(ctx, -hw, -hh, w, h, 10);
    const bc = variant === 0 ? '#ffc21a' : col;
    softShadow(ctx, body, 3, 8, 7);
    for (const x of [-hw + 24, -hw + 44, hw - 26]) for (const s of [-1, 1]) tyre(ctx, x, s * (hh - 1), 15, 8);
    slab(ctx, body, bc, { lift: 8, hh });
    // window strips along both sides
    for (const s of [-1, 1]) {
      const y = s > 0 ? hh - 8 : -hh + 3;
      glass(ctx, () => rr(ctx, -hw + 8, y, w - 34, 5, 2), { lw: 1.2 });
      ctx.strokeStyle = shade(bc, -0.25); ctx.lineWidth = 1.6;
      for (let x = -hw + 20; x < hw - 28; x += 13) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 5); ctx.stroke(); }
    }
    // roof panel
    rr(ctx, -hw + 6, -hh + 11, w - 30, h - 22, 5); fill(ctx, shade(bc, 0.35)); ink(ctx, 1.4);
    // AC unit with fan
    rr(ctx, -hw + 14, -9, 30, 18, 3); fill(ctx, '#e6e9f5'); ink(ctx, 1.6);
    ell(ctx, -hw + 29, 0, 6.5, 6.5); fill(ctx, '#3a3150');
    ctx.strokeStyle = '#b9c2d8'; ctx.lineWidth = 1.3; for (let a = 0; a < 3; a++) { ctx.beginPath(); ctx.moveTo(-hw + 29, 0); ctx.lineTo(-hw + 29 + Math.cos(a * 2.1) * 6, Math.sin(a * 2.1) * 6); ctx.stroke(); }
    ell(ctx, -hw + 29, 0, 6.5, 6.5); ink(ctx, 1.2);
    // hatches
    for (const x of [hw - 58, hw - 40]) { rr(ctx, x - 5, -5, 10, 10, 2); fill(ctx, shade(bc, -0.15)); ink(ctx, 1.2); }
    label(ctx, '42', -hw + 66, 0, 15, '#ffffff', { stroke: 3.5 });
    // windshield and sleepy driver eyes
    glass(ctx, () => { ctx.beginPath(); ctx.moveTo(hw - 20, -hh + 4); ctx.lineTo(hw - 4, -hh + 7); ctx.quadraticCurveTo(hw, 0, hw - 4, hh - 7); ctx.lineTo(hw - 20, hh - 4); ctx.closePath(); });
    ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(hw - 12, -hh + 6); ctx.lineTo(hw - 12, hh - 6); ctx.stroke();
    trafficEyes(ctx, hw - 12, 8.5, 6, mood === 'normal' ? 'sleepy' : mood, shade(bc, 0.2));
    for (const s of [-1, 1]) { lamp(ctx, hw - 2, s * (hh - 6), 3); rr(ctx, -hw - 1, s * (hh - 7) - 3, 3.5, 6, 1); fill(ctx, '#ff3355'); ink(ctx, 1); }
    // stop sign arm (school bus) / destination board
    if (variant === 0) { rr(ctx, hw - 34, -hh - 6, 10, 6, 1); fill(ctx, '#e8343f'); ink(ctx, 1.2); }
  },

  // --- motorbike with rider (scarf is drawn live)
  bike(ctx, w, h, col) {
    const hw = w / 2;
    softShadow(ctx, () => rr(ctx, -hw, -6, w, 12, 6), 3, 8, 5);
    tyre(ctx, -hw + 7, 0, 14, 6, { across: true }); tyre(ctx, hw - 7, 0, 13, 5.5, { across: true });
    const body = () => { ctx.beginPath(); ctx.moveTo(-hw + 9, -4); ctx.quadraticCurveTo(0, -8, hw - 9, -3); ctx.lineTo(hw - 9, 3); ctx.quadraticCurveTo(0, 8, -hw + 9, 4); ctx.closePath(); };
    slab(ctx, body, col, { lift: 3, hh: 8, ink: 1.8 });
    chrome(ctx, () => rr(ctx, -hw + 4, 5, 14, 3, 1.5), 1); // exhaust
    // handlebar
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(hw - 12, -10); ctx.lineTo(hw - 10, 10); ctx.stroke();
    lamp(ctx, hw - 4, 0, 2.6);
    // rider: shoulders, arms, helmet
    ell(ctx, -3, 0, 6.5, 9.5); fill(ctx, '#3a3150'); ink(ctx, 1.6);
    ctx.strokeStyle = '#3a3150'; ctx.lineWidth = 3.4;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-2, s * 6); ctx.quadraticCurveTo(4, s * 10, hw - 11, s * 9); ctx.stroke(); }
    ell(ctx, 0, 0, 6.6, 6.6); fill(ctx, shade(col, 0.25)); ink(ctx, 1.8);
    rr(ctx, -6, -1.6, 12, 3.2, 1.6); fill(ctx, '#ffffff');
    glass(ctx, () => { ctx.beginPath(); ctx.arc(0, 0, 6.6, -1.0, 1.0); ctx.lineTo(2, 3); ctx.lineTo(2, -3); ctx.closePath(); }, { lw: 1.2 });
  },

  // --- runaway shopping cart full of groceries (drawn with a live wobble)
  cart(ctx, w, h) {
    const hw = w / 2, hh = h / 2;
    softShadow(ctx, () => rr(ctx, -hw, -hh, w, h, 3), 3, 7, 5, 0.35);
    for (const [x, y] of [[-hw + 3, -hh], [hw - 3, -hh], [-hw + 3, hh], [hw - 3, hh]]) { ell(ctx, x, y, 3, 2); fill(ctx, '#2a2338'); ink(ctx, 1); }
    // basket floor + groceries
    rr(ctx, -hw + 1, -hh + 1, w - 2, h - 2, 3); fill(ctx, '#2b2346');
    ctx.save(); rr(ctx, -hw + 1, -hh + 1, w - 2, h - 2, 3); ctx.clip();
    rr(ctx, -10, -11, 7, 12, 1.5); fill(ctx, '#ffffff'); ink(ctx, 1.2); rr(ctx, -10, -11, 7, 4, 1); fill(ctx, '#3d7cff'); // milk
    ell(ctx, 6, -6, 4.5, 4.5); fill(ctx, '#e8343f'); ink(ctx, 1.2); ell(ctx, 5, -8, 1.2, 1.2); fill(ctx, '#fff'); // apple
    ell(ctx, -3, 6, 4, 4); fill(ctx, '#7bd35b'); ink(ctx, 1.2); // apple 2
    ctx.save(); ctx.translate(2, 3); ctx.rotate(-0.5); rr(ctx, -12, -2.8, 24, 5.6, 2.8); fill(ctx, '#e0a24a'); ink(ctx, 1.2);
    ctx.strokeStyle = '#b5752d'; ctx.lineWidth = 1; for (let x = -8; x < 10; x += 5) { ctx.beginPath(); ctx.moveTo(x, -2); ctx.lineTo(x + 2, 2); ctx.stroke(); } ctx.restore(); // baguette
    ctx.beginPath(); ctx.arc(8, 9, 6, Math.PI * 1.1, Math.PI * 1.75); ctx.lineWidth = 3.4; ctx.strokeStyle = '#ffd23f'; ctx.stroke(); // banana
    ctx.restore();
    // wire basket
    ctx.strokeStyle = '#dfe6ff'; ctx.lineWidth = 0.8; ctx.globalAlpha = 0.85;
    for (let x = -hw + 5; x < hw; x += 4) { ctx.beginPath(); ctx.moveTo(x, -hh + 1); ctx.lineTo(x, hh - 1); ctx.stroke(); }
    for (let y = -hh + 5; y < hh; y += 4) { ctx.beginPath(); ctx.moveTo(-hw + 1, y); ctx.lineTo(hw - 1, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    rr(ctx, -hw + 1, -hh + 1, w - 2, h - 2, 3); ctx.lineWidth = 2.2; ctx.strokeStyle = '#eef2ff'; ctx.stroke(); ink(ctx, 0.8);
    // red handle at the back
    rr(ctx, -hw - 5, -hh + 2, 4, h - 4, 2); fill(ctx, '#ff3cac'); ink(ctx, 1.4);
  },
};

/** Live tyre: tread scrolls with spin. */
function drawTyre(ctx, v, t) {
  const sp = C.vehicles.tire, w = sp.w, h = sp.h, hw = w / 2, hh = h / 2;
  const body = () => rr(ctx, -hw, -hh, w, h, 7);
  const base = sprite('tyrebase', w, h, (c) => {
    const p = () => rr(c, -hw, -hh, w, h, 7);
    softShadow(c, p, 3, 7, 5);
    p(); const g = c.createLinearGradient(0, -hh, 0, hh);
    g.addColorStop(0, '#1d1728'); g.addColorStop(0.3, '#4c4363'); g.addColorStop(0.5, '#5b5276'); g.addColorStop(0.75, '#3a3150'); g.addColorStop(1, '#130e1c');
    fill(c, g);
  });
  stamp(ctx, base);
  ctx.save(); body(); ctx.clip();
  const off = ((v.spin || 0) * 12) % 8;
  ctx.strokeStyle = '#120d1a'; ctx.lineWidth = 2.2;
  for (let x = -hw - 8 + off; x < hw + 8; x += 8) { ctx.beginPath(); ctx.moveTo(x, -hh + 3); ctx.lineTo(x + 4, 0); ctx.lineTo(x, hh - 3); ctx.stroke(); }
  ctx.fillStyle = '#ffffff22'; ctx.fillRect(-hw, -hh + 3, w, 2);
  ctx.restore();
  body(); ink(ctx, 2.2);
  // white sidewall lettering hint
  ctx.fillStyle = '#ffffffaa'; rr(ctx, -hw + 5, -hh + 0.5, w - 10, 1.6, 0.8); ctx.fill(); rr(ctx, -hw + 5, hh - 2.1, w - 10, 1.6, 0.8); ctx.fill();
}

/**
 * Draw a traffic vehicle centred at (v.x, v.y).
 * v: {id, type, x, y, vx, dir, stun, sig, spin}; t: seconds; night: draw lit lamps.
 */
export function drawTraffic(ctx, v, t, night, target) {
  const spec = C.vehicles[v.type]; if (!spec) return;
  const dir = v.dir || (v.vx < 0 ? -1 : 1);
  ctx.save(); ctx.translate(v.x, v.y);
  if (v.type === 'tire') { // tyres bounce a little
    ctx.translate(0, -Math.abs(Math.sin((v.spin || 0) * 2)) * 2);
    drawTyre(ctx, v, t); ctx.restore(); return;
  }
  if (v.type === 'cart') ctx.rotate(Math.sin(t * 11 + v.id) * 0.1);
  if (v.type === 'bike') { ctx.rotate(Math.sin(t * 3 + v.id) * 0.04); }
  // suspension bounce, lean into lane changes, nose-dip when braking
  const moving = Math.min(1, Math.abs(v.vx || 0) / 60);
  ctx.translate(0, Math.sin(t * 13 + v.id * 1.7) * 0.6 * moving);
  if (v.type !== 'cart') ctx.rotate(Math.max(-0.14, Math.min(0.14, (v.vyv || 0) / 260)) * dir);
  if (v.brake) ctx.scale(0.97, 1.03);
  const col = trafficColor(v), variant = v.type === 'car' ? variantOf(v, 4) : v.type === 'truck' ? variantOf(v, 3) : v.type === 'bus' ? variantOf(v, 2) : 0;
  const mood = moodOf(v);
  const key = `${v.type}|${variant}|${col}|${mood}|${dir}`;
  const s = sprite(key, spec.w, spec.h, (c) => { c.scale(dir, 1); TRAFFIC[v.type](c, spec.w, spec.h, col, variant, mood); });
  stamp(ctx, s);
  ctx.scale(dir, 1);
  const hw = spec.w / 2, hh = spec.h / 2;
  if (v.type === 'bike') { // scarf flapping behind the rider
    ctx.beginPath(); ctx.moveTo(-3, -2);
    for (let i = 1; i <= 6; i++) ctx.lineTo(-3 - i * 3.2, -2 + Math.sin(t * 16 - i * 0.9 + v.id) * (1 + i * 0.5));
    ctx.lineWidth = 3.2; ctx.strokeStyle = PALETTE[(v.id + 4) % PALETTE.length]; ctx.stroke();
  }
  if (night) { // headlight glow at the front, taillight glow at the back
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const s2 of v.type === 'bike' ? [0] : [-1, 1]) {
      const y = s2 * (hh - 6);
      const g = ctx.createRadialGradient(hw, y, 1, hw, y, 9); g.addColorStop(0, '#fff8d0'); g.addColorStop(1, 'rgba(255,240,160,0)');
      ctx.fillStyle = g; ctx.fillRect(hw - 9, y - 9, 18, 18);
      const r = ctx.createRadialGradient(-hw, y, 1, -hw, y, 7); r.addColorStop(0, 'rgba(255,40,80,.9)'); r.addColorStop(1, 'rgba(255,40,80,0)');
      ctx.fillStyle = r; ctx.fillRect(-hw - 7, y - 7, 14, 14);
    }
    ctx.restore();
  }
  if (v.sig && Math.floor(t * 7) % 2) { // amber blinker on the side it's moving to
    const y = (v.sig > 0 ? 1 : -1) * (hh - 1);
    ctx.save();
    for (const x of [hw - 5, -hw + 5]) { ell(ctx, x, y, 6, 5.5); fill(ctx, 'rgba(255,190,40,.35)'); ell(ctx, x, y, 3.4, 3); fill(ctx, '#ffc23d'); }
    ctx.restore();
  }
  if (v.brake) { // brake lights
    ctx.save();
    for (const s2 of [-1, 1]) { ell(ctx, -hw, s2 * (hh - 6), 5, 5.5); fill(ctx, 'rgba(255,40,90,.3)'); ell(ctx, -hw, s2 * (hh - 6), 2.6, 3.2); fill(ctx, '#ff5577'); }
    ctx.restore();
  }
  const vr = v.type === 'car' ? variantOf(v, 4) : 0;
  const A = v.type === 'car' ? (vr === 3 ? [21, 6.5, 4.6] : vr === 2 ? [18.5, 7, 5] : [20.5, 7, 5])
    : v.type === 'truck' ? [hw - 11, 8, 5.5] : v.type === 'bus' ? [hw - 12, 8.5, 6] : null;
  if (A && v.stun) { eye(ctx, A[0], -A[1], A[2], 'spiral', [0, 0], '#fff', t); eye(ctx, A[0], A[1], A[2], 'spiral', [0, 0], '#fff', -t); }
  else if (A) {
    // eyes follow the nearest player and get nervous when one is close
    let look = [1, 0], m = mood === 'shifty' ? 'normal' : mood;
    if (target) {
      const dx = (target.x - v.x) * dir, dy = target.y - v.y, dd = Math.hypot(dx, dy) || 1;
      if (dd < 260) { look = [dx / dd, dy / dd]; if (dd < 110) m = mood === 'angry' ? 'angry' : 'worried'; }
    } else if (mood === 'shifty') look = [Math.sin(t * 0.9 + v.id) > 0 ? 1 : 0.2, Math.sin(t * 0.9 + v.id) > 0 ? 0 : 0.9];
    const ph = (t + v.id * 0.37) % 4.1, blink = ph < 0.13 ? Math.sin(ph / 0.13 * Math.PI) : 0;
    const lid = shade(v.type === 'bus' && variantOf(v, 2) === 0 ? '#ffc21a' : col, 0.22);
    const mm = v.type === 'bus' && m === 'normal' ? 'sleepy' : m;
    eye(ctx, A[0], -A[1], A[2], mm, look, lid, t, blink); eye(ctx, A[0], A[1], A[2], mm, look, lid, t, blink);
  }
  if (v.stun) {
    ctx.scale(dir, 1);
    for (let i = 0; i < 3; i++) { const a = t * 6 + i * TAU / 3; starShape(ctx, Math.cos(a) * hw * 0.5, -hh - 6 + Math.sin(a) * 5, 4, '#ffe14d'); }
  }
  ctx.restore();
}

function starShape(ctx, x, y, r, color, inner = 0.45) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) { const rad = k % 2 ? r * inner : r, a = -Math.PI / 2 + k * Math.PI / 5; ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  ctx.closePath(); fill(ctx, color); ink(ctx, Math.max(1, r * 0.18));
}
function duck(ctx, x, y, s = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  softShadow(ctx, () => ell(ctx, 0, 0, 8, 6), 2, 3, 3, 0.35);
  ell(ctx, -1, 0, 8, 6.4); fill(ctx, '#ffd23f'); ink(ctx, 1.4);
  ell(ctx, -4, 0, 3.6, 4.2); fill(ctx, '#ffe680'); // wing
  ell(ctx, 5, 0, 4.6, 4.6); fill(ctx, '#ffd23f'); ink(ctx, 1.4);
  ctx.beginPath(); ctx.moveTo(8.6, -2); ctx.lineTo(12.5, 0); ctx.lineTo(8.6, 2); ctx.closePath(); fill(ctx, '#ff8a3d'); ink(ctx, 1);
  ell(ctx, 6, -2.2, 1, 1); fill(ctx, INK); ell(ctx, 6, 2.2, 1, 1); fill(ctx, INK);
  ctx.restore();
}

// ================================================================= PLAYER CARS (nose up = -y)
// anchors: eyes [x offset, y, r], roof [x,y] for hats, rear y, half-width for side items
const CARS = {
  taxi: {
    eyes: [5.6, -12.5, 4.4], roof: [0, 3], rear: 25, side: 17,
    path: (c) => rr(c, -17, -25, 34, 50, 11),
    wheels: (c) => { for (const y of [-14, 15]) for (const s of [-1, 1]) tyre(c, s * 16.5, y, 7, 13); },
    detail(c, col) {
      glass(c, () => { c.beginPath(); c.moveTo(-13, -8); c.lineTo(-11, -16); c.quadraticCurveTo(0, -19, 11, -16); c.lineTo(13, -8); c.closePath(); });
      rr(c, -13, -8, 26, 22, 6); fill(c, shade(col, 0.28)); ink(c, 1.8);
      glass(c, () => { c.beginPath(); c.moveTo(-12, 14); c.lineTo(12, 14); c.lineTo(10, 19); c.lineTo(-10, 19); c.closePath(); });
      // roof sign with a checker band
      rr(c, -9, -1, 18, 8, 2.5); fill(c, '#fffbe6'); ink(c, 1.5);
      label(c, 'TAXI', 0, 3, 5.6, INK);
      for (let x = -13; x < 13; x += 4) for (const y of [9, 11]) if (((x + 13) / 4 + (y === 11 ? 1 : 0)) % 2 < 1) { c.fillStyle = INK; c.fillRect(x, y, 2, 2); }
      for (const s of [-1, 1]) { lamp(c, s * 11, -22.5, 3.2); rr(c, s * 12 - 3, 22, 6, 3, 1.5); fill(c, '#ff3355'); ink(c, 1); }
    },
  },
  hotrod: {
    eyes: [4.6, -3, 3.7], roof: [0, 8], rear: 25, side: 17,
    path: (c) => { c.beginPath(); c.moveTo(-9, -25); c.lineTo(9, -25); c.quadraticCurveTo(12, -25, 12, -20); c.lineTo(12, -8); c.quadraticCurveTo(16, -6, 16, 0); c.lineTo(16, 19); c.quadraticCurveTo(16, 25, 10, 25); c.lineTo(-10, 25); c.quadraticCurveTo(-16, 25, -16, 19); c.lineTo(-16, 0); c.quadraticCurveTo(-16, -6, -12, -8); c.lineTo(-12, -20); c.quadraticCurveTo(-12, -25, -9, -25); c.closePath(); },
    wheels: (c) => { for (const s of [-1, 1]) { tyre(c, s * 15.5, -17, 6, 11); tyre(c, s * 18.5, 14, 10, 16, { knobby: true }); } },
    detail(c, col) {
      // side pipes
      for (const s of [-1, 1]) chrome(c, () => rr(c, s * 17 - 2, -6, 4, 18, 2), 1.2);
      // blower and intake poking out of the hood
      chrome(c, () => rr(c, -6.5, -22, 13, 12, 3));
      c.fillStyle = INK; for (let x = -4; x <= 4; x += 2.6) c.fillRect(x - 0.6, -20, 1.2, 8);
      rr(c, -5, -27, 10, 5, 2); fill(c, '#3a3150'); ink(c, 1.3);
      glass(c, () => { c.beginPath(); c.moveTo(-11, 0); c.lineTo(-9, -6); c.lineTo(9, -6); c.lineTo(11, 0); c.closePath(); });
      // open cockpit
      rr(c, -10, 2, 20, 15, 5); fill(c, '#2b2346'); ink(c, 1.6);
      rr(c, -7, 5, 14, 10, 4); fill(c, '#e8343f'); ink(c, 1.2);
      c.beginPath(); c.arc(0, 18, 9, Math.PI, 0); c.lineWidth = 2.6; c.strokeStyle = '#c7ccd9'; c.stroke(); // roll hoop
      for (const s of [-1, 1]) { lamp(c, s * 8, -23, 2.6); }
    },
  },
  bubble: {
    eyes: [6.2, -6, 5.4], roof: [0, -14], rear: 25, side: 17,
    path: (c) => ell(c, 0, 0, 17, 25),
    wheels: (c) => { for (const y of [-12, 13]) for (const s of [-1, 1]) tyre(c, s * 15.5, y, 6, 10); },
    detail(c, col) {
      glass(c, () => ell(c, 0, -3, 12.5, 14), { x0: -12, y0: -16, x1: 12, y1: 12 });
      for (const s of [-1, 1]) lamp(c, s * 8, -21, 3);
      rr(c, -6, 19, 12, 3, 1.5); fill(c, '#ff3355'); ink(c, 1);
      // tiny steering wheel under the dome
      ell(c, 0, 6, 4, 2.5); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    },
  },
  monster: {
    eyes: [6.2, -13.5, 4.4], roof: [0, 2], rear: 24, side: 21,
    path: (c) => rr(c, -12.5, -24, 25, 47, 8),
    wheels: (c) => {
      for (const y of [-14, 15]) for (const s of [-1, 1]) {
        tyre(c, s * 17.5, y, 11, 18, { knobby: true });
        chrome(c, () => ell(c, s * 17.5, y, 2.6, 4), 0.8);
      }
      // axles and suspension springs
      c.strokeStyle = '#3a3150'; c.lineWidth = 3; c.beginPath(); c.moveTo(-17, -14); c.lineTo(17, -14); c.moveTo(-17, 15); c.lineTo(17, 15); c.stroke();
    },
    lift: 8,
    detail(c, col) {
      glass(c, () => { c.beginPath(); c.moveTo(-10, -9); c.lineTo(-9, -17); c.lineTo(9, -17); c.lineTo(10, -9); c.closePath(); });
      rr(c, -10, -9, 20, 18, 4); fill(c, shade(col, 0.25)); ink(c, 1.6);
      // roof light bar
      rr(c, -10, -6, 20, 4, 1.5); fill(c, '#2b2346'); ink(c, 1.2);
      for (let x = -7.5; x <= 7.5; x += 5) lamp(c, x, -4, 1.6);
      // roll cage
      c.strokeStyle = '#c7ccd9'; c.lineWidth = 2; rr(c, -9, 10, 18, 10, 3); c.stroke();
      for (const s of [-1, 1]) lamp(c, s * 7, -22, 2.6);
    },
  },
  buggy: {
    eyes: [4.6, -19, 3.7], roof: [0, 2], rear: 25, side: 19,
    path: (c) => { c.beginPath(); c.moveTo(-7, -25); c.lineTo(7, -25); c.quadraticCurveTo(10, -25, 10, -21); c.lineTo(11, -12); c.lineTo(13, -10); c.lineTo(13, 14); c.quadraticCurveTo(13, 20, 8, 20); c.lineTo(-8, 20); c.quadraticCurveTo(-13, 20, -13, 14); c.lineTo(-13, -10); c.lineTo(-11, -12); c.lineTo(-10, -21); c.quadraticCurveTo(-10, -25, -7, -25); c.closePath(); },
    wheels: (c) => { for (const s of [-1, 1]) { tyre(c, s * 13.5, -16, 6, 11, { knobby: true }); tyre(c, s * 17, 14, 10, 17, { knobby: true }); } },
    detail(c, col) {
      // rear engine block with exhausts
      rr(c, -8, 18, 16, 7, 2); fill(c, '#3a3150'); ink(c, 1.4);
      for (const s of [-1, 1]) chrome(c, () => rr(c, s * 4 - 1.6, 22, 3.2, 6, 1.5), 1);
      // seat and the driver's helmet
      rr(c, -9, -8, 18, 22, 5); fill(c, '#2b2346'); ink(c, 1.5);
      ell(c, 0, 2, 7, 7.5); fill(c, '#ffffff'); ink(c, 1.8);
      c.save(); ell(c, 0, 2, 7, 7.5); c.clip(); c.fillStyle = col; c.fillRect(-2.2, -6, 4.4, 16); c.restore();
      glass(c, () => { c.beginPath(); c.arc(0, 2, 7, Math.PI * 1.15, Math.PI * 1.85); c.lineTo(3, -1); c.lineTo(-3, -1); c.closePath(); }, { lw: 1.2 });
      // roll cage tubes
      c.strokeStyle = '#d9dee9'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(-11, -10); c.lineTo(-11, 16); c.moveTo(11, -10); c.lineTo(11, 16); c.moveTo(-11, -10); c.lineTo(11, -10); c.moveTo(-11, 16); c.lineTo(11, 16); c.moveTo(-11, -10); c.lineTo(11, 16); c.stroke();
      c.strokeStyle = INK; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-12, -10.8); c.lineTo(12, -10.8); c.stroke();
      for (const s of [-1, 1]) lamp(c, s * 6, -24, 2.2);
    },
  },
  mini: {
    eyes: [8.6, -15, 5.2], roof: [0, 4], rear: 24, side: 17,
    path: (c) => rr(c, -17, -24, 34, 48, 12),
    wheels: (c) => { for (const y of [-14, 14]) for (const s of [-1, 1]) tyre(c, s * 16.5, y, 6.5, 11); },
    detail(c, col) {
      glass(c, () => { c.beginPath(); c.moveTo(-14, -6); c.lineTo(-12, -11); c.lineTo(12, -11); c.lineTo(14, -6); c.closePath(); });
      rr(c, -14, -6, 28, 22, 6); fill(c, '#fbfbff'); ink(c, 1.8); // white roof
      c.save(); rr(c, -14, -6, 28, 22, 6); c.clip(); c.fillStyle = col; c.fillRect(-14, 3, 28, 4); c.fillRect(-2, -6, 4, 22); c.restore();
      glass(c, () => { c.beginPath(); c.moveTo(-13, 16); c.lineTo(13, 16); c.lineTo(11, 20); c.lineTo(-11, 20); c.closePath(); });
      rr(c, -8, -24.5, 16, 3, 1.5); chrome(c, () => rr(c, -8, -24.5, 16, 3, 1.5), 1); // grille bar
      for (const s of [-1, 1]) { rr(c, s * 12 - 2.5, 20.5, 5, 3, 1.5); fill(c, '#ff3355'); ink(c, 1); }
    },
  },
};
CARS.disco = {
  eyes: [6.6, -15.5, 4.8], roof: [0, 16], rear: 25, side: 17,
  path: (c) => rr(c, -17, -25, 34, 50, 9),
  wheels: (c) => { for (const y of [-15, 15]) for (const s of [-1, 1]) tyre(c, s * 16.5, y, 7, 12); },
  detail(c, col) {
    glass(c, () => { c.beginPath(); c.moveTo(-14, -9); c.lineTo(-12, -20); c.lineTo(12, -20); c.lineTo(14, -9); c.closePath(); });
    rr(c, -14, -9, 28, 32, 6); fill(c, shade(col, 0.3)); ink(c, 1.8);
    c.save(); rr(c, -14, -9, 28, 32, 6); c.clip();
    ['#ff3cac', '#ffb400', '#ffe14d', '#7cff6b', '#00e5ff', '#b46bff'].forEach((k, i) => { c.fillStyle = k; c.fillRect(-14, -3 + i * 2.2, 28, 2.2); });
    c.restore();
    // mirror ball
    c.save(); c.translate(0, 13); softShadow(c, () => ell(c, 0, 0, 6.5, 6.5), 2, 3, 3, 0.4);
    ell(c, 0, 0, 6.5, 6.5); const g = c.createRadialGradient(-2, -2, 1, 0, 0, 7); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#8a93b5'); fill(c, g);
    c.save(); ell(c, 0, 0, 6.5, 6.5); c.clip(); c.strokeStyle = 'rgba(60,60,100,.6)'; c.lineWidth = 0.6;
    for (let k = -6; k <= 6; k += 2.2) { c.beginPath(); c.moveTo(k, -7); c.lineTo(k, 7); c.moveTo(-7, k); c.lineTo(7, k); c.stroke(); } c.restore();
    ell(c, 0, 0, 6.5, 6.5); ink(c, 1.4); c.restore();
    for (const s of [-1, 1]) { starShape(c, s * 11, -22.5, 3.4, '#fff6c2', 0.5); rr(c, s * 12 - 3, 22, 6, 3, 1.5); fill(c, '#ff3355'); ink(c, 1); }
  },
};
const carSpec = (id) => CARS[(C.carById(id) || {}).body || id] || CARS.taxi;

function decalFn(id, col) {
  const light = shade(col, 0.6), dark = shade(col, -0.45);
  if (id === 'stripes') return (c) => { c.fillStyle = '#ffffff'; c.fillRect(-7, -30, 4.5, 60); c.fillRect(2.5, -30, 4.5, 60); c.fillStyle = INK; c.globalAlpha = 0.25; c.fillRect(-2.5, -30, 1, 60); c.fillRect(7, -30, 1, 60); c.globalAlpha = 1; };
  if (id === 'flames') return (c) => {
    for (const [cl, k] of [['#e8343f', 1], ['#ff8a3d', 0.75], ['#ffd23f', 0.5]]) {
      c.beginPath(); c.moveTo(-20, -27);
      for (let i = 0; i <= 6; i++) { const x = -20 + i * 6.7; c.lineTo(x + 3, -27 + 22 * k + (i % 2 ? 8 : 0) * k); c.lineTo(x + 6.7, -27); }
      c.lineTo(20, -30); c.lineTo(-20, -30); c.closePath(); c.fillStyle = cl; c.fill();
    }
  };
  if (id === 'dots') return (c) => { c.fillStyle = light; for (let y = -24; y < 26; y += 8) for (let x = -16 + ((y / 8) & 1) * 4; x < 18; x += 8) { ell(c, x, y, 2.2, 2.2); c.fill(); } };
  if (id === 'bolt') return (c) => { c.beginPath(); c.moveTo(4, -26); c.lineTo(-7, 0); c.lineTo(1, 0); c.lineTo(-5, 26); c.lineTo(9, -4); c.lineTo(1, -4); c.lineTo(9, -26); c.closePath(); fill(c, '#ffe14d'); ink(c, 1.2); };
  if (id === 'checker') return (c) => { for (let y = -26; y < 26; y += 5) for (let x = -18; x < 18; x += 5) if (((x + 18) / 5 + (y + 26) / 5) % 2 < 1 && Math.abs(x + 2.5) > 6) { c.fillStyle = dark; c.fillRect(x, y, 5, 5); } };
  if (id === 'stars') return (c) => { for (const [x, y, r] of [[-11, -18, 4], [10, -12, 3], [-9, 8, 3.2], [11, 16, 4], [0, 22, 2.4], [-13, 20, 2.6]]) starShape(c, x, y, r, '#ffffff', 0.45); };
  return null;
}

function playerBase(carId, color, decal) {
  const spec = carSpec(carId);
  return sprite(`P|${carId}|${color}|${decal}`, 44, 60, (c) => {
    const path = () => spec.path(c);
    softShadow(c, path, 4, 8, 6);
    spec.wheels(c);
    slab(c, path, color, { lift: spec.lift || 5, hh: 25, decal: decalFn(decal, color) });
    spec.detail(c, color);
  }, 20);
}

/**
 * Draw a player car centred on the current transform, nose up.
 * o = {car, acc, decal, color, t, cr, boost, vx, vy, finished, honk, blinkSeed}
 */
export function drawPlayerCar(ctx, o) {
  const spec = carSpec(o.car), t = o.t || 0;
  if (o.boost) drawFlames(ctx, spec, t);
  stamp(ctx, playerBase(o.car, o.color, o.decal || 'none'));
  // eyes: look where you're going, blink now and then, X when crashed, ^^ when finished
  const [ex, ey, er] = spec.eyes;
  const look = [Math.max(-1, Math.min(1, (o.vx || 0) / 150)), Math.max(-1, Math.min(1, (o.vy || 0) / 150 - 0.35))];
  const ph = (t + (o.blinkSeed || 0)) % 3.7, blink = ph < 0.14 ? Math.sin(ph / 0.14 * Math.PI) : 0;
  const mood = o.cr ? 'x' : o.finished ? 'happy' : o.boost ? 'star' : o.honk ? 'angry' : 'normal';
  eye(ctx, -ex, ey, er, mood, look, shade(o.color, 0.25), t, mood === 'normal' ? blink : 0);
  eye(ctx, ex, ey, er, mood, look, shade(o.color, 0.25), t, mood === 'normal' ? blink : 0);
  if (o.acc && o.acc !== 'none') drawAccessory(ctx, o.acc, spec, o);
}

function drawFlames(ctx, spec, t) {
  for (const s of [-1, 1]) {
    const x = s * 6, y = spec.rear, len = 10 + Math.sin(t * 40 + s) * 3 + Math.random() * 3;
    for (const [c, k] of [['#ff3cac', 1], ['#ff8a3d', 0.75], ['#ffe14d', 0.45]]) {
      ctx.beginPath(); ctx.moveTo(x - 4 * k, y); ctx.quadraticCurveTo(x - 3 * k, y + len * k, x, y + len * 1.4 * k); ctx.quadraticCurveTo(x + 3 * k, y + len * k, x + 4 * k, y); ctx.closePath();
      ctx.fillStyle = c; ctx.fill();
    }
  }
}

function drawAccessory(ctx, id, spec, o) {
  const t = o.t || 0, [rx, ry] = spec.roof, sway = Math.max(-1, Math.min(1, (o.vx || 0) / 200));
  if (id === 'antenna') {
    const bx = spec.side - 5, by = spec.rear - 6;
    const tx = bx - sway * 9 + Math.sin(t * 7) * 2, ty = by + 18 + Math.max(0, (o.vy || 0) / 30);
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx, by + 8, tx, ty - 0); ctx.lineWidth = 1.6; ctx.strokeStyle = '#3a3150'; ctx.stroke();
    ell(ctx, tx, ty, 3.6, 3.6); fill(ctx, '#ff3cac'); ink(ctx, 1.2); ell(ctx, tx - 1, ty - 1, 1.1, 1.1); fill(ctx, '#fff');
  } else if (id === 'spoiler') {
    const y = spec.rear - 1;
    for (const s of [-1, 1]) { rr(ctx, s * 9 - 1.5, y - 5, 3, 6, 1); fill(ctx, '#3a3150'); ink(ctx, 1); }
    ctx.save(); ctx.translate(0, y);
    rr(ctx, -spec.side - 1, 2, spec.side * 2 + 2, 3, 1.5); fill(ctx, 'rgba(18,6,40,.35)');
    rr(ctx, -spec.side - 1, -2, spec.side * 2 + 2, 6, 2.5); fill(ctx, '#2b2346'); ink(ctx, 1.6);
    rr(ctx, -spec.side + 2, -1, spec.side * 2 - 4, 1.6, 0.8); fill(ctx, o.color);
    ctx.restore();
  } else if (id === 'dice') {
    for (const s of [-1, 1]) {
      ctx.save(); ctx.translate(rx + s * 4, ry - 4 + 6); ctx.rotate(Math.sin(t * 4 + s) * 0.5 - sway * 0.6);
      ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, -2); ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
      rr(ctx, -3.6, -2, 7.2, 7.2, 2); fill(ctx, s > 0 ? '#ffffff' : '#ff3cac'); ink(ctx, 1.2);
      ctx.fillStyle = s > 0 ? '#ff3cac' : '#fff'; for (const [dx, dy] of [[-1.6, -0.2], [1.6, 3.4], [0, 1.6]]) { ell(ctx, dx, dy, 0.8, 0.8); ctx.fill(); }
      ctx.restore();
    }
  } else if (id === 'flag') {
    const px = -spec.side + 3, py = spec.rear - 4;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 2, py + 22); ctx.lineWidth = 1.8; ctx.strokeStyle = '#d9dee9'; ctx.stroke(); ctx.lineWidth = 0.7; ctx.strokeStyle = INK; ctx.stroke();
    const top = py + 22;
    // a little checkered flag waving behind the car
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const x0 = px - 2 - i * 4 - 1, wave = (k) => Math.sin(t * 10 - k * 0.5 + 1) * (k * 0.4);
      ctx.beginPath();
      ctx.moveTo(x0, top - 10 + j * 3.4 + wave(i)); ctx.lineTo(x0 - 4, top - 10 + j * 3.4 + wave(i + 1));
      ctx.lineTo(x0 - 4, top - 10 + (j + 1) * 3.4 + wave(i + 1)); ctx.lineTo(x0, top - 10 + (j + 1) * 3.4 + wave(i)); ctx.closePath();
      fill(ctx, (i + j) % 2 ? '#ffffff' : INK);
    }
    ctx.beginPath(); ctx.rect(px - 19, top - 10.5, 16, 11); ctx.lineWidth = 0.6; ctx.strokeStyle = '#0000'; ctx.stroke();
  } else if (id === 'crown') {
    ctx.save(); ctx.translate(rx, ry); ctx.rotate(Math.sin(t * 3) * 0.06);
    softShadow(ctx, () => ell(ctx, 0, 0, 9, 7), 2, 3, 3, 0.35);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) { const r = k % 2 ? 5.5 : 10, a = -Math.PI / 2 + k * Math.PI / 5; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.85); }
    ctx.closePath(); const g = ctx.createLinearGradient(-8, -8, 8, 8); g.addColorStop(0, '#fff3a8'); g.addColorStop(0.5, '#ffc21a'); g.addColorStop(1, '#c98a00'); fill(ctx, g); ink(ctx, 1.4);
    ell(ctx, 0, 0, 4, 4); fill(ctx, '#ffd23f'); ink(ctx, 1);
    for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * TAU / 5; ell(ctx, Math.cos(a) * 8.4, Math.sin(a) * 7.2, 1.5, 1.5); fill(ctx, ['#ff3cac', '#00e5ff', '#7cff6b', '#ff3cac', '#00e5ff'][k]); }
    ctx.restore();
  } else if (id === 'duck') {
    ctx.save(); ctx.translate(rx, ry); ctx.rotate(-Math.PI / 2 + Math.sin(t * 5) * 0.12 + sway * 0.3);
    duck(ctx, 0, 0, 0.95); ctx.restore();
  } else if (id === 'propeller') {
    ctx.save(); ctx.translate(rx, ry);
    softShadow(ctx, () => ell(ctx, 0, 0, 6, 6), 2, 3, 2, 0.3);
    ell(ctx, 0, 0, 6, 6); const g = ctx.createRadialGradient(-2, -2, 1, 0, 0, 6); g.addColorStop(0, '#ff9ad0'); g.addColorStop(1, '#ff3cac'); fill(ctx, g); ink(ctx, 1.4);
    ctx.save(); ell(ctx, 0, 0, 6, 6); ctx.clip(); ctx.fillStyle = '#00e5ff'; ctx.fillRect(-6, -6, 6, 6); ctx.fillRect(0, 0, 6, 6); ctx.restore();
    const sp = t * (12 + Math.hypot(o.vx || 0, o.vy || 0) / 10);
    ctx.globalAlpha = 0.25; ell(ctx, 0, 0, 13, 13); fill(ctx, '#ffffff'); ctx.globalAlpha = 1;
    for (const k of [0, Math.PI]) { ctx.save(); ctx.rotate(sp + k); ell(ctx, 7, 0, 6.5, 2.2); fill(ctx, '#ffe14d'); ink(ctx, 1); ctx.restore(); }
    ell(ctx, 0, 0, 1.6, 1.6); fill(ctx, INK);
    ctx.restore();
  } else if (id === 'cone') {
    ctx.save(); ctx.translate(rx + sway * -1.5, ry);
    softShadow(ctx, () => rr(ctx, -8, -8, 16, 16, 3), 2, 4, 3, 0.35);
    rr(ctx, -8, -8, 16, 16, 3); fill(ctx, '#3a3150'); ink(ctx, 1.2);
    ell(ctx, 0, 0, 6.5, 6.5); fill(ctx, '#ff7a1a'); ink(ctx, 1.4);
    ell(ctx, 0, 0, 4.2, 4.2); ctx.lineWidth = 1.8; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ell(ctx, -sway, -1, 1.8, 1.8); fill(ctx, '#ffb070'); ink(ctx, 0.8);
    ctx.restore();
  }
}

// ================================================================= PICKUPS & PROPS
function coinFace() {
  return sprite('coin', 24, 24, (c) => {
    ell(c, 0, 0, 11, 11);
    const g = c.createRadialGradient(-4, -5, 1, 0, 0, 12); g.addColorStop(0, '#fff7b8'); g.addColorStop(0.45, '#ffd23f'); g.addColorStop(1, '#d48a00');
    fill(c, g); ink(c, 1.8);
    ell(c, 0, 0, 8, 8); c.lineWidth = 1.2; c.strokeStyle = '#c47a00'; c.stroke();
    starShape(c, 0.6, 0.8, 5.4, '#c47a00', 0.45); c.lineWidth = 0;
    starShape(c, 0, 0, 5.4, '#ffe68a', 0.45);
    c.globalAlpha = 0.8; c.beginPath(); c.arc(0, 0, 9.5, Math.PI * 1.1, Math.PI * 1.45); c.lineWidth = 2; c.strokeStyle = '#fff'; c.stroke(); c.globalAlpha = 1;
  }, 6);
}
export function drawCoin(ctx, x, y, t, id) {
  const bob = Math.sin(t * 3 + id) * 2, spin = Math.cos(t * 3.2 + id * 0.7);
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(18,6,40,.28)'; ell(ctx, 2, 10, 8 * Math.max(0.3, Math.abs(spin)), 3); ctx.fill();
  ctx.translate(0, bob - 2);
  const s = Math.max(0.12, Math.abs(spin));
  // coin edge for thickness
  ell(ctx, spin > 0 ? -1.4 * (1 - s) : 1.4 * (1 - s), 0, 11 * s + 1.6, 11); fill(ctx, '#b06e00');
  ctx.scale(s, 1); stamp(ctx, coinFace());
  ctx.restore();
  if ((Math.floor(t * 2 + id) % 4) === 0) sparkle(ctx, x + 8, y - 10 + bob, 3 + Math.sin(t * 12) * 1.5);
}
export function sparkle(ctx, x, y, r) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r); ctx.fill();
  ctx.restore();
}
export function drawStarPickup(ctx, x, y, t) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 4) * 4);
  const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
  halo.addColorStop(0, 'rgba(255,240,140,.7)'); halo.addColorStop(1, 'rgba(255,240,140,0)');
  ctx.fillStyle = halo; ctx.fillRect(-34, -34, 68, 68);
  ctx.save(); ctx.rotate(t * 0.8); ctx.globalAlpha = 0.35;
  for (let i = 0; i < 8; i++) { ctx.rotate(TAU / 8); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-3, -30); ctx.lineTo(3, -30); ctx.closePath(); fill(ctx, '#fff'); }
  ctx.restore();
  ctx.rotate(Math.sin(t * 3) * 0.25);
  const s = 1 + Math.sin(t * 8) * 0.06; ctx.scale(s, s);
  const hue = (t * 160) % 360;
  starShape(ctx, 0, 1.5, 19, 'rgba(18,6,40,.35)', 0.5);
  starShape(ctx, 0, 0, 19, hsl2hex(hue, 1, 0.62), 0.5);
  starShape(ctx, 0, -1, 12, hsl2hex((hue + 40) % 360, 1, 0.78), 0.5); ctx.lineWidth = 0;
  eye(ctx, -4, -1, 2.8, 'normal', [0, 0.3], '#fff'); eye(ctx, 4, -1, 2.8, 'normal', [0, 0.3], '#fff');
  ctx.beginPath(); ctx.arc(0, 3, 3, 0.2, Math.PI - 0.2); ctx.lineWidth = 1.4; ctx.strokeStyle = INK; ctx.stroke();
  ctx.restore();
}
export function drawCone(ctx, x, y) {
  const s = sprite('cone', 30, 34, (c) => {
    softShadow(c, () => rr(c, -13, 6, 26, 9, 3), 3, 3, 4, 0.4);
    rr(c, -14, 6, 28, 9, 3); fill(c, '#3a3150'); ink(c, 1.6);
    const body = () => { c.beginPath(); c.moveTo(-10, 10); c.lineTo(-3, -15); c.quadraticCurveTo(0, -18, 3, -15); c.lineTo(10, 10); c.quadraticCurveTo(0, 13, -10, 10); c.closePath(); };
    body(); const g = c.createLinearGradient(-10, 0, 10, 0); g.addColorStop(0, '#ff9b4a'); g.addColorStop(0.4, '#ff7a1a'); g.addColorStop(1, '#c4500a'); fill(c, g);
    c.save(); body(); c.clip(); c.fillStyle = '#ffffff'; c.fillRect(-12, -6, 24, 4.5); c.fillRect(-12, 2, 24, 4); c.restore();
    body(); ink(c, 1.8);
    c.globalAlpha = 0.6; c.beginPath(); c.moveTo(-1.5, -13); c.lineTo(-6, 8); c.lineWidth = 1.6; c.strokeStyle = '#fff'; c.stroke(); c.globalAlpha = 1;
  }, 8);
  ctx.save(); ctx.translate(x, y); stamp(ctx, s); ctx.restore();
}

/** Garage / menu preview: the car on a turntable. */
export function drawPreview(ctx, cx, cy, scale, o) {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(scale, scale);
  drawPlayerCar(ctx, o);
  ctx.restore();
}
