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

/** Ein Lauf samt dem, was nicht in `replays/levels.json` steht. */
export interface LevelRun {
  readonly replay: LevelReplay;
  /** Höchste Zahl gleichzeitig lebender Gegner, alle 50 Ticks gezählt (Leck-Hinweis). */
  readonly peakEnemies: number;
  /** Tick-Grenze, bis zu der das Level geschafft sein muss: Levellänge + 3000, höchstens 60000. */
  readonly tickLimit: number;
}

/**
 * Jedes Level wird je Prozess einmal gespielt: `levels.test.ts` (spielbar bis zum Ende) und
 * `levelReplays.test.ts` (Hashes) prüfen denselben Lauf.
 */
const runs = new Map<string, Promise<LevelRun>>();

/** Der Lauf von `slug` mit seinem Bot und Saat 1 (unverwundbar), beim ersten Aufruf gespielt. */
export function levelRun(slug: string): Promise<LevelRun> {
  let run = runs.get(slug);
  if (!run) {
    run = play(slug);
    runs.set(slug, run);
  }
  return run;
}

/** Spielt `slug` mit seinem Bot und Saat 1 und liefert Ende, Ticks, Punkte und Hashes. */
export async function playLevel(slug: string): Promise<LevelReplay> {
  return (await levelRun(slug)).replay;
}

async function play(slug: string): Promise<LevelRun> {
  const { level, sprites } = await loadTestLevel(slug);
  const w = new World(level, sprites, { seed: 1 });
  const bot = botFor(slug);
  const hashes: number[] = [];
  let peak = 0;
  let t = 0;
  for (; t < MAX && w.state === 0; t++) {
    for (const p of w.players) p.invulnerable = 2;
    w.step([bot(w), NO_INPUT]);
    w.events.length = 0;
    if ((t + 1) % LEVEL_HASH_STEP === 0) hashes.push(stateHash(w));
    if (t % 50 === 0) {
      let alive = 0;
      for (const e of w.enemies.items) if (e?.alive) alive++;
      if (alive > peak) peak = alive;
    }
  }
  return {
    replay: { state: w.state, ticks: t, score: w.score[0] ?? 0, hashes },
    peakEnemies: peak,
    tickLimit: Math.min(level.levelLength + 3000, MAX),
  };
}
