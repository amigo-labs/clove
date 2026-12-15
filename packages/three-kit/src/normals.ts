/**
 * Normalen aus einem Sprite-Atlas (2,5D-Licht): Die Höhe eines Pixels ist seine
 * Helligkeit mal Deckkraft — die Sprites sind vorschattierte Pixelgrafik, helle Stellen
 * liegen meist „vorn“; der Rand zum Transparenten fällt ab. Aus den Höhenunterschieden
 * (Sobel) entsteht je Pixel eine Normale, als RGB 0…255 kodiert (128, 128, 255 = flach,
 * zum Betrachter). Rein und ohne DOM, damit Tests sie ohne Browser prüfen.
 */
export function normalMap(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  /** Stärke des Reliefs: größer = steilere Flanken. */
  strength = 2,
): Uint8Array {
  const h = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    // vormultipliziert oder nicht: Helligkeit mal Deckkraft ist in beiden Fällen die Höhe
    const luma = (0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!) / 255;
    h[i] = a === 0 ? 0 : Math.max(luma, 0.25) * a;
  }
  const at = (x: number, y: number) =>
    h[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Sobel: Anstieg nach rechts (gx) und nach unten (gy), Bild-y nach unten
      const gx =
        at(x + 1, y - 1) +
        2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy =
        at(x - 1, y + 1) +
        2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      // Normale zeigt vom Anstieg weg; y nach oben wie in der Welt
      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const o = (y * width + x) * 4;
      out[o] = Math.round((nx * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}
