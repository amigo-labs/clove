---
status: todo
created: 2026-12-14
size: L
design: [Renderer three.js (M9), Optional modernizations — Display, Launcher shell, Rendering]
games: [dove]
milestone: M9
---

# DOVE in 2.5D: depth, parallax and the following camera

## Context

The owner decided on 2026-12-14 that both games are shown as a 2.5D world and that this
view is the only one for players (design spec, „Renderer three.js *(M9)*"). The first step
of the migration, `dove-threejs-renderer`, made DOVE draw with three.js in a flat view whose
picture equals the PixiJS one. This spec gives DOVE its depth: the playfield becomes a plane
in space, the layers behind it lie deeper and move with parallax, and a slightly tilted
camera follows the player. Light, shadow, extruded sprites and the „Graphics" quality
setting follow in `dove-25d-lighting`, on top of this.

The simulation stays two-dimensional. Collision, bounds and the pointer target are computed
in playfield pixels; the view only changes where those pixels appear on screen.

The flat view stays reachable for debugging only: the comparison with frames of the
original (`original-reference-frames`) and verification pins need a picture whose pixels
are playfield pixels.

## Definitions

- **Logical picture** — DOVE's 640 × 480 picture before the shell scales it; all positions
  and sizes in this spec are in its pixels. The playfield is its top 640 × 410, the
  original HUD its bottom 70 rows.
- **Playfield plane** — the plane on which everything the simulation moves or collides
  with is drawn: ship, flame, extras, landscape tiles and objects, meteors, enemies, boss
  and its beams, shots of both sides, laser, options, beam, explosions, sparks, bands and
  wind streaks, and the texts in the field.
- **Background layers** — the background picture or the starfield (both star groups) and
  the decoration sprites (`deco`); they lie behind the playfield plane, the farther the
  slower they move.
- **Flat view** — the orthographic view of `dove-threejs-renderer`: one playfield pixel is
  one pixel of the logical picture.
- **Rest pose** — the camera looks at the centre of the playfield from a point 6° below
  the plane's normal (the top of the field recedes slightly), with a vertical field of view
  of 30°, at the smallest distance at which the whole playfield fits into the playfield
  rectangle of the logical picture in every pose the follow angles allow (rest pose and
  each axis turned by up to ±3°).
- **Follow angle** — per axis, 3° × the ship's offset from the playfield centre divided by
  half the playfield's extent on that axis, clamped to ±3°. On top of the rest pose the
  camera orbits the playfield centre, still looking at it: the horizontal angle about the
  vertical axis, moving the camera towards the ship's side (ship right → camera right), the
  vertical angle about the horizontal axis, moving it towards the ship's side (ship low →
  camera lower).
- **Reference commit** — the last commit of `dove-threejs-renderer`, named by its hash in
  `## Evidence`; its `frames --save` pictures are the flat reference.

## Scope

### In scope

- The perspective view of DOVE's levels: playfield plane, background layers at depth,
  parallax, rest pose, following camera, original HUD drawn flat below the field.
- The flat view as a debug URL option `view=flat`.
- Pointer input that still points at the playfield pixel under the cursor.
- `frames` and pins in both views.

### Out of scope

- Light, shadow, extruded sprites and the „Graphics" setting — because they are
  `dove-25d-lighting`.
- DoveZ — because it is `dovez-threejs-renderer` and `dovez-25d-view`.
- A player setting for the flat view — because the owner decided 2.5D is the only view for
  players.
- Changes to the simulation, replays or level hashes — because the view only reads the world.
- 3D models — because there are only the original sprites; all depth is built from them.

## Acceptance criteria

- [ ] AC-01 (always): DOVE draws its levels in perspective with the background layers
      behind the playfield plane: when the camera turns from the rest pose to the follow
      angles of a ship at a playfield corner, the point of a background layer behind the
      playfield centre moves in the logical picture by at least 2 pixels more or less than
      the playfield centre itself does (parallax).
- [ ] AC-02 (always): In every camera pose the rest pose and the follow angles allow, the
      four corners of the playfield plane lie inside the playfield rectangle of the logical
      picture, and the playfield plane spans at least 90 % of its width.
- [ ] AC-03 (state): While the ship stays at one position, the camera settles on the rest
      pose turned by that position's follow angles: within 0.5 s it covers at least 90 % of
      the way, and it never turns by more than 3° per axis from the rest pose.
- [ ] AC-04 (state): While there is no ship to follow (dead, before respawn) the camera
      settles on the rest pose the same way; while the level is paused or an HTML screen
      covers it, the picture stands still.
- [ ] AC-05 (state): While reduced motion is on (shell setting „Motion" or the system's
      wish), the camera stays in the rest pose for every ship position, also when the
      setting changes during a level (it then settles as in AC-03).
- [ ] AC-06 (event): When the player points at a position of the logical picture where
      the playfield plane is drawn, then the pointer target the game receives is the
      playfield position drawn there, within 1 playfield pixel; at any other position the
      target is that ray's point on the playfield plane, clamped to the playfield as today.
- [ ] AC-07 (option, local: pinned Chromium): Where the URL option `view=flat` is set,
      DOVE draws the flat view: the `frames --save` pictures of the DOVE scenes run with
      `view=flat` differ from those of the reference commit in at most 0.5 % of the pixels
      by more than 8/255.
- [ ] AC-08 (always, local: pinned Chromium): Without `view=flat`, every DOVE scene of
      `frames` differs from the same scene with `view=flat` in more than 5 % of the pixels.
- [ ] AC-09 (always): The original HUD (setting „HUD: original") is drawn flat at its place
      in the logical picture, rows 410–479, identical to the flat view's HUD.
- [ ] AC-10 (always): DOVE's golden replays and their hashes are unchanged.
- [ ] AC-11 (always): The built site passes `bun run budget` with the limits in force when
      this spec is built (120 KB gzip per file, 500 KB gzip in total).

## Technical notes

- The camera pose and the projection are pure functions of ship position, settings and
  elapsed ticks in `@clove/three-kit` (or DOVE's renderer), so that unit tests check AC-01
  to AC-06 without a browser. Easing runs per tick, like everything that moves.
- The pointer target is computed by casting the pointer's ray onto the playfield plane.
- The background layers are scaled with their depth so that they still cover the
  playfield rectangle in every camera pose; the horizontally wrapping background picture
  repeats as today.
- `frames` gets the 2.5D pictures under the existing scene names and the flat ones as
  additional scenes `dove-…-flat` (`view=flat`), so both are guarded.
- The bitmap-font rule holds: texts in the field are sprites on the playfield plane, the
  original HUD uses the bitmap font as before.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| The ship dies and respawns at the left edge | The camera eases back to the rest pose and then towards the new position (AC-03, AC-04); it never jumps |
| The player changes „Motion" in a level | The camera eases to the rest pose and stays there (AC-05) |
| `hudMode = modern` cuts the view to the playfield (`setView`) | Nothing changes for the field: the perspective is computed for the playfield rectangle anyway |
| The canvas is resized, rotated or the scale mode changes in a level | The logical picture is the same; only the shell's scaling changes, as today |
| Resolution `original` or `xbr` | The perspective picture is drawn at 640 × 480 and upscaled as today; `hd` draws it at the canvas resolution |
| The pointer is over the HUD rows or outside the playfield | The target is clamped to the playfield as today |
| A pin is taken without `view=flat` | Its picture is the 2.5D one; its positions are playfield positions as before |
| The level shakes (big kill) | Playfield plane and background layers shake together, as the whole field does today; the camera itself does not shake |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| 6° rest tilt and 3° follow read as depth without hurting readability | The owner asked for a fixed, slightly tilted camera that follows by „a few degrees" | If it reads too weak or too strong, the numbers change in a revision |
| Resolution `original` keeps its meaning in 2.5D (draw at 640 × 480, upscale) | It is the setting for the pixel look; the owner kept the resolution setting | — |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Evidence

Reference commit: —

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

## Decisions

- 2026-12-14: 2.5D is the only view for players; the flat view is a debug URL option
  (owner, design spec).
- 2026-12-14: The „Graphics" quality setting moves to `dove-25d-lighting`, because in this
  spec it would have nothing to switch.
