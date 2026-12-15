import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CustomBlending,
  DataTexture,
  DoubleSide,
  GLSL3,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  type Texture,
  UnsignedByteType,
  Vector2,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
  Box2,
} from "three";

/**
 * DoveZs Zeichenschicht auf three.js: genau die Teilmenge eines 2D-Szenengraphen, die
 * DoveZ unter PixiJS benutzt hat — Container mit Lage und Deckkraft, Sprites mit
 * Ausschnitt, Ursprung, Skalierung, Drehung, Tönung und Mischmodus, einfarbige
 * Rechtecke, Texte (Laufband und Tastenhinweis, wie GDI im Original), Dreiecksstreifen
 * mit Farbe je Ecke und Render-Ziele. `Painter` zeichnet einen Baum in der Reihenfolge
 * seiner Kinder, gesammelt in Draw Calls mit bis zu 16 Texturen wie Pixis Batcher:
 * Farben vormultipliziert (`ONE, ONE_MINUS_SRC_ALPHA`, additiv `ONE, ONE`), Sprites auf
 * ganze Pixel des Ziels gerundet (`roundPixels`), Streifen nicht.
 */

/** Mischmodus wie in Pixi. */
export type BlendMode = "normal" | "add";

/** Bildquelle einer Textur: Atlasseite oder Render-Ziel. */
export interface Source {
  readonly texture: Texture;
  /** Größe in logischen Pixeln. */
  readonly width: number;
  readonly height: number;
  /** Größe in Texeln (in HD ein Vielfaches). */
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  /** Render-Ziel: Zeile 0 der Textur ist unten. */
  readonly flipY: boolean;
  readonly uid: number;
}

let nextUid = 1;

const images = new WeakMap<Texture, Source>();

/** Quelle einer Bildtextur (Atlasseite, oben links 0,0), einmal je Textur angelegt. */
export function imageSource(texture: Texture): Source {
  let s = images.get(texture);
  if (!s) {
    const img = texture.image as { width: number; height: number };
    s = {
      texture,
      width: img.width,
      height: img.height,
      pixelWidth: img.width,
      pixelHeight: img.height,
      flipY: false,
      uid: nextUid++,
    };
    images.set(texture, s);
  }
  return s;
}

/** Ausschnitt einer Quelle in logischen Pixeln. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Textur = Quelle + Ausschnitt; kostet keinen Grafikspeicher. */
export class Tex {
  readonly frame: Frame;
  constructor(
    readonly source: Source,
    frame?: Frame,
  ) {
    this.frame = frame ?? { x: 0, y: 0, width: source.width, height: source.height };
  }
}

/** Render-Ziel in logischen Pixeln; mit `resolution` > 1 (HD) entsprechend mehr Texel. */
export class RenderTex implements Source {
  readonly target: WebGLRenderTarget;
  readonly uid = nextUid++;
  readonly flipY = true;
  resolution = 1;
  constructor(
    readonly width: number,
    readonly height: number,
    readonly linear: boolean,
  ) {
    const filter = linear ? LinearFilter : NearestFilter;
    this.target = new WebGLRenderTarget(width, height, {
      magFilter: filter,
      minFilter: filter,
      generateMipmaps: false,
      depthBuffer: false,
    });
  }
  get texture(): Texture {
    return this.target.texture;
  }
  get pixelWidth(): number {
    return this.width * this.resolution;
  }
  get pixelHeight(): number {
    return this.height * this.resolution;
  }
  /** Neue Auflösung; der Inhalt geht verloren. */
  resize(resolution: number): void {
    this.resolution = resolution;
    this.target.setSize(this.width * resolution, this.height * resolution);
  }
  destroy(): void {
    this.target.dispose();
  }
}

/** Gemeinsame Eigenschaften aller Knoten. */
export class Node {
  parent: Container | undefined;
  alpha = 1;
  visible = true;
  x = 0;
  y = 0;
  readonly position = {
    set: (x: number, y = x) => {
      this.x = x;
      this.y = y;
    },
  };
  destroy(): void {
    this.parent?.removeChild(this);
  }
}

/** Knoten mit Kindern, gezeichnet in ihrer Reihenfolge. */
export class Container extends Node {
  readonly children: Node[] = [];
  /** Zählt Hinzufügen und Entfernen von Kindern (ein neues Bild ist fällig). */
  changes = 0;
  addChild(...nodes: Node[]): void {
    for (const n of nodes) {
      n.parent?.removeChild(n);
      n.parent = this;
      this.children.push(n);
    }
    this.changes++;
  }
  removeChild(n: Node): void {
    const i = this.children.indexOf(n);
    if (i < 0) return;
    this.children.splice(i, 1);
    n.parent = undefined;
    this.changes++;
  }
  removeChildren(): void {
    if (this.children.length === 0) return;
    for (const n of this.children) n.parent = undefined;
    this.children.length = 0;
    this.changes++;
  }
}

/** Bild mit Ursprung (`anchor`), Skalierung, Drehung (Grad), Tönung und Mischmodus. */
export class Sprite extends Node {
  readonly anchor = {
    x: 0,
    y: 0,
    set: (x: number, y = x) => void ((this.anchor.x = x), (this.anchor.y = y)),
  };
  readonly scale = {
    x: 1,
    y: 1,
    set: (x: number, y = x) => void ((this.scale.x = x), (this.scale.y = y)),
  };
  angle = 0;
  tint = 0xffffff;
  blendMode: BlendMode = "normal";
  constructor(public texture: Tex) {
    super();
  }
  set width(w: number) {
    this.scale.x = w / this.texture.frame.width;
  }
  set height(h: number) {
    this.scale.y = h / this.texture.frame.height;
  }
}

/** Einfarbiges Rechteck (Pixis `Graphics().rect().fill()`). */
export class Rect extends Node {
  constructor(
    public rx: number,
    public ry: number,
    public w: number,
    public h: number,
    public color: number,
  ) {
    super();
  }
}

/** Ausschnitt (Welt) eines Textes, außerhalb unsichtbar (Laufband). */
export interface Clip {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Text mit einer Systemschrift, wie GDI im Original (Laufband Courier, Tastenhinweis
 * Arial): in einen Canvas gezeichnet wie Pixis `Text` — Höhe aus Ober- und Unterlänge von
 * „|ÉqÅM“, die Grundlinie bei der Oberlänge — und als Textur gezeichnet.
 */
export class Label extends Node {
  text = "";
  fill = 0xffffff;
  clip: Clip | undefined;
  private drawn = "";
  private canvas: OffscreenCanvas | undefined;
  private tex: CanvasTexture<OffscreenCanvas> | undefined;
  private size = { w: 0, h: 0 };
  constructor(
    readonly fontSize: number,
    readonly fontFamily: string,
  ) {
    super();
  }

  /** Textur zum aktuellen Text in Auflösung `resolution`; `undefined` ohne Text oder Canvas. */
  texture(resolution: number): { texture: Texture; w: number; h: number } | undefined {
    if (this.text === "") return undefined;
    const key = `${this.text}|${this.fill}|${resolution}`;
    if (key !== this.drawn) {
      if (typeof OffscreenCanvas === "undefined") return undefined;
      this.canvas ??= new OffscreenCanvas(1, 1);
      const g = this.canvas.getContext("2d");
      if (!g) return undefined;
      const font = `${this.fontSize}px ${quoteFamilies(this.fontFamily)}`;
      g.font = font;
      const m = g.measureText("|ÉqÅM");
      const ascent = Math.ceil(m.actualBoundingBoxAscent);
      const height = ascent + Math.ceil(m.actualBoundingBoxDescent);
      const width = Math.ceil(g.measureText(this.text).width);
      this.canvas.width = Math.max(1, Math.ceil(width * resolution));
      this.canvas.height = Math.max(1, Math.ceil(height * resolution));
      g.font = font;
      g.setTransform(resolution, 0, 0, resolution, 0, 0);
      g.textBaseline = "alphabetic";
      g.fillStyle = `#${this.fill.toString(16).padStart(6, "0")}`;
      g.fillText(this.text, 0, ascent);
      this.tex?.dispose();
      const t = new CanvasTexture(this.canvas);
      t.premultiplyAlpha = true;
      t.flipY = false;
      t.colorSpace = NoColorSpace;
      t.magFilter = NearestFilter;
      t.minFilter = NearestFilter;
      t.generateMipmaps = false;
      this.tex = t;
      this.size = { w: width, h: height };
      this.drawn = key;
    }
    return this.tex ? { texture: this.tex, ...this.size } : undefined;
  }

  override destroy(): void {
    super.destroy();
    this.tex?.dispose();
  }
}

/** Schriftliste wie CSS, Namen mit Leerzeichen in Anführungszeichen. */
function quoteFamilies(families: string): string {
  return families
    .split(",")
    .map((f) => f.trim())
    .map((f) => (/\s/.test(f) && !/^["']/.test(f) ? `"${f}"` : f))
    .join(", ");
}

/** Streifen-Textur: Quelle, Ausschnitt (normiert 0…1) und Wiederholung. */
export interface StripSampling {
  readonly source: Source;
  readonly frame: readonly [number, number, number, number];
  readonly wrap: boolean;
}

/**
 * Dreiecke mit Farbe je Ecke und Texturkoordinaten relativ zum Bild (0…1), im Shader
 * auf den Ausschnitt abgebildet (mit `wrap` wiederholt, sonst einen halben Texel im
 * Ausschnitt geklemmt). Die Daten füllt `StripMesh`.
 */
export class Strips extends Node {
  sampling: StripSampling | undefined;
  blendMode: BlendMode = "normal";
  /** x, y je Ecke. */
  pos = new Float32Array(64);
  uv = new Float32Array(64);
  /** r, g, b, a je Ecke (0…1, nicht vormultipliziert). */
  color = new Float32Array(128);
  index = new Uint32Array(96);
  indices = 0;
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
  // Sprites auf ganze Pixel des Ziels wie Pixis roundPixels, Streifen nicht
  if (uRound) p.xy = (floor((p.xy * 0.5 + 0.5) * uTargetSize + 0.5) / uTargetSize) * 2.0 - 1.0;
  gl_Position = p;
  vUV = uv;
  vColor = color;
  vTex = int(tex + 0.5);
}
`;

/** Texturen je Draw Call (WebGL2 garantiert 16 Textureinheiten im Fragment-Shader). */
const MAX_TEXTURES = 16;

function fragment(): string {
  const pick = Array.from(
    { length: MAX_TEXTURES },
    (_, i) => `${i === 0 ? "" : "else "}if (vTex == ${i}) c = texture(uTex[${i}], p);`,
  ).join("\n  ");
  return `
precision highp float;
precision highp int;
uniform sampler2D uTex[${MAX_TEXTURES}];
uniform bool uStrip;
uniform bool uWrap;
uniform vec4 uFrame;
uniform vec4 uClamp;
in vec2 vUV;
in vec4 vColor;
flat in int vTex;
out vec4 fragColor;
void main() {
  vec2 p = vUV;
  if (uStrip) {
    p = uFrame.xy + (uWrap ? fract(vUV) : vUV) * uFrame.zw;
    if (!uWrap) p = clamp(p, uClamp.xy, uClamp.zw);
  }
  vec4 c = vec4(0.0);
  ${pick}
  fragColor = c * vColor;
}
`;
}

/** Ecken je Dreieck. */
const TRI = 3;

/**
 * Zeichnet Knotenbäume auf den Canvas (über `build`, für den Bildschirm von
 * `@clove/three-kit`) oder in Render-Ziele (`render`). `resolution` ist die
 * Auflösung des Bildschirms (HD > 1); Render-Ziele folgen ihr mit `follow`.
 */
export class Painter {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  resolution = 1;
  private readonly geometry = new BufferGeometry();
  private readonly mesh: Mesh<BufferGeometry, RawShaderMaterial[]>;
  private readonly materials: RawShaderMaterial[] = [];
  private readonly white: Texture;
  private readonly targetSize = new Vector2(1, 1);
  private capacity = 0;
  private pos = new Float32Array(0);
  private uv = new Float32Array(0);
  private color = new Float32Array(0);
  private tex = new Float32Array(0);
  private vertices = 0;
  private groups = 0;
  private groupStart = 0;
  private groupTextures: Texture[] = [];
  private groupBlend: BlendMode | undefined;
  private groupStrip: Strips | undefined;
  private readonly box = new Box2();
  private readonly at = new Vector2();

  constructor(private readonly renderer: WebGLRenderer) {
    this.white = new DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      RGBAFormat,
      UnsignedByteType,
    );
    this.white.needsUpdate = true;
    this.mesh = new Mesh(this.geometry, []);
    this.mesh.frustumCulled = false;
    const size = new Vector2();
    this.mesh.onBeforeRender = (r: WebGLRenderer) => {
      const target = r.getRenderTarget();
      if (target) this.targetSize.set(target.width, target.height);
      else this.targetSize.copy(r.getDrawingBufferSize(size));
    };
    this.scene.add(this.mesh);
    this.grow(4096);
  }

  /** Draw Calls des letzten Baums. */
  get drawCalls(): number {
    return this.groups;
  }

  /** Den Baum für einen Bildschirm der Größe `width` × `height` (logisch) aufbereiten. */
  build(root: Node, width: number, height: number): readonly [Scene, OrthographicCamera] {
    this.begin(width, height);
    this.walk(root, 0, 0, 1);
    this.end();
    return [this.scene, this.camera];
  }

  /**
   * Den Baum in `target` zeichnen; `clear` löscht vorher schwarz, mit der Deckkraft
   * `clearAlpha` (Vorgabe durchsichtig wie bei Pixis Render-Zielen).
   */
  render(root: Node, target: RenderTex, clear: boolean, clearAlpha = 0): void {
    this.build(root, target.width, target.height);
    const r = this.renderer;
    const before = r.getRenderTarget();
    r.setRenderTarget(target.target);
    if (clear) {
      r.setClearColor(0x000000, clearAlpha);
      r.clear(true, false, false);
      r.setClearColor(0x000000, 1);
    }
    r.autoClear = false;
    r.render(this.scene, this.camera);
    r.autoClear = true;
    r.setRenderTarget(before);
  }

  /** Bereich (Texel, y von oben) von `src` an dieselbe Stelle in `dst` kopieren (GPU-Kopie). */
  copy(src: RenderTex, dst: RenderTex, x0: number, y0: number, x1: number, y1: number): void {
    // Render-Ziele liegen mit Zeile 0 unten
    const h = src.pixelHeight;
    this.box.min.set(x0, h - y1);
    this.box.max.set(x1, h - y0);
    this.at.set(x0, h - y1);
    this.renderer.initRenderTarget(dst.target);
    this.renderer.copyTextureToTexture(src.texture, dst.texture, this.box, this.at);
  }

  /** Render-Ziel auf die Auflösung des Bildschirms bringen; mit `keep` bleibt der Inhalt. */
  follow(target: RenderTex, keep: boolean): void {
    if (target.resolution === this.resolution) return;
    if (!keep) {
      target.resize(this.resolution);
      return;
    }
    const copy = new RenderTex(target.width, target.height, target.linear);
    copy.resize(target.resolution);
    const sprite = new Sprite(new Tex(target));
    this.render(sprite, copy, true);
    target.resize(this.resolution);
    sprite.texture = new Tex(copy);
    this.render(sprite, target, true);
    copy.destroy();
  }

  /** Inhalt eines Render-Ziels lesen (asynchron, Zeilen von oben), RGBA vormultipliziert. */
  async read(
    target: RenderTex,
  ): Promise<{ pixels: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }> {
    const width = target.pixelWidth;
    const height = target.pixelHeight;
    const raw = new Uint8Array(width * height * 4);
    await this.renderer.readRenderTargetPixelsAsync(target.target, 0, 0, width, height, raw);
    const pixels = new Uint8ClampedArray(width * height * 4);
    const row = width * 4;
    for (let y = 0; y < height; y++)
      pixels.set(raw.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    return { pixels, width, height };
  }

  dispose(): void {
    this.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.white.dispose();
  }

  private begin(width: number, height: number): void {
    this.camera.right = width;
    this.camera.bottom = height;
    this.camera.updateProjectionMatrix();
    this.vertices = 0;
    this.groups = 0;
    this.groupStart = 0;
    this.groupTextures = [];
    this.groupBlend = undefined;
    this.groupStrip = undefined;
    this.geometry.clearGroups();
  }

  private end(): void {
    this.close();
    this.mesh.material = this.materials.slice(0, this.groups);
    for (const [name, per] of [
      ["position", 3],
      ["uv", 2],
      ["color", 4],
      ["tex", 1],
    ] as const) {
      const attr = this.geometry.getAttribute(name) as BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.vertices * per);
      attr.needsUpdate = true;
    }
    this.mesh.visible = this.vertices > 0;
  }

  private walk(n: Node, ox: number, oy: number, alpha: number): void {
    if (!n.visible) return;
    const a = alpha * n.alpha;
    if (n instanceof Container) {
      for (const c of n.children) this.walk(c, ox + n.x, oy + n.y, a);
    } else if (n instanceof Sprite) this.sprite(n, ox, oy, a);
    else if (n instanceof Rect) this.rect(n, ox, oy, a);
    else if (n instanceof Label) this.label(n, ox, oy, a);
    else if (n instanceof Strips) this.strips(n, a);
  }

  private sprite(s: Sprite, ox: number, oy: number, alpha: number): void {
    const t = s.texture;
    const f = t.frame;
    const src = t.source;
    const slot = this.slot(src.texture, s.blendMode);
    const w = f.width;
    const h = f.height;
    const lx0 = -s.anchor.x * w * s.scale.x;
    const ly0 = -s.anchor.y * h * s.scale.y;
    const lx1 = lx0 + w * s.scale.x;
    const ly1 = ly0 + h * s.scale.y;
    const px = ox + s.x;
    const py = oy + s.y;
    const rad = (s.angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const u0 = f.x / src.width;
    const u1 = (f.x + w) / src.width;
    const top = f.y / src.height;
    const bottom = (f.y + h) / src.height;
    const v0 = src.flipY ? 1 - top : top;
    const v1 = src.flipY ? 1 - bottom : bottom;
    const c = this.tinted(s.tint, alpha);
    const q = this.corners;
    q[0] = px + lx0 * cos - ly0 * sin;
    q[1] = py + lx0 * sin + ly0 * cos;
    q[2] = px + lx1 * cos - ly0 * sin;
    q[3] = py + lx1 * sin + ly0 * cos;
    q[4] = px + lx1 * cos - ly1 * sin;
    q[5] = py + lx1 * sin + ly1 * cos;
    q[6] = px + lx0 * cos - ly1 * sin;
    q[7] = py + lx0 * sin + ly1 * cos;
    this.quad(q, u0, v0, u1, v1, c, slot);
  }

  private rect(r: Rect, ox: number, oy: number, alpha: number): void {
    const slot = this.slot(this.white, "normal");
    const c = this.tinted(r.color, alpha);
    const x0 = ox + r.x + r.rx;
    const y0 = oy + r.y + r.ry;
    const x1 = x0 + r.w;
    const y1 = y0 + r.h;
    this.quad(this.box4(x0, y0, x1, y1), 0, 0, 1, 1, c, slot);
  }

  private label(l: Label, ox: number, oy: number, alpha: number): void {
    const t = l.texture(this.resolution);
    if (!t) return;
    let x0 = ox + l.x;
    let y0 = oy + l.y;
    let x1 = x0 + t.w;
    let y1 = y0 + t.h;
    let u0 = 0;
    let v0 = 0;
    let u1 = 1;
    let v1 = 1;
    const k = l.clip;
    if (k) {
      // auf den Ausschnitt beschneiden, Texturkoordinaten mit
      const cx0 = Math.max(x0, k.x);
      const cy0 = Math.max(y0, k.y);
      const cx1 = Math.min(x1, k.x + k.w);
      const cy1 = Math.min(y1, k.y + k.h);
      if (cx1 <= cx0 || cy1 <= cy0) return;
      u0 = (cx0 - x0) / t.w;
      u1 = (cx1 - x0) / t.w;
      v0 = (cy0 - y0) / t.h;
      v1 = (cy1 - y0) / t.h;
      [x0, y0, x1, y1] = [cx0, cy0, cx1, cy1];
    }
    const slot = this.slot(t.texture, "normal");
    const c = this.tinted(0xffffff, alpha);
    this.quad(this.box4(x0, y0, x1, y1), u0, v0, u1, v1, c, slot);
  }

  private strips(m: Strips, alpha: number): void {
    if (!m.sampling || m.indices === 0) return;
    this.close();
    this.groupStrip = m;
    this.groupBlend = m.blendMode;
    this.groupTextures = [m.sampling.source.texture];
    this.reserve(m.indices);
    for (let i = 0; i < m.indices; i++) {
      const k = m.index[i]!;
      const a = m.color[4 * k + 3]! * alpha;
      const v = this.vertices++;
      this.pos[3 * v] = m.pos[2 * k]!;
      this.pos[3 * v + 1] = m.pos[2 * k + 1]!;
      this.pos[3 * v + 2] = 0;
      this.uv[2 * v] = m.uv[2 * k]!;
      this.uv[2 * v + 1] = m.uv[2 * k + 1]!;
      this.color[4 * v] = m.color[4 * k]! * a;
      this.color[4 * v + 1] = m.color[4 * k + 1]! * a;
      this.color[4 * v + 2] = m.color[4 * k + 2]! * a;
      this.color[4 * v + 3] = a;
      this.tex[v] = 0;
    }
    this.close();
  }

  /** Vormultiplizierte Farbe aus Tönung und Deckkraft. */
  private readonly c = new Float32Array(4);
  private tinted(tint: number, alpha: number): Float32Array {
    const c = this.c;
    c[0] = (((tint >> 16) & 255) / 255) * alpha;
    c[1] = (((tint >> 8) & 255) / 255) * alpha;
    c[2] = ((tint & 255) / 255) * alpha;
    c[3] = alpha;
    return c;
  }

  /** Ecken eines Rechtecks: oben links, oben rechts, unten rechts, unten links (je x, y). */
  private readonly corners = new Float32Array(8);

  /** Ecken eines achsenparallelen Rechtecks in `corners`. */
  private box4(x0: number, y0: number, x1: number, y1: number): Float32Array {
    const q = this.corners;
    q[0] = x0;
    q[1] = y0;
    q[2] = x1;
    q[3] = y0;
    q[4] = x1;
    q[5] = y1;
    q[6] = x0;
    q[7] = y1;
    return q;
  }

  /** Zwei Dreiecke aus den vier Ecken `q`, Texturkoordinaten von (u0, v0) bis (u1, v1). */
  private quad(
    q: Float32Array,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    c: Float32Array,
    slot: number,
  ): void {
    this.reserve(2 * TRI);
    this.vertex(q[0]!, q[1]!, u0, v0, c, slot);
    this.vertex(q[2]!, q[3]!, u1, v0, c, slot);
    this.vertex(q[4]!, q[5]!, u1, v1, c, slot);
    this.vertex(q[0]!, q[1]!, u0, v0, c, slot);
    this.vertex(q[4]!, q[5]!, u1, v1, c, slot);
    this.vertex(q[6]!, q[7]!, u0, v1, c, slot);
  }

  private vertex(x: number, y: number, u: number, v: number, c: Float32Array, slot: number): void {
    const i = this.vertices++;
    this.pos[3 * i] = x;
    this.pos[3 * i + 1] = y;
    this.pos[3 * i + 2] = 0;
    this.uv[2 * i] = u;
    this.uv[2 * i + 1] = v;
    this.color.set(c, 4 * i);
    this.tex[i] = slot;
  }

  /** Platz der Textur im offenen Draw Call; ein anderer Mischmodus oder volle Plätze schließen ihn. */
  private slot(texture: Texture, blend: BlendMode): number {
    if (this.groupStrip || (this.groupBlend !== undefined && this.groupBlend !== blend))
      this.close();
    this.groupBlend = blend;
    let i = this.groupTextures.indexOf(texture);
    if (i < 0) {
      if (this.groupTextures.length === MAX_TEXTURES) {
        this.close();
        this.groupBlend = blend;
      }
      i = this.groupTextures.length;
      this.groupTextures.push(texture);
    }
    return i;
  }

  /** Den offenen Draw Call abschließen. */
  private close(): void {
    const count = this.vertices - this.groupStart;
    if (count > 0) {
      const m = this.material(this.groups);
      const u = m.uniforms;
      const slots = u["uTex"]!.value as Texture[];
      for (let s = 0; s < slots.length; s++) slots[s] = this.groupTextures[s] ?? this.white;
      const strip = this.groupStrip;
      u["uStrip"]!.value = strip !== undefined;
      u["uRound"]!.value = strip === undefined;
      if (strip?.sampling) this.sampling(strip.sampling, u);
      m.blendDst = this.groupBlend === "add" ? OneFactor : OneMinusSrcAlphaFactor;
      m.blendDstAlpha = m.blendDst;
      this.geometry.addGroup(this.groupStart, count, this.groups);
      this.groups++;
    }
    this.groupStart = this.vertices;
    this.groupTextures = [];
    this.groupBlend = undefined;
    this.groupStrip = undefined;
  }

  /** Ausschnitt, Klemmung (einen halben Texel innen) und Wiederholung eines Streifens. */
  private sampling(s: StripSampling, u: RawShaderMaterial["uniforms"]): void {
    const [fx, fy, fw, fh] = s.frame;
    const src = s.source;
    // Render-Ziele liegen mit Zeile 0 unten: y gespiegelt
    const y = src.flipY ? 1 - fy : fy;
    const h = src.flipY ? -fh : fh;
    (u["uFrame"]!.value as Vector4).set(fx, y, fw, h);
    const hx = 0.5 / src.pixelWidth;
    const hy = 0.5 / src.pixelHeight;
    const ya = Math.min(y, y + h);
    const yb = Math.max(y, y + h);
    (u["uClamp"]!.value as Vector4).set(fx + hx, ya + hy, fx + fw - hx, yb - hy);
    u["uWrap"]!.value = s.wrap;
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
          uRound: { value: true },
          uStrip: { value: false },
          uWrap: { value: false },
          uFrame: { value: new Vector4(0, 0, 1, 1) },
          uClamp: { value: new Vector4(0, 0, 1, 1) },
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

  private reserve(more: number): void {
    if (this.vertices + more > this.capacity) this.grow(this.vertices + more);
  }

  private grow(vertices: number): void {
    const cap = Math.max(vertices, this.capacity * 2);
    const copy = (old: Float32Array, per: number) => {
      const next = new Float32Array(cap * per);
      next.set(old);
      return next;
    };
    this.pos = copy(this.pos, 3);
    this.uv = copy(this.uv, 2);
    this.color = copy(this.color, 4);
    this.tex = copy(this.tex, 1);
    this.capacity = cap;
    this.geometry.dispose();
    this.geometry.setAttribute("position", new BufferAttribute(this.pos, 3));
    this.geometry.setAttribute("uv", new BufferAttribute(this.uv, 2));
    this.geometry.setAttribute("color", new BufferAttribute(this.color, 4));
    this.geometry.setAttribute("tex", new BufferAttribute(this.tex, 1));
  }
}
