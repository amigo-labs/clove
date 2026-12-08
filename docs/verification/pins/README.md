# Verification pins

Visual co-debugging for the levels: while a level runs, press **F2**, click the spot that
looks wrong, type what is wrong, press Enter. That writes a *pin*: the picture of the
canvas plus `pin.json` with game, level, tick, seed, display mode, the spot, the objects
around it, your note and the tail of the console. An agent reads the pin (skill
`verify-pin`), fixes the cause and **re-shoots the same level, seed and tick headlessly**
to compare — instead of asking you to play back to the spot.

This is the tool for working [`docs/playtest-checklist.md`](../../playtest-checklist.md)
against the original: play the port next to the running original, pin every difference
with a note that says what the original does ("original: saw blade turns twice as fast"),
and hand the pins to an agent. The pin tells the agent where and when; only a person with
the original can say what is right, and only that person ticks the checklist.

## Workflow

1. `bun run pin:serve` — the launcher's dev server at `http://localhost:5173`; it also
   accepts pins and stores them here. (`vite preview` of a build does the same. On the
   public site there is no such endpoint: the browser downloads the files as
   `pin-<id>-pin.json`, `pin-<id>-view.png`, `pin-<id>-mark.png` instead.)
2. Open a game with **`pin=1`**, e.g. `http://localhost:5173/#/dove?pin=1` or straight into
   a level: `#/dove?level=3&seed=1&pin=1`, `#/dovez?level=level1-1_skyfight&pin=1`.
3. In the level: **F2** — the level stands still. Click the spot. Type the problem.
   **Enter** saves and the level runs on.
4. In the chat: `/verify-pin` (or "look at the latest pin").

| Key | Action |
| --- | --- |
| `F2` | Hold the level, then click the spot and type the note |
| `Shift+F2` | The same, and the level stays held after saving (`F2` twice releases it) |
| `Enter` | Save the pin (`Shift+Enter`: new line) |
| `Esc`, or `F2` again | Cancel |

Without `pin=1` nothing of this exists: the shell loads the pin module only with the
option, and the games load their state reader only when a pin asks for it.

## Layout

```
docs/verification/pins/
  README.md          this file
  index.json         every stored pin, newest first        (not committed)
  latest/            copy of the most recent pin           (not committed)
  <id>/              one folder per pin                    (not committed)
    pin.json         the structured context
    view.png         the canvas as drawn, in device pixels
    mark.png         the same picture with a crosshair on the spot
    prompt.txt       the same as a short brief
```

Pins beyond the newest 50 are removed. They are local working material (`.gitignore`);
copy one elsewhere if it should become a durable bug report.

## `pin.json` (version 1)

| Field | Meaning |
| --- | --- |
| `note` | **Your text** — the task for the agent. Empty: the agent asks |
| `game`, `level`, `tick`, `seed` | Where and when: `level` as in the URL option (`3`, `level1-1_skyfight`), `tick` the level tick of the simulation, `seed` the level seed (DoveZ takes none: `null`). `level` and `tick` are `null` outside a level |
| `simHash` | Control hash of the simulation state at that tick (DOVE only) |
| `position` | The spot in game pixels of the canvas (DOVE 640 × 480, DoveZ 800 × 600; top left is 0, 0) |
| `nearby` | Up to 16 objects within 150 px, nearest first: `kind` (`player`, `enemy`, `boss`, `meteor`, `extra`, `shot`, `enemyShot`, `tile`), pool `index`, `name` of the type, rectangle `x`/`y`/`w`/`h` in game pixels, `hp`, `distance` to the spot. DoveZ gives a size only for enemies whose outline the simulation tracks; otherwise `w` and `h` are 0 and `x`/`y` are the position the simulation holds |
| `entityCount` | All objects in the level at that tick |
| `display` | `hud` (`modern`/`original`), `scale`, `resolution`, scanlines, motion, logical size, canvas size in device pixels, viewport, device pixel ratio |
| `input` | Settings that enter the simulation's input: `autofire`, `pointer` |
| `options`, `url` | URL options of the session |
| `reproduction` | `exact` or `approximate`, see below |
| `console` | The last 40 console lines (warnings, errors, page errors) |
| `origin`, `parentId`, `comparison` | `human` or `agent`; for a reshoot the pin it repeats and how the two compare |

With the HTML HUD (`hud: modern`) the canvas still has its full height; the shell only
shows the playfield. `view.png` therefore includes the strip the original HUD would use.

### `reproduction` — what a reshoot proves

A pin does not record the inputs. So:

- **`exact`** — the session started from URL options with `level` and nobody touched keys,
  mouse or pad before the pin. Level, seed, options and tick fully determine the state: a
  reshoot reaches the same simulation state (for DOVE the same `simHash`) and, with the
  same display settings and browser, the same picture. A difference after a fix is the fix.
- **`approximate`** — somebody played. A reshoot reaches the same level and tick with the
  same display, but with an unmanned ship: scrolling, terrain, backgrounds and scripted
  enemies match, the ship, its shots and everything it destroyed do not. Good for
  placement, graphics and timing of what the level script does; not evidence for
  behaviour that depends on the player.

To get an `exact` pin of something you found while playing, note the level and tick from
the `approximate` pin and shoot one from URL options (`pin:drive shoot`, below).

A session that did not start with `level` (menu, campaign) is reshot from `from = tick −
600` with `invincible=1`. In DOVE `from` starts the level like a checkpoint: enemies that
appeared earlier and were still alive are missing.

## Agent-driven pins

`pin:drive` builds the site, starts it in headless Chromium (WebGL through SwiftShader)
and steps the level with Playwright's clock: one displayed frame is exactly one tick, as
in `bun run frames`.

```sh
bun run pin:drive reshoot latest                 # or: reshoot <id>
bun run pin:drive shoot --url='#/dove?level=1&seed=1&from=2100&invincible=1' \
    --tick=2250 --x=320 --y=200 --note='what I am checking' \
    [--hud=original] [--scale=integer] [--resolution=hd] [--viewport=1280x720]
bun run pin:drive selftest
```

- `reshoot` restores game, level, seed, URL options, display settings, viewport and tick
  of a pin and writes a new pin with `parentId` and `comparison`: `sameLevel`, `sameTick`,
  `sameSimHash` (DOVE), `sameNearby`, and `pixelsDiffering` (share of pixels of `view.png`
  that differ; `null` if the sizes differ).
- `shoot` writes a pin from URL options without a person; it is `exact` by construction.
- `selftest` shoots and reshoots one pin per game (state and picture must repeat), then
  walks the human path once (F2, click, note, Enter, stored through the endpoint). It is
  not in CI.

The scripts need the Chromium that `playwright-core` pins, or `CLOVE_CHROMIUM=<binary>`
(`AGENTS.md`, Gotchas). Pictures are only comparable between pins shot with the same
browser and settings — compare a reshoot with a reshoot, not with a picture from your own
browser's GPU.

## Limits

- Pins exist for levels. Menus, cutscenes and the HTML screens have no tick; a pin there
  carries the picture and the note only, and cannot be reshot.
- The picture is the canvas: the HTML HUD and in-field HTML texts are not in it.
- With `pin=1` the canvas keeps its drawing buffer (`preserveDrawingBuffer`), which the
  normal game does not; the picture is the same, the browser may draw a little slower.
- Nothing is uploaded anywhere: the endpoint exists only on the local dev and preview
  servers.

## Rules

Pins are a debug tool and never part of the simulation. The level is held through the
clock the shell hands to the game (`GameHost.now`), and state is read through
`GameInstance.probe()`, which only reads. If a change to the pin code moves a replay or
level hash, something leaked into the tick path and the change is wrong.
