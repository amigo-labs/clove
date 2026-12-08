/** Level aus den gebauten Assets (`assets/dovez`) für Simulationstests, ohne Browser. */
import type { AtlasJson, Manifest } from "@clove/core";
import {
  parseDovezLevelDat,
  type DovezLevel,
  type PlayStep,
  type RadioTexts,
} from "@clove/formats";
import type { SpriteSource } from "../src/sim/surfaces";
import { readAsset } from "../../../tests/assetsRoot";

async function read(path: string): Promise<Uint8Array> {
  const bytes = await readAsset(`dovez/${path}`);
  if (!bytes) throw new Error(`assets/dovez/${path} fehlt`);
  return bytes;
}

const manifest = JSON.parse(new TextDecoder().decode(await read("manifest.json"))) as Manifest;

/** Gibt es dieses Asset im Manifest? */
export function hasAsset(id: string): boolean {
  return manifest.entries.some((e) => e.id === id);
}

async function file(id: string): Promise<Uint8Array> {
  const e = manifest.entries.find((x) => x.id === id);
  if (!e) throw new Error(`Asset ${id} fehlt`);
  return read(e.file);
}

export const LEVEL_SLUGS = manifest.entries
  .filter((e) => e.id.startsWith("leveldat/"))
  .map((e) => e.id.slice("leveldat/".length))
  .toSorted();

export async function loadTestLevel(
  slug: string,
): Promise<{ level: DovezLevel; sprites: SpriteSource }> {
  const level = parseDovezLevelDat(await file(`leveldat/${slug}`));
  const atlas = JSON.parse(new TextDecoder().decode(await file(`atlas/${slug}`))) as AtlasJson;
  const cb = hasAsset(`contours/${slug}`) ? await file(`contours/${slug}`) : new Uint8Array(0);
  const contours = new Int16Array(cb.buffer.slice(cb.byteOffset, cb.byteOffset + cb.byteLength));
  return {
    level,
    sprites: {
      size: (key) => atlas.sprites[key],
      contour: (key) => {
        const o = atlas.contours[key];
        if (o === undefined) return undefined;
        const h = contours[o + 1] as number;
        return contours.subarray(o, o + 4 + h * 2);
      },
    },
  };
}

/** Funktexte eines Levels (`radio/<slug>`), Deutsch, Englisch und Russisch. */
export async function loadTestRadio(
  slug: string,
): Promise<{ de: RadioTexts; en: RadioTexts; ru: RadioTexts } | undefined> {
  if (!hasAsset(`radio/${slug}`)) return undefined;
  return JSON.parse(new TextDecoder().decode(await file(`radio/${slug}`))) as {
    de: RadioTexts;
    en: RadioTexts;
    ru: RadioTexts;
  };
}

/** Das Kampagnenskript (`data/play`, aus `Play.txt`). */
export async function loadPlaySteps(): Promise<PlayStep[]> {
  return JSON.parse(new TextDecoder().decode(await file("data/play"))) as PlayStep[];
}
