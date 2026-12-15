import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { inflatedNormalMap, normalMap } from "../src/normals";
import { shapeFactor } from "../src/SpriteBatch";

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

describe("aufgeblasene Normalen (Gegner)", () => {
  // eine undurchsichtige Scheibe mit Radius 12 in einem 32 × 32 großen Bild, einfarbig
  const w = 32;
  const disc = image(w, w, (x, y) =>
    Math.hypot(x - 15.5, y - 15.5) <= 12 ? [128, 128, 128, 255] : [0, 0, 0, 0],
  );
  const n = inflatedNormalMap(disc, w, w, 8, 0);

  test("in der Mitte zeigt die Normale zum Betrachter", () => {
    const [x, y, z] = normalAt(n, w, 15, 15);
    expect(Math.abs(x!)).toBeLessThan(0.1);
    expect(Math.abs(y!)).toBeLessThan(0.1);
    expect(z!).toBeGreaterThan(0.95);
  });

  test("zum Rand hin neigt sie sich nach außen, links nach links, oben nach oben", () => {
    expect(normalAt(n, w, 5, 15)[0]!).toBeLessThan(-0.3);
    expect(normalAt(n, w, 26, 15)[0]!).toBeGreaterThan(0.3);
    expect(normalAt(n, w, 15, 5)[1]!).toBeGreaterThan(0.3);
  });

  test("die Rundung hängt an der Form, nicht an der Helligkeit", () => {
    // ohne Relief-Anteil: ein dunkler und ein heller Körper gleicher Form sind gleich rund
    const dark = image(w, w, (x, y) =>
      Math.hypot(x - 15.5, y - 15.5) <= 12 ? [20, 20, 20, 255] : [0, 0, 0, 0],
    );
    expect([...inflatedNormalMap(dark, w, w, 8, 0)]).toEqual([...n]);
  });
});

describe("aufgeblasene Gegner im Körperlicht (dove-inflated-enemies)", () => {
  // ein einfarbiger Körper, 48 Pixel breit (breiter als zweimal das 14-Pixel-Profil), Vorgaben
  const w = 64;
  const c = 31.5;
  const body = image(w, w, (x, y) =>
    Math.hypot(x - c, y - c) <= 24 ? [140, 140, 140, 255] : [0, 0, 0, 0],
  );
  const n = inflatedNormalMap(body, w, w);
  const key = new Vector3(-0.45, 0.55, 0.7).normalize();
  const lit = (x: number, y: number) => {
    const [nx, ny, nz] = normalAt(n, w, x, y) as [number, number, number];
    return shapeFactor("body", { x: nx, y: ny, z: nz }, key, [], { x, y });
  };

  test("oben links am Rand heller als unten rechts am Rand, dort bis 30 % dunkel", () => {
    // je 4 Pixel innerhalb des Randes, auf der Diagonale
    const d = Math.round(24 / Math.SQRT2) - 4;
    const upperLeft = lit(Math.round(c - d), Math.round(c - d));
    const lowerRight = lit(Math.round(c + d), Math.round(c + d));
    expect(upperLeft).toBeGreaterThan(1);
    expect(upperLeft).toBeGreaterThan(lowerRight);
    expect(lowerRight).toBeCloseTo(0.3);
  });

  test("innen, mehr als 14 Pixel vom Rand, zeigt die Fläche zum Betrachter", () => {
    for (const [x, y] of [
      [31, 31],
      [35, 28],
      [28, 36],
    ] as const) {
      const [nx, ny, nz] = normalAt(n, w, x, y);
      expect(Math.hypot(nx!, ny!)).toBeLessThan(0.1);
      expect(nz!).toBeGreaterThan(0.95);
    }
  });
});
