---
status: todo
created: 2026-12-15
size: S
design: [Renderer three.js (M9)]
games: [dove]
milestone: M9
---

# DOVE in 2.5D: enemies as inflated bodies

## Context

`dove-25d-lighting` lights DOVE's playfield with a key light and point lights; most
sprites get a relief from their brightness. The owner asked on 2026-12-15 whether the
enemies could become 3D objects. Of the two ways offered — bodies derived from the original
sprites at runtime, or real 3D models per enemy type — the owner chose the first for now
(„make the inflated version — we can still rebuild it if it does not fit"). Real models stay
possible later; they would need new assets and a decision on the rights to them.

An inflated enemy is lit as if its silhouette were a body with a round profile: its surface
rises from the outline towards the inside, so light falls on it like on a rounded hull. The
camera, the picture of the flat view, the simulation and the assets stay as they are.

## Definitions

- **Enemy atlases** — the images `image/feinde<n>` of each level; they hold the enemies and
  the boss parts.
- **Inflated** — normals from the distance of each opaque pixel (alpha ≥ 32) to the outline
  of its sprite: a quarter-circle profile up to 8 pixels from the edge, flat beyond, plus a
  little relief from the brightness so the painted details stay visible.
- **Graphics quality**, **key light** — as in `dove-25d-lighting`.

## Scope

### In scope

- Inflated normals for the enemy atlases, computed when they load.
- Their lighting on High; nothing on Low and in the flat view.

### Out of scope

- Real 3D models per enemy type — because the owner chose the derived bodies first; models
  would need new assets, a place for them and the authors' permission.
- Inflating other sprites (ship, landscape, extras) — because the owner asked for the
  enemies; borders already have depth (`dove-25d-view`) and shots and extras are spheres
  (`dove-25d-lighting`).
- Silhouettes from several sprites that touch in the atlas — because the atlases keep
  transparent space between sprites; a touching pair would be inflated as one body.

## Acceptance criteria

- [ ] AC-01 (state): While the graphics quality is High, an enemy or boss part is lit as an
      inflated body: of two pixels of the same colour, one within 8 pixels of the upper-left
      edge of its silhouette and one within 8 pixels of the lower-right edge, the upper-left
      one is drawn brighter, and in the inside of a body wider than 16 pixels the surface
      faces the viewer.
- [ ] AC-02 (always): Only the enemy atlases are inflated; every other image keeps the
      relief of `dove-25d-lighting`.
- [ ] AC-03 (always): How round a body is depends on its outline, not on its colours: two
      sprites of the same outline, one dark and one light, get the same normals apart from
      the relief share.
- [ ] AC-04 (state): While the graphics quality is Low or the view is flat, the enemies look
      exactly as without this spec.
- [ ] AC-05 (always): DOVE's golden replays and their hashes are unchanged.
- [ ] AC-06 (always): The built site passes `bun run budget` with the limits in force.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A thin part (antenna, 1–2 pixels wide) | Barely rises; lit almost flat |
| An enemy frame touches the edge of the atlas | The atlas edge counts as outline |
| Semi-transparent outline pixels (alpha < 32) | Count as outside; they keep their colour and get the edge normal |
| The browser has no 2D canvas for reading the atlas | No normals; the enemies are lit flat, as `dove-25d-lighting` already does for any image without normals |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| An 8-pixel profile reads as rounded on enemies of 20–80 pixels | Prototype pictures of 2026-12-15, shown to the owner | Too flat or too bulgy on some enemies; one number to change |
| Computing the normals at load time is fast enough | Two passes of a chamfer distance over an atlas of at most a few hundred thousand pixels | A visible pause at level start on slow devices; then it moves to a worker |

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

## Decisions

- 2026-12-15: Derived bodies instead of 3D models (owner); real models remain a later
  option with its own spec and a rights decision.
