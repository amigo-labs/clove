---
name: verify-pin
description: >
  Read a verification pin (canvas picture + pin.json with game, level, tick, seed, spot,
  nearby objects and the user's note), diagnose and fix the reported visual or behaviour
  problem in a DOVE or DoveZ level, then re-shoot the same level, seed and tick headlessly
  to check the fix. Use when the user runs /verify-pin, mentions "latest pin",
  "verification pin", a pin they just set with F2, or asks you to look at a pin.
argument-hint: '[<pin id> | latest]'
---

# /verify-pin — verification pin

The user sets pins in a running level (`?pin=1`, **F2** → click the spot → type the
problem → Enter). With the dev server (`bun run pin:serve`) they land in:

```
docs/verification/pins/latest/pin.json     structured context
docs/verification/pins/latest/view.png     the canvas as drawn
docs/verification/pins/latest/mark.png     the same with a crosshair on the spot
docs/verification/pins/latest/prompt.txt   the same as a short brief
docs/verification/pins/index.json          every stored pin, newest first
docs/verification/pins/<id>/               one folder per pin
```

Full description of the fields: `docs/verification/pins/README.md`.

**Agent notes:** `$ARGUMENTS` is what the user passed (a pin id or nothing = `latest`).
"Read the image" means the agent's image reader (Claude Code: the Read tool on the PNG).

If the folder is missing, ask whether the dev server was running (`bun run pin:serve`),
or accept downloaded `pin-<id>-pin.json` / `pin-<id>-view.png` / `pin-<id>-mark.png`.

## Steps

1. **Load the pin.** Read `pin.json` and look at **both** `mark.png` (where) and `view.png`
   (what, without the crosshair covering it). You must look at the pixels.
   `index.json` finds older pins by note text.

2. **`note` is the request.** Non-empty: that is the problem statement, do not ask again.
   Empty: ask once what is wrong. A note that says what the original does ("original: …")
   is a claim about the original that you cannot check yourself — take it as given and say
   so in the report.

3. **Orient from the fields.**
   - `game`, `level`, `tick`, `seed`: the level data is `assets/<game>/` (through the
     manifest); the level script and mechanics are documented in `docs/measurements/`
     (`dove-events.md`, `dove-enemies.md`, `dove-bosses.md`, `dovez-runtime.md`) and
     `docs/formats/`.
   - `position` is in game pixels of the canvas; `view.png` is in device pixels: multiply
     by `display.canvas.width / display.logical.width`.
   - `nearby`: the objects around the spot with pool `index`, type `name`, rectangle and
     `hp` — this is where "which enemy is that" is answered; a screenshot cannot tell you
     a slot or a type. `kind: tile` is DOVE terrain.
   - `display`: a problem that only shows with `hud: original`, `resolution: hd`/`xbr` or
     a fractional `scale` is a renderer or shell problem, not a simulation problem.
   - `console`: warnings and errors of the session.
   - `reproduction`: `exact` or `approximate` (below).

4. **Find the layer before changing anything.** Simulation (`packages/game-*/src/sim`),
   renderer (`src/render`), shell/HUD (`packages/shell`), or the asset (`assets/**`, which
   is never edited by hand and cannot be rebuilt without the originals — report it
   instead). To look at the exact state headlessly, use the test helpers: DOVE
   `newWorld(level, seed)` in `packages/game-dove/test/helpers.ts`, DoveZ `loadTestLevel`
   in `packages/game-dovez/test/assets.ts`, and step to the tick.

5. **Report briefly**: what the pictures show, how that relates to the note and the
   nearby objects, the likely layer. One high-confidence diagnosis beats a checklist.

6. **Act, then verify yourself.** Propose the fix or implement it if the user wants one
   (a bug fix follows `spec-fix`: regression test red first). Then re-shoot instead of
   asking the user to play back to the spot:

   ```sh
   bun run pin:drive reshoot <id>     # or: reshoot latest
   ```

   It writes a new pin with `parentId` and `comparison`. Read the new `view.png` and
   compare it with the old one. Because pictures are only comparable from the same
   browser, reshoot the pin **before** your fix as well when the original pin came from
   the user's browser, and compare reshoot with reshoot.

   To look somewhere else, or to turn an `approximate` finding into an `exact` pin:

   ```sh
   bun run pin:drive shoot --url='#/dove?level=1&seed=1&from=2100&invincible=1' \
       --tick=2250 --x=320 --y=200 --note='what I am checking' [--hud=original]
   ```

   The scripts need the pinned Chromium or `CLOVE_CHROMIUM=<binary>` (AGENTS.md, Gotchas).

## Reproduction — do not overclaim

- `exact`: started from URL options with `level`, nobody played. A reshoot reaches the
  same simulation state (`comparison.sameSimHash` for DOVE, `sameNearby` for both) and the
  same picture. After a fix, a difference is the fix.
- `approximate`: somebody played. The reshoot has the same level, tick and display but an
  unmanned ship: terrain, scrolling, backgrounds and scripted enemies match; the ship, its
  shots and what it destroyed do not. Never present an `approximate` reshoot as proof that
  a behaviour depending on the player is fixed.
- A simulation fix changes `simHash` by design; then `sameSimHash: false` is expected and
  the golden replays change too — that needs the regeneration and the reason in the
  commit message (AGENTS.md, determinism rule 5), and it is a stopping point for the user.

## Rules

- Pins are **debug-only**. Never put pin logic into a `sim/` module or the tick path. If a
  change to the pin code moves a replay or level hash, that change is wrong.
- A pin proves nothing about the original game. Do not tick anything in
  `docs/playtest-checklist.md`; only a person with the original does.
- Pins are local (`.gitignore`); do not commit them unless the user asks.
- Edit this skill in `.agents/skills/verify-pin/` only, then
  `node .agents/sync.mjs --mirror` copies it to `.claude/skills/`.
