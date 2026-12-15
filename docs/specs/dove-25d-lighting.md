---
status: implemented
created: 2026-12-14
size: L
design: [Renderer three.js (M9), Optional modernizations — Display, Launcher shell]
games: [dove, shell]
milestone: M9
---

# DOVE in 2.5D: light, shadow and the „Graphics" setting

## Context

`dove-25d-view` keeps DOVE's perspective exactly as it is and gives the world depth:
extruded borders (landscape objects and walls) whose sides show on the side towards the
playfield centre, and background layers lying deeper. The owner's 2.5D decision (design spec, „Renderer three.js *(M9)*")
also asks for light and shadow, and for a quality setting „Graphics: Auto | Low | High" so
that weak devices stay playable: Auto picks Low when the shell detects software rendering;
Low draws the plain picture without lighting, shadows and extruded sides.

There are no 3D models and no normal maps among the assets; depth and surface relief come
from the original sprites at runtime. `assets/**` is not touched.

## Definitions

- **Logical picture**, **playfield sprites**, **background layers**, **extruded sides** — as
  in `dove-25d-view`.
- **Light sources** — a fixed key light from the upper left of the screen for the whole
  level; a point light at each of the 8 newest explosions while they last; one more point
  light at the ship's beam while it is charged (it never takes an explosion's place).
- **Spheres** — the shots of both sides and the extras (collectibles): lit as if each were
  a ball filling its sprite's rectangle, with a highlight of the key light (owner,
  2026-12-15).
- **Shadow** — a dark, semi-transparent copy of the silhouette of every playfield sprite on
  a shadow plane 40 playfield pixels behind the playfield plane (behind the deepest
  extruded side at 32, in front of the decoration at 60), offset away from the key light
  by 6 pixels to the right and 8 down.
- **Graphics quality** — the shell setting „Graphics" („Grafik" in German) with the values
  Auto, Low and High (Auto, Niedrig, Hoch), default Auto. The shell resolves Auto: Low when
  it detects software rendering, High otherwise and when the detection gives no answer.

## Scope

### In scope

- Relief lighting of the playfield sprites and their extruded sides from the key light and
  the point lights, with normals derived from the sprites at load time.
- Shadows of the playfield sprites on the background.
- The „Graphics" setting in the shell (de/en), stored with the other settings, passed to
  the game live, and DOVE following it.

### Out of scope

- DoveZ — because it is `dovez-25d-view`.
- Shadows of sprites onto each other on the playfield plane — because all of them lie in
  one plane; a shadow there would hide what the simulation hits.
- Lighting of the original HUD — because it is flat screen furniture, not part of the world.
- Changing the colours of the sprites in the flat view — because `view=flat` is the
  reference for the original.

## Acceptance criteria

- [x] AC-01 (state): While the graphics quality is High, a playfield sprite is shaded by the
      key light: of two pixels of the same colour in a sprite, one on an edge
      facing the light and one on an edge facing away, the facing one is drawn brighter.
- [x] AC-02 (event): When, with graphics quality High, an explosion starts, then as long as
      it lasts and is among the 8 newest explosions, every pixel of a playfield sprite
      within 120 playfield pixels of the explosion's centre is drawn at least as bright as
      without the explosion, and brighter, the nearer the brighter, unless its brightness is
      at a limit of the lighting (as dark as it can be drawn, twice its colour, or full in
      every channel); pixels farther away do not change.
- [x] AC-03 (state): While the graphics quality is High, every playfield sprite casts a
      shadow on the background as defined; the shadow does not cover any playfield sprite
      or its extruded sides.
- ~~AC-04 (state): extruded sprites~~ dropped: moved to `dove-25d-view` (AC-02, AC-03), where the revised view gets its depth from them.
- [x] AC-13 (state): While the graphics quality is High, the shots of both sides and the
      extras are lit as spheres: of two pixels at the same distance from a sprite's centre,
      the one towards the key light (upper left) is drawn brighter than the one away from
      it, and the brightest pixel lies in the quarter towards the key light (a highlight).
- [x] AC-05 (state): While the graphics quality is Low, DOVE draws its levels without
      lighting, shadows and extruded sides; the picture then equals the flat view's within
      the tolerance of `dove-25d-view` AC-05 (0.5 % of the pixels by more than 8/255).
- [x] AC-06 (event): When the player opens Settings, then the section Display offers
      „Graphics" with Auto, Low and High in German and English (German „Auto", „Niedrig",
      „Hoch"; English in the lower case of the shell's other choices, „auto", „low",
      „high"), Auto preselected; a chosen value survives a reload, and a stored value the
      shell does not know reads as Auto.
- [x] AC-07 (event): When the player changes „Graphics" during a level, then the next frame
      follows the new value, without a restart and without a change to the simulation.
- [x] AC-08 (state): While the shell detects software rendering and „Graphics" is Auto,
      DOVE draws as on Low.
- [x] AC-09 (always): DOVE's golden replays and their hashes are unchanged in both
      qualities.
- [x] AC-10 (always): The built site passes `bun run budget` with the limits in force when
      this spec is built.
- [x] AC-11 (always, local: pinned Chromium): In every DOVE scene of `bun run perf:render`
      at the default resolution, the draw calls per drawn frame (draws divided by screen
      renders) are at most 8 on High, and on Low at most those measured at the last commit
      of `dove-25d-view` (named in `## Evidence`).
- [x] AC-12 (option): Where `view=flat` is set, the picture is the flat one of
      `dove-25d-view` AC-05 regardless of the graphics quality.

## Technical notes

- `GameHost` gets `graphics?: () => "low" | "high"`, read live like `scaleMode`; a game
  without it treats it as High. It is the one contract change of this spec.
- The browser scripts run under SwiftShader, where Auto resolves to Low: the `frames` and
  `perf:render` scenes therefore set „Graphics" explicitly (High in the existing scenes,
  plus `-low` scenes for Low), so the measured quality is never left to the detection.
- Normals come from each sprite atlas at load time (height from alpha and luminance,
  Sobel), kept as a second texture per atlas; the sprite batch then binds colour and normal
  textures in pairs, so up to 8 atlases per draw call.
- The shell's settings and the export format: the new setting is one more field of the
  settings object; an unknown value reads as Auto (AC-06), so no migration step is needed.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| Many explosions at once (boss death) | At most 8 point lights act at the same time, the newest win; light at most doubles a sprite pixel's brightness, clamped per channel |
| The shell's software detection gives no answer (no WebGL in the probe) | Auto reads as High; if WebGL2 is missing too, DOVE shows its note (`dove-threejs-renderer` AC-11) |
| „Graphics" changes while the game is paused | The paused picture stays; the next drawn frame uses the new value |
| A sprite with soft (semi-transparent) edges | Its shadow and slices follow its alpha; pixels with alpha 0 add nothing |
| Reduced motion | No change: lights and shadows do not move the picture |
| „Graphics" changes from Low to High in a level | The next frame is lit: the normals of every loaded atlas are computed when it loads, whatever the quality |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| Normals from alpha and luminance read as relief on the original sprites | The sprites are pre-shaded pixel art; luminance roughly follows their painted shape | Odd relief on flat-coloured sprites; tunable strength |
| 8 draw calls per drawn frame suffice and stay fluid on real GPUs | Field with sides 2 (nine atlases, colour and normal textures in pairs), shadows 2, HUD 1, upscaling 1, two spare | Measured on devices only through `device-draw-time` |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Summary

> Completed: 2026-12-15

- On High, DOVE's playfield sprites are lit by a key light from the upper left with relief
  normals computed from each atlas at load time; shots and extras are lit as spheres with a
  highlight; the 8 newest explosions and the charged beam are point lights.
- Every playfield sprite casts a semi-transparent shadow on a plane behind the extruded sides.
- The shell setting „Graphics" (Auto, Low, High) is stored with the settings and read live per
  frame through the optional `GameHost.graphics`; Auto is Low under software rendering, and
  Low draws the flat picture. Pins record the drawn quality.
- No change to the simulation, the draw calls (2 per frame) or the budget.

## Evidence

`dove-25d-view` last commit: `47d05c9`

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 | `packages/three-kit/test/lighting.test.ts` „eine zum Schlüssellicht (oben links) geneigte Kante wird heller, die abgewandte dunkler“, „eine flache Fläche bleibt … unverändert“; normals: `normals.test.ts`; in the browser: `bun run smoke` „licht“ (`packages/three-kit/scripts/lightScene.ts`: the real lit shader against `shapeFactor`, at most 2/255 apart, measured 0.5/255), „Relief: zum Licht heller, vom Licht dunkler“; spec-check 2026-12-15: passed at `f6a70bc`, smoke „licht: 8 / 8“ | verified | ff9339e |
| AC-02 | `lighting.test.ts` „eine Explosion hellt im Umkreis auf, je näher desto mehr, außerhalb nicht“, „Licht verdoppelt höchstens“; `packages/game-dove/test/view25d.test.ts` „Punktlichter: die neuesten Explosionen zuerst, abklingend, der Rest aus“; smoke „licht“ „Explosion hellt auf, je näher desto mehr“, „außerhalb der Reichweite keine Aufhellung“; spec-check 2026-12-15: passed at `f6a70bc` | verified | ff9339e |
| AC-03 | `view25d.test.ts` „Hoch: jedes feste Spielfeld-Sprite wirft genau einen Schatten, 6/8 versetzt, hinter den Seiten“ (each solid layer by name exactly once, dx 6, dy 8, z −40, opacity 0.45; drawn after the background layers and before the deepest side, so no sprite or side is covered); spec-check 2026-12-15: passed at `f6a70bc` | verified | cacc7fd |
| AC-04 | —    | dropped |        |
| AC-05 | `view25d.test.ts` „Niedrig: ohne Schatten und Seiten, wie flach“; `frames` scene `dove-1-low` vs. `dove-1-flat`: 0.000 %; spec-check 2026-12-15: `frames` at `0b26b28`: `dove-1-low` hash equals `dove-1-flat` and the `d324c23` reference | verified | 59f4603 |
| AC-06 | `packages/shell/test/shell.test.ts` „Grafik: Vorgabe Auto, unbekannte Werte lesen sich als Auto“, „Grafik: Beschriftungen in allen Sprachen der Shell“; „Grafik in der Darstellung: Auto, Niedrig, Hoch; gewählt, gespeichert, wieder geladen“ (`displayFields`/`applyDisplay` with `saveSettings`/`loadSettings` over a fake storage), „Grafik: Beschriftungen wie in der Spec, Deutsch und Englisch“ (Grafik/Auto/Niedrig/Hoch, Graphics/auto/low/high); spec-check 2026-12-15: all passed at `f6a70bc` | verified | 00ef723 |
| AC-07 | `packages/game-dove/test/quality.test.ts` „jede Abfrage liest die Einstellung neu (Wechsel im laufenden Level)“; `index.ts` calls `frameQuality` for every drawn frame; spec-check 2026-12-15: passed at `f6a70bc` | verified | 00ef723 |
| AC-08 | `shell.test.ts` „Grafik: Auto wird ohne Grafikkarte niedrig, sonst und ohne Erkennung hoch“; `frames` scene `dove-1-auto` (SwiftShader) vs. `dove-1-flat`: 0.000 %; spec-check 2026-12-15: `dove-1-auto` hash equals `dove-1-flat` at `0b26b28` | verified | 8629736 |
| AC-09 | `bun test packages/game-dove` (golden replays): pass; nothing under `test/replays/` changed; spec-check 2026-12-15: `replays:cross` green at `f6a70bc` | verified | — |
| AC-10 | `bun run build && bun run budget`: 487.4 KB gzip in total, every file under 120 KB; spec-check 2026-12-15: gate `budget` green at `f6a70bc`, 487.4 KB | verified | — |
| AC-11 | `perf:render --only=dove-` at `47d05c9`: draws per drawn frame on High 2.0 / 2.0 / 2.0 (limit 8), on Low (`--graphics=low`) 2.0 / 2.0 / 2.0, the same as the flat reference; spec-check 2026-12-15: re-measured at `0b26b28`, High and Low 2.000 in all three scenes | verified | 59f4603 |
| AC-12 | `frames` `-flat` scenes now run with Graphics High: 0.000 % against the reference pictures of `dove-threejs-renderer`; spec-check 2026-12-15: all 9 `-flat` hashes equal `d324c23` at `0b26b28` | verified | 59f4603 |
| AC-13 | `lighting.test.ts` „die Kugelnormale …“, „oben links (zum Licht) heller als unten rechts, mit Glanzpunkt“, „Kugel: Normale aus der Lage, dazu der Glanzpunkt“; `view25d.test.ts` „Schüsse beider Seiten und Extras sind Kugeln, Gegner und Bosse Körper, sonst Relief“ (exactly `shots`, `eshots`, `extras`); smoke „licht“ „Kugel: hellster Pixel oben links“; spec-check 2026-12-15: passed at `f6a70bc` | verified | 1e10fb7 |

## Decisions

- 2026-12-14: Light, shadow and extrusion as decided by the owner (design spec); the
  „Graphics" setting with Auto (owner), one optional `GameHost` field.
- 2026-12-14 (revision): Follows the revised `dove-25d-view` (identical perspective, depth
  from extruded sprites): extrusion moved there (AC-04 dropped), Low also switches the
  extruded sides off (AC-05), reduced motion no longer refers to a following camera.
- 2026-12-15 (revision): Shots of both sides and the extras are lit as spheres (owner);
  AC-13 added.
