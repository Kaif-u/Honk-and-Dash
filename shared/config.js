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
      maxSpeed: 290,        // px/s, the same for every car
      grip: 12,             // how fast the car reaches the speed you ask for (per second): 12 = 90% in 0.19 s
      hitboxScale: 0.76,    // a little smaller than the drawn body, so a near miss really is a miss
      respawnMs: 1500,
      invulnMs: 1200,       // blink time after respawn
      bumpRadius: 22,       // player-vs-player shove circle
      bumpImpulse: 420,
      boostMult: 1.45,      // star boost max-speed multiplier
      boostMs: 3500,
    },
    rainGrip: 0.5,          // grip multiplier in the rain (slidier, same top speed)
    trafficBox: { w: 0.88, h: 0.8 }, // traffic hitbox as a share of the vehicle's size (rounded corners don't count)
    // Actions pressed slightly too early still fire: kept for this long, on both the client and the server.
    input: { bufferMs: 150, tapMs: 90 },

    scoring: {
      coin: 10, star: 50, box: 25, ghost: 15, pad: 5,
      nearMiss: 5,          // x current combo
      comboMax: 10,
      island: 10,           // first time you reach the safe island in a level
      finishFirst: 100, finishLate: 50, timeBonusPerSec: 1,
      crashPenalty: 20,     // score never drops below 0
    },
    nearMiss: { distance: 16 },
    // ---- moves & pickups ----
    dash: { speed: 640, ms: 190, phaseMs: 280, cooldownMs: 2400 },     // Shift / X: ~1.7 lanes in a blink, you ghost through traffic briefly
    pads: { fromLevel: 2, airMs: 700, launch: 330, airGrip: 3, steer: 0.4, radius: 24, cooldownMs: 1500 }, // jump pads: hop over a lane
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

    colors: ['#ff3cac', '#00e5ff', '#ffe14d', '#7cff6b', '#ff8a3d', '#b46bff', '#ffffff', '#ff5252', '#19d3a2', '#3f6bff', '#ffb199', '#3a2f63'],
    colorPrices: [0, 0, 0, 0, 50, 50, 50, 50, 120, 120, 120, 120],
    shapes: ['●', '▲', '■', '◆', '★', '✚', '♥', '⬟'],   // colorblind-mode roof symbols
    emojis: ['😂', '😱', '😎', '🤬', '👏', '🐔', '💩', '❤️'],

    // ---- Coins ----
    // Earned in every run, kept on this device, spent in the garage. LOOKS AND SOUNDS ONLY: nothing with a
    // price may ever change speed, grip, hitbox or score, so multiplayer stays fair.
    wallet: { perCoin: 1, perFinish: 10, perNearMiss: 1, welcome: 100 },

    // ---- Player cars: every car drives exactly the same. body = which drawing to use.
    // price = coins in the garage. unlock = also free as a streak prize.
    playerCars: [
      { id: 'taxi',    name: 'Taxi Tony',    body: 'taxi',    price: 0,    blurb: 'Knows a shortcut. It is this road.' },
      { id: 'mini',    name: 'Pocket Mini',  body: 'mini',    price: 150,  blurb: 'Tiny. Shouty. Wobbly.' },
      { id: 'bubble',  name: 'Bubble Bop',   body: 'bubble',  price: 250,  blurb: 'Mostly window.' },
      { id: 'buggy',   name: 'Dune Buggy',   body: 'buggy',   price: 250,  blurb: 'Who needs doors?' },
      { id: 'hotrod',  name: 'Flame Rod',    body: 'hotrod',  price: 400,  blurb: 'Loud on purpose.' },
      { id: 'monster', name: 'Big Rumble',   body: 'monster', price: 500,  blurb: 'Big wheels, big feelings.' },
      { id: 'disco',   name: 'Disco Dan',    body: 'disco',   price: 1500, blurb: 'Rare! Brings the party.', unlock: 'streak7', unlockText: 'Reach a 7-day streak' },
    ],
    accessories: [
      { id: 'none',      name: 'None',        price: 0 },
      { id: 'antenna',   name: 'Antenna',     price: 0 },
      { id: 'flag',      name: 'Race flag',   price: 40 },
      { id: 'dice',      name: 'Fuzzy dice',  price: 60 },
      { id: 'cone',      name: 'Cone hat',    price: 60 },
      { id: 'spoiler',   name: 'Spoiler',     price: 80 },
      { id: 'duck',      name: 'Rubber duck', price: 120 },
      { id: 'propeller', name: 'Propeller',   price: 140 },
      { id: 'crown',     name: 'Crown',       price: 300 },
    ],
    decals: [
      { id: 'none',    name: 'Plain',          price: 0 },
      { id: 'stripes', name: 'Racing stripes', price: 0 },
      { id: 'dots',    name: 'Polka dots',     price: 50 },
      { id: 'checker', name: 'Checker',        price: 70 },
      { id: 'bolt',    name: 'Lightning',      price: 90 },
      { id: 'flames',  name: 'Flames',         price: 120 },
      { id: 'stars',   name: 'Stars',          price: 120 },
    ],
    trails: [ // what you leave behind while dashing or boosting
      { id: 'rainbow',  name: 'Rainbow',  price: 0 },
      { id: 'bubbles',  name: 'Bubbles',  price: 60 },
      { id: 'hearts',   name: 'Hearts',   price: 80 },
      { id: 'fire',     name: 'Fire',     price: 120 },
      { id: 'stars',    name: 'Stardust', price: 120 },
      { id: 'confetti', name: 'Confetti', price: 400, unlock: 'streak3', unlockText: 'Reach a 3-day streak' },
    ],
    hornStyles: [
      { id: 'parp',   name: 'Parp',    pitch: 1.0,  price: 0 },
      { id: 'beep',   name: 'Beep',    pitch: 1.3,  price: 0 },
      { id: 'honk',   name: 'Honk',    pitch: 0.75, price: 40 },
      { id: 'squeak', name: 'Squeak',  pitch: 1.6,  price: 60 },
      { id: 'fog',    name: 'Foghorn', pitch: 0.48, price: 120 },
      { id: 'tweet',  name: 'Tweety',  pitch: 2.3,  price: 120 },
    ],

    // ---------------- LEVELS 1–10 (hand tuned) ----------------
    // speed: base lane speed px/s  | spawn: avg seconds between spawns per lane
    // gapTime: guaranteed min seconds of open road between consecutive vehicles in a lane
    // types: spawn weights | weave: bike lane-change attempts per second
    // lanes: how many lanes carry traffic. A safe island is added in the middle (see getLevel).
    levels: [
      null,
      { lanes: 6, speed: 78,  spawn: 8.00,  gapTime: 1.7,  types: { car: 1 }, coins: 'scattered', coinCount: 12,
        star: false, cones: false, lights: false, rain: false, weave: 0, timer: 90,
        news: ['Cross the road, grab coins, reach the top!', 'The grass island in the middle is SAFE', 'Crash after the island? You restart there'] },
      { lanes: 6, speed: 90,  spawn: 8.20,  gapTime: 1.5,  types: { car: 3, truck: 1 }, coins: 'trails', coinCount: 16,
        star: true, cones: false, lights: false, rain: false, weave: 0, timer: 90,
        news: ['NEW: Trucks! Big & slow.', 'NEW: Coin trails + ⭐ Star = speed boost!'] },
      { lanes: 7, speed: 98,  spawn: 6.50,  gapTime: 1.35, types: { car: 3, truck: 1, bus: 1, bike: 1.2 }, coins: 'trails', coinCount: 18,
        star: true, cones: false, lights: false, rain: false, weave: 0.25, timer: 90,
        news: ['7 LANES! Buses! Long boys.', 'NEW: Motorbikes! They weave!'] },
      { lanes: 8, speed: 113, spawn: 5.20,  gapTime: 1.2,  types: { car: 3, truck: 1, bus: 1, bike: 1.3, cart: 0.6, tire: 0.6 }, coins: 'trails', coinCount: 20,
        star: true, cones: false, lights: false, rain: false, weave: 0.3, timer: 90,
        news: ['8 LANES!', 'NEW: Runaway shopping carts & rolling tyres!'] },
      { lanes: 8, speed: 122, spawn: 4.50,  gapTime: 1.12, types: { car: 3, truck: 1, bus: 1, bike: 1.4, cart: 0.8, tire: 0.8 }, coins: 'trails', coinCount: 20,
        star: true, cones: false, lights: false, rain: false, weave: 0.3, timer: 90,
        news: ['Wackier! Faster!'] },
      { lanes: 8, speed: 130, spawn: 3.90,  gapTime: 1.05, types: { car: 3, truck: 1, bus: 1, bike: 1.4, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 22,
        star: true, cones: true, lights: false, rain: false, weave: 0.35, timer: 60,
        news: ['NEW: Roadworks cones block lanes', 'Timer drops to 60s!'] },
      { lanes: 9, speed: 138, spawn: 3.65,  gapTime: 1.0,  types: { car: 3, truck: 1, bus: 1, bike: 1.5, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 22,
        star: true, cones: true, lights: false, rain: false, weave: 0.4, timer: 60,
        news: ['9 LANES! More cones, more chaos!'] },
      { lanes: 10, speed: 146, spawn: 3.60,  gapTime: 0.92, types: { car: 3, truck: 1, bus: 1, bike: 1.6, cart: 0.9, tire: 0.9 }, coins: 'trails', coinCount: 24,
        star: true, cones: true, lights: true, rain: true, weave: 0.5, timer: 60,
        news: ['10 LANES!', 'NEW: Traffic lights! Cross on 🚶 WALK', 'Running a red = CRASH', 'NEW: Rain! Slidy steering'] },
      { lanes: 10, speed: 156, spawn: 3.25,  gapTime: 0.88, types: { car: 3, truck: 1, bus: 1, bike: 1.7, cart: 1, tire: 1 }, coins: 'trails', coinCount: 24,
        star: true, cones: true, lights: true, rain: true, weave: 0.55, timer: 60,
        news: ['Bikes change lanes faster'] },
      { lanes: 12, speed: 166, spawn: 3.20, gapTime: 0.85, types: { car: 3, truck: 1, bus: 1, bike: 1.8, cart: 1, tire: 1 }, coins: 'trails', coinCount: 26,
        star: true, cones: true, lights: true, rain: true, weave: 0.6, timer: 60,
        news: ['12 LANES! The whole motorway!', 'Last training level. Endless mode next!'] },
    ],

    // Level 11+ : endless scaling from level 10
    endless: { baseSpeed: 168, baseSpawn: 2.20, baseGapTime: 0.85, speedGrowth: 1.05, spawnGrowth: 1.05, maxSpeed: 320, minSpawn: 1.2, minGapTime: 0.75, timer: 75, lanes: [8, 12] },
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
      L.lanes = E.lanes[0] + Math.floor(lvlRand(n, 1) * (E.lanes[1] - E.lanes[0] + 1));
      L.rain = lvlRand(n, 2) < 0.5;
      L.lights = lvlRand(n, 3) < 0.55;
      L.cones = lvlRand(n, 4) < 0.6;
      L.weave = Math.min(1, 0.6 + 0.03 * k);
      L.timer = E.timer;
      L.news = [L.lanes + ' lanes · traffic +5% speed'];
      if (L.rain) L.news.push('🌧 Rain!');
      if (L.lights) L.news.push('🚦 Traffic lights');
      if (L.cones) L.news.push('🚧 Roadworks');
    }
    L.n = n;
    // The road gets one extra row: a grass island between the two directions. No traffic ever enters it, and a
    // car that crashes after reaching it restarts there. From here on L.lanes counts ROWS (island included).
    L.drive = L.lanes; L.island = Math.floor(L.lanes / 2); L.lanes += 1;
    L.theme = CONFIG.themeFor(n);
    if (n > 1 && (n - 1) % CONFIG.themeEvery === 0) L.news.unshift('NEW THEME: ' + L.theme.toUpperCase() + '!');
    return L;
  };

  return CONFIG;
});
