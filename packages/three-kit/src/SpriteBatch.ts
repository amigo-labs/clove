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
  Vector3,
  type WebGLRenderer,
} from "three";
import type { Frame } from "./TextureRegistry";

/** Texturen je Draw Call (WebGL2 garantiert 16 Textureinheiten im Fragment-Shader). */
export const MAX_TEXTURES = 16;
/** Beleuchtet: Farbe und Normale je Bild, also halb so viele Bilder je Draw Call. */
export const MAX_LIT_TEXTURES = MAX_TEXTURES / 2;
/** Punktlichter je Bild (die 8 neuesten Explosionen und der Beam). */
export const MAX_LIGHTS = 9;
/** Reichweite eines Punktlichts in Spielfeldpixeln. */
export const LIGHT_RANGE = 120;

/**
 * Eine Zeichenebene: Rechtecke mit Bildausschnitt, Lage, Größe, Tönung und
 * Deckkraft, in der Reihenfolge des Aufzeichnens. Pro Bild `clear()`, `put()`…;
 * das Gezeichnete bleibt bis zum nächsten `clear()` (ein Bild ohne neuen Tick
 * zeigt es noch einmal).
 */
export class SpriteLayer {
  /** Beleuchtet: Relief aus den Normalen des Bildes oder als Kugel (Schüsse, Extras). */
  shape: "relief" | "sphere" | "body" | "unlit" = "relief";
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
in vec3 local;
out vec2 vUV;
out vec4 vColor;
out vec2 vPos;
out vec2 vLocal;
flat out int vTex;
flat out int vSphere;
void main() {
  vLocal = local.xy;
  vSphere = int(local.z + 0.5);
  vPos = position.xy;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // flach: auf ganze Pixel des Ziels runden wie Pixis roundPixels
  if (uRound) p.xy = (floor((p.xy * 0.5 + 0.5) * uTargetSize + 0.5) / uTargetSize) * 2.0 - 1.0;
  gl_Position = p;
  vUV = uv;
  vColor = color;
  vTex = int(tex + 0.5);
}
`;

/** Stärke des Schlüssellichts im beleuchteten Shader. */
export const KEY_STRENGTH = 0.9;
/** Glanzpunkt der Kugeln: Stärke und Schärfe. */
export const SPHERE_SHINE = 0.8;
export const SPHERE_SHARPNESS = 16;
/** Körper (aufgeblasene Gegner): Verstärkung des Schlüssellichts und Glanz auf dem Rumpf. */
export const BODY_KEY = 2.6;
export const BODY_SHINE = 0.9;
export const BODY_SHARPNESS = 8;

/**
 * Normale einer Kugel über dem Rechteck eines Sprites (Lage 0…1, oben links 0,0), y nach
 * oben wie in der Welt; außerhalb des Kreises die Normale des Randes.
 */
export function sphereNormal(lx: number, ly: number): { x: number; y: number; z: number } {
  const px = lx * 2 - 1;
  const py = ly * 2 - 1;
  const z = Math.sqrt(Math.max(0, 1 - px * px - py * py));
  const len = Math.hypot(px, py, z) || 1;
  return { x: px / len, y: -py / len, z: z / len };
}

/** Glanzpunkt einer Kugel bei Normale `n` (Spiegelung des Schlüssellichts zur Kamera). */
export function sphereShine(
  n: { readonly x: number; readonly y: number; readonly z: number },
  key: { readonly x: number; readonly y: number; readonly z: number },
): number {
  // Spiegelung von -key an n, Blick entlang +z: z-Anteil von reflect(-key, n)
  const d = n.x * key.x + n.y * key.y + n.z * key.z;
  const rz = 2 * d * n.z - key.z;
  return SPHERE_SHINE * Math.pow(Math.max(0, rz), SPHERE_SHARPNESS);
}

type Vec3 = { readonly x: number; readonly y: number; readonly z: number };

/**
 * Helligkeitsfaktor eines Pixels im beleuchteten Shader, als Funktion für Tests: dieselbe
 * Formel wie `litFragment` — Schlüssellicht gegenüber einer flachen Fläche, dazu die
 * Punktlichter (x, y in Spielfeldpixeln, z Stärke) linear bis `LIGHT_RANGE`, auf 0,5…2.
 */
export function lightFactor(
  normal: Vec3,
  key: Vec3,
  lights: readonly Vec3[],
  at: { readonly x: number; readonly y: number },
): number {
  return shapeFactor("relief", normal, key, lights, at);
}

/**
 * Wie `lightFactor`, für jede Form einer Ebene: die Kugel nimmt ihre Normale aus der Lage
 * `local` im Rechteck (0…1) und bekommt einen Glanzpunkt, der Körper kräftigeres Licht,
 * einen Glanz und reicht bis 0,3 hinab; unbeleuchtet bleibt 1. Dieselbe Formel wie
 * `litFragment` (der Smoke-Test vergleicht beide im Browser).
 */
export function shapeFactor(
  shape: SpriteLayer["shape"],
  normal: Vec3,
  key: Vec3,
  lights: readonly Vec3[],
  at: { readonly x: number; readonly y: number },
  local: { readonly x: number; readonly y: number } = { x: 0.5, y: 0.5 },
): number {
  if (shape === "unlit") return 1;
  const raw = shape === "sphere" ? sphereNormal(local.x, local.y) : normal;
  const len = Math.hypot(raw.x, raw.y, raw.z) || 1;
  const n = { x: raw.x / len, y: raw.y / len, z: raw.z / len };
  const dot = n.x * key.x + n.y * key.y + n.z * key.z;
  let strength = KEY_STRENGTH;
  let shine = 0;
  if (shape === "sphere") shine = sphereShine(n, key);
  if (shape === "body") {
    strength *= BODY_KEY;
    shine = BODY_SHINE * Math.pow(Math.max(0, 2 * dot * n.z - key.z), BODY_SHARPNESS);
  }
  let f = 1 + strength * (dot - key.z) + shine;
  for (const l of lights) {
    const d = Math.hypot(at.x - l.x, at.y - l.y);
    f += l.z * Math.max(0, 1 - d / LIGHT_RANGE);
  }
  return Math.min(2, Math.max(shape === "body" ? 0.3 : 0.5, f));
}

/**
 * Beleuchteter Fragment-Shader: Farbe und Normale nach Index, dann ein Faktor aus dem
 * Schlüssellicht (gegenüber einer flachen Fläche, die unverändert bleibt) und den
 * Punktlichtern (linear bis `LIGHT_RANGE`), begrenzt auf 0,5…2.
 */
function litFragment(): string {
  const pick = Array.from(
    { length: MAX_LIT_TEXTURES },
    (_, i) =>
      `${i === 0 ? "" : "else "}if (vTex == ${i}) { c = texture(uTex[${i}], vUV); n = texture(uNorm[${i}], vUV).xyz; }`,
  ).join("\n  ");
  return `
precision highp float;
precision highp int;
uniform sampler2D uTex[${MAX_LIT_TEXTURES}];
uniform sampler2D uNorm[${MAX_LIT_TEXTURES}];
uniform vec3 uKey;
uniform float uKeyStrength;
uniform vec3 uLights[${MAX_LIGHTS}];
in vec2 vUV;
in vec4 vColor;
in vec2 vPos;
in vec2 vLocal;
flat in int vTex;
flat in int vSphere;
out vec4 fragColor;
void main() {
  vec4 c = vec4(0.0);
  vec3 n = vec3(0.5, 0.5, 1.0);
  ${pick}
  vec3 normal = normalize(n * 2.0 - 1.0);
  float shine = 0.0;
  if (vSphere == 1) {
    // Kugel über dem Rechteck: Normale aus der Lage, Glanzpunkt vom Schlüssellicht
    vec2 p = vLocal * 2.0 - 1.0;
    normal = normalize(vec3(p.x, -p.y, sqrt(max(0.0, 1.0 - dot(p, p)))));
    float rz = 2.0 * dot(normal, uKey) * normal.z - uKey.z;
    shine = ${SPHERE_SHINE.toFixed(2)} * pow(max(0.0, rz), ${SPHERE_SHARPNESS.toFixed(1)});
  }
  float key = uKeyStrength;
  if (vSphere == 2) {
    // Körper (aufgeblasene Gegner): kräftigeres Licht und ein Glanz auf dem Rumpf
    key *= ${BODY_KEY.toFixed(2)};
    float rz = 2.0 * dot(normal, uKey) * normal.z - uKey.z;
    shine = ${BODY_SHINE.toFixed(2)} * pow(max(0.0, rz), ${BODY_SHARPNESS.toFixed(1)});
  }
  float f = 1.0 + key * (dot(normal, uKey) - uKey.z) + shine;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    float d = distance(vPos, uLights[i].xy);
    f += uLights[i].z * max(0.0, 1.0 - d / ${LIGHT_RANGE.toFixed(1)});
  }
  // Körper dürfen tiefer in den Schatten fallen; unbeleuchtete Ebenen bleiben, wie sie sind
  f = vSphere == 3 ? 1.0 : clamp(f, vSphere == 2 ? 0.3 : 0.5, 2.0);
  // vormultipliziert: Farbe nie über der Deckkraft
  fragColor = vec4(min(c.rgb * f, vec3(c.a)), c.a) * vColor;
}
`;
}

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

/** Form je Ebene als Zahl für den Shader (0 Relief, 1 Kugel, 2 Körper, 3 unbeleuchtet). */
const SHAPES: Readonly<Record<SpriteLayer["shape"], number>> = {
  relief: 0,
  sphere: 1,
  body: 2,
  unlit: 3,
};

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
  private readonly litMaterials: RawShaderMaterial[] = [];
  /** Beleuchtet zeichnen (2,5D-Licht); gilt ab dem nächsten `begin()`. */
  lit = false;
  private drawLit = false;
  /** Normalen je Bildtextur; ohne Angabe flach. */
  normals: ((t: Texture) => Texture) | undefined;
  /** Schlüssellicht: Richtung (Welt, y nach oben, zur Kamera +z) und Stärke. */
  readonly key = new Vector3(-0.45, 0.55, 0.7).normalize();
  private readonly keyStrength = { value: KEY_STRENGTH };
  /** Punktlichter: je x, y (Spielfeldpixel) und Stärke; 0 = aus. */
  readonly lights = Array.from({ length: MAX_LIGHTS }, () => new Vector3());
  private readonly targetSize = new Vector2(1, 1);
  /** Auf Pixel runden (flache Ansicht); in der Perspektive aus. */
  private readonly round = { value: true };
  private readonly white: Texture;
  private capacity = 0;
  private position = new Float32Array(0);
  private uv = new Float32Array(0);
  private color = new Float32Array(0);
  private tex = new Float32Array(0);
  /** Lage im Rechteck (0…1) und Form (1 = Kugel) je Ecke. */
  private local = new Float32Array(0);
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
    this.local = copy(this.local, 3);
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
    this.geometry.setAttribute("local", new BufferAttribute(this.local, 3));
  }

  private litMaterial(i: number): RawShaderMaterial {
    let m = this.litMaterials[i];
    if (!m) {
      m = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: litFragment(),
        uniforms: {
          uTex: { value: Array.from({ length: MAX_LIT_TEXTURES }, () => this.white) },
          uNorm: { value: Array.from({ length: MAX_LIT_TEXTURES }, () => this.white) },
          uTargetSize: { value: this.targetSize },
          uRound: this.round,
          uKey: { value: this.key },
          uKeyStrength: this.keyStrength,
          uLights: { value: this.lights },
        },
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: OneMinusSrcAlphaFactor,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
      });
      this.litMaterials[i] = m;
    }
    return m;
  }

  private material(i: number): RawShaderMaterial {
    if (this.drawLit) return this.litMaterial(i);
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
    this.drawLit = this.lit;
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
    for (let s = 0; s < slots.length; s++) slots[s] = this.batchTextures[s] ?? this.white;
    const normals = m.uniforms["uNorm"]?.value as Texture[] | undefined;
    if (normals) {
      for (let s = 0; s < normals.length; s++) {
        const t = this.batchTextures[s];
        normals[s] = t && this.normals ? this.normals(t) : this.white;
      }
    }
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
    const { position, uv, color, tex, local } = this;
    const sphere = SHAPES[layer.shape];
    for (let i = 0; i < layer.count; i++) {
      const f = layer.frames[i]!;
      let slot = this.batchTextures.indexOf(f.texture);
      if (slot < 0) {
        if (this.batchTextures.length === (this.drawLit ? MAX_LIT_TEXTURES : MAX_TEXTURES))
          this.close();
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
      // Lage der Ecken im Rechteck und Form, ohne ein Array je Rechteck
      p = q * CORNERS * 3;
      local[p] = 0;
      local[p + 1] = 0;
      local[p + 3] = 1;
      local[p + 4] = 0;
      local[p + 6] = 1;
      local[p + 7] = 1;
      local[p + 9] = 0;
      local[p + 10] = 1;
      local[p + 2] = local[p + 5] = local[p + 8] = local[p + 11] = sphere;
    }
  }

  /** Bild abschließen: Puffer und Draw Calls für das nächste Zeichnen bereitstellen. */
  end(): void {
    this.close();
    this.mesh.material = (this.drawLit ? this.litMaterials : this.materials).slice(0, this.batches);
    const vertices = this.quads * CORNERS;
    for (const [name, per] of [
      ["position", 3],
      ["uv", 2],
      ["color", 4],
      ["tex", 1],
      ["local", 3],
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
    for (const m of [...this.materials, ...this.litMaterials]) m.dispose();
    this.materials.length = 0;
    this.litMaterials.length = 0;
  }
}
