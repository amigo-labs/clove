/**
 * Spielt die Referenz-Replays auf der JS-Engine, die diese Datei gerade ausführt, und
 * schreibt das Ergebnis als JSON nach stdout: die Kontroll-Hashes der DOVE-Replays
 * (`packages/game-dove/test/replays/*.json`) und Ende, Ticks, Punkte und Hashes aller
 * DoveZ-Level (`playLevel`). Kein Bun-API – `scripts/replays-cross.ts` bündelt die Datei
 * und führt dasselbe Bündel unter Bun (JavaScriptCore) und Node (V8) aus.
 *
 * Aufruf: `<engine> run.mjs <Ordner der DOVE-Replays>`; die Assets nennt `CLOVE_ASSETS`.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Replay } from "../../packages/core/src/index";
import { runReplay } from "../../packages/game-dove/src/replay";
import { level } from "../../packages/game-dove/test/helpers";
import { LEVEL_SLUGS } from "../../packages/game-dovez/test/assets";
import { playLevel, type LevelReplay } from "../../packages/game-dovez/test/levelReplay";

export interface EngineRun {
  engine: string;
  dove: Record<string, number[]>;
  dovez: Record<string, LevelReplay>;
}

const versions = process.versions as Record<string, string | undefined>;
const engine = versions["bun"]
  ? `Bun ${versions["bun"]} (JavaScriptCore)`
  : `Node ${versions["node"]} (V8 ${versions["v8"]})`;

const dir = process.argv[2];
if (!dir) throw new Error("Ordner der DOVE-Replays fehlt");

const dove: Record<string, number[]> = {};
for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json")).toSorted()) {
  const replay = JSON.parse(await readFile(join(dir, file), "utf8")) as Replay;
  const n = Number(/^level(\d+)$/.exec(replay.level)?.[1]);
  if (!Number.isInteger(n)) throw new Error(`${file}: Level „${replay.level}“ unbekannt`);
  dove[file.replace(/\.json$/, "")] = runReplay(await level(n), replay).hashes;
}

const dovez: Record<string, LevelReplay> = {};
for (const slug of LEVEL_SLUGS) dovez[slug] = await playLevel(slug);

const run: EngineRun = { engine, dove, dovez };
process.stdout.write(`${JSON.stringify(run)}\n`);
