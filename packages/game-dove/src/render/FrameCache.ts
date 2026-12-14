import { type Frame, RectCache, type TextureRegistry } from "@clove/three-kit";

/**
 * Bildausschnitte aus der `TextureRegistry`, einmal je Rechteck erzeugt: Die
 * Suche je Sprite baut so weder Objekt noch Schlüssel-String.
 */
export class FrameCache {
  private readonly frames = new RectCache<Frame>();

  constructor(readonly textures: TextureRegistry) {}

  /** Ausschnitt `x, y, w, h` von Bild `id`; `undefined` für ein leeres Rechteck. */
  get(id: string, x: number, y: number, w: number, h: number): Frame | undefined {
    if (w <= 0 || h <= 0) return undefined;
    let f = this.frames.get(id, x, y, w, h);
    if (!f) this.frames.set(id, x, y, w, h, (f = this.textures.frame(id, x, y, w, h)));
    return f;
  }

  /** Weiße Fläche für Rechtecke und Punkte. */
  get white(): Frame {
    return this.textures.white;
  }

  clear(): void {
    this.frames.clear();
  }
}
