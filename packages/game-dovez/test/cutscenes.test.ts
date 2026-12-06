/** Zwischensequenzen: je Video des Originals eine nachgebaute Szene, so lang wie dessen Tonspur. */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { AssetStore, AtlasJson, HudSprite, Manifest } from "@clove/core";
import { loadCutscene } from "../src/game/cutscenes";
import { Draw } from "../src/game/cutscenes/kit";
import { SCENES } from "../src/game/cutscenes/scenes";

const ROOT = join(import.meta.dir, "../../../assets/dovez");
const manifest = (await Bun.file(join(ROOT, "manifest.json")).json()) as Manifest;
const entry = (id: string) => {
  const e = manifest.entries.find((x) => x.id === id);
  if (!e) throw new Error(`Asset ${id} fehlt`);
  return e;
};
const assets = {
  has: (id: string) => manifest.entries.some((e) => e.id === id),
  entry,
  url: (id: string) => `/assets/${entry(id).file}`,
  json: (id: string) => Bun.file(join(ROOT, entry(id).file)).json(),
} as unknown as AssetStore;

const videos = manifest.entries.filter((e) => e.id.startsWith("video/"));

describe("Zwischensequenzen", () => {
  test("jedes der 14 Videos ist eine Tonspur mit eigener Szene", () => {
    expect(videos.length).toBe(14);
    for (const e of videos) {
      expect(e.kind).toBe("sound");
      expect(SCENES[e.id]).toBeDefined();
    }
    expect(Object.keys(SCENES).toSorted()).toEqual(videos.map((e) => e.id).toSorted());
  });

  test("die Bühne läuft so lang wie die Tonspur und zeichnet durchgehend", async () => {
    for (const e of videos) {
      if (e.kind !== "sound") continue;
      const cut = await loadCutscene(assets, e.id, 0);
      if (!cut) throw new Error(`${e.id}: keine Zwischensequenz`);
      const total = e.frames / e.sampleRate;
      expect(cut.track).toBe(`/assets/${e.file}`);
      expect(cut.stage.preload?.length).toBeGreaterThan(2);
      for (let t = 0.25; t < total; t += 0.5)
        expect(cut.stage.frame(t * 1000)?.length ?? 0).toBeGreaterThan(0);
      expect(cut.stage.frame(total * 1000 + 1)).toBeNull();
    }
  });

  test("alle Grafiken der Szenen gibt es in den genannten Atlanten", async () => {
    for (const [id, scene] of Object.entries(SCENES)) {
      const atlases = new Map<string, AtlasJson>();
      for (const name of scene.atlases)
        atlases.set(name, (await assets.json(`atlas/${name}`)) as AtlasJson);
      const missing = new Set<string>();
      const sprite: HudSprite = { url: "x", x: 0, y: 0, w: 64, h: 64, sheetW: 64, sheetH: 64 };
      const e = entry(id);
      const total = e.kind === "sound" ? e.frames / e.sampleRate : 0;
      for (let ship = 0; ship < 3; ship++)
        for (let t = 0; t < total; t += 0.2) {
          const d = new Draw((atlas, name) => {
            if (atlases.get(atlas)?.sprites[name]) return sprite;
            missing.add(`${atlas}:${name}`);
            return undefined;
          }, ship);
          scene.draw(d, t, total);
        }
      expect([...missing]).toEqual([]);
    }
  });

  test("ohne Szene oder Tonspur: keine Zwischensequenz", async () => {
    expect(await loadCutscene(assets, "video/gibt_es_nicht", 0)).toBeUndefined();
    expect(await loadCutscene(assets, "atlas/spiel", 0)).toBeUndefined();
  });
});
