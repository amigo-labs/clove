import { describe, expect, test } from "bun:test";
import type { ProbeEntity } from "@clove/core";
import { createPinClock, distanceTo, nearby } from "../src/debug/pin";
import { pinId } from "../src/debug/pinTypes";

const box = (index: number, x: number, y: number, w = 10, h = 10): ProbeEntity => ({
  kind: "enemy",
  index,
  x,
  y,
  w,
  h,
});

describe("Verifikations-Pins", () => {
  test("Abstand zum Rechteck: 0 innerhalb, sonst zur nächsten Kante", () => {
    expect(distanceTo(box(0, 100, 100), 105, 105)).toBe(0);
    expect(distanceTo(box(0, 100, 100), 90, 105)).toBe(10);
    expect(distanceTo(box(0, 100, 100), 113, 114)).toBe(5);
    // ohne Größe zählt der Punkt
    expect(distanceTo(box(0, 100, 100, 0, 0), 100, 130)).toBe(30);
  });

  test("Objekte in der Nähe: nächste zuerst, ferne fallen weg, höchstens 16", () => {
    const far = box(1, 1000, 1000);
    const near = box(2, 60, 50);
    const hit = box(3, 45, 45);
    expect(nearby([far, near, hit], 50, 50).map((e) => [e.index, e.distance])).toEqual([
      [3, 0],
      [2, 10],
    ]);
    const many = Array.from({ length: 40 }, (_, i) => box(i, 50 + i, 50));
    expect(nearby(many, 50, 50)).toHaveLength(16);
  });

  test("die Uhr steht, solange sie angehalten ist, und läuft ohne Sprung weiter", async () => {
    const clock = createPinClock();
    const start = clock.now();
    clock.freeze(true);
    expect(clock.frozen).toBe(true);
    const held = clock.now();
    await Bun.sleep(200);
    expect(clock.now()).toBe(held);
    clock.freeze(false);
    expect(clock.frozen).toBe(false);
    // die angehaltene Zeit fehlt: keine nachgeholten Ticks
    expect(clock.now() - held).toBeLessThan(100);
    expect(clock.now()).toBeGreaterThanOrEqual(start);
  });

  test("Kennung aus der Uhrzeit, sortierbar", () => {
    expect(pinId(new Date(2026, 11, 8, 14, 15, 2, 7))).toBe("20261208-141502-007");
  });
});
