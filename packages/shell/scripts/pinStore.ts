/**
 * Ablage der Verifikations-Pins unter `docs/verification/pins/`: ein Ordner je Pin,
 * `latest/` als Kopie des jüngsten und `index.json` mit allen, jüngster zuerst. Nur
 * `node:`-Module: der Vite-Server (Endpunkt `__pin`) und `pin:drive` benutzen dieselbe Ablage.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pin, PinUpload } from "../src/debug/pinTypes.ts";

export const PIN_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../docs/verification/pins",
);
/** Ältere Pins fallen heraus. */
const KEEP = 50;
const ID = /^\d{8}-\d{6}-\d{3}$/;
const FILE = /^[a-z]+\.png$/;
const MAX_BODY = 64 * 1024 * 1024;

interface IndexEntry {
  readonly id: string;
  readonly createdAt: string;
  readonly origin: string;
  readonly parentId?: string;
  readonly game: string;
  readonly level: string | null;
  readonly tick: number | null;
  readonly note: string;
}

function readIndex(): IndexEntry[] {
  try {
    return JSON.parse(readFileSync(join(PIN_DIR, "index.json"), "utf8")) as IndexEntry[];
  } catch {
    return [];
  }
}

/** Der Auftrag als Text, wie ihn ein Agent ohne `pin.json` lesen kann. */
function prompt(pin: Pin): string {
  const where = pin.level === null ? "no level running" : `level ${pin.level}, tick ${pin.tick}`;
  const near = pin.nearby
    .map(
      (e) =>
        `- ${e.kind} #${e.index}${e.name ? ` (${e.name})` : ""} at ${e.x}, ${e.y}, ${e.w}×${e.h}, distance ${e.distance}`,
    )
    .join("\n");
  return (
    `Verification pin ${pin.id} (${pin.origin}${pin.parentId ? `, reshoot of ${pin.parentId}` : ""})\n` +
    `Game ${pin.game}, ${where}, seed ${pin.seed ?? "none"}\n` +
    `Spot: ${pin.position.x}, ${pin.position.y} (game pixels), display ${pin.display.hud} / ${pin.display.scale} / ${pin.display.resolution}\n` +
    `Reproduction: ${pin.reproduction}\n\n` +
    `Problem: ${pin.note || "(no note — ask what is wrong)"}\n\n` +
    `Nearby:\n${near || "- nothing within range"}\n`
  );
}

/** Schreibt einen Pin samt Bildern, aktualisiert `latest/` und `index.json`; liefert den Ordner. */
export function writePin(upload: PinUpload): string {
  const { pin, files } = upload;
  if (typeof pin?.id !== "string" || !ID.test(pin.id)) throw new Error("ungültige Pin-Kennung");
  const dir = join(PIN_DIR, pin.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pin.json"), `${JSON.stringify(pin, null, 2)}\n`);
  writeFileSync(join(dir, "prompt.txt"), prompt(pin));
  for (const [name, data] of Object.entries(files ?? {})) {
    if (!FILE.test(name) || typeof data !== "string") throw new Error(`ungültige Datei ${name}`);
    writeFileSync(join(dir, name), Buffer.from(data, "base64"));
  }
  const latest = join(PIN_DIR, "latest");
  rmSync(latest, { recursive: true, force: true });
  cpSync(dir, latest, { recursive: true });

  const index = [
    {
      id: pin.id,
      createdAt: pin.createdAt,
      origin: pin.origin,
      ...(pin.parentId ? { parentId: pin.parentId } : {}),
      game: pin.game,
      level: pin.level,
      tick: pin.tick,
      note: pin.note,
    },
    ...readIndex().filter((e) => e.id !== pin.id),
  ];
  for (const old of index.splice(KEEP)) {
    if (ID.test(old.id)) rmSync(join(PIN_DIR, old.id), { recursive: true, force: true });
  }
  writeFileSync(join(PIN_DIR, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  return dir;
}

/** Liest `pin.json` eines Pins (`latest` oder Kennung). */
export function readPin(id: string): Pin {
  if (id !== "latest" && !ID.test(id)) throw new Error(`Pin „${id}“: Kennung oder latest erwartet`);
  const file = join(PIN_DIR, id, "pin.json");
  if (!existsSync(file)) throw new Error(`Pin „${id}“ gibt es nicht (${file})`);
  return JSON.parse(readFileSync(file, "utf8")) as Pin;
}

/**
 * Middleware für `POST …/__pin` (Vite `dev` und `preview`): nimmt den Pin des Browsers an.
 * Die Server lauschen nur auf localhost; anderes als POST auf diesen Pfad geht weiter.
 */
export function pinMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  if (req.method !== "POST" || !req.url?.split("?")[0]?.endsWith("/__pin")) {
    next();
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (c: Buffer) => {
    size += c.length;
    if (size > MAX_BODY) req.destroy();
    else chunks.push(c);
  });
  req.on("end", () => {
    try {
      const dir = writePin(JSON.parse(Buffer.concat(chunks).toString("utf8")) as PinUpload);
      console.log(`Pin gespeichert: ${dir}`);
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.statusCode = 400;
      res.end(String(e));
    }
  });
}
