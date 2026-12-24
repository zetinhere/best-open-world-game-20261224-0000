# Embervale — The Sunken Crown Road

[![make.fun competition](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/c/best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/zetinhere/best-open-world-game-20261224-0000/rank.svg)](https://make.fun/c/best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/zetinhere/best-open-world-game-20261224-0000/reward.svg)](https://make.fun/c/best-open-world-game-20261224-0000)

An open-world game in one island, built for the
[make.fun best open world game](https://make.fun/c/best-open-world-game-20261224-0000) bounty.
It plays offline in a desktop browser from its own files — no build step, no
network, no assets: every tree, house, wolf and note of music is code.

## The road

Embervale has gone dim at the edges. Elder Mara sends you out from Brindle
Village on a five-leg quest across the whole island:

1. **Hear the Elder** — dialogue in the village square.
2. **Gather six Sun Shards** — meadow, stone arch and lakeshore, marked by a
   pillar of gold light you can see from anywhere.
3. **Light three Waybeacons** — Windmill Hill, the Mirror Lake dock and
   Pinewatch Tower, in any order.
4. **Drive off the Ash Wolves** — sword work on the shrine road.
5. **Take the Sunken Crown** from the shrine altar and carry it home.

Eight named landmarks (village, windmill, stone arch, mirror lake,
lighthouse, pine tower, volcano, shrine) are joined by one gold road. Walk
it, or ride the **Sun Cart** — a two-wheeled solar wagon with a striped
canopy. A parchment map that matches the world, a compass, a quest tracker,
a day/night cycle with lamps and fireflies, passing rain, villagers with
names and opinions, and a synthesized WebAudio score (pad, birdsong,
crickets, bells) carry the journey.

## Controls

| Key | Action |
|---|---|
| W A S D | walk (Shift to run, Space to leap) |
| Drag mouse / wheel | look around / zoom |
| E | talk, light a beacon, take the crown |
| F | ride / step down from the Sun Cart |
| Click or J | sword swing |
| M | world map |
| P / Esc | pause |
| N | mute |

## Play it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server.

## Layout

- `game/index.html` — page, HUD, title/map/pause/win overlays
- `game/src/world.js` — the island: terrain, biomes, road, landmarks, life
- `game/src/render.js` — software-3D canvas renderer (sky, terrain, billboards)
- `game/src/main.js` — quest, dialogue, cart, wolves, HUD
- `game/src/minimap.js` — parchment map painted from the same heightfield
- `game/src/audio.js` — all sound synthesized with WebAudio
- `game/src/input.js` — keyboard + mouse
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `dossier.json` via `vendor/makefun-game.ts`
- `screenshots/` — real renders of the game (cover first)

MIT licensed. Original idea, art, names and music.
