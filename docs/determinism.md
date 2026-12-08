# Determinism

What the replays prove, what they do not, and on which engines they run.

## What is checked

- **DOVE** computes in Q16.16 fixed point; sine and cosine come from a table
  (`packages/game-dove/src/sim/trig.ts`). Three reference replays
  (`packages/game-dove/test/replays/`) pin a control hash over the whole world state every
  64 ticks.
- **DoveZ** computes in `Single` like the original, reproduced with `Math.fround`. For each
  of the 27 levels a bot plays to the end with a fixed seed; a state hash every 500 ticks
  plus end state, tick count and score are pinned in
  `packages/game-dovez/test/replays/levels.json`.
- `bun run test` checks both under Bun. **`bun run replays:cross`** runs the same replays
  under **Bun (JavaScriptCore) and Node (V8)**: `bun build --target=node` bundles the
  runner `scripts/replays/run.ts` once, the same bundle runs on both engines, and both
  results are compared with the committed hashes and with each other. CI runs it in the
  job `check`. Node cannot load the packages directly (TypeScript sources without file
  extensions, workspace exports that point at `.ts`), hence the bundle.

A divergence between the engines is an early warning for arithmetic that is not the same
everywhere. The script names the replay, the tick range and both hashes.

## Honesty note

The replays verify the port **against itself** and prevent regressions. They prove no
fidelity to the original; that needs the cross-validation of assets against data and the
comparison against the running original (`docs/playtest-checklist.md`).

## Known limit: transcendental functions in DoveZ

The DoveZ simulation calls `Math.sin`, `Math.cos`, `Math.atan` and `Math.pow` (routes,
angles, beam damage). ECMAScript does not require these to be correctly rounded, and the
engines do differ: over two million random arguments, JavaScriptCore (Bun 1.4.4) and V8
(Node 22.23) return different doubles for some arguments of each of `sin`, `cos`, `atan`,
`tan`, `exp`, `log`, `pow` and `hypot`. For `sin`, `cos`, `atan`, `tan`, `exp` and `log`
every result was identical once rounded to `Single` (`Math.fround`), which is how the
simulation uses them, and all 27 level replays and the three DOVE replays agree on both
engines (measured 2026-12-08).

That is an observation, not a guarantee: a result that lies next to a rounding boundary
of `Single`, or of the integer rounding after `Math.pow` in the beam, can still come out
differently, and the DoveZ state hash only sees positions to a thousandth. As long as
replays are a regression net on one machine this does not matter; before replays or
simulation states are exchanged between browsers (shared replays, netplay), the DoveZ
simulation needs its own implementations of these functions (design spec, risk R3).
