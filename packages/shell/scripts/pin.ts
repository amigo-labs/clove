/**
 * Verifikations-Pins ohne Mensch (`docs/verification/pins/README.md`): startet den gebauten
 * Launcher in Chromium (WebGL über SwiftShader) mit `?pin=1`, fährt ein Level über die
 * URL-Optionen (`level`, `seed`, `from`, …) mit Playwrights Uhr tickgenau an — ein
 * Anzeigebild ist ein Tick, wie bei `frames` — und nimmt den Pin über denselben Weg auf wie
 * der Browser eines Menschen (`window.clovePin`).
 *
 *   bun run pin:drive shoot --url='#/dove?level=1&seed=1&from=2100&invincible=1' \
 *       --tick=2250 --x=320 --y=200 --note='was ich prüfe' [--hud=original]
 *       [--scale=integer] [--resolution=hd] [--viewport=1280x720]
 *   bun run pin:drive reshoot [<Kennung>|latest] [--note=…]
 *   bun run pin:drive selftest
 *
 * `reshoot` stellt Spiel, Level, Saat, Tick und Darstellung eines Pins wieder her und
 * schreibt einen neuen Pin mit `parentId` und dem Vergleich zum alten (`comparison`).
 */
import type { Page } from "playwright-core";
import sharp from "sharp";
import { join } from "node:path";
import {
  pinId,
  type Pin,
  type PinApi,
  type PinComparison,
  type PinUpload,
} from "../src/debug/pinTypes";
import { PIN_DIR, readPin, writePin } from "./pinStore";
import { launchBrowser, spawnPreview, waitForPreview } from "./preview";

const PORT = 4178;
const ORIGIN = `http://localhost:${PORT}`;
/** Vorlauf in Ticks, wenn ein Pin ohne URL-Option `level` entstand (Start über das Menü). */
const LEAD = 600;

const [command, ...rest] = process.argv.slice(2);
const arg = (name: string) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const positional = rest.find((a) => !a.startsWith("--"));

interface Shot {
  /** Hash-Route mit Optionen, z. B. `#/dove?level=1&seed=1&from=2100`. */
  readonly url: string;
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  readonly note: string;
  readonly settings: Readonly<Record<string, string | boolean>>;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly parentId?: string;
  readonly reproduction?: "exact" | "approximate";
}

/** Anzeigebilder im Takt `ms` (unter der Uhr von Playwright, die sonst alle 16 ms zeichnet). */
function frameEvery(ms: number): void {
  window.requestAnimationFrame = (cb) =>
    setTimeout(() => cb(performance.now()), ms) as unknown as number;
  window.cancelAnimationFrame = (id) => clearTimeout(id);
}

type PinWindow = Window & { clovePin?: PinApi };

async function shoot(page: Page, shot: Shot): Promise<PinUpload> {
  const ms = shot.url.startsWith("#/dovez") ? 16 : 14;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(
    (s) => localStorage.setItem("clove:settings", JSON.stringify(s)),
    shot.settings,
  );
  await page.clock.install({ time: 0 });
  await page.addInitScript(frameEvery, ms);
  await page.clock.pauseAt(1000);
  const join2 = shot.url.includes("?") ? "&" : "?";
  await page.goto(`${ORIGIN}/${shot.url}${join2}pin=1&nosound=1`);

  const state = () =>
    page.evaluate(async () => (await (window as PinWindow).clovePin?.state()) ?? null);
  // bis das Level tickt, in Bildschritten; Laden und Netz laufen in Echtzeit dazwischen
  let s = await state();
  for (let i = 0; !s; i++) {
    if (i > 3000) throw new Error(`Level startet nicht (${errors.join("; ") || "keine Fehler"})`);
    await page.clock.runFor(ms);
    await page.waitForTimeout(5);
    s = await state();
  }
  if (s.tick > shot.tick) {
    throw new Error(`Das Level beginnt bei Tick ${s.tick}, verlangt ist Tick ${shot.tick}`);
  }
  // ein Bild ist ein Tick; nach jedem Stück nachsehen, ob der Tick noch stimmt
  for (let guard = 0; s.tick < shot.tick; guard++) {
    if (guard > 2000) throw new Error(`Tick ${shot.tick} wird nicht erreicht (Stand ${s.tick})`);
    const n = Math.min(shot.tick - s.tick, 50);
    for (let i = 0; i < n; i++) await page.clock.runFor(ms);
    const next = await state();
    if (!next) throw new Error(`Das Level endet vor Tick ${shot.tick} (zuletzt Tick ${s.tick})`);
    s = next;
  }
  if (s.tick !== shot.tick) throw new Error(`Tick ${s.tick} statt ${shot.tick}`);
  if (errors.length > 0) throw new Error(`Fehler der Seite: ${errors.join("; ")}`);
  return page.evaluate(
    async (request) => {
      const pin = (window as PinWindow).clovePin;
      if (!pin) throw new Error("clovePin fehlt");
      pin.freeze(true);
      return pin.capture(request);
    },
    {
      x: shot.x,
      y: shot.y,
      note: shot.note,
      origin: "agent" as const,
      ...(shot.parentId ? { parentId: shot.parentId } : {}),
      ...(shot.reproduction ? { reproduction: shot.reproduction } : {}),
    },
  );
}

/** Anteil der Pixel, in denen sich zwei gleich große PNGs unterscheiden; sonst `null`. */
async function pixelDiff(a: string, b: Buffer): Promise<number | null> {
  const [x, y] = await Promise.all(
    [sharp(a), sharp(b)].map((i) => i.ensureAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  if (!x || !y || x.info.width !== y.info.width || x.info.height !== y.info.height) return null;
  let differing = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    if (
      x.data[i] !== y.data[i] ||
      x.data[i + 1] !== y.data[i + 1] ||
      x.data[i + 2] !== y.data[i + 2]
    )
      differing++;
  }
  return differing / (x.info.width * x.info.height);
}

/** Der Auftrag, der einen Pin nachstellt: seine URL-Optionen, sonst Level, Saat und Vorlauf. */
function reshotOf(pin: Pin, note: string | undefined): Shot {
  if (pin.level === null || pin.tick === null) {
    throw new Error(`Pin ${pin.id} wurde außerhalb eines Levels gesetzt; nichts nachzustellen`);
  }
  const fromUrl = pin.options["level"] !== undefined;
  const options: Record<string, string> = fromUrl
    ? { ...pin.options }
    : {
        level: pin.level,
        from: String(Math.max(0, pin.tick - LEAD)),
        invincible: "1",
        ...(pin.seed !== null ? { seed: String(pin.seed) } : {}),
      };
  delete options["nosound"];
  return {
    url: `#/${pin.game}?${new URLSearchParams(options).toString()}`,
    tick: pin.tick,
    x: pin.position.x,
    y: pin.position.y,
    note: note ?? `Reshoot of ${pin.id}: ${pin.note}`,
    settings: {
      hud: pin.display.hud,
      scale: pin.display.scale,
      resolution: pin.display.resolution,
      scanlines: pin.display.scanlines,
      motion: pin.display.motion,
      autofire: pin.input.autofire,
      pointer: pin.input.pointer,
    },
    viewport: pin.display.viewport,
    parentId: pin.id,
    reproduction: pin.reproduction,
  };
}

/** Die Objekte in der Nähe als vergleichbarer Text. */
function names(p: Pin): string {
  return p.nearby.map((e) => `${e.kind}#${e.index}@${e.x},${e.y}`).join(" ");
}

async function compare(parent: Pin, upload: PinUpload): Promise<PinComparison> {
  const child = upload.pin;
  const view = upload.files["view.png"];
  return {
    parentId: parent.id,
    sameLevel: parent.level === child.level,
    sameTick: parent.tick === child.tick,
    ...(parent.simHash !== undefined && child.simHash !== undefined
      ? { sameSimHash: parent.simHash === child.simHash }
      : {}),
    sameNearby: names(parent) === names(child),
    pixelsDiffering: view
      ? await pixelDiff(join(PIN_DIR, parent.id, "view.png"), Buffer.from(view, "base64"))
      : null,
  };
}

function report(dir: string, pin: Pin): void {
  console.log(
    `Pin ${pin.id}: ${pin.game} Level ${pin.level}, Tick ${pin.tick}, ${pin.nearby.length} Objekte in der Nähe`,
  );
  console.log(`  ${dir}`);
  if (pin.comparison)
    console.log(`  Vergleich mit ${pin.comparison.parentId}: ${JSON.stringify(pin.comparison)}`);
}

/**
 * Das Pin-Bild (aus dem Canvas selbst gelesen, nicht per Screenshot) hat mehr als eine
 * Farbe — ein WebGL-Canvas ohne erhaltenen Zeichenpuffer läse sich leer.
 */
async function pinPictureColourful(pin: Pin): Promise<boolean> {
  const { data, info } = await sharp(join(PIN_DIR, pin.id, "view.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = info.channels; i < data.length; i += info.channels) {
    for (let k = 0; k < 3; k++) if (data[i + k] !== data[k]) return true;
  }
  return false;
}

async function run(shot: Shot, parent?: Pin): Promise<Pin> {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: shot.viewport });
    const upload = await shoot(page, shot);
    // die Seite läuft unter Playwrights Uhr (1970): Kennung und Zeit kommen von hier
    const now = new Date();
    const pin: Pin = {
      ...upload.pin,
      id: pinId(now),
      createdAt: now.toISOString(),
      ...(parent ? { comparison: await compare(parent, upload) } : {}),
    };
    report(writePin({ pin, files: upload.files }), pin);
    return pin;
  } finally {
    await browser.close();
  }
}

/**
 * Der Weg eines Menschen, in Echtzeit: F2 hält das Level an, ein Klick markiert, die Notiz
 * speichert über den Endpunkt `__pin`, danach läuft das Level weiter. Liefert die Mängel.
 */
async function humanPath(): Promise<string[]> {
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: viewport() });
    await page.goto(`${ORIGIN}/#/dove?level=1&seed=1&invincible=1&from=2100&pin=1&nosound=1`);
    const tick = async () =>
      (await page.evaluate(async () => (await (window as PinWindow).clovePin?.state()) ?? null))
        ?.tick;
    for (let i = 0; (await tick()) === undefined; i++) {
      if (i > 200) return ["Mensch: Level startet nicht"];
      await page.waitForTimeout(100);
    }
    await page.keyboard.press("F2");
    const frozen = await tick();
    await page.waitForTimeout(400);
    if ((await tick()) !== frozen) failures.push("Mensch: F2 hält das Level nicht an");
    const box = await page.locator("canvas").boundingBox();
    if (!box) return ["Mensch: kein Canvas"];
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 4);
    const note = `selftest human ${Date.now()}`;
    await page.locator("textarea").fill(note);
    await page.keyboard.press("Enter");
    let saved: Pin | undefined;
    for (let i = 0; i < 50 && !saved; i++) {
      await page.waitForTimeout(100);
      try {
        const latest = readPin("latest");
        if (latest.note === note) saved = latest;
      } catch {
        // noch kein Pin abgelegt
      }
    }
    if (!saved) failures.push("Mensch: der Pin kommt nicht in docs/verification/pins/latest an");
    else {
      if (saved.origin !== "human") failures.push(`Mensch: origin ${saved.origin}`);
      if (saved.tick !== frozen) failures.push(`Mensch: Tick ${saved.tick} statt ${frozen}`);
      if (saved.position.x !== 320) failures.push(`Mensch: Stelle x = ${saved.position.x}`);
      report(join(PIN_DIR, saved.id), saved);
    }
    await page.waitForTimeout(400);
    const after = await tick();
    if (after === undefined || frozen === undefined || after <= frozen) {
      failures.push("Mensch: nach dem Speichern läuft das Level nicht weiter");
    }
  } finally {
    await browser.close();
  }
  return failures;
}

function viewport(): { width: number; height: number } {
  const m = /^(\d+)x(\d+)$/.exec(arg("viewport") ?? "1280x720");
  if (!m) throw new Error("--viewport=<Breite>x<Höhe>");
  return { width: Number(m[1]), height: Number(m[2]) };
}

function shotFromArgs(): Shot {
  const url = arg("url");
  const tick = Number(arg("tick"));
  if (!url?.startsWith("#/") || !Number.isInteger(tick)) {
    throw new Error("shoot braucht --url='#/<spiel>?level=…' und --tick=<n>");
  }
  const settings: Record<string, string> = {};
  for (const k of ["hud", "scale", "resolution"]) {
    const v = arg(k);
    if (v) settings[k] = v;
  }
  return {
    url,
    tick,
    x: Number(arg("x") ?? 0),
    y: Number(arg("y") ?? 0),
    note: arg("note") ?? "",
    settings,
    viewport: viewport(),
  };
}

const USAGE =
  "Aufruf: bun run pin:drive shoot --url=… --tick=… | reshoot [<Kennung>|latest] | selftest";
if (command !== "shoot" && command !== "reshoot" && command !== "selftest") {
  console.error(USAGE);
  process.exit(2);
}

const server = spawnPreview(PORT);
try {
  await waitForPreview(PORT);
  if (command === "shoot") {
    await run(shotFromArgs());
  } else if (command === "reshoot") {
    const parent = readPin(positional ?? "latest");
    const pin = await run(reshotOf(parent, arg("note")), parent);
    if (parent.reproduction === "approximate") {
      console.log(
        "  Der Ausgangs-Pin ist „approximate“: Schiff und dessen Folgen sind nicht nachgestellt.",
      );
    } else if (pin.comparison?.sameSimHash === false) {
      console.log("  Der Zustand der Simulation weicht vom Ausgangs-Pin ab.");
    }
  } else {
    // Selbsttest: ein Pin je Spiel, nachgestellt; Zustand und Bild müssen sich wiederholen
    const failures: string[] = [];
    for (const shot of [
      { url: "#/dove?level=1&seed=1&invincible=1&from=2100", tick: 2250, x: 320, y: 200 },
      { url: "#/dovez?level=level1-1_skyfight&invincible=1&from=300", tick: 450, x: 620, y: 190 },
    ]) {
      const first = await run({ ...shot, note: "selftest", settings: {}, viewport: viewport() });
      const again = await run(reshotOf(first, undefined), first);
      const c = again.comparison;
      if (!c || !c.sameLevel || !c.sameTick || c.sameSimHash === false || !c.sameNearby) {
        failures.push(`${shot.url}: Zustand nicht wiederholt (${JSON.stringify(c)})`);
      }
      if (c?.pixelsDiffering !== 0)
        failures.push(`${shot.url}: Bild weicht ab (${c?.pixelsDiffering})`);
      if (first.nearby.length === 0) failures.push(`${shot.url}: keine Objekte in der Nähe`);
      if (!(await pinPictureColourful(first))) failures.push(`${shot.url}: Pin-Bild ist leer`);
    }
    failures.push(...(await humanPath()));
    if (failures.length > 0) {
      console.error(failures.join("\n"));
      process.exitCode = 1;
    } else console.log("Selbsttest bestanden.");
  }
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exitCode = 1;
} finally {
  server.kill();
}
