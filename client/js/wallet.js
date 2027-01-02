// Coins and what they bought. Kept on this device only (localStorage), like the daily streak: no sign-in.
//
// Coins are for looks and sounds. Every car drives the same, so nothing here can win a race.
import * as Streak from './streak.js';
const C = window.HD_CONFIG;
const KEY = 'hd_wallet_v1';

/** Garage categories: profile key -> list of things and their ids. */
export const SHOP = {
  car: C.playerCars, acc: C.accessories, decal: C.decals, trail: C.trails, horn: C.hornStyles,
  color: C.colors.map((hex, i) => ({ id: i, name: 'Paint', hex, price: C.colorPrices[i] || 0 })),
};
const LABEL = { car: 'car', acc: 'accessory', decal: 'paint job', trail: 'trail', horn: 'horn', color: 'paint' };
const find = (key, id) => SHOP[key].find((x) => x.id === id);

let S = null;
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode: coins last until the page closes */ } }
function load() {
  if (!S) {
    let old = null; try { old = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* unreadable: start again */ }
    const isNew = !old || typeof old !== 'object';
    S = { coins: 0, earned: 0, owned: {}, paid: [], ...(isNew ? {} : old) };
    S.coins = Math.max(0, Math.floor(+S.coins || 0));
    for (const k in SHOP) if (!Array.isArray(S.owned[k])) S.owned[k] = [];
    if (!Array.isArray(S.paid)) S.paid = [];
    if (isNew) {
      S.coins += C.wallet.welcome;
      // everything was free before the shop opened: players keep what they are driving
      let p = {}; try { p = JSON.parse(localStorage.getItem('hd_profile') || '{}') || {}; } catch (e) { /* no profile yet */ }
      for (const k in SHOP) { const it = find(k, p[k]); if (it && it.price && !it.unlock) S.owned[k].push(it.id); }
      save();
    }
  }
  const bonus = Streak.takeCoins(); // streak prizes land in the same purse
  if (bonus) { S.coins += bonus; S.earned += bonus; save(); }
  return S;
}

export const balance = () => load().coins;
export function owns(key, id) {
  const it = find(key, id); if (!it) return false;
  return !it.price || load().owned[key].includes(id) || !!(it.unlock && Streak.isUnlocked(it.unlock));
}
export const price = (key, id) => (find(key, id) || {}).price || 0;
export function buy(key, id) {
  const it = find(key, id), s = load();
  if (!it || owns(key, id) || s.coins < it.price) return false;
  s.coins -= it.price; s.owned[key].push(id); save(); return true;
}
/** What one run is worth: {total, coins, levels, near}. */
export function worth(r) {
  const w = C.wallet, coins = (r.coins | 0) * w.perCoin, levels = (r.finishes | 0) * w.perFinish, near = (r.nearMisses | 0) * w.perNearMiss;
  return { total: coins + levels + near, coins, levels, near, finishes: r.finishes | 0 };
}
/** Pay out a run once, even if the results screen arrives twice (reload, reconnect). */
export function bank(runId, r) {
  const s = load(), g = worth(r);
  if (runId && s.paid.includes(runId)) return null;
  if (runId) { s.paid.push(runId); if (s.paid.length > 20) s.paid.shift(); }
  g.before = s.coins; s.coins += g.total; s.earned += g.total; save();
  return g;
}
/** The next thing to save for: the dearest you can afford, or else the cheapest you can't. */
export function goal() {
  const have = balance(); let can = null, next = null;
  for (const key in SHOP) for (const it of SHOP[key]) {
    if (key === 'color' || owns(key, it.id)) continue;
    const g = { key, id: it.id, name: it.name, label: LABEL[key], price: it.price };
    if (it.price <= have) { if (!can || it.price > can.price) can = g; } else if (!next || it.price < next.price) next = g;
  }
  return can ? { ...can, affordable: true } : next;
}
