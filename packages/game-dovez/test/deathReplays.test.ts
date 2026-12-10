/**
 * Regressionsschutz für den Weg, den die Level-Replays auslassen (dort ist der Bot
 * unverwundbar): verwundbare Spieler sterben, die Welt lädt den Checkpoint und spielt weiter,
 * allein und zu zweit. Je Level und Spielerzahl stehen Ende, Ticks, Leben, Punkte und eine
 * Prüfsumme über den Zustand alle 100 Ticks in `replays/deaths.json`; über alle Läufe gehen
 * mehr als hundert Leben verloren. Ändert sich die Simulation absichtlich, stellt
 * `UPDATE_REPLAYS=1 bun test packages/game-dovez/test/deathReplays.test.ts` die Datei neu her.
 * Beweist die Stabilität des Ports gegen sich selbst, nicht die Treue zum Original.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { NO_INPUT } from "../src/sim/player";
import { World } from "../src/sim/world";
import { LEVEL_SLUGS, loadTestLevel } from "./assets";
import { botFor } from "./levelBots";
import { stateHash } from "./stateHash";

interface DeathReplay {
  state: number;
  ticks: number;
  lives: number;
  score: number[];
  /** Alle Zustands-Hashes (alle 100 Ticks) zu einem gefaltet (FNV-1a). */
  hash: number;
}

const FILE = join(import.meta.dir, "replays/deaths.json");
const MAX = 15_000;
const update = process.env["UPDATE_REPLAYS"] === "1";
const golden = update
  ? {}
  : ((await Bun.file(FILE)
      .json()
      .catch(() => ({}))) as Record<string, DeathReplay>);
const played: Record<string, DeathReplay> = {};
let livesLost = 0;

/** Spielt `slug` verwundbar: Spieler 1 mit dem Bot des Levels, Spieler 2 feuert und pendelt. */
async function play(slug: string, players: 1 | 2): Promise<DeathReplay> {
  const { level, sprites } = await loadTestLevel(slug);
  const w = new World(level, sprites, { seed: 1, players });
  const bot = botFor(slug);
  const lives = w.lives;
  let hash = 0x811c9dc5;
  let t = 0;
  for (; t < MAX && w.state === 0; t++) {
    w.step([bot(w), { ...NO_INPUT, fire: true, up: t % 90 < 30, down: t % 90 >= 60 }]);
    w.events.length = 0;
    if ((t + 1) % 100 === 0) hash = Math.imul(hash ^ stateHash(w), 0x01000193) >>> 0;
  }
  livesLost += lives - w.lives;
  return { state: w.state, ticks: t, lives: w.lives, score: [...w.score], hash };
}

describe("Replays mit Tod und Checkpoint (verwundbar, feste Saat)", () => {
  for (const slug of LEVEL_SLUGS) {
    for (const players of [1, 2] as const) {
      const key = `${slug}/${players}`;
      test(
        key,
        async () => {
          const run = await play(slug, players);
          played[key] = run;
          if (update) return;
          expect(golden[key], `${key}: kein Eintrag in replays/deaths.json`).toBeDefined();
          expect(run).toEqual(golden[key]!);
        },
        60_000,
      );
    }
  }

  test("die Läufe verlieren Leben und laden Checkpoints", () => {
    expect(livesLost).toBeGreaterThan(50);
  });

  test("Datei schreiben (nur mit UPDATE_REPLAYS=1)", async () => {
    if (!update) return;
    await Bun.write(FILE, `${JSON.stringify(played, null, 1)}\n`);
  });
});
