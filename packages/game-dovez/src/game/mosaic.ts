import type { KeyValueStore, UiImage } from "@clove/core";
import type { Painter, RenderTex } from "../render/gfx";

interface Pixels {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/**
 * Das Ladebild ohne `Take`-Bild (`App\Loadingscreen.bmp`, Einzellevel und
 * Epilog): ein 4 × 4-Mosaik aus Momentaufnahmen à 200 × 150.
 * `NewPictureToLoadingscreen` (`0x520F50`) legt beim Öffnen der Pause und
 * nach jedem Tod eine an, reihum an Platz `Me.1CC` (in der Konfiguration
 * gespeichert). Der Port legt die Kacheln als WebP beim Host ab.
 */

const MOSAIC_TILES = 16;
const TILE_W = 200;
const TILE_H = 150;
const tileKey = (i: number) => `loading/${i}`;
const NEXT_KEY = "loading/next";

export class Mosaic {
  constructor(
    private readonly storage: KeyValueStore,
    private readonly persist: boolean,
  ) {}

  /**
   * Momentaufnahme aus `source` (800 × 600) verkleinert an den nächsten Platz.
   * Zurückgelesen und kodiert wird im Hintergrund: synchron hielt das den Frame
   * an, bis die GPU fertig war (beim Tod und beim Öffnen der Pause). Der Platz
   * ist sofort vergeben, die Kachel folgt einige Millisekunden später.
   */
  add(painter: Painter, source: RenderTex): void {
    if (!this.persist || !globalThis.document) return;
    try {
      const at = Number(this.storage.get(NEXT_KEY) ?? 0) || 0;
      this.storage.set(NEXT_KEY, String((at + 1) % MOSAIC_TILES));
      void painter
        .read(source)
        .then(tileUrl)
        .then((url) => {
          if (url) this.storage.set(tileKey(at % MOSAIC_TILES), url);
        })
        .catch(() => undefined);
    } catch {
      // Speicher voll oder kein Canvas: das Mosaik bleibt, wie es ist
    }
  }

  /** Das Mosaik als 800 × 600-Bild für den Ladebildschirm der Shell (leere Plätze schwarz). */
  async image(): Promise<UiImage | undefined> {
    const doc = globalThis.document;
    if (!doc) return undefined;
    const canvas = doc.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 800, 600);
    await Promise.all(
      Array.from({ length: MOSAIC_TILES }, async (_, i) => {
        const url = this.storage.get(tileKey(i));
        if (!url) return;
        const img = new Image();
        img.src = url;
        try {
          await img.decode();
          g.drawImage(img, (i % 4) * TILE_W, Math.trunc(i / 4) * TILE_H);
        } catch {
          // kaputte Kachel: schwarz
        }
      }),
    );
    try {
      return { url: canvas.toDataURL("image/webp", 0.85), w: 800, h: 600, alt: "" };
    } catch {
      return undefined;
    }
  }
}

/** Die Kachel wie bisher (`drawImage` verkleinert, WebP 0,8), kodiert ohne den Frame anzuhalten. */
async function tileUrl({ pixels, width, height }: Pixels): Promise<string | undefined> {
  const doc = globalThis.document;
  const shot = doc.createElement("canvas");
  shot.width = width;
  shot.height = height;
  shot.getContext("2d")?.putImageData(new ImageData(pixels, width, height), 0, 0);
  const tile = doc.createElement("canvas");
  tile.width = TILE_W;
  tile.height = TILE_H;
  const g = tile.getContext("2d");
  if (!g) return undefined;
  g.drawImage(shot, 0, 0, TILE_W, TILE_H);
  const blob = await new Promise<Blob | null>((done) => tile.toBlob(done, "image/webp", 0.8));
  if (!blob) return undefined;
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => done(reader.result as string));
    reader.addEventListener("error", () => fail(reader.error));
    reader.readAsDataURL(blob);
  });
}
