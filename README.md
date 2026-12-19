# Sundown Skies — Island Ring Run

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/nunfixx/flight-game-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/nunfixx/flight-game-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

A golden-hour flight game over a procedural archipelago. You are the last
pilot out of Port Sable, threading glowing rings between islands, a volcano,
a lighthouse and a town whose windows are just coming on — against the
clock, before the light goes.

Built for the make.fun bounty
[Make the best flight game](https://make.fun/bounty/best-flight-game-20261219-1200).
Plain static files, no build step, no network, no assets: every island,
cloud, building and the aircraft itself is drawn in code on a canvas, and
the engine, wind and chimes are synthesized with WebAudio.

## How to play

- Fly through the **gold ring** — it is always the next gate. The diamond
  marker and the minimap point the way; a light pillar marks it from afar.
- Thread the centre for a **PERFECT LINE** bonus. Chain rings quickly to
  build a **combo** multiplier.
- Grab **stars** for +150 points and +4 seconds.
- A gentle touchdown on the Port Sable runway earns a **+750 bonus**.
- You have **3 lives** and a course clock. Terrain, sea and stalls are
  unforgiving; overshooting a ring means looping back for another pass.
- Three courses: Bay Circuit (10 rings), Cinder Slalom (14), and the
  Sundown Grand Tour (17).

## Controls

| Action | Keys |
| --- | --- |
| Bank left / right | ← → or A / D |
| Pitch up / down | ↑ ↓ or W / S |
| Throttle | Shift / Ctrl (or + / −) |
| Boost | Space (refills at rings) |
| Pause | P or Esc |
| Restart course | R |
| Mute | M |
| Select course | 1 / 2 / 3 on the title screen |
| Steer with mouse | hold and drag |

The HUD carries lit instruments — altitude (ft), airspeed (kt) and heading —
plus throttle/boost bars, a minimap with every gate, and a stall warning
when the wing gives up.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` in a desktop browser. Screenshot scenes are
staged deterministically with `?shot=start|play|action|end&seed=7`
(see `shots.json`).

## Layout

- `game/` — the playable game (`index.html` + ES modules in `src/`)
  - `world.js` — analytic island heightfield, runway, town, courses
  - `flight.js` — flight model, race rules, autopilot (pure, testable)
  - `render.js` — 3D projection, terrain/sea/sky, aircraft, HUD, screens
  - `audio.js` — procedural engine, wind and effects
  - `input.js`, `shots.js`, `rng.js`, `main.js`
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`
- `tools/playtest.mjs` — headless rules tests (`node tools/playtest.mjs`)
- `tools/capture.mjs` — screenshot capture helper

## License

MIT — see [LICENSE](LICENSE).
