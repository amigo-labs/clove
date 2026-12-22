import type { KeyState } from "@clove/core";
import { h, touchPrimary } from "./dom";
import type { ShellText } from "./texts";

/** Virtuelle Tasten: Beschriftung, `KeyboardEvent.code`, Platz im Raster. */
const PAD = [
  ["▲", "ArrowUp", "up"],
  ["◀", "ArrowLeft", "left"],
  ["▶", "ArrowRight", "right"],
  ["▼", "ArrowDown", "down"],
] as const;

/**
 * Touch-Tasten im Overlay: Steuerkreuz links, OK (Enter) und Zurück/Pause (Esc)
 * rechts. Auf Touch-Geräten stehen sie von Anfang an da, sonst erscheinen sie,
 * sobald ein Finger die Bühne berührt (eine Maustaste blendet sie aus); sie speisen
 * gewöhnliche Tastencodes ein — Menüs, Pause und Continue der Spiele
 * funktionieren damit ohne Änderung. Gelenkt wird im Spiel per Ziehen.
 */
export function createTouchKeys(
  stage: HTMLElement,
  layer: HTMLElement,
  t: ShellText,
): KeyState & { dispose(): void } {
  const down = new Set<string>();
  /** Welcher Finger welche Taste hält. */
  const fingers = new Map<number, string>();
  const ac = new AbortController();
  const signal = ac.signal;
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
  const pad = h("div", { class: "touch-pad" }, ...PAD.map(([l, c, cls]) => button(l, c, cls)));
  const actions = h(
    "div",
    { class: "touch-actions" },
    button("OK", "Enter", "ok"),
    button("⏸", "Escape", "back", t("touchBack")),
  );
  const root = h("div", { class: "touch-keys", hidden: !touchPrimary() }, pad, actions);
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
      down.clear();
      fingers.clear();
    },
    { signal },
  );
  return {
    isDown: (code) => down.has(code),
    dispose() {
      ac.abort();
      root.remove();
      down.clear();
    },
  };
}
