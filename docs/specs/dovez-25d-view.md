---
status: todo
created: 2026-12-15
size: L
design: [Renderer three.js (M9), Optional modernizations — Display, Rendering]
games: [dovez]
milestone: M9
---

# DoveZ in 2.5D: the same view, a world with depth, light and bodies

## Context

Step 4 of the renderer migration (design spec, „Renderer three.js *(M9)*"; spec index,
„Renderer migration"). DOVE shows its levels in 2.5D: the perspective is identical to the
flat view, the borders are extruded backwards, the background lies deeper and takes the
shadows, shots and collectibles are lit as spheres, enemies as inflated bodies, all under
a key light and the light of explosions, with the shell's „Graphics" setting
(`dove-25d-view`, `dove-25d-lighting`, `dove-inflated-enemies`). On 2026-12-15 the owner
asked for DoveZ „the same way" once it draws with three.js (`dovez-threejs-renderer`).

DoveZ draws everything but its HUD into a backbuffer that is never cleared, with veils,
captures and copies between the layers (`dovez-threejs-renderer`). The 2.5D view therefore
works inside that backbuffer: the sides and shadows are drawn as projected copies of the
layers, and the lighting is part of the sprite shader. The simulation stays
two-dimensional and unchanged.

## Definitions

- **Playfield** — the top 800 × 550 of DoveZ's 800 × 600 picture; the original HUD is the
  bottom 50 rows.
- **Camera** — a perspective camera straight in front of the playfield centre (400, 275)
  with a vertical field of view of 30°, at the distance at which the playfield plane fills
  the playfield exactly (as in `dove-25d-view`). A point at depth z (negative = behind the
  plane) appears at `centre + (p − centre) · d / (d − z)`.
- **Borders** — the landscape layer with collision (layer 3, `TERRAIN_LAYER`): the only
  sprites with extruded sides.
- **Extruded sides** — as in `dove-25d-view`: 8 copies of a border sprite's silhouette, 4
  playfield pixels apart (32 deep), 85 % down to 40 % of its colour, projected by the
  camera, drawn behind all faces of the playfield plane and in front of the background.
- **Background** — the environment background (`env:bg`) and the parallax layers 0, 1, 2
  and 5 with their animations: drawn unchanged; they are the surface the shadows fall on.
- **Solid sprites** — ship, drones and force, enemies and bosses, enemy shots, player
  shots, power-ups and extras, and the borders.
- **Shadow** — as in `dove-25d-lighting`: a black copy of a solid sprite's silhouette at
  45 % opacity on a plane 40 pixels behind the playfield, offset 6 right and 8 down.
- **Spheres** — the player's shots, the enemy shots and the power-ups/extras: lit as balls
  filling their rectangles, with a highlight (as in `dove-25d-lighting` AC-13).
- **Bodies** — enemies and bosses: inflated normals from their silhouettes and body
  lighting (as in `dove-inflated-enemies`).
- **Relief** — every other lit sprite (ship, drones, borders, layer 6): normals from
  brightness (as in `dove-25d-lighting`).
- **Unlit** — the background, the environment strips (water, weather, beam, nova,
  overlays), the original HUD, the ticker and hint texts.
- **Light** — the key light from the upper left (as in DOVE) and point lights at the 8
  newest large explosion particles, linear to 120 pixels.
- **Graphics quality**, **flat view** — the shell setting „Graphics" (Auto, Low, High) and
  the debug URL option `view=flat`, as for DOVE.

## Scope

### In scope

- Extruded borders, shadows, lighting (relief, spheres, bodies, key and point lights) in
  DoveZ's levels on High; nothing of it on Low or with `view=flat`.
- DoveZ following the „Graphics" setting live, as DOVE does.
- `frames` scenes for DoveZ in both views and on Low.

### Out of scope

- A tilted or following camera — because the owner rejected it for DOVE („the perspective
  should be identical").
- 3D models — because there are only the original sprites.
- Lighting the environment effects (water, weather, beam, nova) — because they are light
  and veils themselves; lighting them would double them.
- Changes to the simulation, replays or level hashes — because the view only reads.

## Acceptance criteria

- [ ] AC-01 (always): Every point of the playfield plane is drawn at the same position as
      in the flat view (the faces, the background and the pointer target are unchanged).
- [ ] AC-02 (state): While the graphics quality is High and `view=flat` is not set, the
      border sprites have extruded sides as defined: a point 32 pixels behind a border
      sprite at the left or right edge of the playfield is drawn at least 5 pixels nearer
      the playfield centre, and the sides are drawn after the background and before every
      face; no other layer has sides.
- [ ] AC-03 (state): While the graphics quality is High, every solid sprite casts exactly
      one shadow as defined, drawn after the background and before the sides and faces.
- [ ] AC-04 (state): While the graphics quality is High, sprites are lit as defined: the
      layers named as spheres, bodies, relief and unlit get exactly that shape; the lit
      shader is the one of `@clove/three-kit` (`shapeFactor` holds for every shape); the
      enemy pages get inflated normals.
- [ ] AC-05 (event): When a large explosion particle appears, then the 8 newest of them
      are point lights for as long as they live, the newest first; the other light places
      are off.
- [ ] AC-06 (state): While the graphics quality is Low, or `view=flat` is set, DoveZ draws
      exactly as `dovez-threejs-renderer` does: the `frames` pictures of the DoveZ scenes
      differ from that spec's last commit in at most 0.5 % of the pixels by more than 8/255.
- [ ] AC-07 (state, local: pinned Chromium): While the graphics quality is High and
      `view=flat` is not set, every DoveZ level scene of `frames` differs from the same
      scene with `view=flat` in at least 1 % of the pixels.
- [ ] AC-08 (event): When the player changes „Graphics" during a level, then the next
      drawn frame follows it, without a restart and without a change to the simulation.
- [ ] AC-09 (always): DoveZ's golden replays, level and death hashes are unchanged.
- [ ] AC-10 (always, local: pinned Chromium): In every DoveZ scene of `perf:render`, the
      draw calls per drawn frame on High are at most 8 more than with `view=flat`, and on
      Low at most one more.
- [ ] AC-11 (always): The built site passes `bun run budget` with the limits in force.
- [ ] AC-12 (always, local: pinned Chromium): The original HUD is the same in both views:
      in the `frames` scene with the original HUD, the bottom 50 rows differ between the
      views in at most 0.5 % of their pixels.

## Technical notes

- `render/gfx.ts` gets what the 2.5D view needs inside the backbuffer: a node that draws a
  container again with a projection (scale about the centre), an offset, a brightness and
  an opacity (sides and shadows); a shape per container; and a lit variant of the sprite
  shader with colour and normal textures in pairs. The light formula comes from
  `@clove/three-kit` (its GLSL and `shapeFactor`), so DOVE and DoveZ light alike.
- The plan of the `Compositor` gets the shadows and sides right after the last background
  layer (`anim5`).
- Normal maps: relief for every page, inflated additionally for the pages that hold
  enemies (both styles on one page; a layer picks its style).
- The camera distance follows from the playfield (800 × 550, 30°), as `DOVE_DEPTH` does for
  DOVE (`depthScale`, `cameraDistance` in `@clove/three-kit`).

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A veil (background 3) keeps old frames | Sides and shadows are part of the frame they were drawn in, like everything else |
| Water distortion (`BltFast` copies) | Copies move the lit picture, sides and shadows included |
| Resolution HD | Sides, shadows and light at the canvas resolution; the backbuffer follows it |
| Many explosions (boss death) | At most 8 point lights, the newest win |
| „Graphics" changes during pause | The paused picture stays; the next drawn frame follows |
| Reduced motion | No change: lights and shadows do not move the picture |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| Layer 3 is what reads as „the borders" in DoveZ | It is the landscape with collision, as DOVE's walls and objects | Some levels put walls in other layers; then the list of bordered layers grows |
| The large explosion particles stand in for DOVE's explosions | DoveZ's explosions are particle bursts (`addExplosion` → `addBig`) | Too many or too faint lights; then a filter by size |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Evidence

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 |      | open   |        |
| AC-02 |      | open   |        |
| AC-03 |      | open   |        |
| AC-04 |      | open   |        |
| AC-05 |      | open   |        |
| AC-06 |      | open   |        |
| AC-07 |      | open   |        |
| AC-08 |      | open   |        |
| AC-09 |      | open   |        |
| AC-10 |      | open   |        |
| AC-11 |      | open   |        |
| AC-12 |      | open   |        |

## Decisions

- 2026-12-15: Written after the owner's request to do DoveZ „the same way" as DOVE: one
  spec for view, lighting and bodies, because DoveZ reuses all three DOVE decisions and
  the work lies in fitting them into the backbuffer.
