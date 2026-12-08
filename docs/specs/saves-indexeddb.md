---
status: todo
created: 2026-12-08
size: M
design: [„Launcher shell" (savegames, export/import), milestone table M5 („Open: … savegames in IndexedDB")]
games: [shell]
milestone: M9
---

# Saves in IndexedDB

## Context

The design spec asks for savegames in IndexedDB with a `localStorage` mirror for the
settings, versioned records with a migration chain, and a mandatory export/import
(section „Launcher shell"). M5 delivered everything except the database: both games store
through `GameHost.storage` (a synchronous key/value store), and the shell keeps those
values in `localStorage` as `clove:<game>:<key>`. `localStorage` is small (about 5 MB per
origin), is the first thing a browser clears, and cannot be marked persistent. A
played-through DoveZ campaign is hours of work, and its 21 save slots plus profile,
highscores and unlocks live there today.

Already decided: the games keep their flow, rules and save contents; the contract
`KeyValueStore` stays synchronous (changing it is a stopping point); the export file
format `amigo-clove-save` version 1 stays as it is.

## Scope

### In scope

- The shell stores every value a game writes in an IndexedDB database.
- One-time takeover of the values that are in `localStorage` today.
- Behaviour when IndexedDB is missing, blocked or full.
- Export and import read and write the database.
- A request for persistent storage once there is something worth keeping.

### Out of scope

- The settings (`clove:settings`) — because the design spec keeps them in `localStorage`
  (they are needed before anything asynchronous has finished, e.g. the language).
- A change of what the games store, or of the export file format — because both work and
  a format change needs a migration nobody has asked for.
- Synchronisation between devices or accounts — because the port has no server.
- Game assets — because they live in the Cache API by design.

## Acceptance criteria

- [ ] AC-01 (always): The shell keeps every value a game writes through `GameHost.storage`
  in an IndexedDB database of the origin, addressed by game and key; a value written
  before a reload is read back unchanged after it.
- [ ] AC-02 (always): The games read their values synchronously from the first statement
  of `boot()`: a value stored in an earlier session is returned by the first `get`.
- [ ] AC-03 (event): When the shell starts with values under `clove:<game>:<key>` in
  `localStorage` and none for that game in the database, then all of them are in the
  database afterwards, and they are removed from `localStorage` only after the database
  has confirmed the write.
- [ ] AC-04 (event): When the takeover of AC-03 is interrupted (page closed, write
  failed), then the next start finds every value either in the database or still in
  `localStorage`, and completes the takeover; no value is lost or duplicated with
  differing content.
- [ ] AC-05 (always): The settings stay readable from `localStorage` under
  `clove:settings`; a saved language applies to the first screen the shell draws.
- [ ] AC-06 (error): If IndexedDB is unavailable or cannot be opened (private window,
  blocked storage, upgrade blocked by another tab), then the games start and store as
  today (`localStorage`, without it in memory), and the save page of the settings says
  that saves are not stored durably.
- [ ] AC-07 (error): If a write to the database fails (quota exceeded), then the value
  stays valid for the running session, the game does not crash, and the save page says
  that the last change could not be stored.
- [ ] AC-08 (event): When a game sets a value and the page is reloaded 100 ms later, then
  the value is there after the reload.
- [ ] AC-09 (always): The export contains exactly the values of all games as the games
  would read them, in the file format `amigo-clove-save` version 1; a file exported
  before this feature imports without change of meaning.
- [ ] AC-10 (event): When a save file is imported, then each game in the file has exactly
  the file's values in the database after the import, games missing from the file are
  untouched, and a game started afterwards reads the imported values.
- [ ] AC-11 (event): When the database was created by an older version of the shell, then
  opening it raises it step by step to the current version without losing a value.
- [ ] AC-12 (event): When the first value of a game is stored in the database, then the
  shell asks the browser for persistent storage once per session, without a prompt of its
  own; a refusal changes nothing else.
- [ ] AC-13 (always): The golden replays and level hashes are unchanged, and the JS size
  budget (`bun run budget`) holds.

## Technical notes

`GameHost.storage` is synchronous, IndexedDB is not. The observable requirement is AC-02
and AC-08; the obvious shape is a per-game snapshot read before `boot()` and writes that
are queued and flushed (also on `pagehide`). How that is built is the implementation's
choice.

Two tabs: each tab reads its snapshot at game start. The last write per key wins; a tab
does not see the other tab's later writes until its game is started again. This is what
`localStorage` does today from the games' point of view (they read at their own times).

## Edge cases

| Scenario | Expected behavior |
| -------- | ----------------- |
| Values in `localStorage` **and** in the database for the same game (takeover already done, an old tab wrote again) | The database wins; the stale `localStorage` values of that game are removed |
| Import while a game is running | Not possible: import is on the settings page, which is not open during a level; a game started afterwards reads the imported values (AC-10) |
| Database deleted by the browser between sessions | The games start with defaults, as after clearing `localStorage` today; no error page |
| A value of several hundred KB | Stored and read back unchanged; no size limit of the shell's own |
| Key or game id with characters outside `[a-z0-9-]` | Stored and exported as written; the export keeps its present rule for which keys it lists |
| Two tabs write the same key | Last write wins; no corruption of other keys |

## Assumptions

| Assumption | Reason | Risk |
| ---------- | ------ | ---- |
| No new dependency: logic is tested against an in-memory stand-in of a small store interface, the real IndexedDB in the browser smoke test | A dependency is a stopping point; Bun has no IndexedDB | The stand-in can differ from real transactions; AC-03, AC-04 and AC-08 therefore need the browser |
| The settings page that shows export/import is the place for the notes of AC-06 and AC-07 | It is where saves are handled today | A player who never opens the page does not see the note |
| Texts for the two notes are needed in German and English (the shell's languages) | Shell texts exist in `de` and `en` | — |

## Open questions

- Should a failed write (AC-07) also show a message during the game, or is the note on
  the save page enough? A message in a level interrupts play; none can cost a save.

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
| AC-11 |      | open   |        |
| AC-12 |      | open   |        |
| AC-13 |      | open   |        |

## Decisions

- 2026-12-08: `KeyValueStore` stays synchronous — because both games read their options
  and saves inline in their flow, and changing the contract between shell and game is a
  stopping point.
