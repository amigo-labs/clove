---
status: implemented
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
  of its sprite: a quarter-circle profile up to 14 pixels from the edge, flat beyond, plus a
  little relief from the brightness so the painted details stay visible.
- **Body lighting** — inflated sprites are lit more strongly than the rest: the key light
  acts 2.6 times as strongly on them, they may fall down to 30 % brightness on the side away
  from it, and they get a highlight like the spheres of `dove-25d-lighting` (owner,
  2026-12-15: the first version showed „no difference"; the strong one was chosen).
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

- [x] AC-01 (state): While the graphics quality is High, an enemy or boss part is lit as an
      inflated body with body lighting: of two pixels of the same colour, one within 14
      pixels of the upper-left edge of its silhouette and one within 14 pixels of the
      lower-right edge, the upper-left one is drawn brighter, the lower-right one can be as
      dark as 30 %, and in the inside of a body wider than 28 pixels the surface faces the
      viewer.
- [x] AC-02 (always): Only the enemy atlases are inflated; every other image keeps the
      relief of `dove-25d-lighting`.
- [x] AC-03 (always): How round a body is depends on its outline, not on its colours: two
      sprites of the same outline, one dark and one light, get the same normals apart from
      the relief share.
- [x] AC-04 (state): While the graphics quality is Low or the view is flat, the enemies look
      exactly as without this spec.
- [x] AC-05 (always): DOVE's golden replays and their hashes are unchanged.
- [x] AC-06 (always): The built site passes `bun run budget` with the limits in force.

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
| A 14-pixel profile with body lighting reads as rounded on enemies of 20–80 pixels | Prototype pictures of 2026-12-15 (original, medium, strong); the owner asked for more than the first | Too bulgy on small enemies; the numbers are constants |
| Computing the normals at load time is fast enough | Two passes of a chamfer distance over an atlas of at most a few hundred thousand pixels | A visible pause at level start on slow devices; then it moves to a worker |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Summary

> Completed: 2026-12-15

- The enemy atlases `image/feinde<n>` get inflated normals at load time: a chamfer distance
  to the silhouette's outline, a 14-pixel quarter-circle profile and a small brightness relief.
- Enemies and bosses are drawn with body lighting on High: 2.6 times the key light, down to
  30 % on the far side, and a highlight.
- Low and the flat view are unchanged; replays and the size budget are unaffected.

## Evidence

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 | `packages/three-kit/test/normals.test.ts` „oben links am Rand heller als unten rechts am Rand, dort bis 30 % dunkel“, „innen, mehr als 14 Pixel vom Rand, zeigt die Fläche zum Betrachter“ (default 14-px profile, `shapeFactor("body")`); smoke „licht“ „Körper: zum Licht heller als Relief, abgewandt bis 30 %“ and „Shader = shapeFactor“ (real shader within 2/255); `packages/game-dove/test/view25d.test.ts` „Schüsse beider Seiten und Extras sind Kugeln, Gegner und Bosse Körper, sonst Relief“ — passed (spec-check 2026-12-15) | verified | ffd8416 |
| AC-02 | `packages/game-dove/test/enemies3d.test.ts` „die Gegner-Atlanten aller Level werden aufgeblasen, alles andere bleibt Relief“ — passed | verified | a6aef7d |
| AC-03 | `packages/three-kit/test/normals.test.ts` „die Rundung hängt an der Form, nicht an der Helligkeit“ — passed | verified | ffd8416 |
| AC-04 | `bun run frames --only=dove-` at `0b26b28`: all 20 hashes equal `frames.json`; `dove-…-flat`, `dove-1-low` and `dove-1-auto` equal the hashes of the reference commit `d324c23` (before this spec) | verified | — |
| AC-05 | `packages/game-dove/test/replay.test.ts` „reproduziert jeden Kontroll-Hash bit-identisch“ (3 replays) and `bun run replays:cross` — passed; nothing under `test/replays/` changed | verified | — |
| AC-06 | gate `bun run budget` after `bun run smoke` — green: 487.4 KB gzip in total, largest file 118.85 KB | verified | — |

## Decisions

- 2026-12-15 (revision): Stronger: 14-pixel profile and body lighting (owner: „I really
  don't see a difference, can it be better?").
- 2026-12-15: Derived bodies instead of 3D models (owner); real models remain a later
  option with its own spec and a rights decision.
