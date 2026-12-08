---
status: todo
created: 2026-12-08
size: S
design: [„Launcher shell" (`dispose()` must clean up hard), milestone table M5 („Open: resource counter for `dispose()` in dev builds")]
games: [shell, dove, dovez]
milestone: M9
---

# Resource check after `dispose()`

## Context

Both games are separate modules that the shell boots onto a canvas and disposes when the
player leaves. The design spec demands: „`dispose()` must clean up hard; in dev builds the
shell verifies this via a resource counter and throws if textures are still alive after
`dispose()` — otherwise repeated switching between the games eats up the VRAM." The
counter was never built (M5, open). Today a leak would only show as slowly growing memory
on a real device.

## Scope

### In scope

- A check in development builds that reports what a game left behind after `dispose()`.
- A browser check that switches between the games repeatedly.

### Out of scope

- Any counting in the production build — because it costs bundle size and time for a
  check that only developers act on.
- Memory held by the browser itself (decoded images in its cache, compiled shaders) —
  because the game cannot release it and it cannot be measured from the page.
- The asset cache of the service worker — because it is meant to stay.

## Acceptance criteria

- [ ] AC-01 (event): When a game instance is disposed in a development build and GPU
  textures, render targets, ticker callbacks, window or document listeners, timers or
  audio nodes created since its `boot()` are still alive, then the shell reports an error
  that names each kind with its count.
- [ ] AC-02 (event): When a game instance is disposed in a development build and nothing
  of AC-01 is left, then nothing is reported and the launcher appears as today.
- [ ] AC-03 (always): DOVE and DoveZ leave nothing behind (AC-01) when disposed from the
  title menu, from a running level, from the pause menu and from a cutscene or stage
  animation.
- [ ] AC-04 (event): When the browser check starts DOVE and DoveZ alternately five times
  each, each into a level, then the number of live GPU textures after the last return to
  the launcher equals the number after the first.
- [ ] AC-05 (always): The production build contains none of the counting: `bun run budget`
  reports a total within 1 KB gzip of the total before this feature.
- [ ] AC-06 (error): If `dispose()` itself throws, then the shell still reports what is
  left (AC-01) together with the exception, and the launcher appears.
- [ ] AC-07 (always): The golden replays and level hashes are unchanged.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| The game is disposed while `boot()` is still loading (fast navigation) | The check runs when the late instance is disposed; a boot that never produced an instance is not checked |
| Resources of the shell itself (HUD, UI host, pointer, touch keys) | Not counted against the game: only what was created between `boot()` and `dispose()` by the game's code |
| A listener the game registered with `once` that never fired | Counts as left behind |
| Hot module reload of the dev server replaces the game module | No false report; a reload that disposes the instance is checked like any dispose |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| „Reports an error" means: an exception in the console and the shell's error box, not a blocked navigation | The design spec says „throws"; a developer must see it, a blocked launcher would hide the cause | — |
| AC-04 runs as a script next to the smoke test against a development build, not in the CI smoke job | The smoke job tests the production build, which has no counter | A leak introduced later is found only when someone runs the script |

## Open questions

- Should the check of AC-04 run in CI (a second, development build in the smoke job,
  about a minute more), or stay a local script?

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

## Decisions

{Filled during revision and implementation — decision plus reason.}
