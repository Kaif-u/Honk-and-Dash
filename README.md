# 🚗💨 HONK & DASH!

A funky, top-down, **multiplayer road-crossing chaos game**. Dodge traffic, grab coins, brush past
bumpers for **SWEET!** combos, honk to stun cars, and shove your friends into a bus. Up to 8 players
per room, server-authoritative, with no asset files: every graphic is drawn on a canvas and every sound is synthesized.

## Quick start

```bash
npm install && npm start
```

Then open **http://localhost:3000**. Requires Node 18 or newer. Set `PORT=xxxx` to change the port.

```bash
npm test      # headless checks: traffic fairness & difficulty curve, room sync, crashes, reconnect
```

## Test multiplayer locally

1. Run `npm start`.
2. **Tab 1:** open http://localhost:3000, then **MULTIPLAYER**, enter a name, pick a color, and choose **CREATE PRIVATE ROOM**.
3. Click **📋 Copy link** (or note the 6-character code).
4. **Tab 2** (or another browser or device on your LAN, using `http://<your-ip>:3000`): paste the link,
   or go to **MULTIPLAYER**, type the code, and choose **JOIN**.
5. Back in Tab 1 (the host 👑), press **🚦 START**. Drive in one tab and watch the car move in the other.
6. To try **reconnect**, reload a tab mid-game (or turn the network off for a few seconds). You
   get the same car back within 20 s. To **spectate**, enter the code and press **👀 WATCH**.
7. **Quick Match** puts everyone who presses it into the same public room.

Tip: the host can choose a **Start level** in the lobby (for example 8) to try later levels right away.

## How to play

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Move | Arrows / WASD | Hold the left or right half of the screen to steer · swipe up / hold ▲ to go | Stick / D-pad |
| Honk (stuns nearby traffic 0.5 s, 3 s cooldown) | Space | 📯 button | A |
| Emoji wheel | R, then 1–8 | 😀 button | X (random) |
| Pause / Mute | Esc / M | ⏸ / 🔊 | Start |

**Scoring:** coin +10 · ⭐ star +50 plus a 3.5 s speed boost with a rainbow trail · near-miss +5 × combo
(the combo grows with each near-miss up to x10 and resets on a crash) · first to the finish +100 plus 1 per second left,
and anyone who finishes during the 3 s "HURRY!" window gets +50 plus the time bonus · crash −20 (the score never goes below 0),
a spin-out, and a 1.5 s respawn (at the start, or on the grass island if you got that far), followed by 1.2 s of blinking
invulnerability · first time on the island +10.

A level ends when everyone has finished, 3 s after the first finisher, or when the timer runs out. If **nobody** finishes before
the timer runs out, it's **game over** and the results screen shows a podium, 👑 MVP, 💥 Most Crashes, 🪙 Coin Hoarder, and 😎 Near-Miss King.

## Difficulty progression

| Level | What's new |
|---|---|
| 1 | 6 lanes with the safe grass island in the middle, slow and sparse cars only, scattered coins, 90 s |
| 2–3 | 🚚 trucks (big and slow), coin trails, ⭐ star, 7th lane at 3 |
| 4–5 | 🚌 buses and 🏍 motorbikes (fast, blink and weave between lanes), more spawns, 8 lanes |
| 6–7 | 🛒 runaway shopping carts and 🛞 rolling tires, 🚧 roadwork cones close a lane for a few seconds, 9 lanes at 7, timer 60 s |
| 8–10 | 🚦 traffic lights (cross on WALK), 🌧 rain (slidier steering), faster weaving, 10 lanes, then 12 at level 10 |
| 11+ | Endless: 8–12 lanes, +5% speed and spawns per level, a random mix of rain, lights and cones, a new theme every 5 levels (city → desert → snow → neon → beach) |

Each level opens with a **LEVEL UP!** card listing what's new, followed by a 3-2-1 countdown.

**Fairness guarantees** (see `server/traffic.js`; `npm test` checks them on levels 1–15):
- A vehicle only spawns if there is at least `gapTime` seconds of open road behind the one ahead, and it cannot be fast enough to close that gap.
- Vehicles never overlap. Queues that form at red lights or after honks spread back out to crossable gaps before moving at full speed again.
- Traffic spawns off-screen. Bikes blink for 0.6 s before changing lanes and only move into free space. Cones only appear in a lane that has first been cleared.

## Tuning: `shared/config.js`

All gameplay numbers live in this one file, which the server and the client both load. Edit it and restart.

- `levels[1..10]`: per level `lanes` (driving lanes; the island is added in the middle), `speed` (px/s), `spawn` (average seconds between spawns per lane),
  `gapTime` (guaranteed gap in seconds), `types` (vehicle spawn weights), `weave` (bike lane-change rate),
  `coins`/`coinCount`, `star`, `cones`, `lights`, `rain`, `timer`, and `news` (the text on the Level Up card).
- `endless`: growth rates and caps for level 11+. `maxLevel`: set it above 0 to end the match after a fixed level.
- `player`: acceleration, friction, max speed, hitbox forgiveness, respawn and invulnerability times, boost.
- `rainGrip`, `scoring`, `nearMiss.distance`, `horn`, `timing`, `lights`, `cones`, `vehicles` (sizes and speed multipliers).
- `server`: tick rate (30 Hz), max players, the 20 s reconnect window, and the traffic warm-up.

Memes and slang live in `shared/memes.js`: trucks, signs, number plates, stickers, road paint, billboards, shops and pop-up words.
It is plain text, so trends can be swapped without touching any code.

After tuning, run `npm test`. It prints a table of per-level difficulty and the minimum gap, and it fails if a level
gets easier than the one before or a gap becomes unfair.

## Architecture

```
client/            index.html, style.css
  js/main.js       app glue, event → effects/sounds, frame loop
  js/game.js       snapshot buffer, interpolation (others), prediction + reconciliation (you), traffic extrapolation
  js/renderer.js   canvas: themes, parallax, cars, squash & stretch, particles, camera, minimap
  js/renderer3d.js Three.js view (level3d, models3d, prints3d, mats3d, booth3d and fx3d.js belong to it)
  js/input.js      keyboard (120 ms input buffer), touch, gamepad
  js/audio.js      Web Audio SFX + procedural funk loop (tempo rises with level)
  js/network.js    Socket.IO, reconnect token, RTT
  js/ui.js         screens, settings, HUD, lobby, results, emoji wheel
server/
  server.js        Express static files + Socket.IO
  rooms.js         rooms, quick match / codes, lobby, levels, authoritative 30 Hz loop, scoring, reconnect
  physics.js       collisions, near-misses, player shoving
  traffic.js       seeded spawner (mulberry32), car-following, lights, cones, bike weaving, coin layouts
shared/
  config.js        ALL tuning values
  memes.js         all jokes and slang shown in the game (edit this one when trends change)
  sim.js           world geometry + player movement (identical on server and client)
```

- **Server-authoritative.** Clients send only `{dx, dy}`, honk, and emoji. The server simulates traffic (seeded per room
  and level, so everyone sees the same road), collisions, scores, and levels, then broadcasts a snapshot of about 0.5 KB at 30 Hz,
  plus a separate reliable stream of events (crash, coin, near-miss and so on).
- **Smooth netcode.** Other players are interpolated about 100 ms in the past. Your own car is predicted locally with the same
  physics code and gently corrected toward the server's position. Traffic is extrapolated to the present so it lines up with your car.
- **Disconnects.** A dropped car stays in place as a ghost (💤), takes no collisions, and is removed after 20 s. The host role moves to another player.

## Deploying

**Docker:** `docker build -t honk-dash . && docker run -p 3000:3000 honk-dash`

**Cloudflare (free plan):** import the repo under Workers & Pages. `wrangler.jsonc` holds the settings; the deploy command is `npx wrangler deploy`. `cloudflare/worker.js` runs the same rooms as `server/server.js`.

**Render:** create a new Web Service from the repo. Build command `npm install`, start command `npm start`. Render sets `PORT` automatically.

**Railway:** create a new project from the repo. It detects Node and runs `npm start` with no extra settings.

**Fly.io:** run `fly launch`, which detects the Dockerfile and uses internal port 3000, then `fly deploy`. Use a single machine: rooms live in memory,
so the game needs either one instance or sticky sessions.

WebSockets are required. All three hosts support them by default.

## Assumptions & design choices

1. **Title:** "Honk & Dash!" was kept. **Direction:** you drive bottom → top across horizontal lanes. Lanes in the top half flow left and lanes in the bottom half flow right, like a two-way road.
2. **Player vs player** contact is a bouncy **shove** ("BUMP!"), not a crash. Shoving someone into traffic is the intended chaos.
3. **Level end:** the first finisher triggers a 3 s HURRY window, then everyone advances together. **Game over** happens when nobody finishes before the timer runs out. Otherwise play is endless (`maxLevel: 0`).
4. **Solo "Play"** uses the same server code as multiplayer, in a private one-player room. It's the only mode where Pause freezes the game. In multiplayer, Pause opens the menu while the game keeps running.
5. **Traffic lights:** the light is shown from the crosser's side. On 🚶 WALK, traffic stops before the zebra crossing. Crossing on ✋ WAIT means facing live traffic, which is how "ignoring the light" ends in a crash.
6. **Cones** are obstacles that cause a crash. Their lane is cleared of traffic first, so the lane is closed rather than becoming a trap.
7. **Coins and the star** are shared: the first player to touch one gets it. There is one star per level from level 2. It gives a boost with speed lines and a rainbow trail.
8. Players **joining a game in progress** start racing right away from the start line. Spectators can watch any room by code, or the first public game if they enter no code.
9. **Respawns are unlimited**, so no lives are shown. Pressure comes from the score penalty and the timer.
10. **Colors are unique per room** (8 colors for 8 players). **Colorblind mode** gives each car slot its own body shape and roof symbol (● ▲ ■ ◆ ★ ✚ ♥ ⬟) on cars, nametags, scoreboard, and lobby.
11. **Reconnect identity** uses a random token in `sessionStorage`, so each browser tab counts as a separate player. Nothing is stored on the server beyond in-memory display names.
12. **Fonts:** Bungee and Fredoka load from the Google Fonts CDN, with system fonts as a fallback. Socket.IO's client is served by the server itself. There are no other external dependencies.
13. **The host can choose a start level** (1–50) in the lobby, which is handy for testing and tuning.
14. Speeds and spawn rates are tuned with the
    difficulty simulator in `npm test`, so every level is measurably harder than the one before while the fairness gaps hold.
15. Reduced motion turns off screen shake, camera easing, speed lines, and trails, and cuts particles to a third. Screen shake has its own toggle. If the OS reports a reduced-motion preference, reduced motion starts on.
