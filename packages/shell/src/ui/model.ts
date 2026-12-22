import type { KeyState, UiStageItem } from "@clove/core";

/** Bedienrichtungen und Aktionen der HTML-Bildschirme. */
export type NavAction = "up" | "down" | "left" | "right" | "ok" | "back";

/** Tastencodes (Tastatur, Touch-Tasten, Pad über die Navigationsbelegung) → Aktion. */
export const NAV_CODES: Readonly<Record<string, NavAction>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Numpad8: "up",
  Numpad2: "down",
  Numpad4: "left",
  Numpad6: "right",
  Enter: "ok",
  NumpadEnter: "ok",
  Space: "ok",
  Escape: "back",
};

/** Zustand der HTML-Bildschirme für die Tastensperre. */
export interface UiGateState {
  /** Ein Bildschirm ist offen. */
  readonly open: boolean;
  /** Zählt geöffnete Bildschirme; ändert sich mit jedem `show`. */
  readonly generation: number;
}

/**
 * Tasten fürs Spiel, solange kein HTML-Bildschirm offen ist. Während einer offen ist,
 * sieht das Spiel nichts; danach gilt jede Taste erst, nachdem sie einmal losgelassen
 * wurde — das Enter, das „Weiter“ wählt, feuert im Level nicht weiter.
 */
export function gateKeys(keys: KeyState, state: () => UiGateState): KeyState {
  let generation = 0;
  let released: Set<string> | undefined;
  return {
    isDown(code) {
      const s = state();
      if (s.open) return false;
      if (s.generation !== generation) {
        generation = s.generation;
        released = new Set();
      }
      const down = keys.isDown(code);
      if (!released) return down;
      if (!down) released.add(code);
      return down && released.has(code);
    },
    ...(keys.held ? { held: keys.held.bind(keys) } : {}),
  };
}

/** Nächster Eintrag in einer Liste bzw. einem Raster mit `columns` Spalten (umlaufend). */
export function moveIndex(
  index: number,
  count: number,
  dir: "up" | "down" | "left" | "right",
  columns = 1,
): number {
  if (count <= 0) return -1;
  if (index < 0) return dir === "up" || dir === "left" ? count - 1 : 0;
  const cols = Math.max(1, columns);
  if (cols === 1 && (dir === "left" || dir === "right")) return index;
  if (dir === "left") return (index + count - 1) % count;
  if (dir === "right") return (index + 1) % count;
  // hoch/runter bleibt in der Spalte, auch wenn die letzte Zeile nicht voll ist
  const col = index % cols;
  if (dir === "down") return index + cols < count ? index + cols : col;
  if (index >= cols) return index - cols;
  return col + cols * Math.floor((count - 1 - col) / cols);
}

/** Wert eines Reglers an der Stelle `share` (0…1) seines Balkens, auf eine Stufe gerundet. */
export function rangeValueAt(
  f: { readonly min: number; readonly max: number; readonly step: number },
  share: number,
): number {
  const steps = Math.round((Math.max(0, Math.min(1, share)) * (f.max - f.min)) / f.step);
  return Math.min(f.max, f.min + steps * f.step);
}

/** Erkennt Tippfolgen (z. B. „lov“) aus einzelnen Buchstaben; liefert die zugehörige ID. */
export class SecretMatcher {
  private typed = "";
  private readonly longest: number;

  constructor(private readonly secrets: Readonly<Record<string, string>>) {
    this.longest = Math.max(0, ...Object.keys(secrets).map((s) => s.length));
  }

  feed(char: string): string | undefined {
    if (this.longest === 0) return undefined;
    this.typed = (this.typed + char.toLowerCase()).slice(-this.longest);
    for (const [word, id] of Object.entries(this.secrets)) {
      if (this.typed.endsWith(word)) {
        this.typed = "";
        return id;
      }
    }
    return undefined;
  }
}

/** Gehaltene Richtung: erste Wiederholung und Abstand der weiteren (ms), etwa wie die Tastatur. */
const REPEAT_DELAY = 400;
const REPEAT_INTERVAL = 90;

/**
 * Neu gedrückte Navigationscodes einer gepollten Quelle (Pad, Touch-Tasten); mit `now`
 * wiederholen sich gehaltene Richtungen wie auf der Tastatur.
 */
export class NavEdges {
  private prev = new Set<string>();
  private readonly repeatAt = new Map<string, number>();

  /** Was jetzt gehalten ist, gilt als schon gemeldet: es zählt erst nach dem Loslassen. */
  prime(down: ReadonlySet<string>): void {
    this.prev = new Set(down);
    this.repeatAt.clear();
  }

  next(down: ReadonlySet<string>, now?: number): NavAction[] {
    const out: NavAction[] = [];
    for (const code of this.repeatAt.keys()) if (!down.has(code)) this.repeatAt.delete(code);
    for (const code of down) {
      const action = NAV_CODES[code];
      if (!action) continue;
      if (!this.prev.has(code)) {
        out.push(action);
        if (now !== undefined && action !== "ok" && action !== "back")
          this.repeatAt.set(code, now + REPEAT_DELAY);
      } else if (now !== undefined && now >= (this.repeatAt.get(code) ?? Infinity)) {
        out.push(action);
        this.repeatAt.set(code, now + REPEAT_INTERVAL);
      }
    }
    this.prev = new Set(down);
    return out;
  }
}

const px = (v: number): string => `${Math.round(v * 100) / 100}px`;

/** CSS eines Bühnenelements; gleiche Elemente ergeben denselben Text (kein Neusetzen). */
export function stageItemCss(it: UiStageItem): string {
  const out: string[] = [];
  const alpha = it.alpha ?? 1;
  if (alpha < 1) out.push(`opacity:${Math.max(0, alpha).toFixed(3)}`);
  if (it.kind !== "text" && it.add) out.push("mix-blend-mode:plus-lighter");
  if (it.kind === "text") {
    const shift = it.align === "center" ? "-50%" : it.align === "right" ? "-100%" : "0";
    out.push(
      `transform:translate(${px(it.x)},${px(it.y)}) translateX(${shift})`,
      `font-size:${px(it.size)}`,
      `color:${it.color}`,
    );
    return out.join(";");
  }
  if (it.kind === "fill") {
    out.push(
      `width:${px(it.w)}`,
      `height:${px(it.h)}`,
      `transform:translate(${px(it.x)},${px(it.y)})${it.rotate ? ` rotate(${it.rotate.toFixed(2)}deg)` : ""}`,
      it.glow
        ? `background:radial-gradient(closest-side,${it.color},transparent)`
        : `background:${it.color}`,
    );
    return out.join(";");
  }
  const sp = it.sprite;
  const w = it.w ?? sp.w;
  const height = it.h ?? sp.h;
  const kx = sp.w > 0 ? w / sp.w : 1;
  const ky = sp.h > 0 ? height / sp.h : 1;
  out.push(
    `width:${px(w)}`,
    `height:${px(height)}`,
    `transform:translate(${px(it.x)},${px(it.y)})${it.rotate ? ` rotate(${it.rotate.toFixed(2)}deg)` : ""}`,
    `background-image:url("${encodeURI(sp.url)}")`,
    `background-size:${px(sp.sheetW * kx)} ${px(sp.sheetH * ky)}`,
    `background-position:${px(-sp.x * kx)} ${px(-sp.y * ky)}`,
  );
  return out.join(";");
}
