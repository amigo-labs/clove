import { describe, expect, test } from "bun:test";
import { Texture, Vector3 } from "three";
import {
  LIGHT_RANGE,
  MAX_LIT_TEXTURES,
  SpriteBatch,
  SpriteLayer,
  lightFactor,
  shapeFactor,
  sphereNormal,
  sphereShine,
} from "../src/SpriteBatch";

const key = new Vector3(-0.45, 0.55, 0.7).normalize();
const none: Vector3[] = [];
const at = { x: 300, y: 200 };

describe("2,5D-Licht", () => {
  test("eine flache Fläche bleibt ohne Punktlicht unverändert", () => {
    expect(lightFactor({ x: 0, y: 0, z: 1 }, key, none, at)).toBeCloseTo(1);
  });

  test("eine zum Schlüssellicht (oben links) geneigte Kante wird heller, die abgewandte dunkler", () => {
    const facing = lightFactor({ x: -0.6, y: 0.6, z: 0.5 }, key, none, at);
    const away = lightFactor({ x: 0.6, y: -0.6, z: 0.5 }, key, none, at);
    expect(facing).toBeGreaterThan(1);
    expect(away).toBeLessThan(1);
  });

  test("eine Explosion hellt im Umkreis auf, je näher desto mehr, außerhalb nicht", () => {
    const flat = { x: 0, y: 0, z: 1 };
    const boom = [new Vector3(300, 200, 0.9)];
    const near = lightFactor(flat, key, boom, { x: 310, y: 200 });
    const far = lightFactor(flat, key, boom, { x: 300 + LIGHT_RANGE * 0.8, y: 200 });
    const outside = lightFactor(flat, key, boom, { x: 300 + LIGHT_RANGE + 1, y: 200 });
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(1);
    expect(outside).toBeCloseTo(1);
  });

  test("Licht verdoppelt höchstens", () => {
    const many = Array.from({ length: 9 }, () => new Vector3(300, 200, 1));
    expect(lightFactor({ x: 0, y: 0, z: 1 }, key, many, at)).toBe(2);
  });

  test("beleuchtet: höchstens 8 Bilder je Draw Call (Farbe und Normale als Paar)", () => {
    const batch = new SpriteBatch(640, 480, new Texture());
    batch.lit = true;
    const layer = new SpriteLayer();
    for (let i = 0; i < MAX_LIT_TEXTURES + 1; i++) {
      const t = new Texture();
      layer.put({ texture: t, u0: 0, v0: 0, u1: 1, v1: 1, width: 1, height: 1 }, 0, 0);
    }
    batch.begin();
    batch.add(layer);
    batch.end();
    expect(batch.drawCalls).toBe(2);
  });
});

describe("2,5D-Licht: Kugeln", () => {
  test("die Kugelnormale zeigt in der Mitte zum Betrachter, am Rand nach außen", () => {
    const c = sphereNormal(0.5, 0.5);
    expect(c.z).toBeCloseTo(1);
    expect(sphereNormal(0, 0.5).x).toBeLessThan(-0.9);
    expect(sphereNormal(0.5, 0).y).toBeGreaterThan(0.9);
  });

  test("oben links (zum Licht) heller als unten rechts, mit Glanzpunkt", () => {
    const lit = (lx: number, ly: number) => {
      const n = sphereNormal(lx, ly);
      return lightFactor(n, key, none, at) + sphereShine(n, key);
    };
    expect(lit(0.3, 0.3)).toBeGreaterThan(lit(0.7, 0.7));
    // der Glanzpunkt liegt auf der Lichtseite
    const toLight = sphereShine(sphereNormal(0.35, 0.3), key);
    const away = sphereShine(sphereNormal(0.7, 0.7), key);
    expect(toLight).toBeGreaterThan(away);
  });
});

describe("2,5D-Licht: Formen wie im Shader", () => {
  const towards = { x: -0.5, y: 0.5, z: 0.7 };
  const away = { x: 0.5, y: -0.5, z: 0.7 };

  test("Relief ist lightFactor, unbeleuchtet bleibt 1 auch unter einer Explosion", () => {
    const boom = [new Vector3(at.x, at.y, 0.5)];
    expect(shapeFactor("relief", towards, key, boom, at)).toBe(lightFactor(towards, key, boom, at));
    expect(shapeFactor("unlit", away, key, boom, at)).toBe(1);
  });

  test("Kugel: Normale aus der Lage, dazu der Glanzpunkt", () => {
    const local = { x: 0.3, y: 0.3 };
    const n = sphereNormal(local.x, local.y);
    const f = shapeFactor("sphere", { x: 0, y: 0, z: 1 }, key, none, at, local);
    expect(f).toBeCloseTo(Math.min(2, lightFactor(n, key, none, at) + sphereShine(n, key)));
  });

  test("Körper: zum Licht heller als Relief, abgewandt bis 30 % dunkel", () => {
    expect(shapeFactor("body", towards, key, none, at)).toBeGreaterThan(
      shapeFactor("relief", towards, key, none, at),
    );
    expect(shapeFactor("body", away, key, none, at)).toBeCloseTo(0.3);
    expect(shapeFactor("relief", away, key, none, at)).toBeGreaterThanOrEqual(0.5);
  });
});
