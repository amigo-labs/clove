---
status: todo
created: 2026-12-08
size: M
design: [„Verification" (runner, Playwright with SwiftShader), „Optional modernizations" (display), milestone table M9]
games: [shell, dove, dovez]
milestone: M9
---

# Reference frames and draw counts in CI

## Context

Two browser checks guard the rendering, and neither runs in CI:

- `bun run frames` renders fixed scenes of both games at a fixed tick (one displayed frame
  per tick, Playwright's clock) and compares the SHA-256 of the canvas picture with
  `packages/shell/scripts/frames.json`. It catches every unintended change of the image.
  The hashes depend on the Chromium version, „which is why `frames` runs locally and not
  in CI" (README).
- `bun run perf:render` measures the same kind of scenes: times (machine-dependent under
  SwiftShader) and, per frame, device-independent counts — draw calls, render-target
  switches, screen renders, GPU copies, texture and buffer uploads, read-backs and JS
  allocations.

A renderer change is therefore checked only if its author remembers to. The CI job
`smoke` already installs the Chromium that the pinned `playwright-core` belongs to, on a
pinned runner image, so the browser version is the same on every run.

## Scope

### In scope

- `frames` as a blocking CI step, with the pictures of a failure as an artifact.
- The device-independent counts of `perf:render` as a blocking CI step against committed
  limits.
- Behaviour of both scripts with a browser other than the pinned one.

### Out of scope

- Gating on times — because SwiftShader on a shared runner varies by a multiple; times
  stay a local, relative measurement.
- Measurements on real devices — because CI has none; see `device-draw-time`.
- New scenes — because the present lists were chosen for coverage; adding one is a normal
  change afterwards.

## Acceptance criteria

- [ ] AC-01 (event, CI: smoke): When a pull request changes the picture of any scene of
  `frames`, then CI fails and names the scenes.
- [ ] AC-02 (event, CI: smoke): When `frames` fails in CI, then the rendered picture of
  every differing scene can be downloaded from the run.
- [ ] AC-03 (always, CI: smoke): `frames.json` as committed is green in CI on two
  consecutive runs of an unchanged commit.
- [ ] AC-04 (error): If `frames` runs with a browser other than the one `frames.json` was
  written with, then it says that the pictures are not comparable, names both versions,
  and ends with a result that is distinguishable from „picture changed"; it does not
  report a list of changed scenes.
- [ ] AC-05 (event): When `frames --write` runs, then `frames.json` records the browser
  version it was written with.
- [ ] AC-06 (always, CI: smoke): For every scene of `perf:render`, each device-independent
  count per frame stays at or below a committed limit; CI fails and names scene, count,
  value and limit otherwise.
- [ ] AC-07 (event): When a change lowers a count, then the limits can be rewritten with
  one documented command, and the rewritten file differs only in the lowered values.
- [ ] AC-08 (always): The times that `perf:render` measures appear in the CI log and never
  decide the result.
- [ ] AC-09 (always): The two new CI steps together take under 10 minutes on the CI
  runner.
- [ ] AC-10 (always): The golden replays and level hashes are unchanged.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| `playwright-core` is bumped (Dependabot) | `frames` reports „not comparable" (AC-04) and CI fails with that message; the bump regenerates `frames.json` in the same pull request after the pictures were looked at |
| A count is not an integer per frame (allocations averaged over frames) | The limit carries a margin stated in the limits file; a value within the margin is green |
| A scene does not start in CI (level does not tick) | Fails with the scene's name, as locally today; it is not counted as „picture changed" |
| An intended image change | The author runs `frames --write` with the pinned browser and commits `frames.json`; the commit message says why |
| A run with `CLOVE_CHROMIUM` set locally | AC-04 applies: not comparable, unless the versions match |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| SwiftShader renders bit-identically on every runner of the pinned image | Same browser build, software rasteriser, no GPU | SwiftShader compiles for the host CPU; different runner CPUs could differ in a few pixels. AC-03 is the test; if it fails, this spec needs a tolerance (revision) |
| The existing `frames.json` was written with the pinned Chromium | README says the hashes belong to the version of `playwright-core` | If not, the first CI run is red and the file is regenerated once |
| Draw counts are stable between runs of the same commit | They are counted per frame at fixed scenes | Scenes with random effects could vary; then the limit needs the margin of the edge case above |

## Open questions

- Should a failing `frames` block merging from the start, or run as a non-blocking step
  for a trial period until AC-03 has held for some weeks?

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

## Decisions

{Filled during revision and implementation — decision plus reason.}
