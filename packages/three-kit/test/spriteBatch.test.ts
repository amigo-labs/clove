import { describe, expect, test } from "bun:test";
import { type BufferAttribute, type Mesh, Texture } from "three";
import { MAX_TEXTURES, SpriteBatch, SpriteLayer } from "../src/SpriteBatch";
import type { Frame } from "../src/TextureRegistry";

const white = new Texture();

/** Ausschnitt `w`×`h` einer Textur der Größe 100×50. */
function frame(texture: Texture, x = 0, y = 0, w = 10, h = 10): Frame {
  return {
    texture,
    u0: x / 100,
    v0: y / 50,
    u1: (x + w) / 100,
    v1: (y + h) / 50,
    width: w,
    height: h,
  };
}

function mesh(batch: SpriteBatch): Mesh {
  return batch.scene.children[0] as Mesh;
}

function attr(batch: SpriteBatch, name: string): BufferAttribute {
  return mesh(batch).geometry.getAttribute(name) as BufferAttribute;
}

describe("SpriteBatch", () => {
  test("Rechtecke mit wenigen Texturen landen in einem Draw Call", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    const textures = Array.from({ length: 9 }, () => new Texture());
    for (const t of textures) layer.put(frame(t), 0, 0);
    layer.put(frame(textures[0]!), 5, 5);
    batch.begin();
    batch.add(layer);
    batch.end();
    expect(batch.drawCalls).toBe(1);
    expect(mesh(batch).geometry.groups).toEqual([{ start: 0, count: 60, materialIndex: 0 }]);
  });

  test("ab der 17. Textur beginnt ein neuer Draw Call, die Reihenfolge bleibt", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    const textures = Array.from({ length: MAX_TEXTURES + 1 }, () => new Texture());
    for (const t of textures) layer.put(frame(t), 0, 0);
    batch.begin();
    batch.add(layer);
    batch.end();
    expect(batch.drawCalls).toBe(2);
    expect(mesh(batch).geometry.groups.map((g) => g.count / 6)).toEqual([MAX_TEXTURES, 1]);
    // das letzte Rechteck liegt im zweiten Draw Call auf Platz 0
    expect(attr(batch, "tex").getX(MAX_TEXTURES * 4)).toBe(0);
    expect(attr(batch, "tex").getX((MAX_TEXTURES - 1) * 4)).toBe(MAX_TEXTURES - 1);
  });

  test("Ebenen nacheinander, verschoben um dx, dy, mit Größe und Ausschnitt", () => {
    const batch = new SpriteBatch(640, 480, white);
    const back = new SpriteLayer();
    const front = new SpriteLayer();
    const t = new Texture();
    back.put(frame(t, 20, 10, 30, 20), 100, 50);
    front.put(frame(t), 1, 2, 0xffffff, 4, 3);
    batch.begin();
    batch.add(back, -1, 1);
    batch.add(front);
    batch.end();
    const pos = attr(batch, "position");
    expect([pos.getX(0), pos.getY(0), pos.getX(2), pos.getY(2)]).toEqual([99, 51, 129, 71]);
    expect([pos.getX(4), pos.getY(4), pos.getX(6), pos.getY(6)]).toEqual([1, 2, 5, 5]);
    const uv = attr(batch, "uv");
    expect([uv.getX(0), uv.getY(0), uv.getX(2), uv.getY(2)]).toEqual(
      [0.2, 0.2, 0.5, 0.6].map(Math.fround),
    );
  });

  test("Tönung und Deckkraft vormultipliziert", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    layer.put(frame(white), 0, 0, 0xff8000, 1, 1, 0.5);
    batch.begin();
    batch.add(layer);
    batch.end();
    const c = attr(batch, "color");
    expect([c.getX(0), c.getY(0), c.getZ(0), c.getW(0)]).toEqual(
      [0.5, (128 / 255) * 0.5, 0, 0.5].map(Math.fround),
    );
  });

  test("ein neues Bild vergisst das alte, ein leeres Bild zeichnet nichts", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    layer.put(frame(white), 0, 0);
    batch.begin();
    batch.add(layer);
    batch.end();
    batch.begin();
    batch.end();
    expect(batch.drawCalls).toBe(0);
    expect(mesh(batch).visible).toBe(false);
  });

  test("wächst über die Anfangsgröße hinaus und behält das Bisherige", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    for (let i = 0; i < 3000; i++) layer.put(frame(white), i, 0);
    batch.begin();
    batch.add(layer);
    batch.end();
    const pos = attr(batch, "position");
    expect(pos.getX(0)).toBe(0);
    expect(pos.getX(2999 * 4)).toBe(2999);
    expect(batch.drawCalls).toBe(1);
  });

  test("Tiefe, Vergrößerung um einen Mittelpunkt und Helligkeit je Ebene", () => {
    const batch = new SpriteBatch(640, 480, white);
    const layer = new SpriteLayer();
    layer.put(frame(white), 100, 50, 0xffffff, 10, 10);
    batch.begin();
    batch.add(layer, 0, 0, -30, 2, 320, 205, 0.5);
    batch.end();
    const pos = attr(batch, "position");
    // (100 − 320) · 2 + 320 = −120, (50 − 205) · 2 + 205 = −105, Größe 20
    expect([pos.getX(0), pos.getY(0), pos.getZ(0)]).toEqual([-120, -105, -30]);
    expect([pos.getX(2), pos.getY(2)]).toEqual([-100, -85]);
    const c = attr(batch, "color");
    expect([c.getX(0), c.getW(0)]).toEqual([0.5, 1]);
  });
});
