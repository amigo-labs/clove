import {
  HASH_INTERVAL,
  encodeInput,
  type GameHost,
  type GameInstance,
  type GameModule,
  type Replay,
} from "@clove/core";
import {
  DOVE_DEPTH,
  PlayfieldView,
  type Screen,
  SpriteBatch,
  TextureRegistry,
  WebGL2Unavailable,
  createScreen,
} from "@clove/three-kit";
import { DoveAudio } from "./audio/DoveAudio";
import { Flow, type DebugStart, type FlowOptions } from "./flow/Flow";
import { noGraphicsNotice } from "./flow/menus";
import { frameQuality } from "./render/quality";
import { FrameCache } from "./render/FrameCache";
import { KeyEdges } from "./flow/input";
import type { FlowEnv } from "./flow/screen";
import { Stage } from "./flow/stage";
import { DOVE_GAMEPAD } from "./controls";
import { doveHud, spriteSheet } from "./hud";
import type { BoundKeys } from "./scriptText";
import { VbRnd } from "./sim/VbRnd";
import type { SimOptions, World } from "./sim/world";

export const SCREEN_WIDTH = 640;
export const SCREEN_HEIGHT = 480;

export interface DoveInstance extends GameInstance {
  /** Replay des laufenden bzw. letzten Spiels (Eingaben + Kontroll-Hashes). */
  replay(): Replay;
}

type Options = Readonly<Record<string, string>>;

/** URL `shots` (0/1/2) und `walls=1` überschreiben die gespeicherten Optionen. */
function parseOverride(o: Options): Partial<Pick<SimOptions, "enemyShots" | "wallsKill">> {
  const out: { enemyShots?: 0 | 1 | 2; wallsKill?: boolean } = {};
  const shots = Number(o["shots"]);
  if (o["shots"] !== undefined && (shots === 0 || shots === 1 || shots === 2)) {
    out.enemyShots = shots;
  }
  if (o["walls"] !== undefined) out.wallsKill = o["walls"] === "1";
  return out;
}

/** Direktstart per `level` (CI-Smoke-Test): ohne Titel, Intro und Get Ready. */
function parseDebug(o: Options): DebugStart | undefined {
  if (o["level"] === undefined) return undefined;
  return {
    level: Number(o["level"]),
    from: Number(o["from"] ?? 0),
    setup(world: World) {
      // Ausrüstung vorgeben (colour=1…3, stage=0…2, options=0…2, bomb=1, shield=1)
      if (o["colour"]) world.colour = Number(o["colour"]);
      if (o["stage"]) world.stage = Number(o["stage"]);
      if (o["options"]) world.optionCount = Number(o["options"]);
      if (o["bomb"] === "1") world.bomb = 1;
      if (o["shield"] === "1") world.shield = 500;
      // Continue/Highscore testen: lives=0 (nächster Tod → Continue), score=<Punkte>
      if (o["lives"] !== undefined) world.lives = Number(o["lives"]);
      if (o["score"] !== undefined) world.score = world.shownScore = Number(o["score"]);
    },
  };
}

/** Normalen der Bilder: die Gegner-Atlanten `image/feinde<n>` aufgeblasen, sonst Relief. */
export function enemyNormals(id: string): "relief" | "inflated" {
  return id.startsWith("image/feinde") ? "inflated" : "relief";
}

/**
 * Ohne WebGL2: ein Hinweis statt des Spiels, danach zurück zum Launcher. Die Instanz
 * hat nichts zu zeigen und nichts freizugeben.
 */
function withoutGraphics(host: GameHost): DoveInstance {
  const closed = new AbortController();
  void host.ui
    .show(noGraphicsNotice(host.locale.toLowerCase().startsWith("de")), closed.signal)
    .then((r) => {
      if (r.id !== "aborted") host.exit();
    });
  return {
    hud: () => null,
    probe: () => Promise.resolve(null),
    replay: () => ({
      version: 1,
      game: "dove",
      level: "",
      seed: 0,
      ticks: 0,
      input: [],
      hashes: [],
    }),
    dispose: () => closed.abort(),
  };
}

/**
 * DOVE als `GameModule`: NEO-ARTS-Logo, Titel mit Menü, Optionen,
 * Levelauswahl, Story-Intro, Get Ready, Spiel mit Pause, Continue,
 * Highscore, Abspann und Abschiedsbild (`docs/measurements/dove-flow.md`).
 * URL-Optionen: `level` (Direktstart, überspringt Titel/Intro/Get Ready),
 * `nointro=1`, `seed`, `shots` (0/1/2), `walls=1`, Debug: `invincible=1`,
 * `from=<Tick>`, `lives`, `score`, Ausrüstung `colour`, `stage`, `options`, `bomb=1`,
 * `shield=1`, Sichtprüfung `screen=<Name>` (siehe `FlowOptions.screen`), flache
 * Ansicht statt 2,5D `view=flat` (Vergleich mit dem Original, Pins).
 */
const dove: GameModule = {
  id: "dove",
  title: "DOVE",
  // Grafik, Sounds und Menübilder; Musik und Level lädt der Ablauf bei Bedarf nach.
  preload: ["core", "screens"],
  gamepad: DOVE_GAMEPAD,
  async boot(host: GameHost, options = {}): Promise<DoveInstance> {
    let screen: Screen;
    try {
      screen = createScreen({
        canvas: host.canvas,
        width: SCREEN_WIDTH,
        height: SCREEN_HEIGHT,
        scale: () => host.scaleMode?.() ?? "integer",
        resolution: () => host.resolution?.() ?? "original",
      });
    } catch (e) {
      if (!(e instanceof WebGL2Unavailable)) throw e;
      return withoutGraphics(host);
    }
    // 2,5D-Licht: Gegner und Bosse (die Gegner-Atlanten) als aufgeblasene Körper
    const textures = new TextureRegistry(host.assets, screen.renderer, enemyNormals);
    const field = new SpriteBatch(SCREEN_WIDTH, SCREEN_HEIGHT, textures.white.texture);
    const hud = new SpriteBatch(SCREEN_WIDTH, SCREEN_HEIGHT, textures.white.texture);
    // 2,5D (Vorgabe) oder flach (`view=flat`, Debug): das Spielfeld als Ebene im Raum
    const flat = options["view"] === "flat";
    const view = new PlayfieldView(DOVE_DEPTH, SCREEN_WIDTH, SCREEN_HEIGHT);
    if (!flat) {
      field.rounding = false;
      // Spielfeldpixel → Welt: Ursprung Feldmitte, y nach oben
      field.object.position.set(-DOVE_DEPTH.width / 2, DOVE_DEPTH.height / 2, 0);
      field.object.scale.set(1, -1, 1);
    }
    field.normals = (t) => textures.normal(t);
    const batches: {
      field: SpriteBatch;
      hud: SpriteBatch;
      flat: boolean;
      quality: "low" | "high";
    } = { field, hud, flat, quality: "high" };
    const stage = new Stage();
    const audio = host.audio
      ? await DoveAudio.create(host.audio, host.assets).catch((e: unknown) => {
          console.warn("Audio nicht verfügbar:", e);
          return undefined;
        })
      : undefined;
    const env: FlowEnv = {
      host,
      textures,
      frames: new FrameCache(textures),
      audio,
      german: host.locale.toLowerCase().startsWith("de"),
      rnd: new VbRnd(Math.floor(host.now() * 1000)),
      keys: new KeyEdges(host.keys),
    };

    const seed = Number(options["seed"] ?? 1);
    let replayLevel = 0;
    let replaySeed = seed;
    let inputs: number[] = [];
    let hashes: number[] = [];
    const flowOptions: FlowOptions = {
      seed,
      invincible: options["invincible"] === "1",
      nointro: options["nointro"] === "1",
      override: parseOverride(options),
      debug: parseDebug(options),
      screen: options["screen"],
      onGameStart(level, s) {
        replayLevel = level;
        replaySeed = s;
        inputs = [];
        hashes = [];
      },
      record(input, world) {
        inputs.push(input);
        if (inputs.length % HASH_INTERVAL === 0) hashes.push(world.hash());
      },
    };
    const flow = new Flow(env, stage, flowOptions);
    // je Anzeigebild: fällige Ticks, und nur bei geändertem Bild neu zeichnen
    screen.renderer.setAnimationLoop(() => {
      if (!flow.frame()) return;
      // Grafikqualität je Bild (live wie die übrigen Darstellungseinstellungen)
      batches.quality = frameQuality(host, flat);
      field.lit = batches.quality === "high";
      field.begin();
      hud.begin();
      stage.draw(batches);
      field.end();
      hud.end();
      if (flat) {
        screen.render([field.scene, field.camera], [hud.scene, hud.camera]);
        return;
      }
      screen.render([field.scene, view.camera], [hud.scene, hud.camera]);
    });
    flow.main().catch((e: unknown) => console.error("DOVE-Ablauf abgebrochen:", e));

    const ss = spriteSheet(host.assets, "image/ss");
    const bound: BoundKeys | undefined = host.boundKeys ? (a) => host.boundKeys!(a) : undefined;
    return {
      hud() {
        const w = flow.playing;
        return w ? doveHud(w, ss, env.german, bound) : null;
      },
      async probe() {
        const w = flow.playing;
        if (!w) return null;
        const { probeWorld } = await import("./debug/probe");
        return probeWorld(w, replaySeed);
      },
      replay: () => ({
        version: 1,
        game: "dove",
        level: `level${replayLevel}`,
        seed: replaySeed,
        ticks: inputs.length,
        input: encodeInput(inputs),
        hashes: [...hashes],
      }),
      dispose() {
        screen.renderer.setAnimationLoop(null);
        flow.dispose();
        audio?.dispose();
        env.frames.clear();
        field.dispose();
        hud.dispose();
        textures.destroy();
        screen.destroy();
      },
    };
  },
};

export default dove;
