/**
 * Ein Level-Replay: der Bot des Levels spielt mit fester Saat bis zum Ende, alle 500 Ticks
 * wird der Zustand geprüft (`stateHash`). Ohne Bun-API, damit derselbe Lauf unter Bun
 * (`levelReplays.test.ts`) und unter Node (`scripts/replays-cross.ts`) stattfindet.
 */
import { NO_INPUT } from "../src/sim/player";
import { World } from "../src/sim/world";
import { loadTestLevel } from "./assets";
import { botFor } from "./levelBots";
import { stateHash } from "./stateHash";

/** Abstand der Kontroll-Hashes in Ticks. */
export const LEVEL_HASH_STEP = 500;
const MAX = 60_000;

export interface LevelReplay {
  state: number;
  ticks: number;
  score: number;
  hashes: number[];
}

/** Spielt `slug` mit seinem Bot und Saat 1 und liefert Ende, Ticks, Punkte und Hashes. */
export async function playLevel(slug: string): Promise<LevelReplay> {
  const { level, sprites } = await loadTestLevel(slug);
  const w = new World(level, sprites, { seed: 1 });
  const bot = botFor(slug);
  const hashes: number[] = [];
  let t = 0;
  for (; t < MAX && w.state === 0; t++) {
    for (const p of w.players) p.invulnerable = 2;
    w.step([bot(w), NO_INPUT]);
    w.events.length = 0;
    if ((t + 1) % LEVEL_HASH_STEP === 0) hashes.push(stateHash(w));
  }
  return { state: w.state, ticks: t, score: w.score[0] ?? 0, hashes };
}
