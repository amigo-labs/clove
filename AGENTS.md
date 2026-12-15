# amigo-clove

Instructions for every coding agent in this repository (Claude Code reads them through
`CLAUDE.md`, which only imports this file).

Browser port of the two German arcade shooters **DOVE** (1999–2003) and
**DoveZ – The Second Wave** (2004–2019) by Markus „Kauto" Madeja / Intergenies:
one shared launcher, two games, each with its own engine, with the original assets.
Milestones M0–M8 are implemented, **M9 (polish) is in progress**; the comparison
against the running original is pending (`docs/playtest-checklist.md`).

## Stack and layout

- **TypeScript only**, Bun workspaces (runtime, tests), `tsc` strict with
  `noUncheckedIndexedAccess`, oxlint (lint) + oxfmt (format), Vite for the shell,
  three.js for the levels of both games (PixiJS was removed, `remove-pixi`); DoveZ's 2.5D
  view is in progress (design spec „Renderer three.js“, spec index).
- `packages/formats` (`@clove/formats`) — pure parsers/serializers, `Uint8Array → object`
  and back. Isomorphic: no `node:*`, no Bun API, no sharp.
- `packages/core` (`@clove/core`) — mechanics-free building blocks: fixed-step loop, Q16.16
  (`fx.ts`), `Rng`, hash, `Replay`, `AssetStore`/`Manifest`, i18n, save file, key bindings,
  the `GameModule`/`GameHost` contract and the HTML screen descriptions (`shell/ui.ts`).
  No renderer, no DOM, isomorphic like `formats`.
- `packages/three-kit` — three.js adapter (scaling, textures, xBR, sprite batch, depth,
  light); both games. DoveZ's own 2D drawing layer on top of it is `game-dovez/src/render/gfx.ts`.
- `packages/audio` — audio bus, effects pool, module player, stream player.
- `packages/game-dove` — DOVE: simulation in `src/sim` (renderer-free), renderer, flow, replays.
- `packages/game-dovez` — DoveZ: simulation in `src/sim`, campaign and screens in `src/game`,
  renderer, debug views.
- `packages/shell` — launcher (Vite, the only deploy target): routing, settings, HTML UI,
  HUD, gamepad, saves, service worker; browser scripts in `scripts/`.
- `packages/assetkit` — asset pipeline CLI (Bun, sharp, ffmpeg).
- `assets/dove`, `assets/dovez` — generated assets + `manifest.json`, committed.
- `tests/` — repo-wide architecture tests. `scripts/` — budget, perf, level report,
  cross-engine replays.
- `docs/verification/pins/` — verification pins (local, not committed) and their manual.
- `docs/specs/` — design spec and feature specs; `docs/formats/`, `docs/measurements/` —
  the authoritative references for formats and mechanics (derived from the EXEs).

The design spec `docs/specs/2026-09-07-dove-dovez-browser-port.md` is the source of truth.
Read it before implementing; if code and spec disagree, raise it — don't silently pick one.

## Commands

- `bun install` — install workspace dependencies
- `bun run check` — typecheck + lint + fmt:check + test; **must be green before every commit**
- `bun run typecheck` / `lint` / `fmt` (writes) / `fmt:check` / `test`
- `bun run smoke` — builds the site and runs the browser smoke test (cold start, shell,
  offline start); run it whenever `packages/shell` or a `GameModule` changes
- `bun run build` then `bun run budget` — static site and its size budget
- `bun run assets:verify` — CI gate: files ≡ manifest ≡ sources/options (hash only)
- `bun scripts/dovez-levels.ts --check` — level report is up to date
- `bun run replays:cross` — golden replays and level hashes under Bun and Node
- `bun run pin:serve` / `bun run pin:drive reshoot|shoot|selftest` — verification pins
  (`docs/verification/pins/README.md`)
- `bun run perf`, `perf:render`, `frames` — measurements, local only
- `bun run --cwd packages/shell dev` — launcher at `http://localhost:5173`
- `node .agents/skills/qa/scripts/gates.mjs full` — everything CI runs, in one pass

## Hard rules — determinism (`packages/*/src/sim/**`)

The replays are the complete regression net. Breaking these breaks them.

1. **The simulation never sees Pixi, three.js or the browser.** No import of `pixi.js`,
   `@pixi/*`, `@clove/pixi-kit`, `three` or `@clove/three-kit`; no `window`, `document`, `performance`; no `Math.random`, no
   `Date.now`. Enforced twice: the oxlint override for `packages/*/src/sim/**`
   (`.oxlintrc.json`) and the grep in `tests/architecture.test.ts`. Neither is weakened.
2. **DOVE computes in Q16.16 fixed point** in `Int32Array`s, sine/cosine from the table in
   `sim/trig.ts`; randomness comes from the seeded generators in the world state.
3. **DoveZ computes in `Single`** like the original, reproduced with `Math.fround`
   (design spec R3). Its simulation calls `Math.sin`/`cos`/`atan`/`pow`, which are not
   guaranteed bit-identical between JS engines (`docs/determinism.md`). Do not add
   further ones without need; `bun run replays:cross` (CI) runs the replays under Bun and
   Node and must agree.
4. **Time is the tick counter.** One constant per game (`TICK_MS` 14 for DOVE, 16 for DoveZ).
5. **Golden hashes do not change by accident.** `packages/game-dove/test/replays/*.json`
   and `packages/game-dovez/test/replays/levels.json` and `deaths.json` are regenerated only
   for an intended simulation change (`bun packages/game-dove/scripts/record-replay.ts`,
   `UPDATE_REPLAYS=1 bun test packages/game-dovez/test/levelReplays.test.ts`, the same with
   `deathReplays.test.ts` for the runs with deaths and checkpoint reloads), in the same
   commit, with the reason in the commit message. A refactoring, an option that is off,
   a renderer, shell or debug change never moves a hash.
6. **Debug tools never reach the tick.** Verification pins hold a level through the clock
   the shell hands to the game (`GameHost.now`) and read it through `GameInstance.probe()`,
   whose code (`src/debug/probe.ts`) is loaded on demand and only reads. No `sim/` module
   imports from `debug/` (`tests/architecture.test.ts`). If a pin change moves a hash,
   that change is wrong.
7. **Optional modernizations** (design spec „Optional modernizations") can be turned off,
   default to the original where the spec says so, and leave the simulation bit-identical
   without them.

## Hard rules — architecture

1. `@clove/formats` and `@clove/core` stay isomorphic: no `node:*`, `bun`, `sharp`, `fs`,
   `path`, `os`, `crypto`, no `Bun.` (`tests/architecture.test.ts`). File system and
   encoders belong to `@clove/assetkit`.
2. `@clove/core` knows nothing about enemies, weapons, levels or score. If a module there
   would get an `if (game === 'dove')`, it does not belong in `core`.
3. **The shell owns** canvas, AudioContext, saves, input devices, locale, routing and every
   HTML screen outside the levels; **the game owns** flow, rules, saves' content and the
   canvas from `boot()` on. A game never touches `location`, `document.title` or creates
   canvas or AudioContext. Screens outside the levels are described as data (`UiScreen`)
   and drawn by the shell; the shell has no game-specific pages.
4. Everything in the canvas uses the original bitmap fonts, never a text in a canvas
   font; the one exception is what the original draws with GDI (DoveZ's ticker and key
   hint, `gfx.Label`).
5. No import cycles (`import/no-cycle`), no `any`, type-only imports as `import type`.

## Hard rules — assets

1. `assets/**` is generated from the original installations and committed byte for byte
   (`.gitattributes`: `-text -diff`). **Never edit by hand**, never reformat; file names are
   content-hashed, the manifest carries the SHA-256 of sources and outputs.
2. The original installations (`original-dove/`, `original-dovez/`) are **not in the
   repository**. Without them the assets cannot be rebuilt: do not run `assets:build` or
   `assets:check`, and do not change converter options or versions, in a session that has
   no originals. `assets:verify` (the CI gate) works without them and must stay green.
3. Assets are never in the JS bundle; they load per bundle from the manifest.
4. The MIT licence (`LICENSE`) covers the code only. The assets remain the property of
   their authors and are used with permission; never describe them as MIT-licensed, and
   never copy them into another project.
5. Encoders that are not bit-reproducible (Opus) are only re-run with `--force-encode`
   plus review (`docs/formats/dovez-assets.md`).

## Hard rules — budget and generated documents

1. **Size budget** (`scripts/budget.ts`, CI job `smoke`): JS in total under 450 KB gzip
   (it was 500 KB while PixiJS and three.js shipped side by side; `remove-pixi` restored it),
   every single chunk under 120 KB gzip, `index.html` under 20 KB. Debug tools are loaded
   with a dynamic `import()` behind a URL option or kept out of the build.
2. `docs/measurements/dovez-levels.md` is generated (`bun run levels:report`); CI fails
   when it is stale (`bun scripts/dovez-levels.ts --check`). Do not edit it by hand.
3. `packages/shell/scripts/frames.json` holds image hashes that depend on the Chromium
   version of the pinned `playwright-core`; rewrite it (`frames --write`) only for an
   intended image change, with the pinned browser.
4. No lint or type suppressions (`oxlint-disable`, `@ts-ignore`, `@ts-expect-error`), no
   skipped or weakened tests. The two existing `oxlint-disable-next-line` comments
   (`packages/audio/src/ModulePlayer.ts`, `packages/shell/src/sw.ts`) are the documented
   exceptions; a new one is added by the user.

## Gotchas

- **The sim grep reads comments too.** `tests/architecture.test.ts` matches the source
  text of `sim/**`: a comment that spells a forbidden access with its dot (the browser
  globals, the wall clock, the engine's random function) fails the gate like code does.
- **The browser scripts need the Chromium pinned by `playwright-core` 1.66.0**
  (`bun run --cwd packages/shell browsers` installs it; Ubuntu 24.04 at most, hence the
  pinned CI runner). Where that install is not allowed, `CLOVE_CHROMIUM=<path to a
  chromium binary>` makes `smoke`, `frames`, `perf:render` and `pin:drive` use another
  one. `smoke` is fine with it; the `frames` hashes are only valid with the pinned one.
- **`frames` and `perf:render` run locally, not in CI** — the image hashes depend on the
  Chromium version, the times on the machine (SwiftShader). Compare times only relatively.
- **The dev server registers no service worker.** Offline behaviour and „Install game
  data" exist only in the build (`bun run build`, `vite preview`, `npx wrangler dev`).
- **Test helpers that the replays use stay free of Bun APIs** (`tests/assetsRoot.ts`,
  `game-dove/test/helpers.ts`, `game-dovez/test/assets.ts`, `levelReplay.ts`, the bots):
  `replays:cross` bundles them for Node. `import.meta.main` is true for every module
  inside such a bundle, so a script with a main guard is never imported by the runner.
- **Tests read the committed assets, not the originals.** Tests that needed the originals
  were removed; `assets:verify` prints „Originale … nicht vorhanden – Quellenabgleich
  übersprungen" and is still green. That is expected, not a failure to fix.
- **`bun test` takes about two minutes**; almost all of it is the 27 DoveZ level bots
  (`levels.test.ts`, `levelReplays.test.ts`). A single file: `bun test <path>`.
- **The games ask for their original key codes.** The shell translates through `bindKeys`;
  a new action gets a `KeyAction`, never a second key query in the game. Auto-fire and the
  pointer target are part of the input, so they are in the replays.
- **While an HTML screen is open the game sees no keys**, and afterwards a key counts only
  after it has been released. A test or script that holds a key across a screen change
  waits for the release.
- **A key tap can be shorter than a tick** under SwiftShader. Browser scripts hold a key
  until the effect is visible (`checkPauseControls` in `packages/shell/scripts/smoke.ts`).
- **oxfmt does not format Markdown or the replay files** (`.oxfmtrc.json`); the vendored
  agent files (`.agents/skills`, `.agents/sync.mjs`, `.claude/`) are outside lint and
  format because they are copies.
- **Replays prove the port against itself**, not fidelity to the original. A claim about
  the original needs `docs/measurements/` (EXE) or a ticked line in
  `docs/playtest-checklist.md`; only a human with the original ticks those.
- **DOVE saves live in `localStorage`** as `clove:<game>:<key>`; DoveZ saves are JSON at
  the host. The export file format (`amigo-clove-save`, version 1) is defined in
  `packages/core/src/save/SaveFile.ts`; a format change needs a migration step.
- **A window listener in the capture phase that stops an event also keeps it from the
  element it was meant for.** The pin dialog handles Enter and Esc in that listener for
  this reason (`packages/shell/src/debug/pin.ts`); a handler on the textarea never fires.
- **A WebGL canvas is empty when read outside its own draw** unless it keeps its drawing
  buffer. Only pin mode turns that on; a screenshot from a script uses Playwright.
- **The shell environment of a browser script does not carry over** between commands of an
  agent: set `CLOVE_CHROMIUM` in the same command line as `bun run smoke` / `pin:drive`.
- **Do not force game code into named chunks** (`codeSplitting.groups` in
  `packages/shell/vite.config.ts`): grouping game code (then with PixiJS), with or without
  its dependencies, broke the module order at runtime and DoveZ did not start. Only
  three.js's own two files are grouped; DoveZ loads its game and debug views lazily.
- **Code comments and test names are German**, documentation and specs are English.

## Workflow

- Atomic commits, one logical change each; subject in the style of `git log`
  (Conventional Commits prefix with a scope for new work, e.g. `feat(shell): …`,
  `docs: …`, `ci: …`).
- Changes reach `main` through pull requests.
- Visual problems in a running level are reported and verified with **verification pins**
  (skill `verify-pin`, `docs/verification/pins/README.md`): the user pins a spot with F2,
  the agent reads the pin and re-shoots level, seed and tick headlessly after the fix.
- Skills of this repository live in `.agents/skills/` and are mirrored to
  `.claude/skills/`; after editing a repository-own skill run
  `node .agents/sync.mjs --mirror`. `node .agents/sync.mjs --check` fails on a stale mirror
  or an edited vendored file (CI runs it).

## Spec workflow profile

What the shared spec skills (`spec`, `spec-build`, `spec-check`, `spec-extract`,
`spec-fix`, `qa`) need to know about this repository.

- **Design spec** — `docs/specs/2026-09-07-dove-dovez-browser-port.md` (architecture,
  asset pipeline, verification strategy, milestones M0–M9, risks, legal finding). The
  authoritative references for details it has been corrected on: `docs/formats/*.md`
  (file formats, asset layout) and `docs/measurements/*.md` (mechanics from the EXEs).
- **Spec index** — `docs/specs/README.md`.
- **Decisions** — in the design spec, in the section the decision belongs to, marked with
  the milestone in the document's own style (`*(M9)*`), plus the milestone table when the
  status of a milestone changes. Format decisions go to `docs/formats/`. There are no ADRs.
- **Code map** — „Stack and layout" above. Simulation of a game: `packages/game-<game>/src/sim`;
  flow, menus and campaign: `game-dove/src/flow`, `game-dovez/src/game`; renderer:
  `src/render`; everything HTML and every browser API: `packages/shell/src`; contracts
  between shell and game: `packages/core/src/shell`; asset conversion: `packages/assetkit`.
- **Spec questions** — Which game (DOVE, DoveZ, both) or only the shell? Does it touch the
  simulation — and if so, is it an option that is off by default and leaves replays and
  level hashes unchanged? Does the save or export format change (version, migration)? New
  user-visible texts in every language of the game (DOVE de/en, DoveZ de/en/ru, shell
  de/en)? Does it need the original game or the original installation (then it is
  `manual:` or out of reach for an agent)? Does it add to the JS bundle (budget)?
  Front matter: `games: [dove | dovez | shell]`, `milestone: M9`.
- **AC subject** — „The port …", or more specific: „The shell …", „DOVE …", „DoveZ …",
  „The pipeline …".
- **Performance AC example** — „A simulation tick of every DoveZ level takes under 2 ms on
  average in `bun run perf`" (`scripts/perf.ts`; today ≈ 0.2 ms at a 16 ms tick).
- **Tests** — `bun test`: unit and simulation tests in `packages/<pkg>/test/*.test.ts`
  (headless, committed assets; helpers `game-dove/test/helpers.ts`,
  `game-dovez/test/assets.ts`, bots in `game-dovez/test/*bot*.ts`), golden replays in
  `packages/game-*/test/replays/`, architecture tests in `tests/`, shell logic with fake
  hosts in `packages/shell/test` and `packages/core/test`. Browser: the smoke script
  `packages/shell/scripts/smoke.ts` (Playwright, SwiftShader). Red run of one test:
  `bun test <file> -t "<name>"`. Manual only: anything that needs the original game, real
  audio output, a real GPU or device, or game feel.
- **CI-only checks** — none that cannot run locally; `smoke` and `budget` need the pinned
  Chromium (see Gotchas). `frames` and `perf:render` are local-only and not in CI.
- **Build check** — `bun run typecheck` (and `bun run build` when the shell is touched).
- **Conventions** — the hard rules above. Code comments and test names in German, as in
  the existing code; exported functions carry a doc comment. User-visible strings go
  through the text tables of the game or shell (`texts.ts`, `lang.ts`), never inline.
  Forbidden: suppressions, skipped tests, `any`, a renderer or DOM access in `sim/**`, a
  hand-edited asset, a changed golden hash without a stated reason. Done means:
  `bun run check` green, `bun run smoke` green when the shell or a game's `GameModule`
  changed, generated documents up to date.
- **Stopping points** — a new dependency; a change of the save or export format; a change
  that moves a golden replay or level hash; anything that needs the original
  installations (asset rebuild, converter change) or the running original game; a change
  of the `GameModule`/`GameHost` contract; raising a size budget; a test that would have
  to be disabled; everything around rights and publication.
- **Sizing** — one session builds about one M task (~400 changed lines); larger work is
  split into several specs.
- **Commits** — subject as in `git log`: Conventional Commits prefix, scope by package or
  game (`shell`, `core`, `dove`, `dovez`, `assetkit`, `formats`, `three-kit`, `audio`, `ci`,
  `docs`). A hash regeneration never shares a commit with an unrelated change. Example:
  `feat(shell): store saves in IndexedDB (AC-01, AC-02)`.
- **Language** — specs, documentation and commit messages in English; code comments and
  test names in German, as in the existing code.
- **Branches** — `main` is protected; feature branch `feat/<spec-name>`.

<!-- amigo-skills:begin spec-workflow -->
<!-- Managed by .agents/sync.mjs from amigo-labs/skills (agents-md/). Edit it there, not here. -->

## Spec-driven workflow

Features are built spec-driven: first a feature spec `docs/specs/<name>.md` with testable acceptance criteria, then the implementation with tests, then an independent acceptance check. The project specifics (design spec, where decisions go, code map, tests, commits) are in the **spec workflow profile** of this file; the skills read it.

The skills live in `.agents/skills/` (read by Codex, Gemini CLI, Copilot, Cursor, OpenCode and others) and are mirrored to `.claude/skills/` for Claude Code. They are vendored from [amigo-labs/skills](https://github.com/amigo-labs/skills): change them there and run `node .agents/sync.mjs`, never edit the copies here. Skills only this repository has live in `.agents/skills/` too and are mirrored the same way.

| Skill | Purpose |
| ----- | ------- |
| `spec <name>` | Write or revise a feature spec with acceptance criteria and a clarification pass |
| `spec-build <name>` | Implement a feature spec test-first, one commit series per AC block, independent verifier loop |
| `spec-check <name>` | Independent acceptance against a full gate run; only it sets `status: implemented` |
| `spec-extract` | Spec from existing code, or current-state analysis of an open spec |
| `spec-fix <bug>` | Bug fix: root cause, regression test that is red first, minimal fix |
| `qa` | Full gate run (`.agents/gates.json`, mirrors CI) |

An agent that cannot invoke skills by name reads `.agents/skills/<name>/SKILL.md` and follows it. At the start of a task, an agent without a session-start hook runs `node .agents/skills/qa/scripts/open-specs.mjs` to see the open feature specs.

Two kinds of spec live in `docs/specs/`:

| Kind | Status | Owns |
| ---- | ------ | ---- |
| Design spec (named in the profile) | `status: draft`, no acceptance criteria | Architecture, data model, the decisions |
| Feature spec `docs/specs/<name>.md` | `status: todo` / `implemented`, `## Acceptance criteria` | One feature: what it does, how we prove it |

A feature spec references the design-spec sections it builds on and never contradicts them. A feature that needs an architectural decision (cross-crate or cross-package boundary, file format, new dependency, public API shape) gets a decision where the profile says, in the same commit as the spec. The spec index (profile **Spec index**, default `docs/specs/README.md`) lists the feature specs: order, dependencies, done, and the backlog of gaps not yet written as specs.

### Triage

Classify every new input before touching code:

| Input | Approach |
| ----- | -------- |
| New feature or changed behavior ("I want …", "it should …") | Start `spec`, no code before the spec. If the user says "just do it", implement directly. |
| Request touches an existing feature spec | Revise that spec in `spec`'s revision mode, never create a second one |
| Unclear whether small change or feature | Exactly one question: "Capture as spec" / "Implement directly" |
| Bug fix | `spec-fix`: directly, always with a regression test that is red before the fix. If the fix changes specified behavior, revise the spec too. |
| Refactoring, tooling, docs, questions | Directly, no spec |
| "Carry on", "build X", "implement the spec" | `spec-build <name>` |
| "Is X done?", acceptance after manual implementation | `spec-check <name>` |
| Document existing behavior | `spec-extract <area>` |

Only `spec-check` sets a spec to `status: implemented` — never by hand.

### Keeping knowledge

Project knowledge belongs in the repository, not on one machine:

- **Pitfalls and non-obvious knowledge** → `## Gotchas` in this file. Only what cannot be read from code or git history; no noise.
- **Architecture decisions** → where the profile's **Decisions** entry says.
- **Feature-local decisions** → `## Decisions` of the feature spec, with the reason.
- **Progress of a feature** → `## Evidence` of the feature spec (there is no separate status file).
- **Never** into an agent's private memory (e.g. Claude Code auto memory): it stays on one machine.

### Quality gates

- **Run the `qa` skill before finishing any coding task** and report the result. The gate commands are in `.agents/gates.json`: `stop` (seconds: formatting, clippy on the changed crates — the Claude Code Stop hook runs it after every turn that changed code), `fast` (before every commit — the Claude Code commit gate refuses a commit while one is red; other agents run `node .agents/skills/qa/scripts/gates.mjs fast` before committing) and `full` (mirrors CI, `node .agents/skills/qa/scripts/gates.mjs full`).
- **Fix the cause, never lower the gates.** No suppressions (the list is `suppressions` in `.agents/gates.json`), no weakened, skipped or ignored tests. The Claude Code guard hook refuses new suppressions; a justified one is added by the user.
- **Don't loosen the gate configuration**: `.agents/gates.json`, `.agents/skills/qa/scripts/`, `.claude/settings.json` and `.claude/hooks/` change only on the user's explicit request.
- Where a gate names a `fix` command (formatting, lint autofix), that fix is allowed; everything else is fixed in the code. Where a gate has a `note`, follow it.
- `STOP_GATE=off` / `COMMIT_GATE=off` in the environment switch the Claude Code Stop hook / commit gate off, e.g. for a bulk migration — only on the user's request.

<!-- amigo-skills:end spec-workflow -->
