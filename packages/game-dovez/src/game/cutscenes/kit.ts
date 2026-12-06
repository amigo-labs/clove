import type { HudSprite, UiStageItem } from "@clove/core";

/**
 * Zeichenhilfen der Zwischensequenzen: die Sequenzen sind reine Funktionen der
 * Zeit (Sekunden seit Beginn) und setzen je Anzeigebild Elemente der Bühne
 * (`UiStage`) aus den Spielgrafiken zusammen. Kein Zufall zur Laufzeit: alles
 * Verstreute (Sterne, Schwärme, Trümmer) kommt aus `noise`.
 */

export const W = 800;
export const H = 600;

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** 0 vor `a`, 1 nach `b`, dazwischen linear. */
export const ramp = (t: number, a: number, b: number): number =>
  b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a));
/** Weicher Verlauf 0…1 (Smoothstep). */
export const smooth = (u: number): number => u * u * (3 - 2 * u);
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
/** Sichtbarkeit eines Abschnitts `a`…`b` mit Ein- und Ausblenden über `fade` Sekunden. */
export const window = (t: number, a: number, b: number, fade = 0.5): number =>
  Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));

/** Fester Pseudozufall 0…1 aus einer Nummer (und einem Kanal). */
export function noise(i: number, channel = 0): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(channel + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

/** Sprite-Quelle: Atlas und Name; fehlt eines, entfällt das Element. */
export type SpriteSource = (atlas: string, name: string) => HudSprite | undefined;

interface ImageOptions {
  /** Maßstab um die Mitte (Vorgabe 1). */
  readonly scale?: number;
  readonly alpha?: number;
  readonly add?: boolean;
  /** Drehung in Grad. */
  readonly rot?: number;
  /** Zielgröße statt Maßstab. */
  readonly w?: number;
  readonly h?: number;
}

/** Sammelt die Elemente eines Bildes, von hinten nach vorn. */
export class Draw {
  readonly out: UiStageItem[] = [];

  constructor(
    private readonly sprites: SpriteSource,
    /** Schiffstyp des Spielers (0…2) für `player`. */
    readonly shipType: number,
  ) {}

  /** Fläche; `color` ist eine CSS-Farbe oder ein CSS-Verlauf. */
  fill(color: string, alpha = 1, x = 0, y = 0, w = W, h = H): void {
    if (alpha <= 0.004) return;
    this.out.push({ kind: "fill", x, y, w, h, color, alpha: Math.min(1, alpha) });
  }

  /** Weicher runder Fleck um (cx, cy) mit Radius r, additiv. */
  glow(cx: number, cy: number, r: number, color: string, alpha = 1, add = true): void {
    if (alpha <= 0.004 || r <= 0) return;
    this.out.push({
      kind: "fill",
      glow: true,
      x: cx - r,
      y: cy - r,
      w: 2 * r,
      h: 2 * r,
      color,
      alpha: Math.min(1, alpha),
      add,
    });
  }

  /** Scharf begrenzte Scheibe (Planet, Sonne) mit Verlauf von innen nach außen. */
  disc(cx: number, cy: number, r: number, inner: string, outer: string, alpha = 1): void {
    this.fill(
      `radial-gradient(circle closest-side at 38% 36%, ${inner}, ${outer} 97%, transparent 100%)`,
      alpha,
      cx - r,
      cy - r,
      2 * r,
      2 * r,
    );
  }

  /** Sprite mit der Mitte auf (cx, cy). */
  img(atlas: string, name: string, cx: number, cy: number, o: ImageOptions = {}): void {
    const sprite = this.sprites(atlas, name);
    const alpha = o.alpha ?? 1;
    if (!sprite || alpha <= 0.004) return;
    const w = o.w ?? sprite.w * (o.scale ?? 1);
    const h = o.h ?? sprite.h * (o.scale ?? 1);
    this.out.push({
      kind: "sprite",
      sprite,
      x: cx - w / 2,
      y: cy - h / 2,
      w,
      h,
      alpha: Math.min(1, alpha),
      ...(o.add ? { add: true } : {}),
      ...(o.rot ? { rotate: o.rot } : {}),
    });
  }

  /** Bild eines Animationsfilms: `names[⌊t · fps⌋ mod n]`. */
  film(
    atlas: string,
    names: readonly string[],
    t: number,
    fps: number,
    cx: number,
    cy: number,
    o: ImageOptions = {},
  ): void {
    const name = names[Math.floor(Math.max(0, t) * fps) % names.length];
    if (name) this.img(atlas, name, cx, cy, o);
  }

  text(
    text: string,
    cx: number,
    y: number,
    size: number,
    alpha = 1,
    color = "#e8e8e8",
    align: "left" | "center" | "right" = "center",
  ): void {
    if (alpha <= 0.004) return;
    this.out.push({ kind: "text", text, x: cx, y, size, color, alpha: Math.min(1, alpha), align });
  }

  /** Sternenfeld: `n` Punkte, um (dx, dy) verschoben (umlaufend), leicht funkelnd. */
  stars(n: number, seed: number, t: number, dx = 0, dy = 0, alpha = 1): void {
    if (alpha <= 0.004) return;
    for (let i = 0; i < n; i++) {
      const depth = 0.3 + 0.7 * noise(i, seed + 2);
      const x = (((noise(i, seed) * W + dx * depth) % W) + W) % W;
      const y = (((noise(i, seed + 1) * H + dy * depth) % H) + H) % H;
      const size = depth > 0.85 ? 2 : 1;
      const twinkle = 0.55 + 0.45 * Math.sin(t * (1 + 3 * noise(i, seed + 3)) + i);
      this.fill("#fff", alpha * depth * twinkle, Math.round(x), Math.round(y), size, size);
    }
  }

  /** Das Schiff des Spielers (64 × 64, Blick nach rechts) mit Triebwerksleuchten. */
  player(cx: number, cy: number, scale = 1, t = 0, alpha = 1, rot = 0): void {
    const flicker = 0.75 + 0.25 * Math.sin(t * 40);
    const a = (rot * Math.PI) / 180;
    const ex = cx - Math.cos(a) * 30 * scale;
    const ey = cy - Math.sin(a) * 30 * scale;
    this.glow(ex, ey, 22 * scale, "#9cf", 0.8 * alpha * flicker);
    this.glow(ex, ey, 9 * scale, "#fff", 0.9 * alpha * flicker);
    this.img("spiel", `dove${this.shipType}31`, cx, cy, { scale, alpha, rot });
  }

  /**
   * Explosion um (cx, cy), `age` Sekunden alt: Blitz, Feuerbälle (`feuer0…3`),
   * danach Rauch. `size` ist der ungefähre Radius in Pixeln.
   */
  boom(cx: number, cy: number, age: number, size: number, seed = 0): void {
    if (age < 0 || age > 2.2) return;
    this.glow(cx, cy, size * (0.6 + 2.2 * age), "#fff", 1 - ramp(age, 0, 0.35));
    this.glow(cx, cy, size * (0.8 + 1.2 * age), "#fa3", 0.9 * (1 - ramp(age, 0.1, 1.1)));
    for (let i = 0; i < 6; i++) {
      const dir = noise(i, seed) * Math.PI * 2;
      const far = size * (0.2 + 0.9 * noise(i, seed + 1)) * Math.min(1, age * 1.6);
      const x = cx + Math.cos(dir) * far;
      const y = cy + Math.sin(dir) * far;
      const s = (size / 48) * (0.5 + noise(i, seed + 2)) * (0.6 + age);
      this.glow(x, y, 26 * s, i % 2 ? "#f80" : "#fc4", 1 - ramp(age, 0.2, 1.2));
      this.film("standart", FIRE, age + i * 0.07, 12, x, y, {
        scale: s,
        alpha: 0.55 * (1 - ramp(age, 0.3, 1.0)),
        rot: noise(i, seed + 3) * 360,
      });
      this.img("standart", SMOKE[i % SMOKE.length]!, x, y - age * 12, {
        scale: s * 1.2,
        alpha: 0.6 * window(age, 0.4, 2.2, 0.6),
        rot: noise(i, seed + 4) * 360 + age * 20,
      });
    }
  }

  /** Wolkenband: `n` weiche Wolken um Höhe y, mit `dx` verschoben (umlaufend). */
  clouds(n: number, seed: number, y: number, dx: number, scale = 1, alpha = 1): void {
    if (alpha <= 0.004) return;
    const span = W + 600;
    for (let i = 0; i < n; i++) {
      const depth = 0.5 + 0.5 * noise(i, seed + 1);
      const x = ((((noise(i, seed) * span + dx * depth) % span) + span) % span) - 300;
      const cy = y + 70 * noise(i, seed + 2);
      const size = scale * (0.8 + 0.8 * depth);
      for (let k = 0; k < 4; k++) {
        const w = size * (150 + 110 * noise(i * 4 + k, seed + 3));
        const h = w * (0.34 + 0.2 * noise(i * 4 + k, seed + 4));
        this.out.push({
          kind: "fill",
          glow: true,
          x: x + size * 110 * (k - 1.5) * 0.6 - w / 2,
          y: cy + size * 30 * (noise(i * 4 + k, seed + 5) - 0.5) - h / 2,
          w,
          h,
          color: k % 2 ? "#fff" : "#dfe6f0",
          alpha: Math.min(1, alpha * (0.45 + 0.4 * depth)),
        });
      }
    }
  }

  /** Vollbild (Hintergrund), um (dx, dy) verschoben und um `zoom` vergrößert. */
  full(atlas: string, name: string, alpha = 1, dx = 0, dy = 0, zoom = 1): void {
    this.img(atlas, name, W / 2 + dx, H / 2 + dy, { w: W * zoom, h: H * zoom, alpha });
  }

  /** Erde: blaue Scheibe mit Lufthülle. */
  earth(cx: number, cy: number, r: number, alpha = 1): void {
    this.glow(cx, cy, r * 1.25, "#48f", 0.5 * alpha);
    this.disc(cx, cy, r, "#8cf", "#0a2a6a", alpha);
    this.glow(cx - r * 0.25, cy - r * 0.3, r * 0.5, "#fff", 0.25 * alpha);
  }

  /** Schwarzblende über allem bisher Gezeichneten. */
  black(alpha: number): void {
    this.fill("#000", alpha);
  }

  /**
   * Kapiteltitel: das Ladebild `take<n>` (Schriftbalken auf Schwarz) blendet ab
   * `from` ein und bleibt stehen; es ist auch das Ladebild danach.
   */
  title(take: string, t: number, from: number): void {
    const a = ramp(t, from, from + 0.5);
    if (a <= 0) return;
    this.black(a);
    const slide = 1 - smooth(ramp(t, from + 0.2, from + 1.1));
    // 600 × 480 oder 800 × 600: auf die Breite der Bühne, der Balken liegt auf halber Höhe
    const sprite = this.sprites("loading", take);
    if (!sprite) return;
    this.img("loading", take, W / 2 - slide * 120, H / 2, {
      scale: W / sprite.w,
      alpha: ramp(t, from + 0.2, from + 0.9),
    });
  }
}

export const FIRE = ["feuer0", "feuer1", "feuer2", "feuer3"] as const;
export const SMOKE = [
  "rauch1",
  "rauch2",
  "rauch3",
  "rauch4",
  "rauch5",
  "rauch6",
  "rauch7",
] as const;
