import type { GameUi, UiField, UiValues } from "@clove/core";
import {
  GRAPHICS,
  HUD_MODES,
  MOTION_PREFERENCES,
  RESOLUTIONS,
  SCALE_MODES,
  type Settings,
} from "../settings";
import { softwareRendering } from "../gpu";
import type { TextKey } from "../texts";
import { ask, onOff, type PageContext } from "./context";

/**
 * Felder der Einstellungen: Ton, Darstellung, Steuerung. `#/settings` zeigt sie
 * zusammen auf einer Seite, die Spiele öffnen Ton und Darstellung einzeln. Jede
 * Änderung gilt sofort; Zurück schließt.
 */

const CHANNELS = ["master", "music", "sfx", "voice"] as const;
const CHANNEL_TEXT: Readonly<Record<(typeof CHANNELS)[number], TextKey>> = {
  master: "volumeMaster",
  music: "volumeMusic",
  sfx: "volumeSfx",
  voice: "volumeVoice",
};

function percent(v: number): string {
  return `${Math.round(v * 100)} %`;
}

/** Die vier Pegel als Felder. */
export function audioFields(c: PageContext): UiField[] {
  const t = c.t();
  return CHANNELS.map((ch) => {
    const v = c.settings().volume[ch];
    return {
      kind: "range",
      id: ch,
      label: t(CHANNEL_TEXT[ch]),
      min: 0,
      max: 100,
      step: 5,
      value: Math.round(v * 100),
      text: percent(v),
    };
  });
}

/** Übernimmt einen geänderten Pegel. */
export function applyAudio(c: PageContext, values: UiValues, changed: string): void {
  const ch = CHANNELS.find((x) => x === changed);
  if (ch) c.update({ volume: { ...c.settings().volume, [ch]: Number(values[ch]) / 100 } });
}

/** Ton als eigene Seite (aus den Optionen der Spiele). */
export async function audioPage(ui: GameUi, c: PageContext): Promise<void> {
  const t = c.t();
  await ask(ui, c, {
    kind: "form",
    title: t("volume"),
    fields: audioFields(c),
    actions: [{ id: "back", label: t("back") }],
    back: "back",
    onChange: (values, changed) => {
      applyAudio(c, values, changed);
      return audioFields(c);
    },
  });
}

function choice<T extends string>(
  values: UiValues,
  id: string,
  options: readonly T[],
): T | undefined {
  return options.find((o) => o === values[id]);
}

/** Die Felder der Darstellung. */
export function displayFields(c: PageContext): UiField[] {
  const t = c.t();
  const s = c.settings();
  return [
    {
      kind: "choice",
      id: "hud",
      label: t("hud"),
      options: [
        { value: "modern", label: t("hudModern") },
        { value: "original", label: t("hudOriginal") },
      ],
      value: s.hud,
      hint: t("hudHelp"),
    },
    {
      kind: "choice",
      id: "scale",
      label: t("scale"),
      options: [
        { value: "fit", label: t("scaleFit") },
        { value: "smooth", label: t("scaleSmooth") },
        { value: "integer", label: t("scaleInteger") },
      ],
      value: s.scale,
      hint: t("scaleHelp"),
    },
    {
      kind: "choice",
      id: "resolution",
      label: t("resolution"),
      options: [
        { value: "original", label: t("resolutionOriginal") },
        { value: "xbr", label: t("resolutionXbr") },
        { value: "hd", label: t("resolutionHd") },
      ],
      value: s.resolution,
      hint: t("resolutionHelp"),
    },
    {
      kind: "choice",
      id: "graphics",
      label: t("graphics"),
      options: [
        { value: "auto", label: t("graphicsAuto") },
        { value: "low", label: t("graphicsLow") },
        { value: "high", label: t("graphicsHigh") },
      ],
      value: s.graphics,
      hint: t("graphicsHelp"),
    },
    ...(softwareRendering()
      ? [{ kind: "info", id: "software", text: t("softwareRendering"), tone: "warn" } as const]
      : []),
    {
      kind: "choice",
      id: "scanlines",
      label: t("scanlines"),
      options: onOff(t),
      value: s.scanlines ? "on" : "off",
    },
    {
      kind: "choice",
      id: "motion",
      label: t("motion"),
      options: [
        { value: "auto", label: t("motionAuto") },
        { value: "reduce", label: t("motionReduce") },
        { value: "full", label: t("motionFull") },
      ],
      value: s.motion,
      hint: t("motionHelp"),
    },
  ];
}

/** Übernimmt ein geändertes Feld der Darstellung. */
export function applyDisplay(c: PageContext, v: UiValues, changed: string): void {
  const patch: Partial<Settings> = {};
  if (changed === "hud") {
    const hud = choice(v, "hud", HUD_MODES);
    if (hud) Object.assign(patch, { hud });
  } else if (changed === "scale") {
    const scale = choice(v, "scale", SCALE_MODES);
    if (scale) Object.assign(patch, { scale });
  } else if (changed === "resolution") {
    const resolution = choice(v, "resolution", RESOLUTIONS);
    if (resolution) Object.assign(patch, { resolution });
  } else if (changed === "graphics") {
    const graphics = choice(v, "graphics", GRAPHICS);
    if (graphics) Object.assign(patch, { graphics });
  } else if (changed === "motion") {
    const motion = choice(v, "motion", MOTION_PREFERENCES);
    if (motion) Object.assign(patch, { motion });
  } else if (changed === "scanlines") Object.assign(patch, { scanlines: v["scanlines"] === "on" });
  else return;
  c.update(patch);
}

/** Darstellung als eigene Seite (aus den Optionen der Spiele). */
export async function displayPage(ui: GameUi, c: PageContext): Promise<void> {
  const t = c.t();
  await ask(ui, c, {
    kind: "form",
    title: t("display"),
    fields: displayFields(c),
    actions: [{ id: "back", label: t("back") }],
    back: "back",
    onChange: (v, changed) => {
      applyDisplay(c, v, changed);
      return displayFields(c);
    },
  });
}

/** Erkannte Pads als Text. */
function padStatus(c: PageContext): string {
  const t = c.t();
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p !== null);
  return pads.length
    ? pads.map((p) => t("gamepadConnected", { name: p.id })).join(" · ")
    : t("gamepadNone");
}

/** Dauerfeuer, Maus/Touch und Gamepad; die Tastenbelegung hat eigene Seiten je Spiel. */
export function controlsFields(c: PageContext): UiField[] {
  const t = c.t();
  const s = c.settings();
  const pad = t("gamepad");
  return [
    {
      kind: "choice",
      id: "autofire",
      label: t("autofireUse"),
      options: onOff(t),
      value: s.autofire ? "on" : "off",
      hint: t("autofireHelp"),
    },
    { kind: "info", id: "keysHelp", text: t("controlsKeysHelp"), tone: "dim" },
    {
      kind: "choice",
      id: "pointer",
      label: t("pointerUse"),
      options: onOff(t),
      value: s.pointer ? "on" : "off",
      hint: t("pointerHelp"),
    },
    {
      kind: "choice",
      id: "gamepad",
      group: pad,
      label: t("gamepadUse"),
      options: onOff(t),
      value: s.gamepad ? "on" : "off",
    },
    { kind: "info", id: "pads", group: pad, text: padStatus(c) },
    { kind: "info", id: "padHelp", group: pad, text: t("gamepadHelp"), tone: "dim" },
  ];
}

/** Übernimmt ein geändertes Feld der Steuerung. */
export function applyControls(c: PageContext, v: UiValues, changed: string): void {
  if (changed === "autofire") c.update({ autofire: v["autofire"] === "on" });
  if (changed === "pointer") c.update({ pointer: v["pointer"] === "on" });
  if (changed === "gamepad") c.update({ gamepad: v["gamepad"] === "on" });
}
