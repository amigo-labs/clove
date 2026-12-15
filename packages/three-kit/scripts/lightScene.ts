/**
 * Browser-Szene für den Smoke-Test (`packages/shell/scripts/smoke.ts`): zeichnet mit dem
 * echten beleuchteten Shader von `SpriteBatch` graue Rechtecke in jeder Form (Relief zum
 * Licht und vom Licht weg, flach, Kugel, Körper, unbeleuchtet), einmal ohne und einmal mit
 * einer Explosion, liest die Pixel zurück und vergleicht sie mit `shapeFactor`. Ergebnis in
 * `window.lightScene`. Gebündelt mit `Bun.build` (Format iife), nicht Teil der Seite.
 */
import {
  DataTexture,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
  type Texture,
  UnsignedByteType,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three";
import { type Frame, SpriteBatch, SpriteLayer, shapeFactor } from "../src";

const W = 240;
const H = 120;
/** Grauwert der Testbilder (0…255): Licht bis 2 bleibt darüber unter Weiß. */
const GRAY = 120;

type Shape = SpriteLayer["shape"];
type Vec3 = { x: number; y: number; z: number };

/** Eine Textur mit einer Farbe (`rgba` 0…255). */
function solid(rgba: readonly number[]): Texture {
  const data = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  const t = new DataTexture(data, 8, 8, RGBAFormat, UnsignedByteType);
  t.magFilter = NearestFilter;
  t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Normale als Bytes wie eine Normal-Map, und wie der Shader sie zurückliest. */
function encode(n: Vec3): { bytes: number[]; decoded: Vec3 } {
  const len = Math.hypot(n.x, n.y, n.z);
  const bytes = [n.x, n.y, n.z].map((v) => Math.round(((v / len + 1) / 2) * 255));
  const [x, y, z] = bytes.map((b) => (b / 255) * 2 - 1) as [number, number, number];
  return { bytes: [...bytes, 255], decoded: { x, y, z } };
}

interface Quad {
  readonly name: string;
  readonly shape: Shape;
  readonly normal: Vec3;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

const towards = encode({ x: -0.5, y: 0.5, z: 0.7 });
const away = encode({ x: 0.5, y: -0.5, z: 0.7 });
const flat = encode({ x: 0, y: 0, z: 1 });

const QUADS: readonly Quad[] = [
  { name: "zumLicht", shape: "relief", normal: towards.decoded, x: 10, y: 10, size: 20 },
  { name: "vomLicht", shape: "relief", normal: away.decoded, x: 40, y: 10, size: 20 },
  { name: "flachNah", shape: "relief", normal: flat.decoded, x: 70, y: 10, size: 20 },
  { name: "flachFern", shape: "relief", normal: flat.decoded, x: 200, y: 90, size: 20 },
  { name: "kugel", shape: "sphere", normal: flat.decoded, x: 100, y: 10, size: 40 },
  { name: "koerperZu", shape: "body", normal: towards.decoded, x: 150, y: 10, size: 20 },
  { name: "koerperWeg", shape: "body", normal: away.decoded, x: 180, y: 10, size: 20 },
  { name: "unbeleuchtet", shape: "unlit", normal: towards.decoded, x: 10, y: 60, size: 20 },
];

/** Explosion (Spielfeldpixel, Stärke) für den zweiten Durchgang. */
const EXPLOSION = { x: 80, y: 60, z: 0.5 };

const canvas = document.createElement("canvas");
document.body.append(canvas);
const renderer = new WebGLRenderer({ canvas, antialias: false });
renderer.sortObjects = false;
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
const target = new WebGLRenderTarget(W, H);

const normalOf = new Map<Texture, Texture>();
const batch = new SpriteBatch(W, H, solid([255, 255, 255, 255]));
batch.lit = true;
batch.normals = (t) => normalOf.get(t)!;

const layers = QUADS.map((q) => {
  const colour = solid([GRAY, GRAY, GRAY, 255]);
  const bytes = q.normal === towards.decoded ? towards : q.normal === away.decoded ? away : flat;
  normalOf.set(colour, solid(bytes.bytes));
  const frame: Frame = { texture: colour, u0: 0, v0: 0, u1: 1, v1: 1, width: 8, height: 8 };
  const layer = new SpriteLayer();
  layer.shape = q.shape;
  layer.put(frame, q.x, q.y, 0xffffff, q.size, q.size);
  return layer;
});

/** Zeichnet die Szene und liefert die Rotwerte (0…255), oben links zuerst. */
function shoot(lights: readonly Vec3[]): Uint8Array {
  batch.lights.forEach((l, i) => l.set(lights[i]?.x ?? 0, lights[i]?.y ?? 0, lights[i]?.z ?? 0));
  batch.begin();
  for (const l of layers) batch.add(l);
  batch.end();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(batch.scene, batch.camera);
  const rgba = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(target, 0, 0, W, H, rgba);
  renderer.setRenderTarget(null);
  // Zeile 0 des Ziels ist unten
  const red = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) red[y * W + x] = rgba[((H - 1 - y) * W + x) * 4]!;
  return red;
}

/** Erwarteter Rotwert eines Pixels nach `shapeFactor`. */
function expected(q: Quad, px: number, py: number, lights: readonly Vec3[]): number {
  const at = { x: px + 0.5, y: py + 0.5 };
  const local = { x: (px - q.x + 0.5) / q.size, y: (py - q.y + 0.5) / q.size };
  const f = shapeFactor(q.shape, q.normal, batch.key, lights, at, local);
  return Math.min(255, GRAY * f);
}

interface Pass {
  /** Größte Abweichung Shader gegen `shapeFactor`, in 1/255. */
  readonly maxError: number;
  /** Mittlerer Rotwert je Rechteck. */
  readonly mean: Record<string, number>;
  /** Hellster Pixel der Kugel, relativ zu ihrem Rechteck (0…1). */
  readonly sphereBrightest: { x: number; y: number };
}

function measure(lights: readonly Vec3[]): Pass {
  const red = shoot(lights);
  let maxError = 0;
  const mean: Record<string, number> = {};
  let best = { v: -1, x: 0, y: 0 };
  for (const q of QUADS) {
    let sum = 0;
    for (let py = q.y; py < q.y + q.size; py++) {
      for (let px = q.x; px < q.x + q.size; px++) {
        const v = red[py * W + px]!;
        sum += v;
        maxError = Math.max(maxError, Math.abs(v - expected(q, px, py, lights)));
        if (q.shape === "sphere" && v > best.v) best = { v, x: px, y: py };
      }
    }
    mean[q.name] = sum / (q.size * q.size);
    if (q.shape === "sphere") {
      best = { v: best.v, x: (best.x - q.x + 0.5) / q.size, y: (best.y - q.y + 0.5) / q.size };
    }
  }
  return { maxError, mean, sphereBrightest: { x: best.x, y: best.y } };
}

declare global {
  interface Window {
    lightScene?: { readonly dark: Pass; readonly lit: Pass; readonly gray: number };
  }
}

window.lightScene = { dark: measure([]), lit: measure([EXPLOSION]), gray: GRAY };
