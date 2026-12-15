---
status: implemented
created: 2026-12-14
size: L
design: [Renderer three.js (M9), Optional modernizations — Display, Launcher shell, Rendering]
games: [dove]
milestone: M9
---

# DOVE in 2.5D: the same view, a world with depth

## Context

The owner decided on 2026-12-14 that both games are shown as a 2.5D world and that this
view is the only one for players (design spec, „Renderer three.js *(M9)*"). The first step
of the migration, `dove-threejs-renderer`, made DOVE draw with three.js in a flat view whose
picture equals the PixiJS one.

A first prototype of this spec tilted the camera by 6° and let it follow the ship. The
owner rejected it on 2026-12-14: it „looks like looking at a wall at an angle"; „the
perspective should be identical, but the world should get depth". This revision follows
that: the camera stays exactly where the flat view puts it, and depth comes from the world
itself — the borders of the playfield (landscape objects and walls) are extruded
backwards, so that their sides show on the side towards the playfield centre, and the
background layers lie deeper (where the shadows of `dove-25d-lighting` fall), yet appear
unchanged. Light, shadow and
the „Graphics" quality setting follow in `dove-25d-lighting`, on top of this.

The simulation stays two-dimensional. Collision, bounds and the pointer target are computed
in playfield pixels, and because the playfield plane is drawn exactly as in the flat view,
a pixel of the picture still is the playfield pixel under it.

The flat view stays reachable for debugging only: the comparison with frames of the
original (`original-reference-frames`) and verification pins need a picture without the
extruded sides.

## Definitions

- **Logical picture** — DOVE's 640 × 480 picture before the shell scales it; positions and
  sizes in this spec are in its pixels. The playfield is its top 640 × 410, the original HUD
  its bottom 70 rows.
- **Playfield sprites** — everything the simulation moves or collides with: ship, flame,
  extras, landscape tiles and objects, meteors, enemies, boss and its beams, shots of both
  sides, laser, options, beam, explosions, bands and wind streaks. Not included: the sparks
  (particles) and the texts in the field.
- **Background layers** — the background picture or the starfield (both star groups) and
  the decoration sprites (`deco`).
- **Flat view** — the orthographic view of `dove-threejs-renderer`.
- **Border sprites** — the landscape objects and the wall tiles (`objects`, `tiles`): the
  only playfield sprites with depth (owner, 2026-12-15: „only the borders should have
  depth").
- **Extruded sides** — copies of a border sprite's silhouette behind its face, 8 of
  them, 4 playfield pixels apart (32 deep), darker the deeper (85 % down to 40 % of the
  sprite's colour); seen through the camera of the flat view's framing (vertical field of
  view 30°), they show beside the face on the side towards the playfield centre
  (320, 205), the vanishing point.
- **Graphics quality** — the setting „Graphics" of `dove-25d-lighting` (Auto, Low, High).
  On Low there are no extruded sides.
- **Reference commit** — the last commit of `dove-threejs-renderer`, named by its hash in
  `## Evidence`; its `frames --save` pictures are the flat reference.

## Scope

### In scope

- The 2.5D view of DOVE's levels: border sprites with extruded sides, background layers
  at depth, sparks and field texts flat on the playfield plane, original HUD flat below.
- The flat view as a debug URL option `view=flat`.
- `frames` in both views; pins re-shot in the view they were taken in.

### Out of scope

- Light, shadow and the „Graphics" setting — because they are `dove-25d-lighting`.
- A tilted or following camera — because the owner rejected it („the perspective should be
  identical").
- DoveZ — because it is `dovez-threejs-renderer` and `dovez-25d-view`.
- A player setting for the flat view — because the owner decided 2.5D is the only view for
  players.
- Changes to the simulation, replays or level hashes — because the view only reads the world.
- 3D models — because there are only the original sprites; all depth is built from them.

## Acceptance criteria

- [x] AC-01 (always): Every point of the playfield plane is drawn at the same position of
      the logical picture as in the flat view (within 0.01 pixel), and so is every point of
      the background layers; so the fronts of the playfield sprites, the stars and the
      background picture stand exactly where the flat view draws them.
- [x] AC-02 (state): While the graphics quality is not Low, every border sprite has
      extruded sides as defined: a point 32 playfield pixels behind a sprite at the left or
      right edge of the playfield is drawn at least 5 pixels nearer the playfield centre
      than the sprite's face, and the sides are drawn behind all faces of the playfield
      plane and in front of all background layers.
- [x] AC-03 (always): No other playfield sprite has extruded sides: ship, flame, extras,
      meteors, enemies, boss, shots of both sides, laser, options, beam, explosions, bands,
      wind streaks, sparks and the texts in the field stay flat on the playfield plane.
- [x] AC-04 (event): When the player points at a position of the logical picture, then the
      pointer target the game receives is the same as in the flat view.
- [x] AC-05 (option, local: pinned Chromium): Where the URL option `view=flat` is set, DOVE
      draws the flat view: the `frames --save` pictures of the DOVE scenes run with
      `view=flat` differ from those of the reference commit in at most 0.5 % of the pixels
      by more than 8/255.
- [x] AC-06 (state, local: pinned Chromium): While the graphics quality is not Low and
      `view=flat` is not set, every DOVE scene of `frames` differs from the same scene with
      `view=flat` in at least 1 % of the pixels (the extruded sides are visible).
- [x] AC-07 (always, local: pinned Chromium): The original HUD (setting „HUD: original") is
      the same in both views: in the `frames` scene with the original HUD, the bottom 14 %
      of the picture differs between the views in at most 0.5 % of its pixels.
- [x] AC-08 (always): DOVE's golden replays and their hashes are unchanged.
- [x] AC-09 (always): The built site passes `bun run budget` with the limits in force when
      this spec is built (120 KB gzip per file, 500 KB gzip in total).
- [x] AC-10 (always, local: pinned Chromium): The extruded sides cost at most one draw call:
      in every DOVE scene of `bun run perf:render` at the default resolution with graphics
      quality High, the draw calls per drawn frame are at most one more than with
      `view=flat`.
- ~~AC-11 (always): budget~~ dropped: the revision reordered the criteria; the budget is
  AC-09 now.

## Technical notes

- Depths: decoration 60, front stars 150, back stars and background picture 300 playfield
  pixels behind the plane; the sides reach 32 deep, so they are always in front of them.
- The camera is a perspective camera straight in front of the playfield centre, at the
  distance at which the playfield plane exactly fills the playfield rectangle (vertical
  field of view 30°), with a view offset so that the playfield fills the top 410 rows of the
  480-row picture. Background layers at depth z are scaled by (d − z) / d about the
  playfield centre, d being that distance, so that they appear unchanged.
- The sprite batch takes a depth, a scale and a brightness per layer; the extruded sides are
  the two border layers added again behind the plane, 8 times.
- `frames` gets the 2.5D pictures under the existing scene names and the flat ones as
  additional scenes `dove-…-flat` (`view=flat`), so both are guarded.
- The bitmap-font rule holds: field texts and the original HUD use the bitmap font as before.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A sprite in the exact centre of the playfield (320, 205) | No side shows (the sides lie straight behind the face) |
| Two sprites overlap | Both faces are drawn over all sides; faces keep the flat view's order |
| The level shakes (big kill) | The playfield sprites, their sides and the background layers shake together, as the whole field does today |
| `hudMode = modern` cuts the view to the playfield (`setView`) | Sides that reach below row 410 are cut with the field, as everything else |
| Resolution `original` or `xbr` | The 2.5D picture is drawn at 640 × 480 and upscaled as today; `hd` draws it at the canvas resolution |
| A pin is taken without `view=flat` | Its picture is the 2.5D one; its positions are playfield positions as before |
| A pin taken in one view is re-shot | The pin records its URL options, `view=flat` included, and `pin:drive reshoot` uses them, so it re-shoots the same view |
| Reduced motion | Nothing changes: the view does not move in 2.5D either |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| 32 pixels of depth and a 30° field of view give visible but not dominant sides (about 7 pixels at the field edge, none in the centre) | Prototype pictures of 2026-12-14, shown to the owner | If the sides read too strong or too weak, the numbers change in a revision |
| Resolution `original` keeps its meaning in 2.5D (draw at 640 × 480, upscale) | It is the setting for the pixel look; the owner kept the resolution setting | — |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Summary

> Completed: 2026-12-15

- DOVE's levels are drawn through a straight perspective camera that keeps every point of the
  playfield plane on its flat-view pixel; background picture, stars and decoration lie
  deeper and are scaled so they appear unchanged.
- Only the borders (landscape objects and wall tiles) are extruded: 8 darker copies 4 to 32
  pixels behind the face, showing towards the playfield centre; everything else stays flat.
- `view=flat` keeps the flat view for debugging and pins (pixel-identical to the reference
  commit); `frames` guards both views, pin re-shoots keep the view.
- No change to the simulation, the pointer target, the draw calls or the budget.

## Evidence

Reference commit: `d324c23` (its pictures: `frames --save` of the identical DOVE code at `2a26f54`, taken by its `spec-check`)

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 | `packages/three-kit/test/depth.test.ts` „jeder Punkt der Spielfeldebene liegt auf demselben Bildpunkt wie flach“, „hintere Ebenen erscheinen … unverändert“ (red before: the old camera API); `packages/game-dove/test/view25d.test.ts` „hintere Ebenen zuerst, in der Tiefe und so vergrößert, dass sie gleich erscheinen“ (the four background layers by name, scale = `depthScale(z)` about the playfield centre (320, 205), corners land on the flat position through `PlayfieldView.toPicture` within 0.01 px); spec-check 2026-12-15: all named tests passed at `f6a70bc` | verified | 78aa033 |
| AC-02 | `packages/three-kit/test/depth.test.ts` „dahinter liegende Punkte rücken zur Bildmitte“; `packages/game-dove/test/view25d.test.ts` „Seiten haben nur die Begrenzungen: Landschaftsobjekte und Wände“ (the layers `objects` and `tiles` by name, each at z −32…−4), „8 Schichten je Sprite-Ebene, hinten zuerst und dunkler …“ (sides after the background layers, faces last); spec-check 2026-12-15: passed at `f6a70bc` | verified | 78aa033 |
| AC-03 | `view25d.test.ts` „Seiten haben nur die Begrenzungen …“ (no other layer has sides), „alle übrigen Spielfeld-Sprites, Funken und Texte liegen flach auf der Spielfeldebene“ (each named layer, the sparks and the texts drawn once in colour, at z 0, scale 1); spec-check 2026-12-15: passed at `f6a70bc` | verified | 864d937 |
| AC-04 | `view25d.test.ts` „das Ziel ist der Spielfeldpunkt unter dem Zeiger, wie in der flachen Ansicht“ (through `DoveInput`, back through `PlayfieldView.toPicture`, < 0.01 px); spec-check 2026-12-15: passed at `f6a70bc` | verified | 864d937 |
| AC-05 | `frames --only=dove- --save` now vs. the reference pictures, `frames-compare.ts --suffix=-flat`: all 9 scenes 0.000 %; spec-check 2026-12-15: `bun run frames --only=dove-` at `0b26b28` (renderer unchanged to `f6a70bc`): all 20 hashes equal `frames.json`, every `-flat` hash equals the `dove-*` hash of `d324c23` | verified | 4b41c1e |
| AC-06 | `frames-compare.ts` 2.5D (Graphics High) vs. `-flat` per scene: 11.6 % (dove-11) to 20.7 % (dove-1-hd) — sides of the borders plus the lighting of `dove-25d-lighting` and `dove-inflated-enemies`; spec-check 2026-12-15: re-measured on the `0b26b28` pictures, 11.579 % to 20.699 % | verified | 8addcf4 |
| AC-07 | `frames-compare.ts --only=dove-1-hud --suffix=-flat --bottom=0.14`: 0.000 %; spec-check 2026-12-15: re-measured, 0.000 % | verified | 8addcf4 |
| AC-08 | `bun test packages/game-dove` (golden replays), 488 pass; nothing under `test/replays/` changed; spec-check 2026-12-15: `replay.test.ts` „reproduziert jeden Kontroll-Hash bit-identisch“ and `bun run replays:cross` green at `f6a70bc` | verified | a8b1011 |
| AC-09 | `bun run build && bun run budget`: 487.4 KB gzip, every file under 120 KB (largest 118.9 KB); spec-check 2026-12-15: gate `budget` green at `f6a70bc`, 487.4 KB | verified | a8b1011 |
| AC-10 | `perf:render --only=dove-` (Graphics High) at `47d05c9` vs. the reference measurement (flat, same machine): draws per drawn frame 2.0 / 2.0 / 2.0 against 2 / 2 / 2; spec-check 2026-12-15: re-measured at `0b26b28`, 2.000 draws per drawn frame in all three scenes | verified | a8b1011 |
| AC-11 | —    | dropped |        |

## Decisions

- 2026-12-14: 2.5D is the only view for players; the flat view is a debug URL option
  (owner, design spec).
- 2026-12-14 (revision): The tilted, following camera of the first version is dropped; the
  perspective stays identical and the depth comes from extruded sprites and deeper
  background layers (owner, after the first prototype pictures). AC-01 to AC-10 were
  rewritten in place (none was built before), AC-11 dropped.
- 2026-12-15 (build): `frames.json` holds the 2.5D pictures under the scene names and the
  flat ones as `…-flat`; the browser scripts got `FRAMES_PORT` so that a second worktree
  can run them side by side.
- 2026-12-15 (build): `pin:drive reshoot` kept `view=flat` only for pins started with the
  URL option `level`; `reshotOf` now lives in `packages/shell/scripts/pinShot.ts` and keeps
  the view for menu-started pins too (`packages/shell/test/pin.test.ts`, red before the fix).
- 2026-12-15 (build): The DOVE pointer needs no mapping: AC-01 makes every pixel of the
  picture show the playfield pixel under it, as in the flat view.
- 2026-12-14: The „Graphics" quality setting lives in `dove-25d-lighting`; Low there also
  switches the extruded sides off.
- 2026-12-15 (revision): Only the border sprites (landscape objects and wall tiles) have
  extruded sides; ship, enemies, shots, extras and the rest stay flat (owner: „only the
  borders should have depth, shots should be spheres, the collectibles spheres too"; the
  spheres are lighting and belong to `dove-25d-lighting`). AC-02, AC-03 and AC-06 reworded
  and reopened.
