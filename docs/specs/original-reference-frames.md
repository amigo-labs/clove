---
status: todo
created: 2026-12-08
size: M
design: [„Verification" point 4 (reference screenshots), „What is not testable", milestone table M4/M7/M8 („Open: comparison against the original")]
games: [dove, dovez]
milestone: M9
---

# Reference frames of the original

## Context

Everything automated so far proves the port against itself. The comparison against the
running original is the one item still open in M4, M7 and M8. The design spec plans it as
a small, selective set: frames grabbed from a recording of the original (title image,
console with each weapon colour per stage, curtain, a boss, …), compared with the port's
render at the same tick — „target count ~15 images for DOVE, ~10 for DoveZ, as a smoke
test ‚does it look right', not as pixel proof", and explicitly no frame-by-frame comparison
of whole levels.

None of this exists: no reference pictures, no list of scenes, no comparison. The pieces
it can build on do: URL options start any level at a tick with given equipment, and
`pin:drive` reaches a tick exactly and takes the canvas picture
(`docs/verification/pins/README.md`).

The original games are not in the repository and cannot be run by an agent. Recording
them is a person's work; this spec is about everything around it, so that the person only
has to record and drop in pictures.

## Scope

### In scope

- A catalogue of reference scenes: for each, how the port reaches it and which part of the
  picture is compared.
- A command that renders the port's side of every scene and compares it with the
  reference picture, where one exists.
- A report a person can read: per scene the share of differing pixels and a picture that
  shows where.
- Instructions for recording the original so that the pictures fit.

### Out of scope

- Recording the original — because it needs the original game and a person; it is the
  manual criterion AC-09.
- Frame-by-frame comparison of whole levels — because the design spec rules it out (the
  VB6 timer resolution is not reproducible).
- Audio — because the design spec lists audio equivalence as not testable.
- Ticking lines in `docs/playtest-checklist.md` — because only a person who compared
  against the original does that.
- Running the comparison in CI as a gate — because a difference to the original is a
  finding to judge, not a regression of the port; `render-checks-in-ci` guards the port's
  own image.

## Acceptance criteria

- [ ] AC-01 (always): The catalogue lists at least 15 scenes for DOVE and 10 for DoveZ,
  each with a name, the game, the URL options and tick that reach it in the port, the
  display settings, the rectangle that is compared, and what the scene is meant to show.
- [ ] AC-02 (always): The DOVE scenes cover the title image, the console with each weapon
  colour in each stage, the curtain and at least one boss; the DoveZ scenes cover the main
  menu background or a logo, both ships, at least one boss and at least five different
  levels.
- [ ] AC-03 (event): When the comparison runs, then for every catalogue scene the port's
  picture is rendered at exactly the catalogue's tick with the original HUD and at the
  original resolution without scaling filters.
- [ ] AC-04 (event): When a reference picture exists for a scene, then the report states
  the share of pixels in the compared rectangle that differ by more than the scene's
  tolerance, and a difference picture marks them.
- [ ] AC-05 (error): If a scene has no reference picture, then the report lists it as
  „missing" and still writes the port's picture, so that a person can compare by eye; the
  run does not fail for that reason.
- [ ] AC-06 (error): If a reference picture has a size other than the game's resolution
  (640 × 480, 800 × 600), then the report says so for that scene and does not compare it.
- [ ] AC-07 (always): Two runs of the comparison on the same commit and browser produce
  the same numbers.
- [ ] AC-08 (always): The instructions say how to record the original for the catalogue:
  resolution, capture settings, how to find the frame that belongs to a tick, the file
  name and folder for each scene, and what cannot be made to match (timer resolution,
  random effects).
- [ ] AC-09 (event, manual: needs the original game and a person to record it): When the
  reference pictures of all catalogue scenes are in place, then the report shows a result
  for every scene, and each difference above the scene's tolerance is either fixed or
  listed with its cause in `docs/playtest-checklist.md` under „Deliberately approximated".
- [ ] AC-10 (always): The golden replays and level hashes are unchanged, and the
  production bundle does not grow (`bun run budget`).

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| A scene with random or time-dependent effects (stars, sparks, weather) | Its compared rectangle excludes them, or its tolerance is set in the catalogue with the reason |
| The recording is one tick early or late | The instructions give a tick with a visible event near each scene to align on; the catalogue may name a tick range, and the report takes the best match within it and says which tick |
| The original picture is recorded scaled or with a window border | Not compared (AC-06); the instructions say how to avoid it |
| A reference picture exists for a scene that is no longer in the catalogue | Listed as „unused" in the report |
| The comparison runs with a browser other than the pinned one | Runs and says so; numbers of different browsers are not compared with each other |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| Reference pictures of the original may be committed | According to the repository owner, the permission of the rights holder for the original assets has been obtained (README „Legal"); the assets themselves are already committed | Whether recordings of the running original are meant too is the owner's call (open question on where they live); AC-05 makes the tool work without them |
| About 25 PNGs of 640 × 480 / 800 × 600 are acceptable for the repository size (risk R2) | A few MB once | — |
| The original's display can be reached by the port exactly with `hud: original`, `resolution: original`, integer scale 1 | That is the design of the display options | A difference here is itself a finding |
| The person recording has the originals running (design spec: „Reference recordings: available") | Constraint set by the user | Without it AC-09 stays open; README says the original „is not available to play" at the moment |

## Open questions

- Which person records the original, and on which system does it run today? README says
  the original is currently not available to play; AC-09 waits on this.
- Where do the reference pictures live — in the repository (proposed:
  `docs/reference/<game>/<scene>.png`) or outside it?
- Default tolerance: exact RGB match, or a small per-channel tolerance for 16-bit colour
  conversion of the original's display mode?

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
