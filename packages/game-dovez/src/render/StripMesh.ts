import type { Strip } from "../sim/envDraw";
import { type Source, Strips, type Tex } from "./gfx";

/**
 * Dreiecksstreifen mit eigener Farbe je Vertex (D3D-TL-Vertizes): Sternschweife,
 * Wasseroberfläche und Verzerrungsgitter brauchen Verläufe. Texturkoordinaten kommen
 * relativ zum Bild (0…1) und werden im Shader auf den Atlas-Ausschnitt abgebildet, mit
 * `wrap` wie `D3DTADDRESS_WRAP` (Rauschen). Sonst bleibt die Abtastung einen halben Texel
 * im Ausschnitt: im Original hat jedes Bild eine eigene Textur, im Atlas läge an der
 * Kante der Nachbar oder der transparente Rand. Das traf die Wasserbänder (UV überall 0,
 * die Ecke von `weiss`) und den linken Rand der 64×64-Ecke, aus der Himmel und
 * Sternennebel gestreckt werden (grauer Balken). Gezeichnet wird über `gfx.Strips`.
 */

/** Eine Textur mit Ausschnitt (normiert) für Streifen. */
export interface StripTexture {
  readonly id: string;
  readonly source: Source;
  /** Dasselbe Bild als Sprite-Textur (Überblit-Bild beim Erfassen). */
  readonly tex: Tex;
  readonly frame: readonly [number, number, number, number];
  readonly wrap: boolean;
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

export class StripMesh {
  readonly mesh = new Strips();
  private vertices = 0;

  /** Neu beginnen mit Textur und Mischmodus. */
  reset(t: StripTexture, additive: boolean): void {
    this.vertices = 0;
    this.mesh.indices = 0;
    this.mesh.sampling = t;
    this.mesh.blendMode = additive ? "add" : "normal";
  }

  add(s: Strip): void {
    const n = s.v.length;
    if (n < 3) return;
    const m = this.mesh;
    this.reserve(this.vertices + n, m.indices + 3 * (n - 2));
    const base = this.vertices;
    for (const v of s.v) {
      const k = this.vertices++;
      m.pos[2 * k] = v.x;
      m.pos[2 * k + 1] = v.y;
      m.uv[2 * k] = v.u;
      m.uv[2 * k + 1] = v.v;
      m.color[4 * k] = clamp01(v.r);
      m.color[4 * k + 1] = clamp01(v.g);
      m.color[4 * k + 2] = clamp01(v.b);
      m.color[4 * k + 3] = clamp01(v.a);
    }
    for (let i = 0; i < n - 2; i++) {
      m.index[m.indices++] = base + i;
      m.index[m.indices++] = base + i + 1;
      m.index[m.indices++] = base + i + 2;
    }
  }

  /** Streifen fertig; ohne Dreiecke zeichnet das Mesh nichts. */
  finish(): void {
    this.mesh.visible = this.mesh.indices > 0;
  }

  private reserve(vertices: number, indices: number): void {
    const m = this.mesh;
    if (vertices * 2 > m.pos.length) {
      const cap = Math.max(vertices, m.pos.length);
      m.pos = grow(m.pos, cap * 2);
      m.uv = grow(m.uv, cap * 2);
      m.color = grow(m.color, cap * 4);
    }
    if (indices > m.index.length) {
      const next = new Uint32Array(Math.max(indices, m.index.length * 2));
      next.set(m.index);
      m.index = next;
    }
  }

  destroy(): void {
    this.mesh.destroy();
  }
}

function grow(a: Float32Array, n: number): Float32Array<ArrayBuffer> {
  const next = new Float32Array(n);
  next.set(a);
  return next;
}
