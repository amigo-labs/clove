import type { AssetStore } from "@clove/core";
import {
  DataTexture,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
  Texture,
  UnsignedByteType,
  type WebGLRenderer,
} from "three";

/**
 * Ausschnitt eines Bildes: Textur, Texturkoordinaten (oben links 0,0) und Größe
 * in Pixeln. Kostet keinen Grafikspeicher — alle Ausschnitte eines Bildes teilen
 * dessen Textur.
 */
export interface Frame {
  readonly texture: Texture;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
  readonly width: number;
  readonly height: number;
}

/** Bildtextur wie im Original: Nearest, ohne Mipmaps, ohne Farbraumumrechnung, oben links 0,0. */
function pixelTexture(t: Texture): Texture {
  t.magFilter = NearestFilter;
  t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  t.flipY = false;
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Lädt Bild-Assets per ID als Texturen und schneidet Teilrechtecke daraus.
 *
 * Besitzt alle Texturen und gibt sie in `destroy()` frei — die Shell wechselt
 * zwischen Spielen, und jede vergessene Textur bleibt im VRAM. Mit `gpu` lädt
 * `load` die Bilder gleich hoch: three.js täte es erst beim ersten Zeichnen,
 * und eine Atlasseite mitten im Level kostet ein Bild.
 *
 * Die Bilder werden beim Dekodieren mit Alpha vormultipliziert (wie bei Pixi);
 * der Sprite-Shader mischt entsprechend (`ONE, ONE_MINUS_SRC_ALPHA`).
 */
export class TextureRegistry {
  private readonly sources = new Map<string, Texture>();
  /** Weiße Fläche für Rechtecke und Punkte (eingefärbt per Tönung). */
  readonly white: Frame;

  constructor(
    private readonly assets: AssetStore,
    private readonly gpu?: Pick<WebGLRenderer, "initTexture">,
  ) {
    const t = pixelTexture(
      new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat, UnsignedByteType),
    );
    this.white = { texture: t, u0: 0, v0: 0, u1: 1, v1: 1, width: 1, height: 1 };
  }

  async load(ids: readonly string[]): Promise<void> {
    await Promise.all(
      ids
        .filter((id) => !this.sources.has(id))
        .map(async (id) => {
          const bytes = await this.assets.bytes(id);
          const file = this.assets.entry(id).file;
          const type = file.endsWith(".webp") ? "image/webp" : "image/png";
          const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }), {
            premultiplyAlpha: "premultiply",
          });
          // zwischendurch geladen? Dann gilt die erste Textur.
          if (this.sources.has(id)) {
            bitmap.close();
            return;
          }
          const texture = pixelTexture(new Texture(bitmap));
          this.gpu?.initTexture(texture);
          this.sources.set(id, texture);
        }),
    );
  }

  get(id: string): Texture {
    const t = this.sources.get(id);
    if (!t) throw new Error(`Textur ${id} ist nicht geladen`);
    return t;
  }

  /** Teilbild `x, y, width, height` in Pixeln des Bildes. */
  frame(id: string, x: number, y: number, width: number, height: number): Frame {
    const texture = this.get(id);
    const image = texture.image as { width: number; height: number };
    return {
      texture,
      u0: x / image.width,
      v0: y / image.height,
      u1: (x + width) / image.width,
      v1: (y + height) / image.height,
      width,
      height,
    };
  }

  /** Gibt einzelne Bilder frei (z. B. die Atlasseiten eines Levels beim Levelwechsel). */
  unload(ids: readonly string[]): void {
    for (const id of ids) {
      const t = this.sources.get(id);
      if (!t) continue;
      this.sources.delete(id);
      release(t);
    }
  }

  destroy(): void {
    for (const t of this.sources.values()) release(t);
    this.sources.clear();
    this.white.texture.dispose();
  }
}

function release(t: Texture): void {
  t.dispose();
  (t.image as ImageBitmap | null)?.close?.();
}
