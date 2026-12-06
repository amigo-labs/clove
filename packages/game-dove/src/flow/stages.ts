import { FixedStepLoop, type HudSprite, type UiStage, type UiStageItem } from "@clove/core";
import type { DoveIntro, IntroScene } from "@clove/formats";
import { TICK_MS } from "../sim/constants";
import { introSpriteAt } from "./intro";
import type { SpriteOf } from "./menus";
import { outroLines } from "./texts";

/**
 * Die Original-Animationen außerhalb der Level als Bühne der Shell (`UiStage`):
 * Ablauf und Takt (14 ms) wie im Original, gezeichnet als HTML-Elemente statt
 * im Canvas. Bestätigen/Esc überspringt sie (die Shell beantwortet den Bildschirm).
 */

const W = 640;
const H = 480;

/** `background1.spr` → `image/background1`. */
function introImageId(file: string): string {
  return `image/${file.replace(/\.spr$/i, "").toLowerCase()}`;
}

/** Effekte in Szene 0 (`0x495E24`): Schuss bei 1520/1800, Explosion bei 1633/1967. */
const SCENE0_SOUNDS: Readonly<Record<number, string>> = {
  1520: "end3",
  1800: "end3",
  1633: "explosion",
  1967: "explosion",
};

const SPARK_COLORS = ["#fff", "#fe8", "#fa3", "#f61", "#a30"];
/** Funken je Explosion (das Original streut 800 einzelne Pixel; hier weniger, dafür 2 px groß). */
const SPARKS = 160;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

/** Funken einer Explosion: reine Darstellung, Bewegung wie `render/Particles`. */
class Sparks {
  readonly list: Spark[] = [];
  private seed = 12345;

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return (this.seed >>> 8) / 0x1000000;
  }

  burst(x: number, y: number): void {
    for (let k = 0; k < SPARKS; k++) {
      const a = this.rand() * Math.PI * 2;
      const s = this.rand() * 3;
      this.list.push({
        x: x - 20 + this.rand() * 40,
        y: y - 20 + this.rand() * 40,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 10 + Math.floor(this.rand() * 30),
      });
    }
  }

  step(): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]!;
      p.x += p.vx;
      p.y += p.vy;
      if (--p.life <= 0) this.list.splice(i, 1);
    }
  }

  draw(out: UiStageItem[]): void {
    for (const p of this.list) {
      const color = SPARK_COLORS[Math.min(SPARK_COLORS.length - 1, Math.floor((40 - p.life) / 8))]!;
      out.push({ kind: "fill", x: Math.round(p.x), y: Math.round(p.y), w: 2, h: 2, color });
    }
  }
}

/** Was die Bühnen vom Spiel brauchen. */
export interface StageEnv {
  readonly sprite: SpriteOf;
  /** Soundeffekt (`DoveAudio.effect`); fehlt ohne Ton. */
  readonly effect: (name: string) => void;
  /** Zufall 0…n−1 der Bildschirme (Flamme). */
  readonly below: (n: number) => number;
}

/** URLs der Bilder einer Bühne (zum Vorladen). */
function urls(sprite: SpriteOf, ids: Iterable<string>): string[] {
  return [...new Set(ids)].map((id) => sprite(id, [0, 0, 1, 1]).url);
}

/**
 * Story-Intro (`PlayIntro` `0x4916D0`) nach `data/intro`: Szenen mit Hintergrund,
 * Keyframe-Objekten aus dem Szenenblatt und Explosionen; in Szene 2 fliegt die
 * DOVE ab x = 340 + 4·t bei y = 250 los. Leere Szenenplätze werden übersprungen.
 */
export function introStage(env: StageEnv, intro: DoveIntro): UiStage {
  const scenes: IntroScene[] = intro.scenes.filter((s) => s.duration > 0 && s.background !== "");
  const loop = new FixedStepLoop(TICK_MS);
  const sparks = new Sparks();
  let scene = 0;
  let t = 0;
  let flame = 1;

  /** Ein Tick; `false` am Ende. */
  const step = (): boolean => {
    const s = scenes[scene];
    if (!s) return false;
    for (const e of s.explosions) if (e.tick === t && e.size > 0) sparks.burst(e.x, e.y);
    if (scene === 0) {
      const snd = SCENE0_SOUNDS[t];
      if (snd) env.effect(snd);
    }
    if (scene === 2 && t === 0) env.effect("antrieb");
    flame = env.below(3) + 1;
    sparks.step();
    if (++t >= s.duration) {
      t = 0;
      scene++;
      if (scene >= scenes.length) return false;
    }
    return true;
  };

  const draw = (): UiStageItem[] => {
    const out: UiStageItem[] = [];
    const s = scenes[scene];
    if (!s) return out;
    out.push({
      kind: "sprite",
      sprite: env.sprite(introImageId(s.background), [0, 0, W, H]),
      x: 0,
      y: 0,
    });
    const sheet = introImageId(s.sheet);
    for (const obj of s.objects) {
      const st = introSpriteAt(obj, t);
      const r = s.rects[obj.sprite - 1];
      if (!st || !r || st.scale <= 0) continue;
      const w = r.r - r.l;
      const h = r.b - r.t;
      out.push({
        kind: "sprite",
        sprite: env.sprite(sheet, [r.l, r.t + st.frame * h, w, h]),
        x: st.x,
        y: st.y,
        w: (w * st.scale) / 100,
        h: (h * st.scale) / 100,
      });
    }
    if (scene === 2) {
      // das Schiff wie `Raumschiff` (`0x454390`): Rumpf und Flamme links daneben
      const x = 340 + 4 * t;
      out.push({ kind: "sprite", sprite: env.sprite("image/ss", [10, 0, 40, 22]), x, y: 250 });
      out.push({
        kind: "sprite",
        sprite: env.sprite("image/ss", [3, 8 * flame - 8, 6, 8]),
        x: x - 6,
        y: 259,
      });
    }
    sparks.draw(out);
    return out;
  };

  return {
    kind: "stage",
    width: W,
    height: H,
    preload: urls(env.sprite, [
      "image/ss",
      ...scenes.flatMap((s) => [introImageId(s.background), introImageId(s.sheet)]),
    ]),
    frame(ms) {
      const n = loop.frame(ms);
      for (let i = 0; i < n; i++) if (!step()) return null;
      return draw();
    },
  };
}

/** Anzeigedauer einer Storyzeile (`TstGe 0x12C`, 300 Bilder). */
const LINE_TICKS = 300;
/** Wellen-Überblendung: Winkel +5 je Bild bis 360 (`0x4A2B4F`). */
const WAVE_TICKS = 72;
const WAVE_STRIP = 10;
const SLIDE_H = 450;

/**
 * Abspann-Story (`ShowOutro` `0x4A0D00`): fünf Dias `B1`–`B5` (640×450) mit je zwei
 * Storyzeilen darunter (zentriert an y = 466) und Wellen-Überblendung. Die Musik
 * `over` startet der Ablauf; die Credits danach sind ein Text-Bildschirm.
 */
export function outroStage(env: StageEnv, german: boolean, championName: string): UiStage {
  const lines = outroLines(german, championName);
  const loop = new FixedStepLoop(TICK_MS);
  let line = 0;
  let lineT = 0;
  let wave = WAVE_TICKS;
  const slide = (id: number, r: readonly [number, number, number, number]): HudSprite =>
    env.sprite(`image/b${id + 1}`, [...r]);

  const step = (): boolean => {
    if (wave < WAVE_TICKS) wave++;
    if (++lineT >= LINE_TICKS) {
      lineT = 0;
      line++;
      if (line >= lines.length) return false;
      if (line % 2 === 0) wave = 0;
    }
    return true;
  };

  const draw = (): UiStageItem[] => {
    const out: UiStageItem[] = [];
    const cur = Math.min(4, line >> 1);
    if (wave >= WAVE_TICKS || cur === 0) {
      out.push({ kind: "sprite", sprite: slide(cur, [0, 0, W, SLIDE_H]), x: 0, y: 0 });
    } else {
      // Überblendung: das neue Bild läuft spaltenweise in einer Sinuswelle von oben ein
      out.push({ kind: "sprite", sprite: slide(cur - 1, [0, 0, W, SLIDE_H]), x: 0, y: 0 });
      const p = wave / WAVE_TICKS;
      for (let x = 0; x < W; x += WAVE_STRIP) {
        const phase = 0.5 + 0.5 * Math.sin((x / W) * Math.PI * 4 + p * Math.PI * 2);
        const h = Math.round(Math.min(1, Math.max(0, p * 1.5 - phase * 0.5)) * SLIDE_H);
        if (h > 0) out.push({ kind: "sprite", sprite: slide(cur, [x, 0, WAVE_STRIP, h]), x, y: 0 });
      }
    }
    const text = lines[line] ?? "";
    if (text)
      out.push({ kind: "text", text, x: W / 2, y: 459, size: 13, color: "#fff", align: "center" });
    return out;
  };

  return {
    kind: "stage",
    width: W,
    height: H,
    preload: urls(
      env.sprite,
      [1, 2, 3, 4, 5].map((n) => `image/b${n}`),
    ),
    frame(ms) {
      const n = loop.frame(ms);
      for (let i = 0; i < n; i++) if (!step()) return null;
      return draw();
    },
  };
}
