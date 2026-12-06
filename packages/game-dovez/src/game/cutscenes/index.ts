import type { AssetStore, AtlasJson, HudSprite, UiStage } from "@clove/core";
import { atlasSprites } from "../hud";
import { Draw, H, W } from "./kit";
import { SCENES } from "./scenes";

export interface Cutscene {
  /** Die Animation als Bühne der Shell. */
  readonly stage: UiStage;
  /** Die Tonspur des Originalvideos. */
  readonly track: string;
}

/**
 * Die Zwischensequenz zum Video `id` (`video/<name>`): die Animation aus den
 * Spielgrafiken, so lang wie die Tonspur des Originals. `undefined`, wenn es
 * zu `id` keine Szene oder keine Tonspur gibt.
 */
export async function loadCutscene(
  assets: AssetStore,
  id: string,
  /** Schiffstyp des Spielers (0…2). */
  shipType: number,
  /** Sichtprüfung: ab dieser Stelle (Sekunden). */
  from = 0,
): Promise<Cutscene | undefined> {
  const scene = SCENES[id];
  if (!scene || !assets.has(id)) return undefined;
  const entry = assets.entry(id);
  if (entry.kind !== "sound") return undefined;
  const total = entry.frames / entry.sampleRate;

  const lookups = new Map<string, (name: string) => HudSprite | undefined>();
  const preload = new Set<string>();
  await Promise.all(
    scene.atlases.map(async (name) => {
      const atlasId = `atlas/${name}`;
      if (!assets.has(atlasId)) return;
      const json = await assets.json<AtlasJson>(atlasId);
      lookups.set(name, atlasSprites(assets, json));
      for (const page of json.pages) if (assets.has(page)) preload.add(assets.url(page));
    }),
  );
  const sprites = (atlas: string, name: string) => lookups.get(atlas)?.(name);

  return {
    track: assets.url(id),
    stage: {
      kind: "stage",
      width: W,
      height: H,
      preload: [...preload],
      frame(ms) {
        const t = from + ms / 1000;
        if (t >= total) return null;
        const d = new Draw(sprites, shipType);
        scene.draw(d, t, total);
        return d.out;
      },
    },
  };
}
