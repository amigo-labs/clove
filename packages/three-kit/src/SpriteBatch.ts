import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  GLSL3,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RawShaderMaterial,
  Scene,
  type Texture,
  Vector2,
  type WebGLRenderer,
} from "three";
import type { Frame } from "./TextureRegistry";

/** Texturen je Draw Call (WebGL2 garantiert 16 Textureinheiten im Fragment-Shader). */
export const MAX_TEXTURES = 16;

/**
 * Eine Zeichenebene: Rechtecke mit Bildausschnitt, Lage, Größe, Tönung und
 * Deckkraft, in der Reihenfolge des Aufzeichnens. Pro Bild `clear()`, `put()`…;
 * das Gezeichnete bleibt bis zum nächsten `clear()` (ein Bild ohne neuen Tick
 * zeigt es noch einmal).
 */
export class SpriteLayer {
  count = 0;
  readonly frames: Frame[] = [];
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly w: number[] = [];
  readonly h: number[] = [];
  readonly tint: number[] = [];
  readonly alpha: number[] = [];

  clear(): void {
    this.count = 0;
  }

  /** Rechteck mit `frame` bei `x, y`; ohne Größe so groß wie der Ausschnitt. */
  put(
    frame: Frame,
    x: number,
    y: number,
    tint = 0xffffff,
    w = frame.width,
    h = frame.height,
    alpha = 1,
  ): void {
    const i = this.count++;
    this.frames[i] = frame;
    this.x[i] = x;
    this.y[i] = y;
    this.w[i] = w;
    this.h[i] = h;
    this.tint[i] = tint;
    this.alpha[i] = alpha;
  }
}

const VERTEX = `
precision highp float;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
uniform vec2 uTargetSize;
uniform bool uRound;
in vec3 position;
in vec2 uv;
in vec4 color;
in float tex;
out vec2 vUV;
out vec4 vColor;
flat out int vTex;
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // flach: auf ganze Pixel des Ziels runden wie Pixis roundPixels
  if (uRound) p.xy = (floor((p.xy * 0.5 + 0.5) * uTargetSize + 0.5) / uTargetSize) * 2.0 - 1.0;
  gl_Position = p;
  vUV = uv;
  vColor = color;
  vTex = int(tex + 0.5);
}
`;

/** Fragment-Shader: Textur nach Index (Sampler-Arrays nur mit konstantem Index), mal Tönung. */
function fragment(): string {
  const pick = Array.from(
    { length: MAX_TEXTURES },
    (_, i) => `${i === 0 ? "" : "else "}if (vTex == ${i}) c = texture(uTex[${i}], vUV);`,
  ).join("\n  ");
  return `
precision highp float;
precision highp int;
uniform sampler2D uTex[${MAX_TEXTURES}];
in vec2 vUV;
in vec4 vColor;
flat in int vTex;
out vec4 fragColor;
void main() {
  vec4 c = vec4(0.0);
  ${pick}
  fragColor = c * vColor;
}
`;
}

/** Ecken je Rechteck und Indizes je Rechteck. */
const CORNERS = 4;
const INDICES = 6;

/**
 * Zeichnet Ebenen von Rechtecken in einem Mesh: alle Rechtecke eines Bildes in
 * einem Puffer, je bis zu `MAX_TEXTURES` verschiedene Texturen in einem Draw
 * Call (wie Pixis Batching), in der Reihenfolge des Hinzufügens. Koordinaten in
 * logischen Pixeln, oben links 0,0; Farben vormultipliziert
 * (`ONE, ONE_MINUS_SRC_ALPHA`). Der Renderer muss `sortObjects = false` haben,
 * sonst sortiert three.js die Draw Calls nach Material um.
 */
export class SpriteBatch {
  readonly scene = new Scene();
  readonly camera: OrthographicCamera;
  private readonly geometry = new BufferGeometry();
  private readonly mesh: Mesh<BufferGeometry, RawShaderMaterial[]>;
  private readonly materials: RawShaderMaterial[] = [];
  private readonly targetSize = new Vector2(1, 1);
  /** Auf Pixel runden (flache Ansicht); in der Perspektive aus. */
  private readonly round = { value: true };
  private readonly white: Texture;
  private capacity = 0;
  private position = new Float32Array(0);
  private uv = new Float32Array(0);
  private color = new Float32Array(0);
  private tex = new Float32Array(0);
  /** Rechtecke im laufenden Bild. */
  private quads = 0;
  /** Texturen des offenen Draw Calls und sein erstes Rechteck. */
  private batchTextures: Texture[] = [];
  private batchStart = 0;
  private batches = 0;

  constructor(
    width: number,
    height: number,
    /** Füllt freie Texturplätze (eine gültige Textur muss an jedem Sampler liegen). */
    white: Texture,
  ) {
    this.white = white;
    this.camera = new OrthographicCamera(0, width, 0, height, -1, 1);
    this.mesh = new Mesh(this.geometry, []);
    this.mesh.frustumCulled = false;
    const size = new Vector2();
    // Zielgröße für das Runden: Canvas oder Render-Ziel, je nach dem, wohin gerade gezeichnet wird
    this.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
      const target = renderer.getRenderTarget();
      if (target) this.targetSize.set(target.width, target.height);
      else this.targetSize.copy(renderer.getDrawingBufferSize(size));
    };
    this.scene.add(this.mesh);
    this.grow(1024);
  }

  private grow(quads: number): void {
    const cap = Math.max(quads, this.capacity * 2);
    const copy = <T extends Float32Array>(old: T, per: number) => {
      const next = new Float32Array(cap * CORNERS * per);
      next.set(old);
      return next;
    };
    this.position = copy(this.position, 3);
    this.uv = copy(this.uv, 2);
    this.color = copy(this.color, 4);
    this.tex = copy(this.tex, 1);
    const index = new Uint32Array(cap * INDICES);
    for (let q = 0; q < cap; q++) {
      const v = q * CORNERS;
      index.set([v, v + 1, v + 2, v, v + 2, v + 3], q * INDICES);
    }
    this.capacity = cap;
    // neue Puffer: three.js legt beim nächsten Zeichnen neue GPU-Puffer an und gibt die alten frei
    this.geometry.dispose();
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.geometry.setAttribute("position", new BufferAttribute(this.position, 3));
    this.geometry.setAttribute("uv", new BufferAttribute(this.uv, 2));
    this.geometry.setAttribute("color", new BufferAttribute(this.color, 4));
    this.geometry.setAttribute("tex", new BufferAttribute(this.tex, 1));
  }

  private material(i: number): RawShaderMaterial {
    let m = this.materials[i];
    if (!m) {
      m = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: fragment(),
        uniforms: {
          uTex: { value: Array.from({ length: MAX_TEXTURES }, () => this.white) },
          uTargetSize: { value: this.targetSize },
          uRound: this.round,
        },
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: OneMinusSrcAlphaFactor,
        depthTest: false,
        depthWrite: false,
        // y nach unten dreht den Umlaufsinn um: keine Rückseiten verwerfen
        side: DoubleSide,
      });
      this.materials[i] = m;
    }
    return m;
  }

  /** Neues Bild: alle Rechtecke vergessen. */
  begin(): void {
    this.quads = 0;
    this.batches = 0;
    this.batchStart = 0;
    this.batchTextures = [];
    this.geometry.clearGroups();
  }

  /** Den offenen Draw Call abschließen. */
  private close(): void {
    const count = this.quads - this.batchStart;
    if (count === 0) return;
    const m = this.material(this.batches);
    const slots = m.uniforms["uTex"]!.value as Texture[];
    for (let s = 0; s < MAX_TEXTURES; s++) slots[s] = this.batchTextures[s] ?? this.white;
    this.geometry.addGroup(this.batchStart * INDICES, count * INDICES, this.batches);
    this.batches++;
    this.batchStart = this.quads;
    this.batchTextures = [];
  }

  /** Das Mesh des Batches (für eine eigene Lage im Raum, z. B. die Spielfeldebene der 2,5D-Ansicht). */
  get object(): Mesh {
    return this.mesh;
  }

  /** Auf ganze Pixel runden (Vorgabe) oder nicht (Perspektive). */
  set rounding(on: boolean) {
    this.round.value = on;
  }

  /**
   * Die Rechtecke von `layer`, um `dx, dy` verschoben, hinter das bisher Hinzugefügte;
   * in der Tiefe `z` und um `(cx, cy)` mit `scale` vergrößert (2,5D: hintere Ebenen).
   */
  add(
    layer: SpriteLayer,
    dx = 0,
    dy = 0,
    z = 0,
    scale = 1,
    cx = 0,
    cy = 0,
    /** Helligkeit 0…1 (0 = Silhouette in Schwarz, z. B. für Schatten). */
    shade = 1,
    /** Zusätzliche Deckkraft 0…1. */
    opacity = 1,
  ): void {
    if (this.quads + layer.count > this.capacity) this.grow(this.quads + layer.count);
    const { position, uv, color, tex } = this;
    for (let i = 0; i < layer.count; i++) {
      const f = layer.frames[i]!;
      let slot = this.batchTextures.indexOf(f.texture);
      if (slot < 0) {
        if (this.batchTextures.length === MAX_TEXTURES) this.close();
        slot = this.batchTextures.length;
        this.batchTextures.push(f.texture);
      }
      const x0 = cx + (layer.x[i]! + dx - cx) * scale;
      const y0 = cy + (layer.y[i]! + dy - cy) * scale;
      const x1 = x0 + layer.w[i]! * scale;
      const y1 = y0 + layer.h[i]! * scale;
      const q = this.quads++;
      let p = q * CORNERS * 3;
      position[p] = x0;
      position[p + 1] = y0;
      position[p + 2] = z;
      position[p + 3] = x1;
      position[p + 4] = y0;
      position[p + 5] = z;
      position[p + 6] = x1;
      position[p + 7] = y1;
      position[p + 8] = z;
      position[p + 9] = x0;
      position[p + 10] = y1;
      position[p + 11] = z;
      p = q * CORNERS * 2;
      uv[p] = f.u0;
      uv[p + 1] = f.v0;
      uv[p + 2] = f.u1;
      uv[p + 3] = f.v0;
      uv[p + 4] = f.u1;
      uv[p + 5] = f.v1;
      uv[p + 6] = f.u0;
      uv[p + 7] = f.v1;
      const a = layer.alpha[i]! * opacity;
      const t = layer.tint[i]!;
      const r = (((t >> 16) & 255) / 255) * a * shade;
      const g = (((t >> 8) & 255) / 255) * a * shade;
      const b = ((t & 255) / 255) * a * shade;
      p = q * CORNERS * 4;
      for (let k = 0; k < CORNERS; k++, p += 4) {
        color[p] = r;
        color[p + 1] = g;
        color[p + 2] = b;
        color[p + 3] = a;
      }
      p = q * CORNERS;
      tex[p] = tex[p + 1] = tex[p + 2] = tex[p + 3] = slot;
    }
  }

  /** Bild abschließen: Puffer und Draw Calls für das nächste Zeichnen bereitstellen. */
  end(): void {
    this.close();
    this.mesh.material = this.materials.slice(0, this.batches);
    const vertices = this.quads * CORNERS;
    for (const [name, per] of [
      ["position", 3],
      ["uv", 2],
      ["color", 4],
      ["tex", 1],
    ] as const) {
      const attr = this.geometry.getAttribute(name) as BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, vertices * per);
      attr.needsUpdate = true;
    }
    this.mesh.visible = this.quads > 0;
  }

  /** Draw Calls des letzten Bildes (für Tests und Messungen). */
  get drawCalls(): number {
    return this.batches;
  }

  dispose(): void {
    this.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}
