import type { KeyAction, KeyState } from "@clove/core";
import { h, touchPrimary } from "./dom";
import type { ShellText } from "./texts";

/** Totzone des Joysticks als Anteil des Radius. */
const DEADZONE = 0.25;
/** sin 22,5°: Grenze zwischen gerader und schräger Richtung (acht gleiche Sektoren). */
const DIAGONAL = Math.sin(Math.PI / 8);

/** Pfeiltasten zum Ausschlag (`dx`, `dy` in Pixeln, y nach unten) eines Joysticks. */
export function stickCodes(dx: number, dy: number, radius: number): string[] {
  const len = Math.hypot(dx, dy);
  if (len === 0 || len < radius * DEADZONE) return [];
  const out: string[] = [];
  if (Math.abs(dx) > len * DIAGONAL) out.push(dx < 0 ? "ArrowLeft" : "ArrowRight");
  if (Math.abs(dy) > len * DIAGONAL) out.push(dy < 0 ? "ArrowUp" : "ArrowDown");
  return out;
}

/**
 * Waffentasten der Touch-Bedienung aus den Aktionen eines Spiels: Feuer, Beam und
 * Extrawaffe bzw. Partikel nach vorn/hinten drehen (DOVE `swap`, DoveZ `rotate`).
 */
export function touchWeapons(
  actions: readonly KeyAction[],
): Readonly<Record<"fire" | "beam" | "turn", string | undefined>> {
  const code = (...ids: string[]) => actions.find((a) => ids.includes(a.id))?.codes[0];
  return { fire: code("fire"), beam: code("beam"), turn: code("swap", "rotate") };
}

/**
 * Touch-Bedienung im Overlay: links ein Joystick (acht Richtungen, Pfeiltasten),
 * rechts Feuer, Beam und Waffe umdrehen sowie OK (Enter) und Zurück/Pause (Esc). Die
 * Waffentasten kommen aus den Aktionen des Spiels (`touchWeapons`): solange der Joystick lenkt, ruht das Ziehen auf
 * dem Spielbild und feuert auch nicht. Auf Touch-Geräten steht alles von Anfang an da,
 * sonst erscheint es, sobald ein Finger die Bühne berührt (eine Maustaste blendet es
 * aus); eingespeist werden gewöhnliche Tastencodes.
 */
export function createTouchKeys(
  stage: HTMLElement,
  layer: HTMLElement,
  t: ShellText,
  actions: readonly KeyAction[] = [],
): KeyState & { dispose(): void } {
  const down = new Set<string>();
  /** Welcher Finger welche Taste hält. */
  const fingers = new Map<number, string>();
  const ac = new AbortController();
  const signal = ac.signal;
  /** Der Finger am Joystick und die Richtungen, die er hält. */
  let thumb: number | undefined;
  let steer: readonly string[] = [];
  const button = (label: string, code: string, cls: string, aria?: string) => {
    const b = h("button", { type: "button", class: `touch-key ${cls}`, tabindex: "-1" }, label);
    if (aria) b.setAttribute("aria-label", aria);
    const press = (e: PointerEvent) => {
      e.preventDefault();
      down.add(code);
      fingers.set(e.pointerId, code);
      b.setPointerCapture?.(e.pointerId);
    };
    b.addEventListener("pointerdown", press, { signal });
    b.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    return b;
  };
  const knob = h("div", { class: "touch-knob" });
  const stick = h("div", { class: "touch-stick", "aria-hidden": "true" }, knob);
  const centre = () => {
    thumb = undefined;
    steer = [];
    knob.style.transform = "";
    stick.classList.remove("active");
  };
  const tilt = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    // eine geöffnete Pause blendet den Joystick aus: dann lenkt der Daumen nichts mehr
    if (r.width === 0) return centre();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const radius = r.width / 2;
    steer = stickCodes(dx, dy, radius);
    // der Knopf folgt dem Daumen bis an den Rand, darüber hinaus zählt nur die Richtung
    const k = Math.min(1, radius / (Math.hypot(dx, dy) || 1));
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  stick.addEventListener(
    "pointerdown",
    (e) => {
      e.preventDefault();
      if (thumb !== undefined) return;
      thumb = e.pointerId;
      stick.classList.add("active");
      tilt(e);
    },
    { signal },
  );
  stick.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId === thumb) tilt(e);
    },
    { signal, capture: true },
  );
  const { fire, beam, turn } = touchWeapons(actions);
  const buttons = h(
    "div",
    { class: "touch-actions" },
    button("⏸", "Escape", "back", t("touchBack")),
    button("OK", "Enter", "ok"),
    ...(turn ? [button("⇄", turn, "turn", t("touchTurn"))] : []),
    ...(beam ? [button(t("touchBeam"), beam, "beam")] : []),
    ...(fire ? [button(t("touchFire"), fire, "fire")] : []),
  );
  const root = h("div", { class: "touch-keys", hidden: !touchPrimary() }, stick, buttons);
  layer.append(root);
  stage.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "touch") root.hidden = false;
      else if (e.pointerType === "mouse") root.hidden = true;
    },
    { signal, capture: true },
  );
  // am Fenster: ⏸ öffnet die Pause und blendet die Tasten aus, der Finger hebt erst danach ab
  const release = (e: PointerEvent) => {
    if (e.pointerId === thumb) centre();
    const code = fingers.get(e.pointerId);
    if (code === undefined) return;
    fingers.delete(e.pointerId);
    if (![...fingers.values()].includes(code)) down.delete(code);
  };
  window.addEventListener("pointerup", release, { signal, capture: true });
  window.addEventListener("pointercancel", release, { signal, capture: true });
  window.addEventListener(
    "blur",
    () => {
      centre();
      down.clear();
      fingers.clear();
    },
    { signal },
  );
  return {
    isDown: (code) => down.has(code) || steer.includes(code),
    dispose() {
      ac.abort();
      root.remove();
      centre();
      down.clear();
    },
  };
}
