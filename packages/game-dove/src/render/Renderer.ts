import { fxFloor } from "@clove/core";
import {
  DOVE_DEPTH,
  depthScale,
  type Frame,
  type SpriteBatch,
  SpriteLayer,
} from "@clove/three-kit";
import {
  BEAM_KINDS,
  BEAM_MAX,
  GREEN_SIZES,
  EXPLOSION_FRAMES,
  EXPLOSION_SIZE,
  EXTRA_ART,
  EXTRA_SIZE,
  FIELD_H,
  INVULN_DONE,
  METEOR_SIZE,
  SCREEN_W,
  SHIP_H,
  SHIP_W,
  STAR_GROUPS,
} from "../sim/constants";
import { roundHalfEven } from "../sim/math";
import { BAND_SIZE, DECO_RECT } from "../sim/scripts";
import { levelMessages } from "../levelMessages";
import type { World } from "../sim/world";
import { GLYPH_W, glyph } from "./font";
import type { FrameCache } from "./FrameCache";
import { Particles } from "./Particles";

const HUD_Y = FIELD_H;

/** Zeichenebenen des Spielfelds in der Reihenfolge der Original-Hauptschleife. */
const FIELD_LAYERS = [
  "background",
  "starsBack",
  "objects",
  "deco",
  "starsFront",
  "ship",
  "extras",
  "tiles",
  "meteors",
  "enemies",
  "boss",
  "bands",
  "shots",
  "laser",
  "eshots",
  "orbiters",
  "beam",
  "explosions",
] as const;

export type LayerName = (typeof FIELD_LAYERS)[number] | "hud" | "texts";

/** 2,5D: Tiefe der hinteren Ebenen (Spielfeldpixel hinter der Spielfeldebene). */
const DEPTH: Partial<Record<LayerName, number>> = {
  background: -300,
  starsBack: -300,
  starsFront: -150,
  deco: -60,
};
/** 2,5D: Tiefe (extrudierte Seiten) haben nur die Begrenzungen — Landschaftsobjekte und Wände. */
const BORDERS: readonly LayerName[] = ["objects", "tiles"];
/** 2,5D-Licht: als Kugeln beleuchtet — Schüsse beider Seiten und die Extras. */
const SPHERES: readonly LayerName[] = ["shots", "eshots", "extras"];
/** 2,5D-Licht: als Körper beleuchtet (`dove-inflated-enemies`) — Gegner und Bosse. */
const BODIES: readonly LayerName[] = ["enemies", "boss"];

/** Die hinteren Ebenen, die tiefste zuerst gezeichnet. */
const BACK_LAYERS = (Object.keys(DEPTH) as LayerName[]).toSorted((p, q) => DEPTH[p]! - DEPTH[q]!);

/**
 * 2,5D: Jedes Sprite der Spielfeldebene ist nach hinten extrudiert, als Schichten seiner
 * Silhouette (Anzahl, Abstand in Spielfeldpixeln), die tiefste am dunkelsten.
 */
const SLICES = 8;
const SLICE_DEPTH = 4;
const SIDE_LIGHT = { near: 0.85, far: 0.4 };

/** Was ein Bild zeichnet: Spielfeld (flach oder 2,5D) und HUD getrennt. */
export interface Batches {
  readonly field: SpriteBatch;
  readonly hud: SpriteBatch;
  readonly flat: boolean;
  /** Grafikqualität: `low` ohne Licht, Schatten und extrudierte Seiten. */
  readonly quality: "low" | "high";
}

/** 2,5D-Licht: Schatten auf einer Ebene hinter den Seiten, vom Schlüssellicht weg versetzt. */
const SHADOW = { z: -40, dx: 6, dy: 8, opacity: 0.45 };
/** Punktlichter: Explosionen (die neuesten zuerst) und der geladene Beam. */
const EXPLOSION_LIGHTS = 8;
const EXPLOSION_LIGHT = 0.9;
const BEAM_LIGHT = 0.6;

interface RendererOptions {
  /** Bewegungsarme Darstellung (Einstellung der Shell): kein Bildschirmwackeln. */
  readonly calm: () => boolean;
  /**
   * HTML-HUD der Shell: Konsole und Anzeigen entfallen, die Texte im Spielfeld
   * (Skripttexte, Scan-Meldungen in Level 7) zeigt die Shell (`levelMessages`).
   */
  readonly modernHud: () => boolean;
  /** Skripttext mit den belegten Tasten (Namen in ASCII für die 8-px-Schrift). */
  readonly scriptLine: (index: number) => string | undefined;
}

/**
 * Zeichnet den Weltzustand in der Reihenfolge der Original-Hauptschleife:
 * Hintergrund, Sterne, Objekte, Schiff, Extras, Landschaft, Gegner, Schüsse,
 * Explosionen, HUD. Liest die Simulation nur, verändert sie nie.
 */
export class Renderer {
  private readonly layers = new Map<LayerName, SpriteLayer>();
  /** Ebenen des Spielfelds in Zeichenreihenfolge, die Funken zuletzt. */
  private readonly fieldLayers: SpriteLayer[];
  private readonly hud = new SpriteLayer();
  /** Texte im Spielfeld (Skripttexte, Scan-Meldungen): auf der Spielfeldebene. */
  private readonly texts = new SpriteLayer();
  private readonly particles: Particles;
  /** Ebene der Funken: in 2,5D ohne Extrusion. */
  private readonly sparks: SpriteLayer;
  /** Verschiebung des Spielfelds beim Bildschirmwackeln. */
  private shakeX = 0;
  private shakeY = 0;
  private readonly feinde: string;
  private readonly landschaft: string;
  private shakeSeed = 1;
  /** Ticks seit Levelbeginn (Blinken der Beam-Anzeige). */
  private ticks = 0;

  constructor(
    /** Teiltexturen des Spiels, über alle Level geteilt (`FlowEnv.frames`). */
    private readonly frames: FrameCache,
    private readonly world: World,
    private readonly opts: RendererOptions,
  ) {
    const n = world.level.number;
    this.feinde = `image/feinde${n}`;
    this.landschaft = `image/landschaft${n}`;
    for (const name of FIELD_LAYERS) this.layers.set(name, new SpriteLayer());
    const particleLayer = new SpriteLayer();
    this.sparks = particleLayer;
    this.particles = new Particles(particleLayer, frames.white);
    this.fieldLayers = [...this.layers.values(), particleLayer];
    this.layers.set("hud", this.hud);
    this.layers.set("texts", this.texts);
    // 2,5D-Licht: Schüsse und Extras als Kugeln
    for (const name of SPHERES) this.layer(name).shape = "sphere";
    // aufgeblasene Gegner und Bosse: als Körper mit kräftigerem Licht und Glanz
    for (const name of BODIES) this.layer(name).shape = "body";
    // Licht gilt den Spielfeld-Sprites: hintere Ebenen und Texte bleiben unbeleuchtet
    for (const name of BACK_LAYERS) this.layer(name).shape = "unlit";
    this.texts.shape = "unlit";
  }

  /** Alle Bild-IDs, die dieser Renderer braucht. */
  static imageIds(world: World): string[] {
    const n = world.level.number;
    const ids = [
      "image/ss",
      "image/konsole",
      "image/explosion",
      "image/text",
      `image/feinde${n}`,
      `image/landschaft${n}`,
    ];
    if (!world.level.starfield) ids.push(`image/${world.level.background}`);
    if (world.level.meteorContour.length > 0) ids.push("image/metroid");
    return ids;
  }

  private tex(id: string, x: number, y: number, w: number, h: number): Frame | undefined {
    return this.frames.get(id, x, y, w, h);
  }

  /** Die Ebene `name` (nur lesend, z. B. für Tests, welche Ebene was bekommt). */
  layerFor(name: LayerName): SpriteLayer {
    return this.layer(name);
  }

  /** Ebene der Funken. */
  get sparkLayer(): SpriteLayer {
    return this.sparks;
  }

  /** Zeichenebene; der Konstruktor legt sie für jeden Namen an. */
  private layer(name: LayerName): SpriteLayer {
    return this.layers.get(name)!;
  }

  /** Bildausschnitt auf eine Ebene (ein leerer Ausschnitt zeichnet nichts). */
  private put(name: LayerName, frame: Frame | undefined, x: number, y: number): void {
    if (frame) this.layer(name).put(frame, x, y);
  }

  /** Getöntes Rechteck aus der weißen Fläche. */
  private rect(
    name: LayerName,
    x: number,
    y: number,
    w: number,
    h: number,
    tint: number,
    alpha = 1,
  ): void {
    this.layer(name).put(this.frames.white, x, y, tint, w, h, alpha);
  }

  /** Ebene der Texte, die gerade geschrieben werden (HUD oder Spielfeld). */
  private textLayer: LayerName = "hud";

  private text(s: string, x: number, y: number): void {
    let cx = x;
    for (const ch of s) {
      const g = glyph(ch);
      if (g) {
        this.put(this.textLayer, this.tex("image/text", g[0], g[1], GLYPH_W, 12), cx, y);
        cx += GLYPH_W;
      }
    }
  }

  /**
   * Ein Tick der Darstellung: Funken, Wackeln und Blinken laufen im Takt der
   * Simulation. Je Anzeigebild liefen sie auf 144 Hz mehr als doppelt so schnell
   * wie auf 60 Hz, und das Bild hinge davon ab, wie sich die Ticks auf die Bilder
   * verteilen.
   */
  tick(): void {
    const w = this.world;
    this.particles.consume(w.effects);
    w.effects.length = 0;
    this.particles.step();
    if (w.shake > 0 && !this.opts.calm())
      this.shakeSeed = (Math.imul(this.shakeSeed, 1103515245) + 12345) | 0;
    this.ticks++;
  }

  render(): void {
    for (const l of this.layers.values()) l.clear();
    this.drawBackground();
    this.drawObjects();
    this.drawZones();
    this.drawBoss();
    this.drawShots();
    this.drawExplosions();
    this.particles.draw();

    // Bildschirmwackeln bei großen Abschüssen (Amplitude geschätzt, reine Darstellung)
    const shake = this.world.shake > 0 && !this.opts.calm();
    this.shakeX = shake ? ((this.shakeSeed >> 8) % 3) - 1 : 0;
    this.shakeY = shake ? ((this.shakeSeed >> 12) % 3) - 1 : 0;

    // HUD und Texte im Spielfeld; mit dem HTML-HUD zeigt beides die Shell
    if (!this.opts.modernHud()) {
      this.drawHud();
      this.textLayer = "texts";
      this.drawFieldTexts();
      this.textLayer = "hud";
    }
  }

  /**
   * Das zuletzt aufgebaute Bild in die Batches. Flach: Spielfeld in der Reihenfolge des
   * Originals. 2,5D: erst die hinteren Ebenen (in der Tiefe, vergrößert, damit sie das
   * Bild in jeder Kameralage füllen), dann die Spielfeldebene.
   */
  draw(b: Batches): void {
    const dx = this.shakeX;
    const dy = this.shakeY;
    if (b.flat || b.quality === "low") {
      for (const l of this.fieldLayers) b.field.add(l, dx, dy);
    } else {
      // hintere Ebenen in der Tiefe, so vergrößert, dass sie genau wie flach erscheinen
      const back = new Set(BACK_LAYERS.map((n) => this.layer(n)));
      const cx = DOVE_DEPTH.width / 2;
      const cy = DOVE_DEPTH.height / 2;
      for (const name of BACK_LAYERS) {
        const z = DEPTH[name]!;
        b.field.add(this.layer(name), dx, dy, z, depthScale(DOVE_DEPTH, z), cx, cy);
      }
      // Spielfeldebene: erst die Schichten der Extrusion (hinten zuerst), dann die Vorderseiten;
      // Funken bleiben Punkte
      const front = this.fieldLayers.filter((l) => !back.has(l));
      const solid = front.filter((l) => l !== this.sparks);
      const borders = BORDERS.map((n) => this.layer(n));
      // Schatten: Silhouetten hinter den Seiten, so vergrößert, dass sie am Platz bleiben
      const shadowScale = depthScale(DOVE_DEPTH, SHADOW.z);
      for (const l of solid)
        b.field.add(
          l,
          dx + SHADOW.dx,
          dy + SHADOW.dy,
          SHADOW.z,
          shadowScale,
          cx,
          cy,
          0,
          SHADOW.opacity,
        );
      for (let k = SLICES; k >= 1; k--) {
        const shade =
          SIDE_LIGHT.far + ((SIDE_LIGHT.near - SIDE_LIGHT.far) * (SLICES - k)) / (SLICES - 1);
        for (const l of borders) b.field.add(l, dx, dy, -k * SLICE_DEPTH, 1, cx, cy, shade);
      }
      for (const l of front) b.field.add(l, dx, dy);
    }
    b.field.add(this.texts);
    b.hud.add(this.hud);
    this.placeLights(b.field.lights);
  }

  /**
   * Punktlichter für das Bild: die 8 neuesten Explosionen (abklingend mit ihrem Verlauf),
   * dazu der Beam, solange er lädt; übrige Plätze aus.
   */
  placeLights(lights: readonly { set(x: number, y: number, z: number): unknown }[]): void {
    const w = this.world;
    const live: [frame: number, x: number, y: number][] = [];
    for (let i = 0; i < w.explosions.capacity; i++) {
      if (w.explosions.active[i]) live.push([w.expFrame[i]!, w.expX[i]!, w.expY[i]!]);
    }
    live.sort((p, q) => p[0] - q[0]);
    let n = 0;
    for (const [frame, x, y] of live.slice(0, EXPLOSION_LIGHTS)) {
      const strength = EXPLOSION_LIGHT * Math.max(0, 1 - (frame - 1) / EXPLOSION_FRAMES);
      const half = EXPLOSION_SIZE / 2;
      lights[n++]?.set(x + half + this.shakeX, y + half + this.shakeY, strength);
    }
    if (w.charge > 0 && !w.dead) {
      const strength = (BEAM_LIGHT * Math.min(w.charge, BEAM_MAX)) / BEAM_MAX;
      lights[n++]?.set(w.px + SHIP_W + this.shakeX, w.py + SHIP_H / 2 + this.shakeY, strength);
    }
    for (; n < lights.length; n++) lights[n]!.set(0, 0, 0);
  }

  private drawBackground(): void {
    const w = this.world;
    const lvl = w.level;
    // Hintergrund: Bild mit Umbruch oder Sternenfeld
    if (!lvl.starfield) {
      const off = fxFloor(w.bgOffset);
      const bg = this.tex(`image/${lvl.background}`, 0, 0, SCREEN_W, FIELD_H);
      this.put("background", bg, -off, 0);
      this.put("background", bg, SCREEN_W - off, 0);
    } else {
      for (const [from, to, , grey] of STAR_GROUPS) {
        const layer = from === 0 ? "starsFront" : "starsBack";
        const tint = (grey << 16) | (grey << 8) | grey;
        for (let i = from; i <= to; i++)
          this.rect(layer, fxFloor(w.starX[i]!), w.starY[i]!, 1, 1, tint);
      }
    }
  }

  /** Landschaftsobjekte, Deko, Schiff, Extras, Kacheln, Meteore und Gegner. */
  private drawObjects(): void {
    const w = this.world;
    const lvl = w.level;
    for (let i = 0; i < w.objects.capacity; i++) {
      if (!w.objects.active[i]) continue;
      const o = lvl.objects[w.objType[i]!]!;
      this.put(
        "objects",
        this.tex(this.landschaft, o.l, o.t, o.w, o.h),
        roundHalfEven(w.objX[i]!),
        w.objY[i]!,
      );
    }

    for (let i = 0; i < w.deco.capacity; i++) {
      if (!w.deco.active[i]) continue;
      const d = this.tex("image/ss", DECO_RECT.sx, DECO_RECT.sy, DECO_RECT.w, DECO_RECT.h);
      this.put("deco", d, w.decoX[i]!, w.decoY[i]!);
    }

    if (!w.dead && ((w.invuln & 1) === 0 || w.invuln === INVULN_DONE)) {
      this.put("ship", this.tex("image/ss", 10, SHIP_H * w.tilt, SHIP_W, SHIP_H), w.px, w.py);
      if (w.speed > 2)
        this.put("ship", this.tex("image/ss", 3, 8 * w.flame - 8, 6, 8), w.px - 6, w.py + 9);
    }

    for (let i = 0; i < w.extras.capacity; i++) {
      if (!w.extras.active[i]) continue;
      const [ax] = EXTRA_ART[w.extraArt[i]!]!;
      const t = this.tex("image/ss", ax, w.extraFrame[i]! * EXTRA_SIZE, EXTRA_SIZE, EXTRA_SIZE);
      this.put("extras", t, w.extraX[i]!, w.extraY[i]!);
    }

    for (let i = 0; i < w.tiles.capacity; i++) {
      if (!w.tiles.active[i]) continue;
      const t = lvl.tiles[w.tileType[i]!]!;
      this.put("tiles", this.tex(this.landschaft, t.l, t.t, t.w, t.h), w.tileX[i]!, w.tileY[i]!);
    }

    for (let i = 0; i < w.meteors.capacity; i++) {
      if (!w.meteors.active[i]) continue;
      this.put(
        "meteors",
        this.tex("image/metroid", 0, 0, METEOR_SIZE, METEOR_SIZE),
        w.metX[i]!,
        w.metY[i]!,
      );
    }

    for (let i = 0; i < w.enemies.capacity; i++) {
      if (!w.enemies.active[i]) continue;
      const e = lvl.enemies[w.enType[i]!]!;
      const t = this.tex(this.feinde, e.l, e.t + w.enFrame[i]! * e.h, e.w, e.h);
      this.put("enemies", t, roundHalfEven(w.enX[i]!), roundHalfEven(w.enY[i]!));
    }
  }

  private drawZones(): void {
    const w = this.world;
    // Bremsbänder (Level 7) und Windzonen (Level 8): Darstellung geschätzt
    for (let i = 0; i < w.bands.capacity; i++) {
      if (!w.bands.active[i]) continue;
      this.rect("bands", w.bandX[i]!, w.bandY[i]!, BAND_SIZE.w, BAND_SIZE.h, 0x6688ff, 0.25);
    }
    for (let i = 0; i < w.winds.capacity; i++) {
      if (!w.winds.active[i]) continue;
      const x0 = w.windX[i]!;
      const width = w.windW[i]!;
      const drift = (w.tick * w.windS[i]!) % 410;
      for (let k = 0; k < 24; k++) {
        const x = x0 + ((k * 53) % width);
        const y = (((k * 97 + drift) % 410) + 410) % 410;
        this.rect("bands", x, y, 1, 6, 0xaaccff, 0.6);
      }
    }
  }

  private drawBoss(): void {
    const w = this.world;
    const lvl = w.level;
    // Boss: bis zu drei Teile aus dem Gegner-Atlas, dazu tödliche Strahlen (Farbe geschätzt)
    for (let p = 0; p < 3; p++) {
      const type = w.bossType[p]!;
      if (type < 0 || !w.bossVisible[p]) continue;
      const e = lvl.enemies[type]!;
      const t = this.tex(this.feinde, e.l, e.t + w.bossFrame[p]! * e.h, e.w, e.h);
      this.put("boss", t, w.bossX[p]!, w.bossY[p]!);
    }
    for (let b = 0; b < 3; b++) {
      if (w.bossBeamW[b]! <= 0) continue;
      this.rect(
        "boss",
        w.bossBeamX[b]!,
        w.bossBeamY[b]!,
        w.bossBeamW[b]!,
        w.bossBeamH[b]!,
        0xaaddff,
      );
    }
  }

  /** Schüsse, Laser, Gegnerschüsse, Options und Beam. */
  private drawShots(): void {
    const w = this.world;
    for (let i = 0; i < w.shots.capacity; i++) {
      if (!w.shots.active[i]) continue;
      let t: Frame | undefined;
      switch (w.shotType[i]) {
        case 0:
          t = this.tex("image/ss", 0, 63, 7, 7);
          break;
        case 1:
          t = this.tex("image/ss", 0, 57, 7, 6);
          break;
        case 2: {
          const g = GREEN_SIZES[w.shotSize[i]!]!;
          t = this.tex("image/ss", g.sx, g.sy, g.w, g.h);
          break;
        }
        default:
          t = this.tex("image/ss", 0, 90, 7, 7);
      }
      this.put("shots", t, w.shotX[i]!, w.shotY[i]!);
    }
    // Blauer Laser: Kern hell, Rand dunkel (Farbwerte des Originals unbekannt, geschätzt)
    for (let k = 0; k < w.laserRows; k++) {
      const from = w.laserFrom[k]!;
      const len = w.laserTo[k]! - from;
      if (len <= 0) continue;
      const tint = [0xc8e4ff, 0x5a8cff, 0x1e3cc8][w.laserTier[k]!]!;
      this.rect("laser", from, w.laserY[k]!, len, 1, tint);
    }
    for (let i = 0; i < w.eshots.capacity; i++) {
      if (!w.eshots.active[i]) continue;
      this.put(
        "eshots",
        this.tex("image/ss", w.eshotSX[i]!, w.eshotSY[i]!, w.eshotW[i]!, w.eshotH[i]!),
        w.eshotX[i]!,
        w.eshotY[i]!,
      );
    }
    if (w.orbVisible) {
      const orb = this.tex("image/ss", 0, 48, 9, 9);
      for (let k = 0; k < w.orbCount; k++) this.put("orbiters", orb, w.orbX[k]!, w.orbY[k]!);
    }
    if (w.beam) {
      const b = BEAM_KINDS[w.beam]!;
      this.put("beam", this.tex("image/ss", b.sx, b.sy, b.w, b.h), w.beamX, w.beamY);
    }
  }

  private drawExplosions(): void {
    const w = this.world;
    for (let i = 0; i < w.explosions.capacity; i++) {
      if (!w.explosions.active[i]) continue;
      const f = w.expFrame[i]! - 1;
      const t = this.tex(
        "image/explosion",
        (f % 8) * EXPLOSION_SIZE,
        Math.floor(f / 8) * EXPLOSION_SIZE,
        EXPLOSION_SIZE,
        EXPLOSION_SIZE,
      );
      this.put("explosions", t, w.expX[i]!, w.expY[i]!);
    }
  }

  /** Scan-Meldungen und Skripttext in der 8-px-Schrift. */
  private drawFieldTexts(): void {
    const w = this.world;
    for (const m of levelMessages(w)) {
      if (m.at) this.text(m.text, m.at.x, m.at.y);
    }
    const script = this.opts.scriptLine(w.scriptText);
    if (script) {
      const lines = wrap(script, 76);
      lines.forEach((line, k) =>
        this.text(line, Math.floor((SCREEN_W - line.length * GLYPH_W) / 2), 20 + 14 * k),
      );
    }
  }

  /** Konsole mit Tempo, Pod, Options, Bombe, Waffe, Beam-Ladung, Punkten und Schiffen. */
  private drawHud(): void {
    const w = this.world;
    const hud = (frame: Frame | undefined, x: number, y: number) => this.put("hud", frame, x, y);
    hud(this.tex("image/konsole", 0, 0, SCREEN_W, 70), 0, HUD_Y);
    const g = Math.max(0, Math.min(80, w.gauge));
    hud(this.tex("image/ss", g, 100, 80 - g, 26), 241 + g, 450);
    hud(this.tex("image/ss", 94, 0, 6, 37), 373 + w.pod, 415);
    if (w.optionCount >= 1) hud(this.tex("image/ss", 50, 20, 21, 20), 465, 425);
    if (w.optionCount >= 2) hud(this.tex("image/ss", 50, 20, 21, 20), 346, 425);
    if (w.bomb) hud(this.tex("image/ss", 71, 20, 21, 20), 465, 457);
    if (w.colour > 0) {
      const icon = ([undefined, [50, 0], [71, 0], [50, 40]] as const)[w.colour as 1 | 2 | 3];
      for (let k = 0; k <= w.stage; k++)
        hud(this.tex("image/ss", icon[0], icon[1], 21, 20), 385 + 21 * k, 457);
    }
    // Beam-Anzeige: Füllung RGB(c+20, 0, 0), bei voller Ladung blinkend
    if (w.charge > 0) {
      const full = w.charge >= BEAM_MAX;
      const blink = full && Math.floor(this.ticks / 5) % 2 === 0;
      const tint = blink ? 0xff8080 : Math.min(255, w.charge + 20) << 16;
      this.rect("hud", 520, 413, w.charge >> 1, 10, tint);
    }
    this.text(`Score:${w.shownScore}`, 50, 414);
    this.text(`Ships:${w.lives}`, 540, 460);
  }

  destroy(): void {
    for (const l of this.fieldLayers) l.clear();
    this.hud.clear();
  }
}

/** Zeilenumbruch an Wortgrenzen für die 8-px-Schrift. */
function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}
