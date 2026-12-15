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

/** Ab dieser Deckkraft (0…255) gehört ein Pixel zum Körper eines Sprites. */
const SOLID = 32;

/**
 * „Aufgeblasene“ Normalen (2,5D-Gegner): Jede undurchsichtige Insel des Atlas wird zu einem
 * Körper mit rundem Profil — die Höhe wächst mit dem Abstand zum Rand der Silhouette bis
 * `radius` Pixel (Viertelkreis, Vorgabe 14), darüber flach. Etwas Relief aus der Helligkeit (`detail`)
 * hält die gemalten Details sichtbar. Rein und ohne DOM.
 */
export function inflatedNormalMap(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  radius = 14,
  detail = 0.15,
): Uint8Array {
  const n = width * height;
  // Abstand zum nächsten durchsichtigen Pixel (Fasen-Abstand 3/4, also etwa ×3 euklidisch)
  const far = 1 << 20;
  const d = new Int32Array(n);
  for (let i = 0; i < n; i++) d[i] = rgba[i * 4 + 3]! >= SOLID ? far : 0;
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : d[y * width + x]!;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i]!,
        at(x - 1, y) + 3,
        at(x, y - 1) + 3,
        at(x - 1, y - 1) + 4,
        at(x + 1, y - 1) + 4,
      );
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i]!,
        at(x + 1, y) + 3,
        at(x, y + 1) + 3,
        at(x + 1, y + 1) + 4,
        at(x - 1, y + 1) + 4,
      );
    }
  }
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (d[i] === 0) continue;
    // halbes Pixel: der Rand selbst steht schon etwas über dem Grund
    const t = Math.min(1, (d[i]! / 3 - 0.5) / radius);
    const profile = radius * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    const luma = (0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!) / 255;
    h[i] = profile + detail * radius * luma;
  }
  const hAt = (x: number, y: number) =>
    h[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!;
  const out = new Uint8Array(n * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let nx = -(hAt(x + 1, y) - hAt(x - 1, y)) / 2;
      let ny = (hAt(x, y + 1) - hAt(x, y - 1)) / 2;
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
