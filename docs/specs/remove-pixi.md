---
status: implemented
created: 2026-12-15
size: S
design: [Renderer three.js (M9), Launcher shell, Rendering]
games: [shell, dove, dovez]
milestone: M9
---

# PixiJS leaves the repository

## Context

Step 5 of the renderer migration (design spec, „Renderer three.js *(M9)*"; spec index,
„Renderer migration"). Both games draw with three.js (`dove-threejs-renderer`,
`dovez-threejs-renderer`); nothing imports PixiJS any more. The owner asked on 2026-12-15
to „throw PixiJS out" once DoveZ draws with three.js. What is left is the package
`@clove/pixi-kit`, the dependency `pixi.js` in the lockfile, the temporary budget of
500 KB that was raised while both renderers shipped, and mentions in scripts and
documents that describe PixiJS as current.

## Definitions

- **Pixi references** — an import of `pixi.js`, `@pixi/*` or `@clove/pixi-kit`; a
  dependency of that name in a `package.json`; a package entry of that name in
  `bun.lock`.
- **Current-state documents** — `AGENTS.md`, `README.md`, the design spec's sections that
  describe the stack today, and the doc comments of the scripts in `scripts/` and
  `packages/shell/scripts/`. History (decisions, accepted specs, `docs/prompts/`) keeps its
  wording.

## Scope

### In scope

- Deleting `packages/pixi-kit` and the dependency `pixi.js`; the lockfile without them.
- The total JS budget back to 450 KB gzip.
- Current-state documents and script comments that name PixiJS as in use.
- The architecture rules: the import ban for the simulation keeps naming PixiJS (a
  reintroduction stays forbidden).

### Out of scope

- 2.5D for DoveZ — because it is `dovez-25d-view`.
- Counting three.js resources after `dispose()` — because that is
  `dispose-resource-check`, which follows the renderer it finds.
- Rewriting accepted specs and decisions — because they record what was true then.

## Acceptance criteria

- [x] AC-01 (always): The repository has no Pixi references: no module under `packages/` or
      `scripts/` imports PixiJS, no `package.json` lists it, `bun.lock` holds
      no `pixi.js` or `@pixi/` package, and `packages/pixi-kit` does not exist.
- [x] AC-02 (always): The built site contains no PixiJS: no file of the build output holds
      the string `pixi.js` or PixiJS's version banner, and the launcher, DOVE and DoveZ
      start as before (the smoke test passes).
- [x] AC-03 (always): `bun run budget` holds the total JS limit of 450 KB gzip again,
      every single file under 120 KB gzip and `index.html` under 20 KB.
- [x] AC-04 (always): Current-state documents name three.js as the renderer of both games
      and do not describe PixiJS or `@clove/pixi-kit` as in use.
- [x] AC-05 (always): The import ban of the simulation still names PixiJS and three.js:
      the oxlint override for `packages/*/src/sim/**` and the grep of
      `tests/architecture.test.ts` reject a file that imports `pixi.js`.
- [x] AC-06 (always): DOVE's and DoveZ's golden replays, level and death hashes are
      unchanged, and the `frames` pictures of both games are unchanged (same hashes).

## Technical notes

- `scripts/budget.ts` holds the limit; its comment explains the temporary 500 KB.
- `frames.ts` and `perf-render.ts` mention `@clove/pixi-kit` only in comments
  (`probeStart`/`probeEnd` now live in `@clove/three-kit`).
- `.oxlintrc.json` and `tests/architecture.test.ts` keep their Pixi patterns on purpose
  (AC-05).

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A stale `node_modules` still holds `pixi.js` | Nothing imports it; `bun install` removes it |
| A future change imports `pixi.js` in a game | `tests/architecture.test.ts` („… ohne Pixi") fails |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| Removing PixiJS brings the total under 450 KB | PixiJS's chunks (~150 KB gzip) were the reason to raise the limit | Measured when this spec is built; if not, the limit question goes to the owner |

## Open questions

<!-- One bullet per open question; empty means: everything settled, spec-build may start -->

## Summary

> Completed: 2026-12-15

- `packages/pixi-kit` and the dependency `pixi.js` are gone; the lockfile holds no PixiJS.
- The architecture test fails on PixiJS in a `package.json`, the lockfile or an import; the
  budget script fails on PixiJS in a built chunk; the sim import ban still names it.
- The total JS limit is back at 450 KB gzip (306.5 KB today).
- `AGENTS.md`, `README.md` and the design spec name three.js as the renderer of both games.

## Evidence

| AC    | Test | Status | Commit |
| ----- | ---- | ------ | ------ |
| AC-01 | `tests/architecture.test.ts` „ohne PixiJS im Repository“ › „kein package.json nennt PixiJS“, „das Lockfile enthält kein PixiJS, packages/pixi-kit gibt es nicht“, „kein Modul unter packages, scripts oder tests importiert PixiJS“ — passed | verified | 76e6c59 |
| AC-02 | `bun run budget` (fails on `pixi.js`, `PixiJS` or `@pixi/` in a built JS file) „Größenbudget eingehalten“; a grep over all of `packages/shell/dist` finds none; `bun run smoke` „Smoke-Test bestanden“ — passed | verified | 76e6c59 |
| AC-03 | `bun run budget`: limit 450 KB, 306.5 KB gzip in total in 14 files, `index.html` 16.9 KB — passed | verified | 76e6c59 |
| AC-04 | Review of `AGENTS.md`, `README.md`, the design spec's current-state sections and the comments of `scripts/budget.ts`, `frames.ts`, `perf-render.ts`: three.js named for both games, PixiJS only as removed or banned — passed | verified | b4d06da |
| AC-05 | `tests/architecture.test.ts` „das Gate erkennt jede verbotene Form“ (sample `import { Sprite } from "pixi.js"` → „Pixi-Import“) — passed; `oxlint` on a probe file `src/sim/*.ts` that imports `pixi.js`: `no-restricted-imports` error | verified | 76e6c59 |
| AC-06 | `bun run test` and `bun run replays:cross` green, nothing under `test/replays/` changed; `bun run frames` (all 34 scenes, Chromium 1259): „Alle Bilder gleich.“ — passed | verified | 76e6c59 |

## Decisions

- 2026-12-15: Written after the owner's request to remove PixiJS once DoveZ draws with
  three.js; history documents keep their wording.
