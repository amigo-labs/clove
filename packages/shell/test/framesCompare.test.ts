import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { decodePng, differingShare, TOLERANCE, type Rgba } from "../scripts/frames-compare";

/** PNG-Block ohne Prüfsumme (die prüft der Dekoder nicht). */
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(
    [...type].map((c) => c.charCodeAt(0)),
    4,
  );
  out.set(body, 8);
  return out;
}

/** Minimales PNG (RGBA, Filter 0 je Zeile) für den Test des Dekoders. */
function png(width: number, height: number, rgba: number[]): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw: number[] = [];
  for (let y = 0; y < height; y++) raw.push(0, ...rgba.slice(y * width * 4, (y + 1) * width * 4));
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(new Uint8Array(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  return new Uint8Array(parts.flatMap((p) => [...p]));
}

const image = (width: number, height: number, fill: number[]): Rgba => ({
  width,
  height,
  data: new Uint8Array(Array.from({ length: width * height }, () => fill).flat()),
});

describe("Bildvergleich der Referenzbilder", () => {
  test("dekodiert ein RGBA-PNG", () => {
    const decoded = decodePng(png(2, 1, [255, 0, 0, 255, 0, 0, 255, 128]));
    expect(decoded.width).toBe(2);
    expect([...decoded.data]).toEqual([255, 0, 0, 255, 0, 0, 255, 128]);
  });

  test("Abweichungen bis zur Toleranz zählen nicht, darüber schon", () => {
    const a = image(2, 2, [100, 100, 100, 255]);
    const b = image(2, 2, [100, 100, 100, 255]);
    b.data[0] = 100 + TOLERANCE;
    expect(differingShare(a, b)).toBe(0);
    b.data[4] = 100 + TOLERANCE + 1;
    expect(differingShare(a, b)).toBe(0.25);
  });

  test("verschiedene Größen sind kein Vergleich", () => {
    expect(differingShare(image(2, 2, [0, 0, 0, 255]), image(2, 1, [0, 0, 0, 255]))).toBe(
      undefined,
    );
  });

  test("nur der untere Streifen zählt, wenn er gewählt ist", () => {
    const a = image(1, 4, [0, 0, 0, 255]);
    const b = image(1, 4, [0, 0, 0, 255]);
    b.data[0] = 200; // oberste Zeile verschieden
    expect(differingShare(a, b)).toBe(0.25);
    expect(differingShare(a, b, 0.5)).toBe(0);
  });
});
