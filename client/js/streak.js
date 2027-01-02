// Daily streak, kept on this device only (localStorage). No sign-in.
// Everything that touches storage lives here, so a future account system can replace load/save.
//
// Rules
// - A day counts when the player finishes at least one run (crosses the finish line).
// - Reward on day 1 of a streak: bonus coins. Day 3: unlocks a trail. Day 7: unlocks a rare car.
// - One Streak Freeze is earned for every 7 days played (in total). A freeze covers one missed day.
// - If the streak breaks, the next visit shows a friendly "welcome back" with the best streak.
const KEY = 'hd_streak_v1';
const DAY1_COINS = 100;
export const REWARDS = {
  1: { kind: 'coins', amount: DAY1_COINS, text: `+${DAY1_COINS} bonus coins 🪙` },
  3: { kind: 'unlock', id: 'streak3', text: 'New boost trail: Confetti 🎊' },
  7: { kind: 'unlock', id: 'streak7', text: 'Rare car: Disco Dan 🪩' },
};

function newId() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* older browsers */ }
  return 'd-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
/** Day number in the player's local time zone (days since 1970-01-01). */
export function dayNumber(d = new Date()) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }

function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
  const base = { deviceId: '', current: 0, best: 0, lastDay: null, daysPlayed: 0, freezes: 0, wallet: 0, unlocks: [] };
  s = { ...base, ...(s || {}) };
  if (!Array.isArray(s.unlocks)) s.unlocks = [];
  if (!s.deviceId) { s.deviceId = newId(); save(s); }
  return s;
}
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode: streak just won't persist */ } }

/** Current state for display. Does not change anything. */
export function status(today = dayNumber()) {
  const s = load();
  const gap = s.lastDay === null ? null : today - s.lastDay;
  // alive if played today/yesterday, or the missed days can be covered by freezes
  const alive = gap !== null && (gap <= 1 || gap - 1 <= s.freezes);
  return {
    deviceId: s.deviceId,
    current: alive ? s.current : 0,
    best: s.best, freezes: s.freezes, wallet: s.wallet, unlocks: s.unlocks.slice(),
    playedToday: gap === 0,
    atRisk: alive && gap > 1, // will need a freeze if they finish a run today
    broken: gap !== null && !alive && s.current > 0,
  };
}

/** Hand over coins won with the streak (they live in the wallet, see wallet.js). */
export function takeCoins() {
  const s = load(), n = Math.max(0, Math.floor(+s.wallet || 0));
  if (n) { s.wallet = 0; save(s); }
  return n;
}

export const isUnlocked = (id) => !id || load().unlocks.includes(id);

/**
 * Call when the player finishes a run. Returns what happened (for the Results screen),
 * or null if today was already counted.
 */
export function recordRun(today = dayNumber()) {
  const s = load();
  if (s.lastDay === today) return null;
  const gap = s.lastDay === null ? null : today - s.lastDay;
  let usedFreezes = 0, wasBroken = false, prevBest = s.best;
  if (gap === 1) s.current += 1;
  else if (gap !== null && gap > 1 && gap - 1 <= s.freezes) { usedFreezes = gap - 1; s.freezes -= usedFreezes; s.current += 1; }
  else { wasBroken = gap !== null && s.current > 0; s.current = 1; }
  s.lastDay = today;
  s.daysPlayed += 1;
  let newFreeze = false;
  if (s.daysPlayed % 7 === 0) { s.freezes += 1; newFreeze = true; }
  s.best = Math.max(s.best, s.current);
  const rewards = [];
  const r = REWARDS[s.current];
  if (r && r.kind === 'coins') { s.wallet += r.amount; rewards.push(r.text); }
  if (r && r.kind === 'unlock' && !s.unlocks.includes(r.id)) { s.unlocks.push(r.id); rewards.push(r.text); }
  save(s);
  return { current: s.current, best: s.best, rewards, usedFreezes, newFreeze, freezes: s.freezes, wasBroken, prevBest };
}
