/**
 * Bildvergleich zweier Läufe von `bun run frames --save=<Ordner>`: je Szene der
 * Anteil der Pixel, die in einem Farbkanal um mehr als `TOLERANCE` von 255
 * abweichen. Gedacht für einen Rendererwechsel, bei dem das Bild gleich bleiben
 * soll, zwei Renderer aber nicht bitgleich runden und mischen
 * (`docs/specs/dove-threejs-renderer.md`, AC-02).
 * Aufruf: `bun scripts/frames-compare.ts <Referenz> <Neu> [--only=<Teil des Namens>]
 * [--max=<Anteil in Prozent, Vorgabe 0.5>] [--min=<Anteil in Prozent>] [--bottom=<Anteil
 * der Bildhöhe>] [--suffix=<Endung der neuen Bilder>]`; Exit 1, wenn eine Szene über
 * `max` oder unter `min` liegt, die Größen abweichen oder ein Bild fehlt. `bottom` vergleicht
 * nur den unteren Streifen (z. B. das HUD), `suffix` vergleicht `name.png` mit
 * `name<suffix>.png` (z. B. 2,5D gegen `-flat`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

/** Abweichung je Kanal, ab der ein Pixel als verschieden zählt (über 8 von 255). */
export const TOLERANCE = 8;

export interface Rgba {
  readonly width: number;
  readonly height: number;
  /** RGBA, 8 Bit je Kanal, zeilenweise. */
  readonly data: Uint8Array;
}

/** Dekodiert ein PNG mit 8 Bit je Kanal (RGB oder RGBA, ohne Interlacing), wie Playwright es schreibt. */
export function decodePng(bytes: Uint8Array): Rgba {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  while (pos < bytes.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const body = bytes.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      const depth = body[8];
      const color = body[9];
      if (depth !== 8 || (color !== 2 && color !== 6) || body[12] !== 0)
        throw new Error(
          `PNG: nur 8 Bit RGB/RGBA ohne Interlacing (Tiefe ${depth}, Farbe ${color})`,
        );
      channels = color === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = rows.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : undefined;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels]! : 0;
      const b = up ? up[x]! : 0;
      const c = up && x >= channels ? up[x - channels]! : 0;
      let v = src[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    data[i * 4] = rows[j]!;
    data[i * 4 + 1] = rows[j + 1]!;
    data[i * 4 + 2] = rows[j + 2]!;
    data[i * 4 + 3] = channels === 4 ? rows[j + 3]! : 255;
  }
  return { width, height, data };
}

/**
 * Anteil (0…1) der Pixel, die in mindestens einem Kanal um mehr als `TOLERANCE`
 * abweichen; `undefined`, wenn die Größen verschieden sind. `bottom` (0…1): nur der
 * untere Streifen dieses Anteils der Bildhöhe.
 */
export function differingShare(a: Rgba, b: Rgba, bottom = 1): number | undefined {
  if (a.width !== b.width || a.height !== b.height) return undefined;
  const firstRow = a.height - Math.round(a.height * bottom);
  const pixels = a.width * (a.height - firstRow);
  let differing = 0;
  for (let i = firstRow * a.width * 4; i < a.width * a.height * 4; i += 4) {
    for (let k = 0; k < 4; k++) {
      if (Math.abs(a.data[i + k]! - b.data[i + k]!) > TOLERANCE) {
        differing++;
        break;
      }
    }
  }
  return pixels === 0 ? 0 : differing / pixels;
}

/** Wert einer Option `--name=wert`. */
const opt = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

if (import.meta.main) {
  const [refDir, newDir] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!refDir || !newDir) {
    console.error("Aufruf: bun scripts/frames-compare.ts <Referenz> <Neu> [--only=…] [--max=0.5]");
    process.exit(2);
  }
  const only = opt("only");
  const max = Number(opt("max") ?? 0.5) / 100;
  const min = Number(opt("min") ?? 0) / 100;
  const bottom = Number(opt("bottom") ?? 1);
  const suffix = opt("suffix") ?? "";
  const names = readdirSync(refDir)
    .filter((f) => f.endsWith(".png") && (!only || f.includes(only)))
    .filter((f) => !suffix || !f.endsWith(`${suffix}.png`))
    .toSorted();
  let failed = 0;
  for (const name of names) {
    let line: string;
    try {
      const share = differingShare(
        decodePng(readFileSync(join(refDir, name))),
        decodePng(readFileSync(join(newDir, name.replace(/\.png$/, `${suffix}.png`)))),
        bottom,
      );
      if (share === undefined) line = "Größe verschieden";
      else line = `${(share * 100).toFixed(3)} % der Pixel verschieden`;
      if (share === undefined || share > max || share < min) {
        failed++;
        line += share !== undefined && share < min ? "  ← zu gleich" : "  ← über der Grenze";
      }
    } catch (e) {
      failed++;
      line = `Fehler: ${e instanceof Error ? e.message : String(e)}`;
    }
    console.log(`${name.replace(/\.png$/, "").padEnd(24)} ${line}`);
  }
  if (names.length === 0) {
    console.error("Keine Bilder gefunden.");
    process.exit(1);
  }
  console.log(
    failed
      ? `${failed} Szene(n) außerhalb von ${min * 100}–${max * 100} %.`
      : `Alle ${names.length} Szenen innerhalb von ${min * 100}–${max * 100} %.`,
  );
  process.exit(failed ? 1 : 0);
}
