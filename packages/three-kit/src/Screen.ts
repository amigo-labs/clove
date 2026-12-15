import { DISPLAY_EVENT, LAYOUT_EVENT, type RenderResolution, type ScaleMode } from "@clove/core";
import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  GLSL3,
  LinearSRGBColorSpace,
  Mesh,
  NearestFilter,
  NoBlending,
  type Object3D,
  OrthographicCamera,
  RawShaderMaterial,
  Scene,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { canvasFactor, scaleFor, whole } from "./scale";
import { XBR_FRAGMENT } from "./xbr";

/**
 * three.js-Renderer in fester logischer Auflösung (DOVE 640×480), fensterfüllend
 * in Gerätepixeln — dieselben Regeln wie `@clove/pixi-kit` (`createScreen`):
 *
 * Ist der Faktor Gerätepixel je Spielpixel ganzzahlig (`integer` bei
 * ganzzahliger Pixeldichte), vergrößert der Browser den Canvas in
 * Originalauflösung per `image-rendering: pixelated` exakt. Sonst (`fit`,
 * Pixeldichte 1,25 oder 1,5) wären so die Pixel ungleich breit: Dann hat der
 * Canvas das m-Fache der logischen Größe, m die Gerätepixel aufgerundet.
 * `original` zeichnet das Bild in Originalauflösung in ein Render-Ziel und
 * vergrößert es per Nearest auf m — jedes Spielpixel bleibt ein Quadrat, den
 * Rest bis zum Fenster filtert der Browser bilinear (scharf-bilinear). `xbr`
 * vergrößert ebenso, aber mit Kantenglättung, auch bei ganzzahligem Faktor.
 * `hd` zeichnet gleich mit Auflösung m. `smooth` lässt den Browser aus der
 * Originalauflösung filtern.
 *
 * Gezeichnet wird nur auf `render()` des Spiels; ein Bild ohne neuen Tick
 * braucht nicht neu gezeichnet zu werden, der Canvas behält das letzte. Nach
 * einer Größenänderung zeichnet der Bildschirm die zuletzt gezeigte Szene neu.
 *
 * Die logische Größe steht als `data-logical-width` und `data-logical-height`
 * am Canvas (für Zeiger und Overlay der Shell): `canvas.width` sind Canvas-Pixel.
 */
export interface ScreenOptions {
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  /** Skalierung, bei jeder Größenänderung neu gelesen (Vorgabe `integer`). */
  readonly scale?: () => ScaleMode;
  /** Renderauflösung, ebenso gelesen (Vorgabe `original`). */
  readonly resolution?: () => RenderResolution;
}

/** Ein Canvas mit three.js-Renderer und den Darstellungsregeln der Shell. */
export interface Screen {
  readonly renderer: WebGLRenderer;
  /**
   * Szenen in logischen Pixeln nacheinander zeichnen, die erste löscht (über das
   * Render-Ziel, wo die Auflösung es verlangt).
   */
  render(...passes: readonly (readonly [Object3D, Camera])[]): void;
  /**
   * Zeichenpixel je logischem Pixel der Szenen: in HD der Faktor des Canvas, sonst 1
   * (dann vergrößert der Bildschirm das fertige Bild). Render-Ziele eines Spiels folgen ihr.
   */
  readonly resolution: number;
  /** Gibt Render-Ziel, Shader und den WebGL-Kontext frei; der Canvas bleibt. */
  destroy(): void;
}

interface View {
  height: number | null;
  fit(): void;
}

const views = new WeakMap<HTMLCanvasElement, View>();

/**
 * Sichtbare Höhe begrenzen (von oben gezählt), `null` zeigt alles. Der Rest
 * wird abgeschnitten und das Einpassen rechnet mit der sichtbaren Höhe — so
 * wird z. B. das Spielfeld ohne HUD-Leiste größer. Koordinaten bleiben gleich.
 */
export function setView(canvas: HTMLCanvasElement, height: number | null): void {
  const view = views.get(canvas);
  if (!view || view.height === height) return;
  view.height = height;
  view.fit();
}

/** Bildschirmfüllendes Dreieck in Clip-Koordinaten, `uv` 0…1 mit y nach oben. */
const PRESENT_VERTEX = `
precision highp float;
in vec2 position;
out vec2 vUV;
void main() {
  vUV = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const COPY_FRAGMENT = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uTexture;
void main() { finalColor = texture(uTexture, vUV); }
`;

/** Der Browser gibt keinen WebGL2-Kontext; three.js kann nicht zeichnen. */
export class WebGL2Unavailable extends Error {
  constructor() {
    super("WebGL 2 ist nicht verfügbar");
    this.name = "WebGL2Unavailable";
  }
}

/**
 * Erzeugt den Renderer auf `options.canvas`. Wirft `WebGL2Unavailable`, wenn der
 * Browser keinen WebGL2-Kontext gibt (three.js braucht WebGL2) — ohne dass three.js
 * selbst einen Fehler protokolliert: der Kontext wird hier angelegt und übergeben.
 */
export function createScreen(options: ScreenOptions): Screen {
  const canvas = options.canvas;
  const attributes = {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    // Laptops mit zwei GPUs: die schnelle nehmen
    powerPreference: "high-performance",
  } as const;
  // getContext ist überladen: mit "webgl2" ein WebGL2-Kontext oder null
  const context = canvas.getContext("webgl2", attributes) as WebGL2RenderingContext | null;
  if (!context) throw new WebGL2Unavailable();
  const renderer = new WebGLRenderer({ canvas, context, ...attributes });
  // Zeichenreihenfolge = Reihenfolge der Draw Calls (kein Sortieren nach Material)
  renderer.sortObjects = false;
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(1);
  canvas.dataset["logicalWidth"] = String(options.width);
  canvas.dataset["logicalHeight"] = String(options.height);

  /** Das Bild in Originalauflösung, per Nearest oder xBR auf den Canvas vergrößert. */
  const frame = new WebGLRenderTarget(options.width, options.height, {
    magFilter: NearestFilter,
    minFilter: NearestFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });
  const triangle = new BufferGeometry();
  triangle.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2),
  );
  const xbrStep = { value: 1 };
  const copy = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: PRESENT_VERTEX,
    fragmentShader: COPY_FRAGMENT,
    uniforms: { uTexture: { value: frame.texture } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const xbr = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: PRESENT_VERTEX,
    fragmentShader: XBR_FRAGMENT,
    uniforms: {
      uTexture: { value: frame.texture },
      uSize: { value: new Vector2(options.width, options.height) },
      uStep: xbrStep,
    },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const present = new Mesh(triangle, copy);
  present.frustumCulled = false;
  const presentScene = new Scene();
  presentScene.add(present);
  const presentCamera = new OrthographicCamera();

  let factor = 1;
  let kind: RenderResolution = "original";
  let last: readonly (readonly [Object3D, Camera])[] | undefined;

  const drawPasses = (passes: readonly (readonly [Object3D, Camera])[]) => {
    passes.forEach(([scene, camera], i) => {
      renderer.autoClear = i === 0;
      renderer.render(scene, camera);
    });
    renderer.autoClear = true;
  };
  const render = (...passes: readonly (readonly [Object3D, Camera])[]) => {
    last = passes;
    if (kind === "hd" || factor === 1) {
      renderer.setRenderTarget(null);
      drawPasses(passes);
      return;
    }
    renderer.setRenderTarget(frame);
    drawPasses(passes);
    renderer.setRenderTarget(null);
    present.material = kind === "xbr" ? xbr : copy;
    renderer.render(presentScene, presentCamera);
  };

  const view: View = {
    height: null,
    fit() {
      const mode = options.scale?.() ?? "integer";
      const want = options.resolution?.() ?? "original";
      const parent = canvas.parentElement;
      const availW = parent?.clientWidth ?? options.width;
      const availH = parent?.clientHeight ?? options.height;
      const visible = Math.min(options.height, view.height ?? options.height);
      const scale = scaleFor(mode, availW, availH, options.width, visible);
      const device = scale * (globalThis.devicePixelRatio || 1);
      // ganzzahlig: der Browser vergrößert per `pixelated` exakt, Original braucht keinen größeren Canvas
      const m =
        want === "original" && (mode === "smooth" || whole(device)) ? 1 : canvasFactor(device);
      if (m !== factor || want !== kind) {
        factor = m;
        kind = want;
        renderer.setSize(options.width * m, options.height * m, false);
        xbrStep.value = 1 / m;
        // Größenänderung löscht den Canvas: das letzte Bild gleich wieder zeigen
        if (last) render(...last);
      }
      canvas.style.imageRendering = whole(device / m) && mode !== "smooth" ? "pixelated" : "auto";
      canvas.style.width = `${options.width * scale}px`;
      canvas.style.height = `${options.height * scale}px`;
      // abgeschnittener Rest: unsichtbar und ohne Platzbedarf (die Zentrierung sieht nur das Sichtbare)
      const cut = (options.height - visible) * scale;
      canvas.style.clipPath = cut > 0 ? `inset(0 0 ${cut}px 0)` : "";
      canvas.style.marginBottom = cut > 0 ? `${-cut}px` : "";
      canvas.dispatchEvent(new Event(LAYOUT_EVENT));
    },
  };
  // Anfangsgröße: 1× (`factor` 1, `kind` original), dann einpassen
  renderer.setSize(options.width, options.height, false);
  views.set(canvas, view);
  view.fit();
  const fit = () => view.fit();
  const observer = new ResizeObserver(fit);
  if (canvas.parentElement) observer.observe(canvas.parentElement);
  globalThis.addEventListener?.(DISPLAY_EVENT, fit);
  // Pixeldichte ändert sich beim Zoomen und beim Wechsel auf einen anderen Bildschirm
  let density: MediaQueryList | undefined;
  const watchDensity = () => {
    density?.removeEventListener("change", onDensity);
    density = globalThis.matchMedia?.(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`);
    density?.addEventListener("change", onDensity);
  };
  const onDensity = () => {
    watchDensity();
    fit();
  };
  watchDensity();

  return {
    renderer,
    render,
    get resolution() {
      return kind === "hd" ? factor : 1;
    },
    destroy() {
      observer.disconnect();
      globalThis.removeEventListener?.(DISPLAY_EVENT, fit);
      density?.removeEventListener("change", onDensity);
      views.delete(canvas);
      for (const p of ["clipPath", "marginBottom"] as const) canvas.style[p] = "";
      delete canvas.dataset["logicalWidth"];
      delete canvas.dataset["logicalHeight"];
      last = undefined;
      triangle.dispose();
      copy.dispose();
      xbr.dispose();
      frame.dispose();
      renderer.dispose();
      // den Kontext sofort freigeben: der Browser hält sonst Texturen und Puffer bis zur Speicherbereinigung
      renderer.forceContextLoss();
    },
  };
}
