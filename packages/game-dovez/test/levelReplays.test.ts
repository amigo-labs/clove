/**
 * Regressionsschutz je Level: derselbe Bot spielt jedes der 27 Level mit fester Saat bis zum
 * Ende; alle 500 Ticks wird der Zustand geprüft (`stateHash`), dazu Ende, Ticks und Punkte. Ändert
 * sich die Simulation absichtlich, stellt `UPDATE_REPLAYS=1 bun test packages/game-dovez/test/levelReplays.test.ts`
 * die Datei `replays/levels.json` neu her (und der Unterschied gehört in die Beschreibung des Commits).
 * Beweist die Stabilität des Ports gegen sich selbst, nicht die Treue zum Original.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { LEVEL_SLUGS } from "./assets";
import { playLevel, type LevelReplay } from "./levelReplay";

const FILE = join(import.meta.dir, "replays/levels.json");

const update = process.env["UPDATE_REPLAYS"] === "1";
const golden = update
  ? {}
  : ((await Bun.file(FILE)
      .json()
      .catch(() => ({}))) as Record<string, LevelReplay>);
const written: Record<string, LevelReplay> = {};

describe("Level-Replays (Bot, feste Saat)", () => {
  for (const slug of LEVEL_SLUGS) {
    test(
      slug,
      async () => {
        const run = await playLevel(slug);
        if (update) {
          written[slug] = run;
          return;
        }
        const want = golden[slug];
        expect(
          want,
          `${slug}: kein Eintrag in replays/levels.json (UPDATE_REPLAYS=1)`,
        ).toBeDefined();
        expect({ state: run.state, ticks: run.ticks, score: run.score }).toEqual({
          state: want!.state,
          ticks: want!.ticks,
          score: want!.score,
        });
        expect(run.hashes).toEqual(want!.hashes);
      },
      120_000,
    );
  }

  test("Datei schreiben (nur mit UPDATE_REPLAYS=1)", async () => {
    if (!update) return;
    await Bun.write(FILE, `${JSON.stringify(written, null, 1)}\n`);
  });
});
