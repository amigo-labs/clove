/**
 * Replays auf zwei JS-Engines (Spezifikation „Verification", Punkt 3): die DOVE-Referenz-
 * Replays und die DoveZ-Level-Replays laufen unter Bun (JavaScriptCore) und unter Node (V8);
 * beide müssen die committeten Hashes treffen und damit einander. Eine Abweichung ist das
 * Frühwarnzeichen für Rechnungen, die nicht auf jeder Engine dasselbe ergeben (Gleitkomma,
 * `Math.sin`/`cos`/`atan`/`pow` in der DoveZ-Simulation, Risiko R3).
 *
 * Node lädt die Pakete nicht direkt (TypeScript ohne Dateiendungen, Workspace-Exporte auf
 * `.ts`); deshalb bündelt `bun build --target=node` den Läufer `scripts/replays/run.ts`
 * einmal, und **dasselbe Bündel** läuft auf beiden Engines.
 *
 * Aufruf: `bun run replays:cross`. Ende 0 nur, wenn beide Engines liefen und alles stimmt –
 * „konnte nicht prüfen" ist nicht „geprüft".
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HASH_INTERVAL, type Replay } from "../packages/core/src/index";
import { LEVEL_HASH_STEP, type LevelReplay } from "../packages/game-dovez/test/levelReplay";
import type { EngineRun } from "./replays/run";

const ROOT = join(import.meta.dir, "..");
const DOVE_REPLAYS = join(ROOT, "packages/game-dove/test/replays");
const DOVEZ_GOLDEN = join(ROOT, "packages/game-dovez/test/replays/levels.json");

const out = await mkdtemp(join(tmpdir(), "clove-replays-"));
const failures: string[] = [];

/** Erster Index, an dem sich zwei Hash-Folgen unterscheiden (auch in der Länge), sonst -1. */
function firstDiff(a: readonly number[], b: readonly number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}

/** Vergleicht einen Lauf mit einer Referenz und meldet je Replay die erste Abweichung. */
function compare(what: string, run: EngineRun, dove: EngineRun["dove"], dovez: EngineRun["dovez"]) {
  for (const name of new Set([...Object.keys(dove), ...Object.keys(run.dove)])) {
    const want = dove[name];
    const got = run.dove[name];
    if (!want || !got) {
      failures.push(`${what}: DOVE ${name} fehlt auf einer Seite`);
      continue;
    }
    const at = firstDiff(want, got);
    if (at >= 0) {
      failures.push(
        `${what}: DOVE ${name} weicht ab in den Ticks ${at * HASH_INTERVAL}–${(at + 1) * HASH_INTERVAL - 1} ` +
          `(Hash ${at}: ${want[at]} ≠ ${got[at]})`,
      );
    }
  }
  for (const slug of new Set([...Object.keys(dovez), ...Object.keys(run.dovez)])) {
    const want = dovez[slug];
    const got = run.dovez[slug];
    if (!want || !got) {
      failures.push(`${what}: DoveZ ${slug} fehlt auf einer Seite`);
      continue;
    }
    const at = firstDiff(want.hashes, got.hashes);
    if (at >= 0) {
      failures.push(
        `${what}: DoveZ ${slug} weicht ab in den Ticks ${at * LEVEL_HASH_STEP}–${(at + 1) * LEVEL_HASH_STEP - 1} ` +
          `(Hash ${at}: ${want.hashes[at]} ≠ ${got.hashes[at]})`,
      );
    } else if (want.state !== got.state || want.ticks !== got.ticks || want.score !== got.score) {
      failures.push(
        `${what}: DoveZ ${slug} endet anders (Zustand ${want.state}/${got.state}, ` +
          `Ticks ${want.ticks}/${got.ticks}, Punkte ${want.score}/${got.score})`,
      );
    }
  }
}

/** Umfang eines Laufs für die Ausgabe. */
function count(r: EngineRun): string {
  return `${Object.keys(r.dove).length} DOVE-Replays, ${Object.keys(r.dovez).length} DoveZ-Level`;
}

/** Führt das Bündel auf einer Engine aus und liest ihr JSON. */
async function runOn(cmd: string, bundle: string): Promise<EngineRun> {
  const proc = Bun.spawn([cmd, bundle, DOVE_REPLAYS], {
    cwd: out,
    env: { ...process.env, CLOVE_ASSETS: join(ROOT, "assets") },
    stdout: "pipe",
    stderr: "inherit",
  });
  const [text, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  if (code !== 0) throw new Error(`${cmd} endet mit ${code}`);
  return JSON.parse(text) as EngineRun;
}

try {
  const build = await Bun.build({
    entrypoints: [join(ROOT, "scripts/replays/run.ts")],
    outdir: out,
    target: "node",
    format: "esm",
    naming: "run.mjs",
  });
  if (!build.success) throw new Error(`Bündeln scheitert:\n${build.logs.join("\n")}`);
  const bundle = join(out, "run.mjs");

  const [bun, node] = await Promise.all([runOn(process.execPath, bundle), runOn("node", bundle)]);

  const dove: EngineRun["dove"] = {};
  for (const name of Object.keys(bun.dove)) {
    const replay = (await Bun.file(join(DOVE_REPLAYS, `${name}.json`)).json()) as Replay;
    dove[name] = [...replay.hashes];
  }
  const dovez = (await Bun.file(DOVEZ_GOLDEN).json()) as Record<string, LevelReplay>;

  console.log(`${bun.engine}: ${count(bun)}`);
  console.log(`${node.engine}: ${count(node)}`);
  if (Object.keys(bun.dove).length === 0 || Object.keys(bun.dovez).length === 0) {
    failures.push("keine Replays gefunden");
  }

  compare("Bun gegen die Referenz", bun, dove, dovez);
  compare("Node gegen die Referenz", node, dove, dovez);
  compare("Node gegen Bun", node, bun.dove, bun.dovez);
} finally {
  await rm(out, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Beide Engines treffen jeden Referenz-Hash.");
