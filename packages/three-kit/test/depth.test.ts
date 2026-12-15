import { describe, expect, test } from "bun:test";
import { DOVE_DEPTH as o, PlayfieldView, depthScale } from "../src/depth";

const view = new PlayfieldView(o, 640, 480);
const points = [
  [0, 0],
  [640, 0],
  [0, 410],
  [640, 410],
  [100, 300],
  [320, 205],
  [600, 37],
] as const;

describe("2,5D bei unveränderter Perspektive", () => {
  test("jeder Punkt der Spielfeldebene liegt auf demselben Bildpunkt wie flach", () => {
    for (const [x, y] of points) {
      const p = view.toPicture(x, y);
      expect(Math.abs(p.x - x)).toBeLessThan(0.01);
      expect(Math.abs(p.y - y)).toBeLessThan(0.01);
    }
  });

  test("hintere Ebenen erscheinen, um ihre Tiefe vergrößert, ebenfalls unverändert", () => {
    for (const z of [-60, -150, -300]) {
      const s = depthScale(o, z);
      for (const [x, y] of points) {
        const p = view.toPicture(320 + (x - 320) * s, 205 + (y - 205) * s, z);
        expect(Math.abs(p.x - x)).toBeLessThan(0.01);
        expect(Math.abs(p.y - y)).toBeLessThan(0.01);
      }
    }
  });

  test("dahinter liegende Punkte rücken zur Bildmitte: Seitenflächen zeigen zur Mitte", () => {
    // links der Mitte: der tiefere Punkt erscheint weiter rechts, rechts davon weiter links
    expect(view.toPicture(40, 205, -32).x).toBeGreaterThan(40 + 5);
    expect(view.toPicture(600, 205, -32).x).toBeLessThan(600 - 5);
    // oben: tiefer erscheint weiter unten
    expect(view.toPicture(320, 20, -32).y).toBeGreaterThan(20 + 3);
    // in der Mitte: keine Seitenfläche
    const c = view.toPicture(320, 205, -32);
    expect(Math.abs(c.x - 320)).toBeLessThan(0.01);
    expect(Math.abs(c.y - 205)).toBeLessThan(0.01);
  });
});
