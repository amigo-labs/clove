/**
 * VB6-Rundung und die Wiederverwendung der Zeichenlisten: beides liegt auf dem heißen Pfad
 * der Simulation und ist auf Tempo geschrieben; hier steht, was dabei gleich bleiben muss.
 */
import { describe, expect, test } from "bun:test";
import { DrawList } from "../src/sim/effects";
import { EnvList } from "../src/sim/envDraw";
import { cint } from "../src/sim/vb";

/** Die Rundung, wie sie vor der schnellen Fassung stand (Rest der Division durch 1). */
function cintReference(v: number): number {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

describe("cint", () => {
  test("halbe Werte gehen zur geraden Zahl", () => {
    expect([0.5, 1.5, 2.5, 3.5, -0.5, -1.5, -2.5, -3.5].map(cint)).toEqual([
      0, 2, 2, 4, -0, -2, -2, -4,
    ]);
  });

  test("gleicht der Fassung mit Divisionsrest, auch an den Rändern", () => {
    const values = [0, -0, 0.49999999999999994, -0.49999999999999994, 2 ** 52 + 1, 2 ** 53];
    values.push(4503599627370495.5, -4503599627370495.5, NaN, Infinity, -Infinity);
    for (let i = -20000; i <= 20000; i++) values.push(i / 2, i / 4, Math.fround(i / 7), i * 0.1);
    for (const v of values) expect([v, cint(v)]).toEqual([v, cintReference(v)]);
  });
});

describe("Zeichenlisten", () => {
  test("ein wiederverwendetes Rechteck trägt nur die neuen Werte", () => {
    const l = new DrawList();
    l.quad("a", 1, 2, 3, 4, 0.1, 0.2, 0.3, 0.4, true, 90, undefined, [5, 6, 7, 8]);
    const first = l.quads[0];
    l.clear();
    expect(l.quads.length).toBe(0);
    l.quad("b", 10, 20, 30, 40);
    expect(l.quads[0]).toBe(first!);
    expect(l.quads).toEqual([
      {
        key: "b",
        surface: undefined,
        src: undefined,
        x1: 10,
        y1: 20,
        x2: 30,
        y2: 40,
        r: 1,
        g: 1,
        b: 1,
        a: 1,
        rot: 0,
        additive: false,
      },
    ]);
  });

  test("der Sternstrich blendet von links nach rechts aus", () => {
    const l = new EnvList();
    l.fade("balken", 10, 4, 30, 6, 0.5, 0.6, 0.7, 1, 0);
    expect(l.cmds).toEqual([
      {
        op: "strip",
        key: "balken",
        additive: false,
        v: [
          { x: 10, y: 6, u: 0, v: 1, r: 0.5, g: 0.6, b: 0.7, a: 1 },
          { x: 10, y: 4, u: 0, v: 0, r: 0.5, g: 0.6, b: 0.7, a: 1 },
          { x: 30, y: 6, u: 1, v: 1, r: 0.5, g: 0.6, b: 0.7, a: 0 },
          { x: 30, y: 4, u: 1, v: 0, r: 0.5, g: 0.6, b: 0.7, a: 0 },
        ],
      },
    ]);
  });
});
