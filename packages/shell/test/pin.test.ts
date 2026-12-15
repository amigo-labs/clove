import { describe, expect, test } from "bun:test";
import type { ProbeEntity } from "@clove/core";
import { createPinClock, distanceTo, nearby } from "../src/debug/pin";
import { type Pin, pinId } from "../src/debug/pinTypes";
import { LEAD, reshotOf } from "../scripts/pinShot";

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

/** Ein Pin eines DOVE-Levels mit den URL-Optionen `options`. */
const pin = (options: Record<string, string>) =>
  ({
    id: "p",
    game: "dove",
    level: "1",
    tick: 2250,
    seed: 7,
    note: "n",
    options,
    position: { x: 1, y: 2 },
    display: {
      hud: "modern",
      scale: "fit",
      resolution: "original",
      scanlines: false,
      motion: "auto",
      viewport: { width: 640, height: 480 },
    },
    input: { autofire: true, pointer: true },
    reproduction: "approximate",
  }) as unknown as Pin;

describe("Pin nachstellen", () => {
  test("über das Menü gestartet: die Ansicht view=flat bleibt erhalten", () => {
    const url = reshotOf(pin({ view: "flat" }), undefined).url;
    const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    expect(params.get("view")).toBe("flat");
    expect(params.get("level")).toBe("1");
    expect(params.get("from")).toBe(String(2250 - LEAD));
  });

  test("per URL gestartet: alle Optionen bleiben, ohne nosound", () => {
    const url = reshotOf(
      pin({ level: "1", from: "2100", view: "flat", nosound: "1" }),
      undefined,
    ).url;
    const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    expect(params.get("view")).toBe("flat");
    expect(params.has("nosound")).toBe(false);
  });

  test("die gezeichnete Grafikqualität gilt auch beim Nachstellen (sonst wäre Auto unter SwiftShader niedrig)", () => {
    const base = pin({});
    const high = { ...base, display: { ...base.display, graphics: "high" } } as Pin;
    expect(reshotOf(high, undefined).settings["graphics"]).toBe("high");
    // ältere Pins ohne Angabe: die Vorgabe der Shell
    expect("graphics" in reshotOf(base, undefined).settings).toBe(false);
  });

  test("ohne view bleibt die 2,5D-Ansicht", () => {
    const url = reshotOf(pin({}), undefined).url;
    expect(url.includes("view=")).toBe(false);
  });
});
