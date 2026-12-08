---
status: todo
created: 2026-12-08
size: M
design: [„Risks" R3 (determinism, DoveZ computes in `Single`), „Verification" point 3 (replays on Bun and Node)]
games: [dovez]
milestone: M9
---

# DoveZ: engine-independent transcendental functions

## Context

DOVE computes in fixed point with a sine table. DoveZ reproduces the original's `Single`
arithmetic with `Math.fround` — and calls `Math.sin`, `Math.cos`, `Math.atan`, `Math.pow`
and `Math.hypot` of the JS engine in its simulation (routes, angles, beam damage, one
length in the environment). ECMAScript does not require these to be correctly rounded.
Risk R3 of the design spec says: „for replays M8 needs its own, deterministic
implementations or a table-based approach." M8 shipped without them.

Measured on 2026-12-08 (`docs/determinism.md`): JavaScriptCore (Bun 1.4.4) and V8 (Node
22.23) return different doubles for some arguments of every one of these functions. Rounded
to `Single`, `sin`, `cos` and `atan` agreed on two million random arguments, and all 27
level replays agree on both engines (`bun run replays:cross`, in CI). So today's hashes are
the same everywhere that was tried — by observation, not by construction. A result next to
a rounding boundary can still differ, on another engine version or in Firefox
(SpiderMonkey), which no check covers.

## Scope

### In scope

- The DoveZ simulation computes these functions itself, the same on every engine.
- The architecture gate forbids the engine's versions in every `sim/` module.

### Out of scope

- Arithmetic that IEEE 754 already fixes (`+ − × ÷`, `Math.sqrt`, `Math.fround`,
  `Math.floor`, `Math.abs`, `Math.imul`) — because every engine must agree on it.
- Renderer, cutscenes and stage animations — because their results never enter the
  simulation.
- Matching the original's x87 results bit for bit — because the original is not available
  to compare with; the target is agreement of the port with itself on every engine.
- DOVE — because it has no such call (table and fixed point).

## Acceptance criteria

- [ ] AC-01 (always): No module under `packages/*/src/sim/` calls the engine's `Math.sin`,
  `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `pow`, `exp`, `log`, `hypot` or their
  variants; the architecture test fails on such a call and names the file.
- [ ] AC-02 (always): For a fixed, reproducible set of at least 100 000 arguments per function —
  covering the ranges the simulation uses and their boundaries — the simulation's own
  functions return the same bits under Bun and under Node, checked by the cross-engine run
  in CI.
- [ ] AC-03 (always): All 27 DoveZ level replays (end state, ticks, score, every hash) and
  the three DOVE reference replays are unchanged, under Bun and under Node.
- [ ] AC-04 (always): The simulation's own functions differ from the mathematically exact
  value by less than one unit in the last place of `Single` for every argument of the set
  of AC-02.
- [ ] AC-05 (always): A simulation tick of every DoveZ level stays within the limits of
  `packages/game-dovez/test/perf.test.ts`, and the mean over all levels in `bun run perf`
  rises by less than 20 % compared with the commit before this feature.
- [ ] AC-06 (error): If an argument is not finite or outside the range a function is
  defined for, then the function returns what the engine's function returns for it (NaN,
  ±Infinity or the limit value), the same on every engine.
- [ ] AC-07 (always): `docs/determinism.md` describes the functions as engine-independent
  by construction and no longer lists them as a known limit.

## Technical notes

Reference for AC-04: the engine's own result in double precision, which is within one
unit in the last place of a double and therefore far finer than `Single`.

AC-03 is the hard one. Today's hashes come from the engine functions rounded to `Single`.
An own implementation that is correctly rounded to `Single` reproduces them wherever the
engine's double result did not sit within its own error of a `Single` rounding boundary;
the measurement above suggests that this is the normal case, but it is not proven for the
arguments the 27 levels actually use. `Math.pow` in the beam is followed by an integer
rounding and needs the same care.

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| An own function cannot reproduce one golden hash | Stopping point: stop and report level, tick range and the argument where the results part; the user decides whether the hashes are regenerated (the image of that level may then differ minutely from today) |
| Angle arguments far outside ±2π (accumulated route angles) | Same bits on both engines (part of the set of AC-02) |
| `pow` with base 0, negative base, exponent 0 | As the engine's function (AC-06), same on both engines |
| A later change adds an engine call to a `sim/` module | The architecture test fails (AC-01) |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| Bun and Node stand in for the browsers | They are JavaScriptCore and V8; CI has no Firefox | SpiderMonkey is unchecked; once the functions are the simulation's own, only IEEE arithmetic remains, which all engines share |
| No new dependency | A dependency is a stopping point; the functions are small | — |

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

## Decisions

- 2026-12-08: Unchanged golden hashes are an acceptance criterion, not a wish — because
  the replays are the regression net and a regeneration would hide whether the new
  functions changed behaviour. If it cannot be met, the user decides (edge case 1).
