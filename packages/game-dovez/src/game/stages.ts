import { FixedStepLoop, type HudSprite, type UiStage, type UiStageItem } from "@clove/core";
import { COS_DEG, SIN_DEG, cint, degIndex, f32, vbInt, type VbRnd } from "../sim/vb";
import { FadeLogic } from "./fadeOut";
import { LOVE_MS, LOVE_START_MS, LOVE_TEXT, type LoveLogic, TEXT_POS, TEXT_SIZE } from "./love";
import { rollNoise } from "./menu/menuRules";

/**
 * Die Original-Animationen außerhalb der Level als Bühne der Shell (`UiStage`):
 * Start-Logos und das Osterei „LOV“. Ablauf, Takt und `Rnd`-Folge wie im Original;
 * gezeichnet werden sie als HTML-Elemente statt im Canvas, die Rückkopplungs-
 * effekte (Verzerrung, Zoom-Tunnel, Abblende) deshalb angenähert. Bestätigen/Esc
 * überspringt eine Bühne (die Shell beantwortet den Bildschirm).
 */

const W = 800;
const H = 600;
const sinD = (a: number) => SIN_DEG[degIndex(a)] ?? 0;
const cosD = (a: number) => COS_DEG[degIndex(a)] ?? 0;

/** Ausschnitt eines Sprites (Koordinaten im Sprite). */
function part(s: HudSprite, x: number, y: number, w: number, h: number): HudSprite {
  return { ...s, x: s.x + x, y: s.y + y, w, h };
}

const BLACK = "#000";

/** Eine Phase: `step` je Durchlauf (`false` am Ende), `draw` für das Anzeigebild. */
interface Phase {
  readonly ms: number;
  step(): boolean;
  draw(out: UiStageItem[]): void;
}

/** Phasen nacheinander, jede im eigenen Takt. */
function phases(list: readonly Phase[], preload: readonly string[], onEnd?: () => void): UiStage {
  let i = 0;
  let loop: FixedStepLoop | undefined;
  let ended = false;
  const end = () => {
    if (!ended) onEnd?.();
    ended = true;
    return null;
  };
  return {
    kind: "stage",
    width: W,
    height: H,
    preload,
    frame(ms) {
      for (;;) {
        const p = list[i];
        if (!p) return end();
        loop ??= new FixedStepLoop(p.ms);
        let over = false;
        for (let n = loop.frame(ms); n > 0 && !over; n--) over = !p.step();
        if (!over) {
          const out: UiStageItem[] = [];
          p.draw(out);
          return out;
        }
        i++;
        loop = undefined;
      }
    },
  };
}

/**
 * Glitch-Vorspann (nur Intergenies, `ShowLogo` `0x553730`): 91 Durchläufe à
 * `Wait 31`. Drei versetzte Kopien des Logos (α 0,33; das Original verzerrt sie
 * per Gitter), Rauschen `noise` in 4 × 3 Kacheln und der Zeilenriss in 7-px-Bändern.
 */
function glitch(logo: HudSprite, noise: HudSprite | undefined, rnd: VbRnd): Phase {
  let t = 0;
  let cnt = 0;
  let k1 = 0;
  let k2 = 0;
  let offsets: [number, number][] = [];
  let tiles: [number, number, number, number][] = [];
  let noiseAlpha = 0;
  let shifts: number[] = [];
  /** Auslenkung der Kopien in Pixeln je Einheit der Gitterverzerrung. */
  const PUSH = 60;
  return {
    ms: 31,
    step() {
      if (t > 90) return false;
      if (cnt <= 0) {
        k1 = vbInt(rnd.next() * 360);
        k2 = vbInt(rnd.next() * 360);
        cnt = cint(rnd.next() * 10 + 5);
      } else cnt--;
      offsets = [
        [sinD(k2) / 3, sinD(k1) / 2],
        [sinD(k2 + t) / 4, sinD(k1 + t) / 4],
        [sinD(2 * t), sinD(2 * t)],
      ];
      noiseAlpha = f32(sinD(2 * t) / 4 + rnd.next() * 0.3);
      tiles = rollNoise(rnd);
      const cc = cosD(4 * t);
      shifts = [];
      for (let y = 90; y <= 510; y += 7) {
        const s = cint(f32(50 - cc * 50) * sinD(cint((y / H) * 180)));
        shifts.push(cint(s + rnd.next() * 5));
      }
      t++;
      return true;
    },
    draw(out) {
      offsets.forEach(([pu, pv], i) => {
        out.push({
          kind: "sprite",
          sprite: logo,
          x: pu * PUSH * 0.25,
          y: pv * PUSH * 0.25,
          alpha: 0.33,
          add: i > 0,
        });
      });
      if (noise && noiseAlpha > 0)
        tiles.forEach(([sx, sy, sx2, sy2], i) => {
          const x = Math.max(0, Math.min(sx, sx2));
          const y = Math.max(0, Math.min(sy, sy2));
          const w = Math.max(1, Math.min(noise.w - x, Math.abs(sx2 - sx)));
          const h = Math.max(1, Math.min(noise.h - y, Math.abs(sy2 - sy)));
          out.push({
            kind: "sprite",
            sprite: part(noise, x, y, w, h),
            x: 256 * Math.trunc(i / 3),
            y: 256 * (i % 3),
            w: 256,
            h: 256,
            alpha: Math.min(1, noiseAlpha),
          });
        });
      shifts.forEach((shift, i) => {
        if (shift <= 2) return;
        const y = 90 + 7 * i;
        out.push({ kind: "sprite", sprite: part(logo, 0, y, W - shift, 7), x: shift, y });
      });
    },
  };
}

/** Anzeige: `hold + fadeIn` Durchläufe à `Wait 25`, Schwarzschleier α `alpha` → 0 in `fadeIn` Schritten. */
function show(logo: HudSprite, hold: number, fadeIn: number, alpha: number, rnd: VbRnd): Phase {
  // `t0 = CLng(Rnd · 10000)` (Uhr für den nie benutzten Spezialeffekt)
  rnd.next();
  let k = 0;
  let veil = Math.max(0, alpha);
  return {
    ms: 25,
    step() {
      if (k >= hold + fadeIn) return false;
      veil = Math.max(0, Math.min(1, alpha));
      k++;
      if (k <= fadeIn) alpha = f32(alpha - 1 / fadeIn);
      return true;
    },
    draw(out) {
      out.push({ kind: "sprite", sprite: logo, x: 0, y: 0, alpha: 1 - veil });
    },
  };
}

/**
 * `FadeOut(0, …)` (`0x545C70`) nach dem Intergenies-Logo: das Bild wird je
 * Durchlauf oben und unten um 16 px gestaucht und blendet nach Schwarz ab.
 */
function fade(logo: HudSprite, rnd: VbRnd): Phase {
  const logic = new FadeLogic(0, rnd);
  return {
    ms: 16,
    step() {
      if (logic.done) return false;
      logic.step();
      return true;
    },
    draw(out) {
      const inset = Math.min(H / 2 - 1, 16 * logic.tick);
      if (logic.alpha > 0)
        out.push({
          kind: "sprite",
          sprite: logo,
          x: 0,
          y: inset,
          w: W,
          h: H - 2 * inset,
          alpha: logic.alpha,
        });
    },
  };
}

/** Zoom-Tunnel (Toxeen, Clockwork): 50 Durchläufe à `Wait 16`, das Logo wächst und verblasst. */
function tunnel(logo: HudSprite): Phase {
  let alpha = 0.85;
  let k = 0;
  return {
    ms: 16,
    step() {
      if (k >= 50) return false;
      alpha = Math.max(0, f32(alpha - 0.05));
      k++;
      return true;
    },
    draw(out) {
      // Nachbilder der Rückkopplung: ältere Kopien größer und blasser
      for (let g = 3; g >= 0; g--) {
        const grow = 1 + 0.04 * (k + 4 * g);
        const a = alpha * (g === 0 ? 1 : 0.35 / g) * Math.max(0, 1 - k / 30);
        if (a <= 0.01) continue;
        out.push({
          kind: "sprite",
          sprite: logo,
          x: (W - W * grow) / 2,
          y: (H - H * grow) / 2,
          w: W * grow,
          h: H * grow,
          alpha: a,
          add: g > 0,
        });
      }
    },
  };
}

/** Das Intergenies-Logo: Glitch, Anzeige (42, 30, 0) und Abblende; `onEnd` stoppt den Ton. */
export function intergeniesStage(
  logo: HudSprite,
  noise: HudSprite | undefined,
  rnd: VbRnd,
  onEnd: () => void,
): UiStage {
  return {
    ...phases(
      [glitch(logo, noise, rnd), show(logo, 42, 30, 0, rnd), fade(logo, rnd)],
      [logo.url, ...(noise ? [noise.url] : [])],
      onEnd,
    ),
    background: BLACK,
  };
}

/** Toxeen und Clockwork: Einblenden (40, 30, 1) und Zoom-Tunnel. */
export function partnerLogoStage(logo: HudSprite, rnd: VbRnd): UiStage {
  return phases([show(logo, 40, 30, 1, rnd), tunnel(logo)], [logo.url]);
}

/** So viele der 101 Plasma-Flecken zeichnet die Bühne (jeder so deckend wie die ausgelassenen zusammen). */
const PLASMA_EVERY = 8;

/**
 * Das Osterei „LOV“ (`0x546C30`): erst schwarz für `Wait 1000`, dann `Wait 18`
 * je Durchlauf der Logik (`love.ts`). Rotes Plasma als weiche Flecken, die
 * Leuchtpunkte additiv, „Ich liebe dich“ als Text, darüber die Glitzer.
 */
export function loveStage(logic: LoveLogic, glitter: HudSprite | undefined): UiStage {
  const loop = new FixedStepLoop(LOVE_MS);
  let started = false;
  const draw = (): UiStageItem[] => {
    const out: UiStageItem[] = [];
    if (!started) return out;
    const kx = W / 64;
    const ky = H / 64;
    logic.plasma.blobs.forEach((b, i) => {
      if (i % PLASMA_EVERY !== 0) return;
      out.push({
        kind: "fill",
        glow: true,
        color: "#f00",
        x: b.x * kx,
        y: b.y * ky,
        w: W,
        h: H,
        alpha: Math.min(1, b.alpha * PLASMA_EVERY),
      });
    });
    if (logic.fadeIn > 0)
      out.push({ kind: "fill", x: 0, y: 0, w: W, h: H, color: BLACK, alpha: logic.fadeIn });
    for (let i = 0; i < logic.count; i++) {
      const p = logic.points[i]!;
      out.push({
        kind: "fill",
        glow: true,
        color: "rgb(255,51,26)",
        x: p.x,
        y: p.y,
        w: 64,
        h: 64,
        alpha: 0.7,
        add: true,
      });
    }
    if (glitter)
      for (let i = 0; i < logic.count; i++) {
        const p = logic.points[i]!;
        out.push({ kind: "sprite", sprite: glitter, x: p.x, y: p.y, alpha: 0.2, add: true });
      }
    if (logic.textGray > 0) {
      const g = logic.textGray;
      out.push({
        kind: "text",
        text: LOVE_TEXT,
        x: TEXT_POS.x,
        y: TEXT_POS.y,
        size: TEXT_SIZE - 4,
        color: `rgb(${g},${g},${g})`,
      });
    }
    if (glitter)
      for (const q of logic.fx.lists.big.quads) {
        out.push({
          kind: "sprite",
          sprite: glitter,
          x: q.x1,
          y: q.y1,
          w: q.x2 - q.x1,
          h: q.y2 - q.y1,
          alpha: Math.min(1, q.a),
          add: q.additive,
          rotate: q.rot,
        });
      }
    return out;
  };
  return {
    kind: "stage",
    width: W,
    height: H,
    preload: glitter ? [glitter.url] : [],
    frame(ms) {
      // `Wait 1000` vor der Schleife
      if (ms < LOVE_START_MS) return [];
      for (let n = loop.frame(ms); n > 0; n--) {
        if (!logic.step(false)) return null;
        started = true;
      }
      return draw();
    },
  };
}
