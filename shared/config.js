/*
 * HONK & DASH — shared tuning config.
 * Loaded by the Node server (require) and the browser (<script>, exposes window.HD_CONFIG).
 * EVERY gameplay number lives here: tweak and restart the server.
 */
(function (root, factory) {
  const cfg = factory();
  if (typeof module === 'object' && module.exports) module.exports = cfg;
  else root.HD_CONFIG = cfg;
})(typeof self !== 'undefined' ? self : this, function () {
  const CONFIG = {
    server: {
      tickRate: 30,              // simulation ticks per second (server authoritative)
      maxPlayers: 8,
      reconnectGraceMs: 20000,   // a dropped player can reclaim their car within this window
      roomCodeLength: 6,
      maxNameLength: 12,
      warmupSeconds: 9,          // traffic is pre-simulated so the road is busy at "GO!"
    },

    // World units ~ pixels at zoom 1. Lanes run horizontally, players drive bottom -> top.
    world: { width: 1000, laneHeight: 72, startZone: 130, finishZone: 110 },

    player: {
      w: 34, h: 50,
      accel: 1500,          // px/s^2 while a direction is held
      friction: 7,          // velocity decay per second (higher = snappier stop)
      maxSpeed: 230,
      hitboxScale: 0.82,    // hitbox = the car's solid body (bumpers and wheels stick out a little)
      respawnMs: 1500,
      invulnMs: 1200,       // blink time after respawn
      bumpRadius: 22,       // player-vs-player shove circle
      bumpImpulse: 280,
      boostMult: 1.45,      // star boost max-speed multiplier
      boostMs: 3500,
    },
    rainGrip: { accel: 0.7, friction: 0.45 },   // multipliers in the rain (slidier)

    scoring: {
      coin: 10, star: 50, box: 25, ghost: 15, pad: 5,
      nearMiss: 5,          // x current combo
      comboMax: 10,
      finishFirst: 100, finishLate: 50, timeBonusPerSec: 1,
      crashPenalty: 20,     // score never drops below 0
    },
    nearMiss: { distance: 16 },
    // ---- moves & pickups ----
    dash: { speed: 560, ms: 200, phaseMs: 280, cooldownMs: 2400 },     // Shift / X: quick burst, you ghost through traffic briefly
    pads: { fromLevel: 2, airMs: 700, launch: 380, radius: 24, cooldownMs: 1500 }, // jump pads: hop over a lane
    boxes: { fromLevel: 3 },                                            // ? mystery boxes
    powerups: { shieldMs: 9000, magnetMs: 7000, magnetRadius: 150, tinyMs: 6000, tinyScale: 0.6 },                    // px around the hitbox that counts as "close"
    horn: { radius: 150, stunMs: 500, cooldownMs: 3000 },

    timing: { countdownMs: 3000, levelEndMs: 2800, hurryMs: 3000 },
    maxLevel: 0,          // 0 = endless. Game over when nobody reaches the finish before the timer.

    lights: { goMs: 4000, slowMs: 900, walkMs: 3200, hurryMs: 900, crosswalkX: 500, crosswalkW: 90 },
    cones: { everyMs: [5000, 9000], durationMs: 5000, count: 3, spacing: 36 },

    // speedMul applies to the lane speed. Non-bike vehicles never catch the vehicle ahead (fair gaps).
    vehicles: {
      car:   { w: 72,  h: 38, speedMul: 1.0 },
      truck: { w: 132, h: 46, speedMul: 0.78 },
      bus:   { w: 152, h: 46, speedMul: 0.86 },
      bike:  { w: 44,  h: 22, speedMul: 1.35 }, // weaves between same-direction lanes
      cart:  { w: 32,  h: 28, speedMul: 1.05 }, // runaway shopping cart (wobbles)
      tire:  { w: 34,  h: 20, speedMul: 1.15 }, // runaway tyre rolling along the lane
    },

    // Buy Me a Coffee link shown on the Title and Results screens. Replace with your own page.
    BMAC_URL: 'https://www.buymeacoffee.com/YOUR_NAME',
    themes: ['city', 'desert', 'snow', 'neon', 'beach'],
    themeEvery: 5,

    colors: ['#ff3cac', '#00e5ff', '#ffe14d', '#7cff6b', '#ff8a3d', '#b46bff', '#ffffff', '#ff5252'],
    shapes: ['●', '▲', '■', '◆', '★', '✚', '♥', '⬟'],   // colorblind-mode roof symbols
    emojis: ['😂', '😱', '😎', '🤬', '👏', '🐔', '💩', '❤️'],

    // ---- Player cars: pick one in the lobby. Stats are small, fair nudges; hitboxes stay identical
    // so no car is unfairly bigger in traffic. body = which drawing to use (see client/js/cars.js).
    playerCars: [
      { id: 'taxi',    name: 'Taxi Tony',    body: 'taxi',    accelMul: 1.00, speedMul: 1.00, frictionMul: 1.00, mass: 1.0, blurb: 'Balanced. Reliable.' },
      { id: 'hotrod',  name: 'Flame Rod',    body: 'hotrod',  accelMul: 1.12, speedMul: 1.12, frictionMul: 1.00, mass: 0.9, blurb: 'Fast. Flames included.' },
      { id: 'bubble',  name: 'Bubble Bop',   body: 'bubble',  accelMul: 1.00, speedMul: 0.92, frictionMul: 0.85, mass: 0.9, blurb: 'Bouncy and slidy.' },
      { id: 'monster', name: 'Big Rumble',   body: 'monster', accelMul: 0.82, speedMul: 0.92, frictionMul: 1.20, mass: 1.6, blurb: 'Slow, but hard to shove.' },
      { id: 'buggy',   name: 'Dune Buggy',   body: 'buggy',   accelMul: 1.25, speedMul: 1.00, frictionMul: 0.75, mass: 0.9, blurb: 'Snappy and sideways.' },
      { id: 'mini',    name: 'Pocket Mini',  body: 'mini',    accelMul: 1.30, speedMul: 0.95, frictionMul: 1.00, mass: 0.7, blurb: 'Tiny. Zippy. Wobbly.' },
      // streak reward: same handling as the taxi, it's a looks-only prize (no pay-to-win)
      { id: 'disco',   name: 'Disco Dan',    body: 'disco',   accelMul: 1.00, speedMul: 1.00, frictionMul: 1.00, mass: 1.1, blurb: 'Rare! Brings the party.', unlock: 'streak7', unlockText: 'Reach a 7-day streak' },
    ],
    accessories: [
      { id: 'none',      name: 'None' },
      { id: 'antenna',   name: 'Antenna' },
      { id: 'spoiler',   name: 'Spoiler' },
      { id: 'dice',      name: 'Fuzzy dice' },
      { id: 'flag',      name: 'Race flag' },
      { id: 'crown',     name: 'Crown' },
      { id: 'duck',      name: 'Rubber duck' },
      { id: 'propeller', name: 'Propeller' },
      { id: 'cone',      name: 'Cone hat' },
    ],
    decals: [
      { id: 'none',    name: 'Plain' },
      { id: 'stripes', name: 'Racing stripes' },
      { id: 'flames',  name: 'Flames' },
      { id: 'dots',    name: 'Polka dots' },
      { id: 'bolt',    name: 'Lightning' },
      { id: 'checker', name: 'Checker' },
      { id: 'stars',   name: 'Stars' },
    ],
    trails: [ // what you leave behind while a star boost is active
      { id: 'rainbow', name: 'Rainbow' },
      { id: 'fire',    name: 'Fire' },
      { id: 'hearts',  name: 'Hearts' },
      { id: 'bubbles', name: 'Bubbles' },
      { id: 'stars',   name: 'Stardust' },
      { id: 'confetti', name: 'Confetti', unlock: 'streak3', unlockText: 'Reach a 3-day streak' },
    ],
    hornStyles: [
      { id: 'parp',  name: 'Parp',   pitch: 1.0 },
      { id: 'beep',  name: 'Beep',   pitch: 1.3 },
      { id: 'honk',  name: 'Honk',   pitch: 0.75 },
      { id: 'squeak',name: 'Squeak', pitch: 1.6 },
    ],

    // ---------------- LEVELS 1–10 (hand tuned) ----------------
    // speed: base lane speed px/s  | spawn: avg seconds between spawns per lane
    // gapTime: guaranteed min seconds of open road between consecutive vehicles in a lane
    // types: spawn weights | weave: bike lane-change attempts per second
    levels: [
      null,
      { lanes: 4, speed: 78,  spawn: 8.00,  gapTime: 1.7,  types: { car: 1 }, coins: 'scattered', coinCount: 10,
        star: false, cones: false, lights: false, rain: false, weave: 0, timer: 90,
        news: ['Cross the road, grab coins, reach the top!', 'Take your time: traffic is slow and friendly', 'Near-misses = SWEET! combo points'] },
      { lanes: 4, speed: 88,  spawn: 9.50,  gapTime: 1.5,  types: { car: 3, truck: 1 }, coins: 'trails', coinCount: 14,
        star: true, cones: false, lights: false, rain: false, weave: 0, timer: 90,
        news: ['NEW: Trucks! Big & slow.', 'NEW: Coin trails + ⭐ Star = speed boost!'] },
      { lanes: 4, speed: 98,  spawn: 6.50,  gapTime: 1.35, types: { car: 3, truck: 1, bus: 1, bike: 1.2 }, coins: 'trails', coinCount: 16,
        star: true, cones: false, lights: false, rain: false, weave: 0.25, timer: 90,
        news: ['NEW: Buses! Long boys.', 'NEW: Motorbikes! They weave!'] },
      { lanes: 4, speed: 113, spawn: 5.20,  gapTime: 1.2,  types: { car: 3, truck: 1, bus: 1, bike: 1.3, cart: 0.6, tire: 0.6 }, coins: 'trails', coinCount: 16,
        star: true, cones: false, lights: false, rain: false, weave: 0.3, timer: 90,
        news: ['NEW: Runaway shopping carts & rolling tyres!', 'Traffic +15% speed, +20% spawns'] },
      { lanes: 4, speed: 122, spawn: 4.50,  gapTime: 1.12, types: { car: 3, truck: 1, bus: 1, bike: 1.4, cart: 0.8, tire: 0.8 }, coins: 'trails', coinCount: 18,
        star: true, cones: false, lights: false, rain: false, weave: 0.3, timer: 90,
        news: ['Wackier! Faster!'] },
      { lanes: 4, speed: 130, spawn: 2.80,  gapTime: 1.05, types: { car: 3, truck: 1, bus: 1, bike: 1.4, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 18,
        star: true, cones: true, lights: false, rain: false, weave: 0.35, timer: 60,
        news: ['NEW: Roadworks cones block lanes', 'Timer drops to 60s!'] },
      { lanes: 4, speed: 138, spawn: 2.60,  gapTime: 1.0,  types: { car: 3, truck: 1, bus: 1, bike: 1.5, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 20,
        star: true, cones: true, lights: false, rain: false, weave: 0.4, timer: 60,
        news: ['More cones, more chaos!'] },
      { lanes: 5, speed: 146, spawn: 2.45,  gapTime: 0.92, types: { car: 3, truck: 1, bus: 1, bike: 1.6, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 20,
        star: true, cones: true, lights: true, rain: true, weave: 0.5, timer: 60,
        news: ['NEW: 5 lanes!', 'NEW: Traffic lights! Cross on 🚶 WALK', 'Running a red = CRASH', 'NEW: Rain! Slidy steering'] },
      { lanes: 5, speed: 156, spawn: 2.00,  gapTime: 0.88, types: { car: 3, truck: 1, bus: 1, bike: 1.7, cart: 1, tire: 1 }, coins: 'trails', coinCount: 22,
        star: true, cones: true, lights: true, rain: true, weave: 0.55, timer: 60,
        news: ['Bikes change lanes faster'] },
      { lanes: 6, speed: 166, spawn: 1.75, gapTime: 0.85, types: { car: 3, truck: 1, bus: 1, bike: 1.8, cart: 1, tire: 1 }, coins: 'trails', coinCount: 24,
        star: true, cones: true, lights: true, rain: true, weave: 0.6, timer: 60,
        news: ['NEW: 6 lanes!', 'Last training level. Endless mode next!'] },
    ],

    // Level 11+ : endless scaling from level 10
    endless: { baseSpeed: 168, baseSpawn: 1.12, baseGapTime: 0.85, speedGrowth: 1.05, spawnGrowth: 1.05, maxSpeed: 320, minSpawn: 0.7, minGapTime: 0.75, timer: 60 },
  };

  // Tiny deterministic hash -> [0,1) so endless levels are identical for everyone.
  function lvlRand(n, k) {
    let h = (n * 374761393 + k * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  CONFIG.carById = function (id) {
    return CONFIG.playerCars.find((c) => c.id === id) || CONFIG.playerCars[0];
  };

  CONFIG.themeFor = function (n) {
    return CONFIG.themes[Math.floor((n - 1) / CONFIG.themeEvery) % CONFIG.themes.length];
  };

  /** Full level spec for level n (1-based). */
  CONFIG.getLevel = function (n) {
    n = Math.max(1, n | 0);
    let L;
    if (n < CONFIG.levels.length) {
      L = JSON.parse(JSON.stringify(CONFIG.levels[n]));
    } else {
      const base = CONFIG.levels[CONFIG.levels.length - 1];
      const E = CONFIG.endless;
      const k = n - (CONFIG.levels.length - 1);
      L = JSON.parse(JSON.stringify(base));
      // endless scaling keeps its own base so levels 11+ play exactly as before
      L.speed = Math.min(E.maxSpeed, E.baseSpeed * Math.pow(E.speedGrowth, k));
      L.spawn = Math.max(E.minSpawn, E.baseSpawn / Math.pow(E.spawnGrowth, k));
      L.gapTime = Math.max(E.minGapTime, E.baseGapTime - 0.01 * k);
      L.lanes = lvlRand(n, 1) < 0.25 ? 4 : 5;
      L.rain = lvlRand(n, 2) < 0.5;
      L.lights = lvlRand(n, 3) < 0.55;
      L.cones = lvlRand(n, 4) < 0.6;
      L.weave = Math.min(1, 0.6 + 0.03 * k);
      L.timer = E.timer;
      L.news = ['Traffic +5% speed, +5% spawns'];
      if (L.rain) L.news.push('🌧 Rain!');
      if (L.lights) L.news.push('🚦 Traffic lights');
      if (L.cones) L.news.push('🚧 Roadworks');
    }
    L.n = n;
    L.theme = CONFIG.themeFor(n);
    if (n > 1 && (n - 1) % CONFIG.themeEvery === 0) L.news.unshift('NEW THEME: ' + L.theme.toUpperCase() + '!');
    return L;
  };

  return CONFIG;
});
