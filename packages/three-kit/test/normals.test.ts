import { describe, expect, test } from "bun:test";
import { normalMap } from "../src/normals";

/** Bild `w`×`h`, in jedem Pixel `px(x, y)` als RGBA. */
function image(w: number, h: number, px: (x: number, y: number) => number[]): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(px(x, y), (y * w + x) * 4);
  return out;
}

const normalAt = (n: Uint8Array, w: number, x: number, y: number) => {
  const o = (y * w + x) * 4;
  return [n[o]! / 127.5 - 1, n[o + 1]! / 127.5 - 1, n[o + 2]! / 127.5 - 1];
};

describe("Normalen aus Sprites", () => {
  test("eine gleichmäßige Fläche ist flach (zum Betrachter)", () => {
    const n = normalMap(
      image(5, 5, () => [200, 200, 200, 255]),
      5,
      5,
    );
    const [x, y, z] = normalAt(n, 5, 2, 2);
    expect(Math.abs(x!)).toBeLessThan(0.01);
    expect(Math.abs(y!)).toBeLessThan(0.01);
    expect(z!).toBeGreaterThan(0.99);
  });

  test("am linken Rand eines Sprites zeigt die Normale nach links, am rechten nach rechts", () => {
    // undurchsichtig von x = 2 bis 6, sonst durchsichtig
    const w = 9;
    const n = normalMap(
      image(w, 5, (x) => (x >= 2 && x <= 6 ? [255, 255, 255, 255] : [0, 0, 0, 0])),
      w,
      5,
    );
    expect(normalAt(n, w, 2, 2)[0]!).toBeLessThan(-0.3);
    expect(normalAt(n, w, 6, 2)[0]!).toBeGreaterThan(0.3);
  });

  test("am oberen Rand zeigt sie nach oben (Welt-y), am unteren nach unten", () => {
    const n = normalMap(
      image(5, 9, (_x, y) => (y >= 2 && y <= 6 ? [255, 255, 255, 255] : [0, 0, 0, 0])),
      5,
      9,
    );
    expect(normalAt(n, 5, 2, 2)[1]!).toBeGreaterThan(0.3);
    expect(normalAt(n, 5, 2, 6)[1]!).toBeLessThan(-0.3);
  });
});
