/**
 * Wurzel der committeten Assets für Tests und Skripte ohne Browser. Nur `node:`-Module,
 * damit dieselben Helfer unter Bun und unter Node laufen (`scripts/replays-cross.ts`
 * bündelt sie für Node; im Bündel zeigt `import.meta.dirname` auf das Bündel, deshalb
 * nennt das Skript die Wurzel über `CLOVE_ASSETS`).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const ASSETS_ROOT = process.env["CLOVE_ASSETS"] ?? join(import.meta.dirname, "../assets");

/** Bytes einer Datei unter `assets/`, oder `undefined`, wenn es sie nicht gibt. */
export async function readAsset(path: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  try {
    const b = await readFile(join(ASSETS_ROOT, path));
    return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}
