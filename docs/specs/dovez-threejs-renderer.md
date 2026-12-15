---
status: implemented
created: 2026-12-15
size: L
design: [Renderer three.js (M9), Rendering, Launcher shell, Optional modernizations — Display]
games: [dovez]
milestone: M9
---

# DoveZ on three.js (flat view)

## Context

Step 3 of the renderer migration (design spec, „Renderer three.js *(M9)*"; spec index,
„Renderer migration"). DOVE already draws with three.js (`dove-threejs-renderer`) and shows
its levels in 2.5D (`dove-25d-view`, `dove-25d-lighting`). DoveZ still draws with PixiJS
through `@clove/pixi-kit`.

This spec moves DoveZ to three.js **with the picture unchanged**, as `dove-threejs-renderer`
did for DOVE: as long as the picture equals today's, every difference after the switch is
a bug of the port, and `dovez-25d-view` starts on a renderer that is known to be correct.

DoveZ's drawing is more involved than DOVE's: a backbuffer that is never cleared (veils of
background 3 and of the beam and nova trails), capture and copy commands of the level
environment between the layers (`sim/envDraw.ts`: water, escape, glow, thunderstorm, still
frame), 64 × 64 render targets drawn stretched and bilinear (`blur`, `lens`), textured strip
meshes, and the snapshots read back from the canvas for the loading mosaic. Logos,
cut-scenes and the easter egg are HTML stages of the shell and do not draw in the canvas.

## Definitions

- **Base commit** — the parent of the first commit that implements this spec, named by its
  hash in `## Evidence`; its `frames --save` pictures and `perf:render` counts are the
  reference.
- **Level is shown** — DoveZ started with `#/dovez?level=level1-1_skyfight&invincible=1&from=300`
  (the smoke test's level): two browser screenshots of the canvas, 500 ms apart while the
  level is not held, each hold more than one colour and differ from each other (the level
  scrolls).
- **Draw calls per drawn frame** — as in `dove-threejs-renderer`: the mean draws divided by
  the mean screen renders that `perf:render` reports; a screen render is a clear of the
  default framebuffer, which the final pass to the canvas does once per drawn frame.
- **Leaving DoveZ** — the route changes from DoveZ to the launcher or to DOVE.

## Scope

### In scope

- Everything DoveZ draws into its canvas from `boot()` on, drawn with three.js: levels with
  the backbuffer, the environment commands, render targets and strip meshes; the mosaic
  snapshots.
- The display settings that act on DoveZ's canvas: scale mode, render resolution
  (`original`, `xbr`, `hd`, with the render targets following the resolution and `blur`
  and `lens` staying 64 × 64), HUD mode, the logical size attributes.
- Pins, the draw probe, the WebGL2 note and the release of the WebGL context, as for DOVE.

### Out of scope

- Any 2.5D effect — because it is `dovez-25d-view`.
- Removing PixiJS and `@clove/pixi-kit` — because that is `remove-pixi`, the next step;
  after this spec nothing should use them any more.
- DoveZ's debug views (asset and level viewer) — because they draw with the DOM, not with
  PixiJS.
- Changing the picture — because this step only swaps the renderer. The pictures stay equal
  within AC-02's tolerance, but their bytes, and so their hashes, change; `frames.json` gets
  the new DoveZ hashes (they are stale anyway since an update of `playwright-core`). The one
  exception is a PixiJS quirk the swap removes: the water rows of the Atlantis scenes now
  shift by the amounts the code gives (see `## Decisions`), not by stretched copies.
- Restoring a lost WebGL context during a level — because the PixiJS renderer has none
  either; a separate feature.

## Acceptance criteria

- [x] AC-01 (always): DoveZ draws its canvas with three.js and does not depend on PixiJS: no
      module of `packages/game-dovez/src` imports `pixi.js` or `@clove/pixi-kit`, and
      DoveZ's package lists neither as a dependency.
- [x] AC-02 (always, local: pinned Chromium): For each DoveZ scene of `bun run frames`, the
      picture `frames --save` writes differs from the reference picture of the same scene
      in at most 0.5 % of its pixels by more than 8 of 255 in any colour channel; pictures
      of different sizes count as a failure. The reference is the picture saved at the base
      commit; for the three Atlantis scenes (`dovez-atlantis`, `-int`, `-hd`) it is the
      picture saved at the base commit with the copy fix of `## Decisions` applied.
- [x] AC-03 (always): DoveZ's golden level replays and death replays and their hashes
      (`packages/game-dovez/test/replays/levels.json`, `deaths.json`) are unchanged.
- [x] AC-04 (always): The built site passes `bun run budget` with the limits in force when
      this spec is built (120 KB gzip per file, 500 KB gzip in total).
- [x] AC-05 (always, local: pinned Chromium): In every DoveZ scene of `bun run perf:render`,
      run with the default resolution, with `--resolution=xbr` and with `--resolution=hd`,
      the draw calls per drawn frame are at most one more than those measured at the base
      commit on the same machine (room for copies that three.js does as a draw where WebGL
      copied before).
- [x] AC-06 (event): When the player leaves DoveZ, then the WebGL context of DoveZ's canvas
      is lost, and when the level of the definition is opened again afterwards, five times in
      a row, the level is shown each time.
- [x] AC-07 (error): If DoveZ cannot create a WebGL2 context on its canvas, then opening
      DoveZ shows a note in the player's language (German, English or Russian) that the
      browser does not support the needed graphics, and the player gets back to the
      launcher from it.
- [x] AC-08 (state): While pin mode is on, a pin taken in a DoveZ level holds a canvas
      picture with more than one colour.
- [x] AC-09 (event): When DoveZ is started offline after its game data was installed, then
      its main menu appears with at least its four entries (New, Load, Options, Exit) and the
      level of the definition is shown.
- [x] AC-10 (event): When the player pauses a level, then the mosaic tile the game takes
      from the canvas (`loading/<n>`, the loading picture's mosaic) is a picture: more than
      one colour and at least 5 % lit pixels. The screens outside the levels (logos,
      cut-scene stage, easter egg) still pass the smoke test's checks (2 %, 20 %, 5 % lit).

## Technical notes

- The backbuffer stays a render target that is never cleared; three.js renders into it with
  `autoClear` off, then presents it like `@clove/three-kit`'s screen presents DOVE's frame.
- The strip meshes become `BufferGeometry` with the same vertex order; blend modes map to
  three.js custom blending one to one.
- `@clove/three-kit` gets what both games need (render targets that follow the resolution);
  what only DoveZ needs stays in DoveZ.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A level with background 3 (veil, no clear) runs for minutes | The veil builds up as with PixiJS; nothing is cleared between frames |
| Resolution changes during a level | The backbuffer, still frame and copy target follow the new resolution as today; `blur` and `lens` stay 64 × 64 |
| Two players | Both ships, HUDs and pointers as today |
| The mosaic transition between screens | Same steps and timing as with PixiJS (AC-10 checks that it draws) |
| The player switches DoveZ → DOVE → DoveZ | Each game gets its own canvas and context; neither leaves GPU resources behind |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| three.js reproduces PixiJS's bilinear sampling of the 64 × 64 targets within the tolerance of AC-02 | Both sample with the GPU's linear filter at the same texel centres | Visible differences in blur scenes; then the shader samples by hand |
| DoveZ's chunk stays under 120 KB gzip with three.js instead of PixiJS | PixiJS (shared now with nothing) leaves DoveZ's chunk; three.js is already in its own chunks | Measured in the first build step |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Summary

> Completed: 2026-12-15

- DoveZ draws with three.js: a small scene layer (`render/gfx.ts`) replaces PixiJS's
  containers, sprites, strip meshes, labels and render targets; the backbuffer is a render
  target that is never cleared, presented through `@clove/three-kit`'s screen.
- `@clove/three-kit` gained the screen resolution for render targets and images without
  normals; `game-dovez` no longer depends on PixiJS or `@clove/pixi-kit`.
- Pictures equal to the PixiJS renderer within 0.002 % (Atlantis against the base with the
  copy fix), draw calls per drawn frame within +1, replays and hashes unchanged.
- WebGL 2 note in German, English and Russian; context released on leaving; mosaic tiles
  read back from the render target; `frames.json` rewritten for three.js and Chromium 1259.

## Evidence

Base commit: `0b26b28` (its `frames --save` pictures and `perf:render` counts, taken in a separate worktree on the same machine)

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 | `tests/architecture.test.ts` „game-dovez ohne Pixi“ › „kein Modul des Spiels importiert Pixi“, „das Paket des Spiels nennt weder pixi.js noch @clove/pixi-kit“ — passed | verified | 14f87b7 |
| AC-02 | `bun run frames --only=dovez --save` (Chromium 1259, all 14 hashes equal to `frames.json`) vs. the base pictures with `frames-compare.ts`: 0.000 % in 10 scenes, `dovez-station` 0.002 %; the three Atlantis scenes 0.000–0.002 % against the base with the copy fix of `## Decisions`, rebuilt from that one-line patch in a fresh worktree of `0b26b28` (identical to the earlier reference) — passed | verified | 5d79cc6 |
| AC-03 | `bun run test` (683 pass, 0 fail, level and death replays included), `bun run replays:cross` „Beide Engines treffen jeden Referenz-Hash“; nothing under `packages/game-dovez/test` or `src/sim` changed since `0b26b28` — passed | verified | 14f87b7 |
| AC-04 | `bun run budget` „Größenbudget eingehalten“: 306.5 KB gzip in 14 files, `index.html` 16.9 KB — passed | verified | 14f87b7 |
| AC-05 | `perf:render --only=dovez` at the default resolution, `--resolution=xbr` and `--resolution=hd` vs. the base on the same machine: draws per drawn frame at most +0.76 (`dovez-bonus`, HD 10.70 → 11.45) — passed | verified | 14f87b7 |
| AC-06 | `bun run smoke` „dovez-verlassen: fünfmal verlassen und wieder geöffnet“ — passed | verified | 9b9cc9b |
| AC-07 | `bun run smoke` „ohne-webgl2 dovez lang=de“, „… lang=en“, „… lang=ru“ — passed | verified | 14f87b7 |
| AC-08 | `pin:drive shoot --url='#/dovez?level=level1-1_skyfight&invincible=1&from=300' --tick=400`: `view.png` 1600 × 1200 with 12 726 colours — passed | verified | 14f87b7 |
| AC-09 | `bun run smoke` „offline-dovez: Hauptmenü mit 5 Einträgen“, „offline-dovez: Level zu sehen“ — passed | verified | 77aea03 |
| AC-10 | `bun run smoke` „dovez-mosaik: Kachel 100.0 % hell“, „dovez-intro: 95.0 % hell“, „dovez-cutscene: 86.3 % hell“, „dovez-love: 98.5 % hell“ — passed | verified | 77aea03 |

## Decisions

- 2026-12-15 (build): AC-10 corrected: there is no mosaic transition in the canvas, and
  logos, cut-scenes and the easter egg are HTML stages (they were moved out of the canvas
  before this spec). What the canvas feeds outside the levels is the mosaic snapshot, so
  AC-10 checks that instead; the HTML stage checks stay.
- 2026-12-15 (build): Reference for the Atlantis scenes (`dovez-atlantis`, `-int`, `-hd`)
  is the base commit with one fix applied, not its pictures as they were: under PixiJS the
  `Compositor` reused the sprites of `BltFast` copies and changed their texture frame in
  place, and PixiJS kept the old quad size, so the water rows were shifted by the wrong
  amount (PixiJS 8.23: `Texture.updateUvs()` emits no `update`, and a `Sprite` only
  follows `update` on dynamic textures, so the quad kept the size of its first frame).
  With fresh sprites per copy the PixiJS picture equals the three.js one within 0.002 %;
  the three.js renderer draws what the code describes, as `BltFast` copies 1:1. Every other
  scene is compared with the base pictures unchanged. The fix applied to the base for the
  reference pictures, in `packages/game-dovez/src/render/Compositor.ts` at `0b26b28`, in
  `copy()`: replace

  ```ts
  let s = this.copies[i];
  ```

  with

  ```ts
  let s: Sprite | undefined;
  ```

  so that every rectangle gets a new `Sprite` with a new `Texture` of its own frame
  (`git worktree add <dir> 0b26b28`, apply, `bun install`,
  `bun run frames --only=dovez-atlantis --save=<dir>`).
- 2026-12-15 (clarification): The level, the counting of draw calls and the checks of the
  canvas scenes outside levels are named; the hash rewrite is stated as a consequence of
  the renderer swap, not as an image change.
- 2026-12-15: Same net as `dove-threejs-renderer`: picture equal within 0.5 % / 8 of 255,
  draw calls per drawn frame, replays and level hashes unchanged.
