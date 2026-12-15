import type { UiNotice } from "@clove/core";
import { type Lang, pick } from "./lang";

/**
 * Hinweis statt des Spiels, wenn der Browser kein WebGL 2 gibt (three.js braucht es):
 * eine Taste führt zurück zum Launcher. Texte in den drei Sprachen des Spiels.
 */
export function noGraphicsNotice(lang: Lang): UiNotice {
  return {
    kind: "notice",
    title: pick(lang, "DoveZ startet nicht", "DoveZ cannot start", "DoveZ не запускается"),
    lines: pick(
      lang,
      [
        "Dieser Browser bietet kein WebGL 2, das DoveZ zum Zeichnen braucht.",
        "Ein aktueller Browser mit eingeschalteter Hardwarebeschleunigung hilft.",
      ],
      [
        "This browser does not offer WebGL 2, which DoveZ needs to draw.",
        "A current browser with hardware acceleration turned on will help.",
      ],
      [
        "Этот браузер не поддерживает WebGL 2, необходимый DoveZ для графики.",
        "Поможет современный браузер с включённым аппаратным ускорением.",
      ],
    ),
    prompt: pick(
      lang,
      "Eine Taste führt zurück",
      "Press any key to go back",
      "Нажмите любую клавишу, чтобы вернуться",
    ),
    until: "any",
    back: "back",
  };
}
