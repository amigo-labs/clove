# Specs

Two kinds of document live here (`AGENTS.md`, „Spec-driven workflow"):

- **Design spec** — [`2026-09-07-dove-dovez-browser-port.md`](2026-09-07-dove-dovez-browser-port.md):
  format findings, architecture, asset pipeline, verification strategy, milestones M0–M9,
  risks, legal finding. No acceptance criteria; it is the source of truth the feature
  specs build on.
- **Feature specs** — one file per feature with testable acceptance criteria, `status:
  todo` until `spec-check` accepts it.

`node .agents/skills/qa/scripts/open-specs.mjs` lists the open ones with their state.

## Feature specs — the rest of M9

Proposed order. Nothing here is implemented; every spec is `status: todo`.

| # | Spec | Size | What | Depends on | Blocked by |
| - | ---- | ---- | ---- | ---------- | ---------- |
| 1 | [`saves-indexeddb`](saves-indexeddb.md) | M | Saves in IndexedDB instead of `localStorage`, takeover, fallback, export/import (open since M5) | — | 1 open question |
| 2 | [`dispose-resource-check`](dispose-resource-check.md) | S | Development builds report what a game leaves behind after `dispose()` (open since M5) | — | 1 open question |
| 3 | [`render-checks-in-ci`](render-checks-in-ci.md) | M | `frames` and the draw counts of `perf:render` as CI gates | — | 1 open question |
| 4 | [`dovez-deterministic-math`](dovez-deterministic-math.md) | M | DoveZ computes `sin`/`cos`/`atan`/`pow` itself, identical on every engine (risk R3) | cross-engine replays (done, `docs/determinism.md`) | — (stopping point if a golden hash cannot be kept) |
| 5 | [`device-draw-time`](device-draw-time.md) | S | A measurement a person runs on a real device; results in `docs/measurements/` | — | 1 open question; real devices for AC-10 |
| 6 | [`original-reference-frames`](original-reference-frames.md) | M | Catalogue of ~25 scenes and the comparison with recorded frames of the original | verification pins (done, `docs/verification/pins/README.md`); better after 3 | 3 open questions; a person with the running original for AC-09 |

Why this order: 1 protects player data and is the oldest open promise; 2 and 3 are cheap
nets that catch mistakes of everything after them; 4 is self-contained but touches the
simulation, so it comes when the nets are in place; 5 and 6 end in manual work that needs
devices or the original and can wait on people without blocking the rest.

Open questions are listed in each spec; `spec-build` starts only when a spec has none.

## Feature specs — renderer migration to three.js

Decided 2026-12-14 (design spec, „Renderer three.js *(M9)*"): three.js replaces PixiJS,
both games become 2.5D. Order is fixed; 5 depends only on 3 and may come before 4.

| # | Spec | Size | What | Depends on | Blocked by |
| - | ---- | ---- | ---- | ---------- | ---------- |
| 1 | [`dove-threejs-renderer`](dove-threejs-renderer.md) | L | DOVE draws with three.js in a flat view; picture equal to today within a tolerance (the net) — **done** (see Done) | better after `render-checks-in-ci` | — |
| 2 | [`dove-25d-view`](dove-25d-view.md) | L | DOVE in 2.5D with the perspective unchanged: extruded borders (landscape objects and walls), background layers at depth, flat view as debug URL option — **done** (see Done) | 1 | — |
| 2b | [`dove-25d-lighting`](dove-25d-lighting.md) | L | DOVE in 2.5D: light, shadow, „Graphics" quality setting (one optional `GameHost` field; Low also drops the extruded sides) — **done** (see Done) | 2 | — |
| 2c | [`dove-inflated-enemies`](dove-inflated-enemies.md) | S | DOVE in 2.5D: enemies and bosses lit as inflated bodies derived from their sprites (owner's choice over real 3D models, for now) — **done** (see Done) | 2b | — |
| 3 | [`dovez-threejs-renderer`](dovez-threejs-renderer.md) | L | DoveZ draws with three.js in a flat view, same net as 1 (compositor, strip meshes, blur/lens targets, mosaic) — **done** (see Done) | 1 | — |
| 4 | [`dovez-25d-view`](dovez-25d-view.md) | L | DoveZ in 2.5D like DOVE (owner: „the same way"): extruded landscape layer, shadows on the background, relief, spheres and inflated bodies under key and explosion light, inside the backbuffer | 2b, 2c, 3 | — |
| 5 | [`remove-pixi`](remove-pixi.md) | S | PixiJS and `@clove/pixi-kit` leave the repository; the total JS limit goes back from 500 KB to 450 KB; `dispose-resource-check` counts three.js resources — **done** (see Done) | 3 | — |

Consequences for the M9 specs above: `render-checks-in-ci` gates hashes and draw counts
that this migration rewrites on purpose (each step rewrites them in its own commit);
`original-reference-frames` uses the flat debug camera once 2 is done;
`dispose-resource-check` counts PixiJS textures until 5.

## Done

| Spec | Accepted |
| ---- | -------- |
| [`dove-threejs-renderer`](dove-threejs-renderer.md) | 2026-12-15 |
| [`dove-25d-view`](dove-25d-view.md) | 2026-12-15 |
| [`dove-25d-lighting`](dove-25d-lighting.md) | 2026-12-15 |
| [`dove-inflated-enemies`](dove-inflated-enemies.md) | 2026-12-15 |
| [`dovez-threejs-renderer`](dovez-threejs-renderer.md) | 2026-12-15 |
| [`remove-pixi`](remove-pixi.md) | 2026-12-15 |

## Backlog — gaps not written as specs yet

| Gap | Source | Note |
| --- | ------ | ---- |
| Working `docs/playtest-checklist.md` against the original | M4, M7, M8 status | Not a spec: a person with the original plays both side by side and pins differences (`docs/verification/pins/README.md`); each confirmed difference becomes a `spec-fix` |
| Pins record the inputs, so that a pin of a played session can be reshot exactly | `docs/verification/pins/README.md` (`reproduction: approximate`) | DOVE already records a replay per game (`DoveInstance.replay`); needs a playback mode in the browser |
| Pins outside the levels (menus, cutscenes, stage animations) | `docs/verification/pins/README.md`, „Limits" | These have no level tick; cutscenes have `cutscene=<name>&at=<seconds>` |
| Object sizes for DoveZ in pins | `packages/game-dovez/src/debug/probe.ts` | Most DoveZ objects are reported as a point |
| Accessibility review of the HTML screens (keyboard, screen reader, contrast) | M9 title („accessibility") | The design spec names the „Motion" setting as done and nothing else; scope needs the owner |
| Cross-check of the tick rate against the running original | Design spec „Smaller points" | Optional by the spec; needs the original |
| Fallback to pre-rendered music if the AudioWorklet or WASM fails | Risk R4 | To be checked whether it exists before writing a spec |
| Replays on SpiderMonkey (Firefox) | Risk R3, `docs/determinism.md` | CI covers JavaScriptCore and V8 only; largely moot after `dovez-deterministic-math` |
| A test that failed once in four full runs on 2026-12-08 and passed on rerun | observed during `bun run check` | Not identified (the failing run's output was not kept); watch for a timing-dependent test |
