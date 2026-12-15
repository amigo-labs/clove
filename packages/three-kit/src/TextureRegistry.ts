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
import { inflatedNormalMap, normalMap } from "./normals";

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
  /** Normalen je Bildtextur (2,5D-Licht), beim Laden berechnet. */
  private readonly normalMaps = new Map<Texture, Texture>();
  /** Flache Normale für Texturen ohne eigene (z. B. die weiße Fläche). */
  readonly flatNormal: Texture;
  /** Weiße Fläche für Rechtecke und Punkte (eingefärbt per Tönung). */
  readonly white: Frame;

  constructor(
    private readonly assets: AssetStore,
    private readonly gpu?: Pick<WebGLRenderer, "initTexture">,
    /** Art der Normalen je Bild: Relief aus der Helligkeit (Vorgabe) oder aufgeblasen. */
    private readonly normalStyle: (id: string) => NormalStyle = () => "relief",
  ) {
    const t = pixelTexture(
      new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat, UnsignedByteType),
    );
    this.white = { texture: t, u0: 0, v0: 0, u1: 1, v1: 1, width: 1, height: 1 };
    this.flatNormal = pixelTexture(
      new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, RGBAFormat, UnsignedByteType),
    );
  }

  /** Normalen zu einer Textur dieser Registry (flach, wo es keine gibt). */
  normal(texture: Texture): Texture {
    return this.normalMaps.get(texture) ?? this.flatNormal;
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
          const normals = normalsOf(bitmap, this.normalStyle(id));
          if (normals) {
            this.gpu?.initTexture(normals);
            this.normalMaps.set(texture, normals);
          }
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
      this.normalMaps.get(t)?.dispose();
      this.normalMaps.delete(t);
      release(t);
    }
  }

  destroy(): void {
    for (const t of this.sources.values()) release(t);
    this.sources.clear();
    for (const n of this.normalMaps.values()) n.dispose();
    this.normalMaps.clear();
    this.white.texture.dispose();
    this.flatNormal.dispose();
  }
}

function release(t: Texture): void {
  t.dispose();
  (t.image as ImageBitmap | null)?.close?.();
}

/** Wie die Normalen eines Bildes entstehen: Relief (Helligkeit), aufgeblasen (Form) oder keine (unbeleuchtet). */
export type NormalStyle = "relief" | "inflated" | "none";

/** Normalen eines geladenen Bildes; ohne 2D-Canvas (Tests, alte Browser) keine. */
function normalsOf(bitmap: ImageBitmap, style: NormalStyle): Texture | undefined {
  if (style === "none" || typeof OffscreenCanvas === "undefined") return undefined;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext("2d");
  if (!g) return undefined;
  g.drawImage(bitmap, 0, 0);
  const { data } = g.getImageData(0, 0, bitmap.width, bitmap.height);
  return pixelTexture(
    new DataTexture(
      style === "inflated"
        ? inflatedNormalMap(data, bitmap.width, bitmap.height)
        : normalMap(data, bitmap.width, bitmap.height),
      bitmap.width,
      bitmap.height,
      RGBAFormat,
      UnsignedByteType,
    ),
  );
}
