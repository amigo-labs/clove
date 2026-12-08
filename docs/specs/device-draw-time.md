---
status: todo
created: 2026-12-08
size: S
design: [milestone table M9 („Open: … measurements of the draw time on real devices"), „Optional modernizations" (display, resolution)]
games: [shell, dove, dovez]
milestone: M9
---

# Draw time on real devices

## Context

The simulation is measured (`bun run perf`, about 0.2 ms per tick) and the drawing is
measured in headless Chromium with SwiftShader (`bun run perf:render`), where only the
per-frame counts mean anything: SwiftShader draws on the CPU. What a frame costs on a real
phone, tablet or laptop GPU is not known — the M9 status lists it as open. The display
options added since (`hd`, `xbr`, fractional scaling) multiply the pixels drawn, so the
question is no longer academic.

A real device cannot be driven from CI or by an agent. What can be built is a measurement
that a person starts on the device with one link and whose result they can copy back.

## Scope

### In scope

- A measurement run that a person starts on any device from a URL, without tools.
- A result that can be copied or downloaded and is comparable between devices.
- A place in the repository where results are collected.

### Out of scope

- Running the measurement on devices automatically — because neither CI nor an agent has
  real devices.
- Optimising anything — because there is no measurement yet to optimise against; findings
  become their own specs.
- Gating CI on times — because see `render-checks-in-ci`.

## Acceptance criteria

- [ ] AC-01 (event): When a person opens the measurement link on a device, then the port
  plays the scenes of `perf:render` one after another without further input, each for a
  fixed number of ticks with a fixed seed and unmanned ship, and then shows the result.
- [ ] AC-02 (always): The result states per scene the frame time (median, 99th percentile,
  maximum), the share of frames that took longer than one tick of the game (14 ms DOVE,
  16 ms DoveZ), and the number of ticks that had to be dropped by the catch-up limit.
- [ ] AC-03 (always): The result states what it was measured on: browser and version,
  GPU renderer name as the browser reports it, screen size, device pixel ratio, and the
  display settings in effect (scale, resolution, HUD).
- [ ] AC-04 (option): Where the link names a resolution (`original`, `xbr`, `hd`), the run
  uses it instead of the stored setting and the result says so.
- [ ] AC-05 (event): When the run has finished, then the result can be copied as text and
  downloaded as a file with one tap each, and it is still shown after the device was
  rotated or the page lost focus.
- [ ] AC-06 (error): If the browser draws without a graphics card (software rendering),
  then the result is marked as such at the top.
- [ ] AC-07 (error): If the page is hidden or loses focus during the run, then the
  affected scene is measured again from its start, and the result says how often that
  happened.
- [ ] AC-08 (always): Without the measurement link nothing of it is loaded: `bun run
  budget` reports the production bundle's initial chunks unchanged.
- [ ] AC-09 (always): The simulation is untouched: golden replays and level hashes are
  unchanged.
- [ ] AC-10 (event, manual: needs real devices): When results from at least one phone, one
  tablet and one laptop with integrated graphics are in `docs/measurements/draw-time.md`,
  then the M9 status of the design spec no longer lists the draw-time measurement as open.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A display with more than 60 Hz | Frame times are reported as measured; the share of AC-02 refers to the game's tick, not the display's refresh |
| The device throttles after a minute (heat) | The result lists scenes in the order they ran, with the time since start, so that a drift is visible |
| The assets are not cached yet | Loading is not part of any scene's measurement; each scene starts measuring at its first tick |
| The browser hides the GPU renderer name | The result says „not reported" |
| A scene does not start | The result names it as failed and continues with the next |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| The measurement points of `perf:render` (`probeStart`/`probeEnd` in `@clove/pixi-kit`) can serve on a device | They already separate simulation and draw time | They measure CPU time in the frame callback, not GPU time; a GPU-bound device shows as long frame intervals instead — hence the frame time of AC-02 is the interval between frames |
| The run needs no audio | Sound is not part of the draw time | — |
| Texts of the measurement page may be English only | It is a tool for testers, like the pin dialog | — |

## Open questions

- Which devices count as the target for „release" — is there a slowest device the port
  must run on at full speed?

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
