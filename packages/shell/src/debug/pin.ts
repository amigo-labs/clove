/**
 * Verifikations-Pins (`?pin=1`, `docs/verification/pins/README.md`): F2 hält das Level an,
 * ein Klick markiert die Stelle, eine Notiz beschreibt das Problem; gespeichert werden das
 * Bild des Canvas und `pin.json` (Spiel, Level, Tick, Saat, Darstellung, Stelle, Objekte in
 * der Nähe, Notiz, Konsole). Ein Agent liest den Pin und stellt ihn mit
 * `bun run pin:drive reshoot` nach.
 *
 * Nur ein Debug-Werkzeug: die Shell lädt dieses Modul erst mit der URL-Option nach, und es
 * greift nie in die Simulation ein. Angehalten wird über die Uhr, die die Shell dem Spiel
 * gibt (`GameHost.now`): steht sie, fallen keine Ticks an. Gelesen wird über
 * `GameInstance.probe`.
 */
import type { GameInstance, ProbeEntity } from "@clove/core";
import { h, logicalSize } from "../dom";
import { softwareRendering } from "../gpu";
import { graphicsQuality, type Settings } from "../settings";
import {
  PIN_VERSION,
  pinId,
  type Pin,
  type PinApi,
  type PinEntity,
  type PinUpload,
} from "./pinTypes";

/** Umkreis der markierten Stelle in Spielpixeln und Höchstzahl gemeldeter Objekte. */
const NEARBY_RADIUS = 150;
const NEARBY_MAX = 16;
const CONSOLE_LINES = 40;
const HOTKEY = "F2";

/** Uhr für `GameHost.now`: läuft wie `performance.now`, lässt sich aber anhalten. */
export interface PinClock {
  now(): number;
  freeze(on: boolean): void;
  readonly frozen: boolean;
}

export function createPinClock(): PinClock {
  let offset = 0;
  let frozenAt: number | undefined;
  return {
    now: () => frozenAt ?? performance.now() - offset,
    freeze(on) {
      if (on && frozenAt === undefined) frozenAt = performance.now() - offset;
      else if (!on && frozenAt !== undefined) {
        offset = performance.now() - frozenAt;
        frozenAt = undefined;
      }
    },
    get frozen() {
      return frozenAt !== undefined;
    },
  };
}

/**
 * Der Canvas behält sein Bild nach dem Zeichnen (`preserveDrawingBuffer`), sonst wäre eine
 * Aufnahme außerhalb des Zeichnens leer. Vor `GameModule.boot` aufrufen.
 */
export function keepDrawingBuffer(canvas: HTMLCanvasElement): void {
  const original = canvas.getContext.bind(canvas) as (
    type: string,
    attributes?: Record<string, unknown>,
  ) => RenderingContext | null;
  const patched = (type: string, attributes?: Record<string, unknown>) =>
    original(
      type,
      type.startsWith("webgl") ? { ...attributes, preserveDrawingBuffer: true } : attributes,
    );
  (canvas as { getContext: unknown }).getContext = patched;
}

/** Die letzten Konsolenzeilen (Warnungen und Fehler eingeschlossen). */
const tail: string[] = [];
let tapped = false;
function tapConsole(): void {
  if (tapped) return;
  tapped = true;
  for (const level of ["log", "warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      const text = args
        .map((a) =>
          a instanceof Error
            ? (a.stack ?? a.message)
            : typeof a === "string"
              ? a
              : JSON.stringify(a),
        )
        .join(" ");
      tail.push(`[${level}] ${text.slice(0, 500)}`);
      if (tail.length > CONSOLE_LINES) tail.shift();
      original(...args);
    };
  }
  window.addEventListener("error", (e) => {
    tail.push(`[pageerror] ${e.message}`);
    if (tail.length > CONSOLE_LINES) tail.shift();
  });
}

/** Abstand eines Punkts zum Rechteck eines Objekts (0 innerhalb). */
export function distanceTo(e: ProbeEntity, x: number, y: number): number {
  const dx = Math.max(e.x - x, 0, x - (e.x + e.w));
  const dy = Math.max(e.y - y, 0, y - (e.y + e.h));
  return Math.round(Math.hypot(dx, dy));
}

/** Objekte im Umkreis der Stelle, nächste zuerst. */
export function nearby(entities: readonly ProbeEntity[], x: number, y: number): PinEntity[] {
  return entities
    .map((e) => ({ ...e, distance: distanceTo(e, x, y) }))
    .filter((e) => e.distance <= NEARBY_RADIUS)
    .toSorted((a, b) => a.distance - b.distance)
    .slice(0, NEARBY_MAX);
}

const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

/** Das Bild mit Fadenkreuz an der markierten Stelle. */
function marked(canvas: HTMLCanvasElement, x: number, y: number): string {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const g = copy.getContext("2d");
  if (!g) return canvas.toDataURL("image/png");
  g.drawImage(canvas, 0, 0);
  const { width } = logicalSize(canvas);
  const f = canvas.width / width;
  const cx = (x + 0.5) * f;
  const cy = (y + 0.5) * f;
  const r = 14 * f;
  for (const [colour, lineWidth] of [
    ["#000", 4 * f],
    ["#f0f", 2 * f],
  ] as const) {
    g.strokeStyle = colour;
    g.lineWidth = lineWidth;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.moveTo(cx - r * 1.6, cy);
    g.lineTo(cx - r * 0.4, cy);
    g.moveTo(cx + r * 0.4, cy);
    g.lineTo(cx + r * 1.6, cy);
    g.moveTo(cx, cy - r * 1.6);
    g.lineTo(cx, cy - r * 0.4);
    g.moveTo(cx, cy + r * 0.4);
    g.lineTo(cx, cy + r * 1.6);
    g.stroke();
  }
  return copy.toDataURL("image/png");
}

/** Pin an den Entwicklungsserver schicken (`POST __pin`); `false`, wenn der ihn nicht annimmt. */
async function send(upload: PinUpload): Promise<boolean> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}__pin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(upload),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** Ohne Server: die Dateien einzeln herunterladen (`pin-<id>-view.png` …). */
function download(upload: PinUpload): void {
  const save = (name: string, href: string) => {
    const a = h("a", { href, download: `pin-${upload.pin.id}-${name}` });
    document.body.append(a);
    a.click();
    a.remove();
  };
  const json = new Blob([`${JSON.stringify(upload.pin, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(json);
  save("pin.json", url);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  for (const [name, data] of Object.entries(upload.files))
    save(name, `data:image/png;base64,${data}`);
}

const BOX =
  "position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:50;max-width:min(90%,560px);" +
  "padding:10px 14px;background:#111c;color:#fff;border:2px solid #f0f;border-radius:6px;" +
  "font:14px/1.4 system-ui,sans-serif;pointer-events:auto";

interface PinOptions {
  readonly game: string;
  readonly params: Readonly<Record<string, string>>;
  readonly canvas: HTMLCanvasElement;
  /** Bühne um den Canvas: nimmt Klick und Dialog auf. */
  readonly root: HTMLElement;
  readonly instance: GameInstance;
  readonly clock: PinClock;
  readonly settings: () => Settings;
}

/** Schaltet F2, Klick und Notiz scharf und legt `window.clovePin` an; liefert das Abschalten. */
export function attachPin(o: PinOptions): () => void {
  tapConsole();
  const ac = new AbortController();
  const { signal } = ac;
  let mode: "idle" | "aim" | "note" | "busy" = "idle";
  let stayFrozen = false;
  let box: HTMLElement | undefined;
  /** Stelle und Eingabefeld, solange die Notiz offen ist. */
  let pending: { x: number; y: number; input: HTMLTextAreaElement } | undefined;
  /** Hat ein Mensch in dieser Sitzung Tasten oder Zeiger benutzt? */
  let touched = false;

  const capture: PinApi["capture"] = async (request) => {
    const probe = (await o.instance.probe?.()) ?? null;
    const s = o.settings();
    const options = Object.fromEntries(Object.entries(o.params).filter(([k]) => k !== "pin"));
    const pin: Pin = {
      version: PIN_VERSION,
      id: pinId(new Date()),
      createdAt: new Date().toISOString(),
      origin: request.origin ?? "human",
      ...(request.parentId ? { parentId: request.parentId } : {}),
      note: request.note,
      game: o.game,
      level: probe?.level ?? null,
      tick: probe?.tick ?? null,
      seed: probe?.seed ?? null,
      ...(probe?.hash !== undefined ? { simHash: probe.hash } : {}),
      position: { x: request.x, y: request.y },
      nearby: nearby(probe?.entities ?? [], request.x, request.y),
      entityCount: probe?.entities.length ?? 0,
      display: {
        hud: s.hud,
        scale: s.scale,
        resolution: s.resolution,
        scanlines: s.scanlines,
        motion: s.motion,
        graphics: graphicsQuality(s.graphics, softwareRendering()),
        logical: logicalSize(o.canvas),
        canvas: { width: o.canvas.width, height: o.canvas.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        dpr: window.devicePixelRatio,
      },
      input: { autofire: s.autofire, pointer: s.pointer },
      options,
      url: location.href,
      reproduction:
        request.reproduction ??
        (touched || options["level"] === undefined ? "approximate" : "exact"),
      console: [...tail],
      client: { userAgent: navigator.userAgent, language: navigator.language },
    };
    return {
      pin,
      files: {
        "view.png": base64(o.canvas.toDataURL("image/png")),
        "mark.png": base64(marked(o.canvas, request.x, request.y)),
      },
    };
  };

  const api: PinApi = {
    async state() {
      const probe = (await o.instance.probe?.()) ?? null;
      return probe ? { level: probe.level, tick: probe.tick } : null;
    },
    freeze: (on) => o.clock.freeze(on),
    capture,
  };
  (window as { clovePin?: PinApi }).clovePin = api;

  const close = () => {
    box?.remove();
    box = undefined;
    o.root.style.cursor = "";
    mode = "idle";
    if (!stayFrozen) o.clock.freeze(false);
  };
  const show = (...children: (Node | string)[]) => {
    box?.remove();
    box = h("div", { style: BOX, role: "dialog", "aria-label": "Verification pin" }, ...children);
    o.root.append(box);
  };

  const begin = (keep: boolean) => {
    stayFrozen = keep;
    o.clock.freeze(true);
    mode = "aim";
    o.root.style.cursor = "crosshair";
    show("Pin: click the spot in the picture. Esc cancels.");
  };

  const ask = (x: number, y: number) => {
    mode = "note";
    o.root.style.cursor = "";
    const input = h("textarea", {
      rows: "3",
      style: "display:block;width:min(80vw,520px);margin-top:6px;font:inherit",
      placeholder: "What is wrong here?",
    });
    show(
      `Pin at ${x}, ${y} — what is the problem? Enter saves, Shift+Enter new line, Esc cancels.`,
      input,
    );
    input.focus();
    pending = { x, y, input };
  };

  const save = async (x: number, y: number, note: string) => {
    mode = "busy";
    box?.remove();
    box = undefined;
    const upload = await capture({ x, y, note });
    const stored = await send(upload);
    if (!stored) download(upload);
    const done = h(
      "div",
      { style: BOX, role: "status" },
      stored
        ? `Pin ${upload.pin.id} saved to docs/verification/pins/latest/.`
        : `Pin ${upload.pin.id} downloaded (no pin server at this address).`,
    );
    o.root.append(done);
    setTimeout(() => done.remove(), 4000);
    o.root.style.cursor = "";
    mode = "idle";
    if (!stayFrozen) o.clock.freeze(false);
  };

  // Tasten: in der Fangphase, damit Spiel und HTML-Bildschirme sie während des Pins nicht sehen
  const onKey = (e: KeyboardEvent) => {
    if (e.type === "keydown" && e.code === HOTKEY && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (mode === "idle") begin(e.shiftKey || (o.clock.frozen && stayFrozen));
      else if (mode !== "busy") {
        stayFrozen = false;
        close();
      }
      return;
    }
    if (mode === "idle") {
      if (e.isTrusted) touched = true;
      return;
    }
    if (e.type === "keydown" && e.code === "Escape" && mode !== "busy") {
      e.preventDefault();
      close();
    }
    if (e.type === "keydown" && e.code === "Enter" && !e.shiftKey && mode === "note" && pending) {
      e.preventDefault();
      void save(pending.x, pending.y, pending.input.value.trim());
    }
    // die Notiz tippt weiter (Standardaktion), aber niemand sonst hört die Taste
    e.stopImmediatePropagation();
  };
  window.addEventListener("keydown", onKey, { capture: true, signal });
  window.addEventListener("keyup", onKey, { capture: true, signal });

  const onPointer = (e: PointerEvent) => {
    if (mode === "idle") {
      // schon eine Mausbewegung lenkt das Schiff (Zeigersteuerung)
      if (e.isTrusted) touched = true;
      return;
    }
    if (box && e.target instanceof Node && box.contains(e.target)) return;
    e.stopImmediatePropagation();
    if (mode !== "aim" || e.type !== "pointerdown") return;
    e.preventDefault();
    const r = o.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const { width, height } = logicalSize(o.canvas);
    const x = Math.floor(((e.clientX - r.left) * width) / r.width);
    const y = Math.floor(((e.clientY - r.top) * height) / r.height);
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    ask(x, y);
  };
  for (const type of ["pointerdown", "pointermove", "pointerup"] as const)
    window.addEventListener(type, onPointer, { capture: true, signal });

  return () => {
    ac.abort();
    box?.remove();
    o.clock.freeze(false);
    delete (window as { clovePin?: PinApi }).clovePin;
  };
}
