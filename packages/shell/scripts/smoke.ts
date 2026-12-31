/**
 * Browser-Smoke-Test: startet den gebauten Launcher per `vite preview` und prüft
 * in Chromium (WebGL über SwiftShader):
 * 1. DOVE startet aus kaltem Cache fehlerfrei und rendert, die DoveZ-Asset-
 *    Ansicht zeigt Sprites, die Level-Ansicht zeichnet Routen und Schüsse,
 *    Titelmenü, Optionen (mit den Seiten der Shell) und Pause (mit
 *    Tastenübersicht) erscheinen als HTML; mit der Vorlage „WASD“ nennt das
 *    Tutorial die neue Feuertaste und die Pause zeigt die neue Belegung,
 * 2. Launcher (Pfeiltasten, Tastenübersicht der gewählten Karte) und
 *    Einstellungen (Sprachwechsel, Tastenbelegung) funktionieren,
 * 3. nach „Spieldaten installieren“ startet DOVE bei beendetem Server
 *    vollständig aus dem Service-Worker-Cache,
 * 4. Beide Spiele auf three.js (`docs/specs/dove-threejs-renderer.md`,
 *    `dovez-threejs-renderer.md`): der Launcher lädt three.js nicht mit, jedes Spiel gibt
 *    beim Verlassen seinen WebGL-Kontext frei und startet danach wieder, ohne WebGL2
 *    erscheint ein Hinweis in der Sprache des Spiels statt des Spiels,
 * 5. 2,5D-Licht (`docs/specs/dove-25d-lighting.md`): der echte beleuchtete Shader zeichnet
 *    jede Form so hell, wie `shapeFactor` es rechnet (Szene `three-kit/scripts/lightScene.ts`).
 * Aufruf: `bun run smoke` (baut vorher mit Vite).
 */
import type { Browser, Page, Response } from "playwright-core";
import sharp from "sharp";
import { launchBrowser, spawnPreview, waitForPreview } from "./preview";

const PORT = 4173;
const ORIGIN = `http://localhost:${PORT}`;
const server = spawnPreview(PORT);

/** Anteil der Pixel im Rechteck, die nicht (fast) schwarz sind. */
async function litShare(png: Buffer, x: number, y: number, w: number, h: number): Promise<number> {
  const { data, info } = await sharp(png)
    .extract({ left: x, top: y, width: w, height: h })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let lit = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if ((data[i] as number) + (data[i + 1] as number) + (data[i + 2] as number) > 60) lit++;
  }
  return lit / (w * h);
}

/** Mehr als eine Farbe im Bild? */
async function colourful(png: Buffer): Promise<boolean> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  for (let i = info.channels; i < data.length; i += info.channels) {
    for (let k = 0; k < 3; k++) if (data[i + k] !== data[k]) return true;
  }
  return false;
}

/**
 * Das Level ist zu sehen (Definition der Spec): zwei Bilder des Canvas im Abstand
 * von 500 ms, jedes mit mehr als einer Farbe und voneinander verschieden — das Level
 * scrollt und feuert von selbst. Versucht es bis zu `timeout` ms lang.
 */
async function levelShown(page: Page, timeout = 15_000): Promise<boolean> {
  const shot = async () => {
    const box = await page.locator("canvas").boundingBox();
    return box ? page.screenshot({ clip: box }) : undefined;
  };
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const a = await shot();
    await page.waitForTimeout(500);
    const b = await shot();
    if (a && b && Buffer.compare(a, b) !== 0 && (await colourful(a)) && (await colourful(b)))
      return true;
  }
  return false;
}

const DOVE_LEVEL = "#/dove?level=1&seed=1&invincible=1&from=2100";
/** Das Level der DoveZ-Spec (`dovez-threejs-renderer`, „Level is shown“). */
const DOVEZ_LEVEL = "#/dovez?level=level1-1_skyfight&invincible=1&from=300";

const failures: string[] = [];

/** Spielkarte im Launcher bzw. Eintrag eines HTML-Menüs. */
const card = (id: string) => `.ui-item[data-id="#/${id}"]`;
const item = (id: string) => `.ui-screen[data-kind=menu] .ui-item[data-id="${id}"]`;
/** Aktion eines Formulars (Einstellungen, Optionen). */
const action = (id: string) => `.ui-screen[data-kind=form] .ui-item[data-id="${id}"]`;

/** Fehler der Seite sammeln; `requestfailed` nur, solange das Netz da sein soll. */
/**
 * Gestreamte Medien (Musik, Tonspuren): Chromium bricht eigene Anfragen ab und
 * wechselt auf Range-Anfragen; das ist kein Fehler. Jeder andere Fehlschlag zählt:
 * eine Tonspur, die der Service Worker nicht ausliefert, bleibt stumm.
 */
function media(url: string): boolean {
  return url.endsWith(".ogg");
}

function watch(page: Page, label: string): void {
  page.on("pageerror", (e) => failures.push(`${label} pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !media(m.location().url))
      failures.push(`${label} console: ${m.text()} (${m.location().url})`);
  });
  page.on("requestfailed", (r) => {
    const aborted = r.failure()?.errorText === "net::ERR_ABORTED";
    if (!(media(r.url()) && aborted))
      failures.push(`${label} request: ${r.url()} (${r.failure()?.errorText})`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) failures.push(`${label} HTTP ${r.status()}: ${r.url()}`);
  });
}

/**
 * Pause als HTML: das Pausemenü der Shell erscheint mit Tastenübersicht und verschwindet
 * beim Weiterspielen. Esc bleibt gehalten, bis die Pause da ist (die Spiele fragen den
 * Tastenzustand pro Tick ab, auf langsamen Rechnern ist ein Tick länger als ein
 * Tippen); weiter geht es mit Enter auf dem vorgewählten „Weiter“.
 */
async function checkPauseControls(page: Page, label: string): Promise<void> {
  const pause = ".ui-screen[data-kind=menu]";
  const hold = async (key: string, until: () => Promise<unknown>) => {
    await page.keyboard.down(key);
    try {
      await until();
    } catch {
      // gemeldet wird unten am Ergebnis
    }
    await page.keyboard.up(key);
    await page.waitForTimeout(500);
  };
  await hold("Escape", () => page.waitForSelector(pause, { timeout: 10_000 }));
  const rows = await page.locator(`${pause} .ui-controls tbody tr`).count();
  await page.keyboard.press("Enter");
  await page.waitForSelector(pause, { state: "detached", timeout: 10_000 }).catch(() => undefined);
  const after = await page.locator(pause).count();
  console.log(`${label}: Pausemenü mit Tastenübersicht (${rows} Zeilen)`);
  if (rows < 10) failures.push(`${label}: Tastenübersicht fehlt in der Pause (${rows} Zeilen)`);
  if (after !== 0) failures.push(`${label}: Pausemenü bleibt nach „Weiter“ stehen`);
}

/**
 * DOVE-Titelmenü als HTML: sechs Einträge; die Optionen sind eine Seite mit den
 * Spielregeln und den Seiten der Shell als Aktionen, die Tastenbelegung öffnet
 * den gemeinsamen Editor; Esc führt zurück bis zum Titel.
 */
async function checkDoveMenus(page: Page, label: string): Promise<void> {
  await page.goto(`${ORIGIN}/#/dove?nointro=1&nosound`);
  await page.waitForSelector("body[data-game=dove]", { timeout: 30_000 });
  const title = ".ui-screen[data-kind=menu] .ui-item";
  await page.waitForSelector(title, { timeout: 30_000 });
  const items = await page.locator(title).count();
  await page.click(`${title}[data-id="4"]`);
  const options = await page.waitForSelector(action("keys"), { timeout: 10_000 }).catch(() => null);
  const form = await page
    .waitForSelector('.ui-screen[data-kind=form] [data-field="enemyShots"]', { timeout: 10_000 })
    .catch(() => null);
  await page.click(action("keys")).catch(() => undefined);
  const keys = await page
    .waitForSelector(".ui-screen[data-kind=form] .ui-key", { timeout: 10_000 })
    .catch(() => null);
  await page.keyboard.press("Escape");
  await page.waitForSelector(action("save"), { timeout: 10_000 }).catch(() => null);
  await page.keyboard.press("Escape");
  const back = await page
    .waitForSelector(`${title}[data-id="0"]`, { timeout: 10_000 })
    .catch(() => null);
  console.log(
    `${label}: Titelmenü mit ${items} Einträgen, Optionen ${options && form ? "ok" : "fehlen"}, Tastenbelegung ${keys ? "ok" : "fehlt"}`,
  );
  if (items !== 6) failures.push(`${label}: Titelmenü hat ${items} statt 6 Einträge`);
  if (!options || !form) failures.push(`${label}: Optionen bzw. Spielregeln öffnen nicht`);
  if (!keys) failures.push(`${label}: Tastenbelegung öffnet nicht aus den Optionen`);
  if (!back) failures.push(`${label}: Esc führt nicht zum Titel zurück`);
}

/**
 * Vorlage „WASD + rechte Hand“: J bestätigt Get Ready, das Tutorial nennt J als
 * Feuertaste (HTML-Einblendung), die Pause zeigt W für „Hoch“.
 */
async function checkWasd(page: Page, label: string): Promise<void> {
  await page.addInitScript(() =>
    localStorage.setItem(
      "clove:settings",
      JSON.stringify({ keybindings: { dove: { preset: "wasd" } } }),
    ),
  );
  await page.goto(`${ORIGIN}/#/dove?level=0&nosound`);
  await page.waitForSelector("body[data-game=dove]", { timeout: 30_000 });
  await page.waitForSelector(".ui-screen[data-kind=notice]", { timeout: 30_000 }).catch(() => null);
  await page.keyboard.press("KeyJ");
  const fire = await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".hud-messages .hud-message")].some((m) =>
          / J[!.]/.test(m.textContent ?? ""),
        ),
      undefined,
      { timeout: 20_000 },
    )
    .catch(() => null);
  await page.keyboard.down("Escape");
  await page.waitForSelector(".ui-screen[data-kind=menu]", { timeout: 10_000 }).catch(() => null);
  await page.keyboard.up("Escape");
  const up = await page
    .locator(".ui-controls tbody tr")
    .first()
    .locator("kbd")
    .first()
    .textContent()
    .catch(() => null);
  console.log(`${label}: Tutorial nennt J ${fire ? "ja" : "nein"}, Pause „Hoch“ = ${up}`);
  if (!fire) failures.push(`${label}: Tutorial nennt die belegte Feuertaste nicht`);
  if (up !== "W") failures.push(`${label}: Pause zeigt nicht die WASD-Belegung (${up})`);
}

/** DOVE Level 1 ab Tick 2100 direkt starten und prüfen, dass HUD und Spielfeld rendern. */
async function playDove(page: Page, label: string): Promise<void> {
  await page.goto(`${ORIGIN}/${DOVE_LEVEL}`);
  await page.waitForSelector("body[data-game]", { timeout: 30_000 });
  const state = await page.getAttribute("body", "data-game");
  if (state !== "dove") {
    failures.push(`${label}: Boot fehlgeschlagen: ${await page.textContent("#error")}`);
    return;
  }
  await page.keyboard.down("KeyS");
  await page.waitForTimeout(3000);
  const png = await page.screenshot();
  await page.keyboard.up("KeyS");

  // Vorgabe: HTML-HUD der Shell, der Canvas zeigt nur das Spielfeld (640 × 410, zentriert).
  const hud = await page.textContent(".hud:not([hidden]) .hud-score");
  const top = await page.evaluate(() => document.querySelector("canvas")?.offsetTop ?? 0);
  const field = await litShare(png, 0, top, 640, 410);
  console.log(`${label}: HUD „${hud}“, Spielfeld ${(field * 100).toFixed(1)} % hell`);
  if (!hud?.match(/\d/)) failures.push(`${label}: HTML-HUD fehlt`);
  if (field < 0.05) failures.push(`${label}: Spielfeld leer (${(field * 100).toFixed(1)} %)`);
  if (!(await levelShown(page))) failures.push(`${label}: Level nicht zu sehen`);
  await checkPauseControls(page, label);
}

/** Original-HUD (Einstellung): die Konsole (konsole.spr) ist opak und hell. */
async function playDoveOriginalHud(page: Page, label: string): Promise<void> {
  await page.addInitScript(() =>
    localStorage.setItem("clove:settings", JSON.stringify({ hud: "original" })),
  );
  await page.goto(`${ORIGIN}/#/dove?level=1&seed=1&invincible=1&from=2100`);
  await page.waitForSelector("body[data-game=dove]", { timeout: 30_000 });
  await page.waitForTimeout(2000);
  const png = await page.screenshot();
  const hud = await litShare(png, 0, 410, 640, 70);
  console.log(`${label}: Original-HUD ${(hud * 100).toFixed(1)} % hell`);
  if (hud < 0.9)
    failures.push(`${label}: Original-HUD nicht gerendert (${(hud * 100).toFixed(1)} %)`);
}

/**
 * Ein Spiel verlassen gibt den WebGL-Kontext frei (der alte Canvas meldet ihn verloren),
 * und das Spiel startet danach fünfmal hintereinander wieder bis ins Level `level`.
 */
async function checkLeaveAndReturn(
  page: Page,
  label: string,
  game: "dove" | "dovez",
  level: string,
): Promise<void> {
  type Kept = { kept?: HTMLCanvasElement | null };
  await page.goto(`${ORIGIN}/${level}`);
  await page.waitForSelector(`body[data-game=${game}]`, { timeout: 30_000 });
  if (!(await levelShown(page))) failures.push(`${label}: Level nicht zu sehen`);
  for (let round = 1; round <= 5; round++) {
    await page.evaluate(() => {
      (window as Kept).kept = document.querySelector("canvas");
      location.hash = "#/";
    });
    await page.waitForSelector(card(game), { timeout: 10_000 });
    const lost = await page.evaluate(() => {
      const gl = (window as Kept).kept?.getContext("webgl2") as WebGL2RenderingContext | null;
      return gl?.isContextLost() ?? false;
    });
    if (!lost) failures.push(`${label} ${round}: WebGL-Kontext nach dem Verlassen nicht frei`);
    await page.evaluate((hash) => (location.hash = hash), level);
    await page.waitForSelector(`body[data-game=${game}]`, { timeout: 30_000 });
    if (!(await levelShown(page))) failures.push(`${label} ${round}: Level nicht zu sehen`);
  }
  console.log(`${label}: fünfmal verlassen und wieder geöffnet`);
}

/**
 * Ein Spiel verlassen, solange es noch lädt: der Ladehinweis darf danach nicht mehr auf
 * Esc hören (er führte sonst aus der nächsten Seite zurück zum Launcher).
 */
async function checkLeaveWhileLoading(page: Page): Promise<void> {
  await page.route("**/dovez/manifest.json", async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await r.continue().catch(() => undefined);
  });
  await page.goto(`${ORIGIN}/#/dovez`);
  await page.waitForSelector(".ui-screen[data-kind=notice]");
  await page.evaluate(() => (location.hash = "#/settings"));
  await page.waitForSelector(action("saves"));
  await page.click(action("saves"));
  await page.waitForSelector(item("export"));
  // Esc schließt die Spielstände, der alte Ladehinweis darf nicht mitreden
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  const hash = await page.evaluate(() => location.hash);
  console.log(`laden-verlassen: nach Esc auf ${hash}`);
  if (hash !== "#/settings") failures.push(`laden-verlassen: Esc führt nach ${hash}`);
}

/**
 * Ohne WebGL2: das Spiel zeigt einen Hinweis statt des Spiels, der `expect` enthält (die
 * Sprache des Spiels), jede Taste führt zum Launcher.
 */
async function checkWithoutWebgl2(
  page: Page,
  label: string,
  game: "dove" | "dovez",
  url: string,
  expect: string,
): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      return type === "webgl2"
        ? null
        : (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto(`${ORIGIN}/${url}`);
  const notice = await page
    // der Ladebildschirm der Shell ist ebenfalls ein Hinweis: auf den Text warten
    .waitForSelector(".ui-screen[data-kind=notice]:has-text('WebGL 2')", { timeout: 30_000 })
    .catch(() => null);
  const text = (await notice?.textContent()) ?? "";
  console.log(`${label}: „${text.slice(0, 60)}…“`);
  if (!text.includes("WebGL 2") || !text.includes(expect))
    failures.push(`${label}: kein Hinweis auf WebGL 2 mit „${expect}“ (${text})`);
  await page.keyboard.press("Enter");
  const back = await page.waitForSelector(card(game), { timeout: 10_000 }).catch(() => null);
  if (!back) failures.push(`${label}: nicht zurück im Launcher`);
}

/**
 * Mosaik-Kachel aus dem Canvas (`dovez-threejs-renderer` AC-10): Die Pause im Level legt
 * eine Momentaufnahme des Spielbilds als Kachel ab (`loading/<n>`); sie ist ein Bild mit
 * mehr als einer Farbe und nicht fast schwarz.
 */
async function checkDoveZMosaic(page: Page, label: string): Promise<void> {
  await page.goto(`${ORIGIN}/${DOVEZ_LEVEL}`);
  await page.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  if (!(await levelShown(page))) failures.push(`${label}: Level nicht zu sehen`);
  // Esc halten, bis die Pause erscheint (ein Tastendruck kann kürzer als ein Tick sein)
  await page.keyboard.down("Escape");
  const pause = await page.waitForSelector(".ui-screen", { timeout: 10_000 }).catch(() => null);
  await page.keyboard.up("Escape");
  if (!pause) failures.push(`${label}: keine Pause`);
  const tile = await page
    .waitForFunction(
      () =>
        Object.keys(localStorage)
          .filter((k) => /^clove:dovez:loading\/\d+$/.test(k))
          .map((k) => localStorage.getItem(k))
          .find((v) => v?.startsWith("data:image")) ?? false,
      null,
      { timeout: 10_000 },
    )
    .then((h) => h.jsonValue() as Promise<string>)
    .catch(() => undefined);
  if (!tile) {
    failures.push(`${label}: keine Mosaik-Kachel abgelegt`);
    return;
  }
  const png = Buffer.from(
    await sharp(Buffer.from(tile.slice(tile.indexOf(",") + 1), "base64"))
      .png()
      .toBuffer(),
  );
  const lit = await litShare(png, 0, 0, 200, 150);
  console.log(`${label}: Kachel ${(lit * 100).toFixed(1)} % hell`);
  if (!(await colourful(png)) || lit < 0.05) failures.push(`${label}: Kachel ohne Bild`);
}

/** Messwerte der Lichtszene (`packages/three-kit/scripts/lightScene.ts`). */
interface LightPass {
  readonly maxError: number;
  readonly mean: Record<string, number>;
  readonly sphereBrightest: { readonly x: number; readonly y: number };
}

/** Mittlerer Rotwert des Rechtecks `k` (NaN, wenn es fehlt). */
function meanOf(p: LightPass, k: string): number {
  return p.mean[k] ?? Number.NaN;
}

/**
 * 2,5D-Licht im Browser: der Shader stimmt mit `shapeFactor` überein (höchstens 2/255),
 * zum Schlüssellicht geneigte Kanten heller, Kugel mit Glanz oben links, Körper bis 30 %
 * dunkel, Explosion je näher desto heller, unbeleuchtet unverändert.
 */
async function checkLighting(browser: Browser): Promise<void> {
  const built = await Bun.build({
    entrypoints: [new URL("../../three-kit/scripts/lightScene.ts", import.meta.url).pathname],
    target: "browser",
    format: "iife",
  });
  const js = await built.outputs[0]?.text();
  if (!built.success || !js) {
    failures.push(`licht: Szene nicht gebaut: ${built.logs.join("; ")}`);
    return;
  }
  const page = await browser.newPage();
  watch(page, "licht");
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ content: js });
  const scene = await page.evaluate(
    () => (window as { lightScene?: { dark: LightPass; lit: LightPass; gray: number } }).lightScene,
  );
  await page.close();
  if (!scene) {
    failures.push("licht: Szene lieferte kein Ergebnis");
    return;
  }
  const { dark, lit, gray } = scene;
  const checks: [string, boolean][] = [
    [
      `Shader = shapeFactor (${dark.maxError.toFixed(2)}, ${lit.maxError.toFixed(2)})`,
      dark.maxError <= 2 && lit.maxError <= 2,
    ],
    [
      "Relief: zum Licht heller, vom Licht dunkler",
      meanOf(dark, "zumLicht") > meanOf(dark, "flachNah") &&
        meanOf(dark, "flachNah") > meanOf(dark, "vomLicht"),
    ],
    ["flache Fläche ohne Punktlicht unverändert", meanOf(dark, "flachNah") === gray],
    [
      "Kugel: hellster Pixel oben links",
      dark.sphereBrightest.x < 0.5 && dark.sphereBrightest.y < 0.5,
    ],
    [
      "Körper: zum Licht heller als Relief, abgewandt bis 30 %",
      meanOf(dark, "koerperZu") > meanOf(dark, "zumLicht") &&
        meanOf(dark, "koerperWeg") <= gray * 0.31,
    ],
    [
      "Explosion hellt auf, je näher desto mehr",
      meanOf(lit, "flachNah") - meanOf(dark, "flachNah") >
        meanOf(lit, "zumLicht") - meanOf(dark, "zumLicht") &&
        meanOf(lit, "zumLicht") > meanOf(dark, "zumLicht"),
    ],
    [
      "außerhalb der Reichweite keine Aufhellung",
      meanOf(lit, "flachFern") === meanOf(dark, "flachFern"),
    ],
    [
      "unbeleuchtet bleibt unverändert",
      meanOf(dark, "unbeleuchtet") === gray && meanOf(lit, "unbeleuchtet") === gray,
    ],
  ];
  for (const [name, ok] of checks) if (!ok) failures.push(`licht: ${name}`);
  console.log(`licht: ${checks.filter(([, ok]) => ok).length} / ${checks.length} Prüfungen`);
}

/** DoveZ-Hauptmenü ohne Logos als HTML: mindestens „Neu“, „Laden“, „Optionen“, „Exit“. */
async function playDoveZMenu(page: Page, label: string): Promise<number> {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(`${ORIGIN}/#/dovez?nointro=1`);
  await page.waitForSelector("body[data-game=dovez]", { timeout: 60_000 });
  const entry = ".ui-screen[data-kind=menu] .ui-item";
  await page.waitForSelector(entry, { timeout: 60_000 }).catch(() => undefined);
  const items = await page.locator(entry).count();
  console.log(`${label}: Hauptmenü mit ${items} Einträgen`);
  if (items < 4) failures.push(`${label}: Hauptmenü nicht gezeigt (${items} Einträge)`);
  return items;
}

/**
 * Bedienung der HTML-Bildschirme, die nur ein Browser zeigt: Zeiger auf Reglern und
 * Pfeilen, Strg als belegte Taste, höchstens ein Tastenfeld in Aufnahme, Ziffernblock im
 * Namensfeld, die Seite „Darstellung“ im Spiel zeigt den neuen Wert.
 */
async function checkInputs(page: Page, label: string): Promise<void> {
  const value = (id: string) => page.locator(`[data-field="${id}"] .ui-value`).innerText();
  const expect = (what: string, got: string, ok: boolean) => {
    if (!ok) failures.push(`${label}: ${what} (${got.replaceAll("\n", " ")})`);
  };
  await page.goto(`${ORIGIN}/#/settings`);
  const meter = page.locator('[data-field="music"] meter');
  const box = await meter.boundingBox();
  if (!box) throw new Error(`${label}: kein Regler`);
  await meter.click({ position: { x: box.width / 2, y: 4 } });
  expect("Klick auf die Reglermitte", await value("music"), (await value("music")).includes("50"));
  await page.mouse.move(box.x + box.width / 2, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 4, { steps: 4 });
  await page.mouse.up();
  expect("Regler nach links gezogen", await value("music"), /(^|\s)0 %/.test(await value("music")));
  await page.locator('[data-field="graphics"] .ui-arrow').first().click();
  expect("◀ geht zurück", await value("graphics"), (await value("graphics")).includes("high"));
  await page.locator(action("keys:dove")).click();
  await page.locator('[data-field="key:faster"] .ui-label').click();
  await page.locator('[data-field="key:swap"] .ui-label').click();
  const capturing = await page.locator("[data-capture]").count();
  expect("ein Feld in Aufnahme", String(capturing), capturing === 1);
  await page.keyboard.press("ControlLeft");
  expect("Strg belegt", await value("key:swap"), (await value("key:swap")).includes("Ctrl"));

  await page.goto(`${ORIGIN}/#/dove?screen=highscore&nosound`);
  // Ziffern liefert Playwright auf dem Nummernblock nur mit Umschalt (sonst Pfeile)
  const name = page.locator(".ui-text");
  await name.waitFor();
  for (const k of ["KeyA", "Shift+Numpad8", "Shift+Numpad2", "Shift+Numpad4"])
    await page.keyboard.press(k);
  const typed = (await name.count()) > 0 ? await name.inputValue() : "—";
  expect("Ziffernblock im Namen", typed, typed === "a824");

  await page.goto(`${ORIGIN}/#/dove?screen=options&nosound`);
  await page.locator(action("display")).click();
  await page.locator('[data-field="scanlines"]').click();
  expect("Rasterlinien an", await value("scanlines"), (await value("scanlines")).includes("on"));
  console.log(`${label}: Regler, Pfeile, Tastenaufnahme, Namensfeld und Darstellung bedient`);
}

/**
 * Pause mit gehaltenem Start (Pad) bzw. ⏸ (Touch): sie bleibt offen, bis eine neue Taste
 * kommt, und öffnet sich auch beim zweiten Mal.
 */
async function checkHeldPause(browser: Browser, how: "pad" | "touch"): Promise<void> {
  const label = `pause-${how}`;
  const context = await browser.newContext({
    viewport: { width: 800, height: 400 },
    ...(how === "touch" ? { hasTouch: true, isMobile: true } : {}),
  });
  const page = await context.newPage();
  watch(page, label);
  await page.addInitScript(() => {
    const pressed = new Set<number>();
    Object.assign(window, { padPressed: pressed });
    const buttons = () => Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.has(i) }));
    navigator.getGamepads = () =>
      [{ mapping: "standard", id: "test", axes: [0, 0], buttons: buttons() }] as never;
  });
  await page.goto(`${ORIGIN}/${DOVE_LEVEL}`);
  await page.waitForSelector(".hud:not([hidden])", { timeout: 60_000 });
  const pad = (button: number, down: boolean) =>
    page.evaluate(
      ([b, d]) => {
        const p = (window as unknown as { padPressed: Set<number> }).padPressed;
        if (d) p.add(b as number);
        else p.delete(b as number);
      },
      [button, down] as const,
    );
  const cdp = await context.newCDPSession(page);
  const key = await page.locator(".touch-key.back").boundingBox();
  const hold = async (down: boolean) => {
    if (how === "pad") return pad(9, down);
    const points = down && key ? [{ x: key.x + key.width / 2, y: key.y + key.height / 2 }] : [];
    await cdp.send("Input.dispatchTouchEvent", {
      type: down ? "touchStart" : "touchEnd",
      touchPoints: points,
    });
  };
  const pause = page.locator(".ui-screen[data-kind=menu]");
  for (const round of [1, 2]) {
    await hold(true);
    await pause.waitFor({ timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    const open = await pause.count();
    await hold(false);
    if (open !== 1) failures.push(`${label}: Pause schließt sich von selbst (Runde ${round})`);
    else {
      const resume = pause.locator('.ui-item[data-id="resume"]');
      // ein Mausklick blendete die Touch-Tasten aus
      await (how === "touch" ? resume.tap() : resume.click());
    }
    await pause.waitFor({ state: "detached", timeout: 10_000 });
    await page.waitForTimeout(300);
  }
  console.log(`${label}: zweimal mit gehaltener Taste geöffnet`);
  await context.close();
}

/**
 * Telefon im Hochformat (Touch ist die erste Eingabe): der Launcher erklärt die
 * Touch-Steuerung, die Tastenübersicht läuft nicht aus der Karte, Einträge sind
 * mindestens 44 CSS-Pixel hoch; im Level stehen die Touch-Tasten von Anfang an da,
 * unter dem HUD, und der freie Rand rät zum Querformat. Mit `#/?debug` zeigt der
 * Launcher die Debug-Ansichten.
 */
async function checkPhone(browser: Browser): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  watch(page, "telefon");
  await page.goto(`${ORIGIN}/#/?debug`);
  await page.waitForSelector(card("dove"));
  const launcher = await page.evaluate(() => {
    const aside = document.querySelector(".ui-aside");
    const heights = [...document.querySelectorAll(".ui-item")].map(
      (e) => e.getBoundingClientRect().height,
    );
    return {
      touch: document.querySelector(".controls-touch")?.textContent ?? "",
      overflow: aside ? aside.scrollWidth - aside.clientWidth : -1,
      lowest: Math.min(...heights),
      debug: document.querySelectorAll('.ui-item[data-id*="/debug/"]').length,
    };
  });
  console.log(
    `telefon: Touch-Hinweis ${launcher.touch ? "ja" : "nein"}, Übersicht ${launcher.overflow} px zu breit, Einträge ab ${launcher.lowest} px, ${launcher.debug} Debug-Einträge`,
  );
  if (!launcher.touch) failures.push("telefon: Launcher erklärt die Touch-Steuerung nicht");
  if (launcher.overflow !== 0)
    failures.push(`telefon: Tastenübersicht läuft ${launcher.overflow} px aus der Karte`);
  if (launcher.lowest < 44) failures.push(`telefon: Eintrag nur ${launcher.lowest} px hoch`);
  if (launcher.debug !== 2) failures.push(`telefon: ${launcher.debug} Debug-Einträge mit ?debug`);

  await page.goto(`${ORIGIN}/#/dove?level=1&seed=1&invincible=1&from=600`);
  await page.waitForFunction(() => /\d/.test(document.querySelector(".hud")?.textContent ?? ""), {
    timeout: 60_000,
  });
  const level = await page.evaluate(() => {
    const keys = [...document.querySelectorAll(".touch-key, .touch-stick")]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0);
    const hint = document.querySelector(".rotate-hint");
    return {
      keys: keys.length,
      keysTop: Math.min(...keys.map((r) => r.top)),
      hudBottom: document.querySelector(".hud-bar")?.getBoundingClientRect().bottom ?? -1,
      hint: hint ? getComputedStyle(hint).display !== "none" : false,
      fullscreen:
        document.querySelector(".overlay .fullscreen")?.getBoundingClientRect().height ?? 44,
    };
  });
  console.log(
    `telefon: ${level.keys} Touch-Elemente ab y ${level.keysTop}, HUD bis ${level.hudBottom}, Dreh-Hinweis ${level.hint ? "ja" : "nein"}`,
  );
  if (level.keys !== 6)
    failures.push(
      `telefon: ${level.keys} statt 6 Touch-Elemente (Joystick und fünf Tasten) vor der ersten Berührung`,
    );
  if (level.keysTop < level.hudBottom) failures.push("telefon: Touch-Tasten liegen über dem HUD");
  if (!level.hint) failures.push("telefon: Hinweis aufs Querformat fehlt");
  if (level.fullscreen < 44)
    failures.push(`telefon: Vollbild-Knopf nur ${level.fullscreen} px hoch`);

  // Joystick: der Knopf folgt dem Daumen und springt beim Loslassen in die Mitte
  const cdp = await context.newCDPSession(page);
  const box = await page.locator(".touch-stick").boundingBox();
  const knob = () =>
    page.evaluate(() => {
      const r = document.querySelector(".touch-knob")?.getBoundingClientRect();
      const s = document.querySelector(".touch-stick")?.getBoundingClientRect();
      return r && s ? Math.round(r.left + r.width / 2 - s.left - s.width / 2) : NaN;
    });
  const thumb = (type: "touchStart" | "touchMove" | "touchEnd", dx = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd" || !box
          ? []
          : [{ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 }],
    });
  await thumb("touchStart");
  await thumb("touchMove", 40);
  const held = await knob();
  await thumb("touchEnd");
  const released = await knob();
  console.log(`telefon: Joystick-Knopf gehalten bei ${held} px, danach ${released} px`);
  if (held !== 40 || released !== 0)
    failures.push(`telefon: Joystick-Knopf bei ${held} px (soll 40), danach ${released} px`);
  await context.close();
}

try {
  await waitForPreview(PORT);
  const browser = await launchBrowser();

  // 1. Kalter Start ohne Cache direkt ins Spiel
  const cold = await browser.newPage({ viewport: { width: 640, height: 480 } });
  watch(cold, "kalt");
  await playDove(cold, "kalt");
  await checkDoveMenus(cold, "dove-menü");
  await cold.close();

  const inputs = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  watch(inputs, "bedienung");
  await checkInputs(inputs, "bedienung");
  await inputs.close();
  await checkHeldPause(browser, "pad");
  await checkHeldPause(browser, "touch");

  // 1a00. DOVE verlassen und wieder öffnen; ohne WebGL2 ein Hinweis
  const leave = await browser.newPage({ viewport: { width: 640, height: 480 } });
  watch(leave, "verlassen");
  await checkLeaveAndReturn(leave, "verlassen", "dove", DOVE_LEVEL);
  await checkLeaveAndReturn(leave, "dovez-verlassen", "dovez", DOVEZ_LEVEL);
  await leave.close();
  const slow = await browser.newPage({ viewport: { width: 640, height: 480 } });
  await checkLeaveWhileLoading(slow);
  await slow.close();
  const tilePage = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(tilePage, "dovez-mosaik");
  await checkDoveZMosaic(tilePage, "dovez-mosaik");
  await tilePage.close();
  for (const [game, url, expect] of [
    ["dove", DOVE_LEVEL, "DOVE cannot start"],
    ["dovez", `${DOVEZ_LEVEL}&lang=de`, "DoveZ startet nicht"],
    ["dovez", `${DOVEZ_LEVEL}&lang=en`, "DoveZ cannot start"],
    ["dovez", `${DOVEZ_LEVEL}&lang=ru`, "DoveZ не запускается"],
  ] as const) {
    const noGl = await browser.newPage({ viewport: { width: 640, height: 480 } });
    const label = `ohne-webgl2 ${game} ${url.slice(-7)}`;
    watch(noGl, label);
    await checkWithoutWebgl2(noGl, label, game, url, expect);
    await noGl.close();
  }
  await checkLighting(browser);

  // 1a0. Tastenbelegung „WASD + rechte Hand“
  const wasd = await browser.newPage({ viewport: { width: 640, height: 480 } });
  watch(wasd, "wasd");
  await checkWasd(wasd, "wasd");
  await wasd.close();

  // 1a. Original-HUD per Einstellung
  const original = await browser.newPage({ viewport: { width: 640, height: 480 } });
  watch(original, "original-hud");
  await playDoveOriginalHud(original, "original-hud");
  await original.close();

  // 1b. DoveZ-Asset-Ansicht: erster Atlas mit Konturen, dann Wechsel zum nächsten
  const assets = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(assets, "dovez-assets");
  await assets.goto(`${ORIGIN}/#/dovez/debug/assets`);
  await assets.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  await assets.waitForTimeout(1500);
  const first = await assets.screenshot();
  // gehalten, nicht getippt: die Ansicht fragt den Tastenzustand einmal pro Frame ab
  await assets.keyboard.down("ArrowRight");
  await assets.waitForTimeout(100);
  await assets.keyboard.up("ArrowRight");
  await assets.waitForTimeout(1500);
  const second = await assets.screenshot();
  const sprites = await litShare(first, 0, 44, 800, 556);
  const next = await litShare(second, 0, 44, 800, 556);
  console.log(`dovez-assets: ${(sprites * 100).toFixed(1)} % / ${(next * 100).toFixed(1)} % hell`);
  if (sprites < 0.05 || next < 0.05) failures.push("dovez-assets: keine Sprites gerendert");
  if (Buffer.compare(first, second) === 0) failures.push("dovez-assets: Atlaswechsel ohne Wirkung");
  if (process.env["SMOKE_SHOTS"]) {
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-assets-1.png`, first);
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-assets-2.png`, second);
  }
  await assets.close();

  // 1b2. DoveZ spielen: Skyfight ab Tick 300, unverwundbar, feuern
  const game = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(game, "dovez-game");
  await game.goto(`${ORIGIN}/#/dovez?level=level1-1_skyfight&invincible=1&from=300`);
  await game.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  await game.keyboard.down("KeyS");
  await game.waitForTimeout(2500);
  const played = await game.screenshot();
  await game.keyboard.up("KeyS");
  const field = await litShare(played, 0, 0, 800, 550);
  console.log(`dovez-game: Spielfeld ${(field * 100).toFixed(1)} % hell`);
  if (field < 0.2) failures.push("dovez-game: Spielfeld leer");
  await checkPauseControls(game, "dovez-game");
  if (process.env["SMOKE_SHOTS"])
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-game.png`, played);
  await game.close();

  // 1b3. DoveZ-Hauptmenü ohne Logos als HTML, dann „Neu“ → Spieleranzahl
  const menu = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(menu, "dovez-menu");
  await playDoveZMenu(menu, "dovez-menu");
  const mainTitle = await menu.locator(".ui-title").textContent();
  await menu.keyboard.press("Enter");
  await menu.waitForTimeout(1000);
  const nextTitle = await menu
    .locator(".ui-title")
    .textContent()
    .catch(() => null);
  console.log(`dovez-menu: „${mainTitle}“ → „${nextTitle}“`);
  if (!nextTitle || nextTitle === mainTitle) failures.push("dovez-menu: „Neu“ ohne Wirkung");
  if (process.env["SMOKE_SHOTS"])
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-menu.png`, await menu.screenshot());
  await menu.close();

  // 1b4. DoveZ mit Logos und Intro: die Content-Security-Policy darf die Musik nicht sperren
  const intro = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(intro, "dovez-intro");
  await intro.goto(`${ORIGIN}/#/dovez`);
  await intro.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  // die Logos wechseln mit schwarzen Pausen: das hellste von drei Bildern zählt
  let logoLit = 0;
  for (let i = 0; i < 4; i++) {
    await intro.waitForTimeout(2500);
    logoLit = Math.max(logoLit, await litShare(await intro.screenshot(), 0, 0, 800, 600));
  }
  console.log(`dovez-intro: ${(logoLit * 100).toFixed(1)} % hell`);
  if (logoLit < 0.02) failures.push("dovez-intro: Logos nicht gezeichnet");
  await intro.close();

  // 1b4a. Zwischensequenz (Sichtprüfung ohne Menü): die Bühne zeigt die nachgebaute Szene
  const cut = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(cut, "dovez-cutscene");
  await cut.goto(`${ORIGIN}/#/dovez?cutscene=skyfight&at=3`);
  await cut.waitForSelector(".ui-stage-item", { timeout: 30_000 });
  await cut.waitForTimeout(1500);
  const cutShot = await cut.screenshot();
  const cutLit = await litShare(cutShot, 0, 0, 800, 600);
  console.log(`dovez-cutscene: ${(cutLit * 100).toFixed(1)} % hell`);
  if (cutLit < 0.2) failures.push("dovez-cutscene: Szene nicht gezeichnet");
  if (process.env["SMOKE_SHOTS"])
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-cutscene.png`, cutShot);
  await cut.close();

  // 1b5. Osterei „LOV“ (Sichtprüfung ohne Menü): nach der Einblendung leuchten Punkte
  const love = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(love, "dovez-love");
  await love.goto(`${ORIGIN}/#/dovez?screen=love`);
  await love.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  await love.waitForTimeout(9000);
  const loveShot = await love.screenshot();
  const loveLit = await litShare(loveShot, 0, 0, 800, 600);
  console.log(`dovez-love: ${(loveLit * 100).toFixed(1)} % hell`);
  if (loveLit < 0.05) failures.push("dovez-love: Osterei nicht gezeichnet");
  if (process.env["SMOKE_SHOTS"])
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-love.png`, loveShot);
  await love.close();

  // 1c. DoveZ-Level-Ansicht: Route zeichnen, zur nächsten, dann Schussmuster
  const levelView = await browser.newPage({ viewport: { width: 800, height: 600 } });
  watch(levelView, "dovez-level");
  await levelView.goto(`${ORIGIN}/#/dovez/debug/level`);
  await levelView.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  await levelView.waitForTimeout(1500);
  const tap = async (key: string) => {
    await levelView.keyboard.down(key);
    await levelView.waitForTimeout(100);
    await levelView.keyboard.up(key);
    await levelView.waitForTimeout(100);
  };
  // Liste aus: gemessen wird nur, was die Simulation zeichnet
  await tap("KeyD");
  const routeA = await levelView.screenshot();
  await tap("ArrowDown");
  await levelView.waitForTimeout(500);
  const routeB = await levelView.screenshot();
  await tap("KeyM");
  await levelView.waitForTimeout(500);
  const shots = await levelView.screenshot();
  const lit = await Promise.all(
    [routeA, routeB, shots].map((png) => litShare(png, 0, 80, 800, 520)),
  );
  console.log(`dovez-level: ${lit.map((v) => (v * 100).toFixed(2)).join(" / ")} % gezeichnet`);
  if (lit.some((v) => v < 0.001)) failures.push("dovez-level: keine Pfade gezeichnet");
  if (Buffer.compare(routeA, routeB) === 0)
    failures.push("dovez-level: Routenwechsel ohne Wirkung");
  if (process.env["SMOKE_SHOTS"]) {
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-level-route.png`, routeA);
    await Bun.write(`${process.env["SMOKE_SHOTS"]}/dovez-level-shots.png`, shots);
  }
  await levelView.close();

  // Launcher auf dem Telefon (Touch, Hochformat) und die Debug-Ansichten nur mit `?debug`
  await checkPhone(browser);

  // 2. Launcher und Einstellungen; dann Spieldaten offline installieren
  const context = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const page = await context.newPage();
  watch(page, "shell");
  // three.js gehört zu DOVE: der Launcher lädt es bis zur Startseite nicht mit
  const scripts: Promise<string>[] = [];
  const collect = (r: Response) => {
    if (r.url().endsWith(".js")) scripts.push(r.text().catch(() => ""));
  };
  page.on("response", collect);
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector(card("dove"));
  page.off("response", collect);
  const withThree = (await Promise.all(scripts)).filter((s) => s.includes("THREE.WebGLRenderer"));
  console.log(`launcher: ${scripts.length} Skripte, ${withThree.length} davon mit three.js`);
  if (withThree.length > 0) failures.push("launcher: lädt three.js vor dem Start von DOVE");
  const debugItems = await page.locator('.ui-item[data-id*="/debug/"]').count();
  if (debugItems !== 0) failures.push(`launcher: ${debugItems} Debug-Einträge ohne ?debug`);
  if ((await page.locator(".controls-touch").count()) !== 0)
    failures.push("launcher: Touch-Hinweis auf einem Gerät mit Maus");
  for (const id of ["dove", "dovez"]) {
    const rows = await page.locator(".ui-aside .controls-sheet tbody tr").count();
    if (rows < 10) failures.push(`launcher: Tastenübersicht ${id} fehlt (${rows} Zeilen)`);
    // Pfeiltasten wählen die nächste Karte, die Übersicht folgt
    await page.keyboard.press("ArrowDown");
  }
  const focused = await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.getAttribute("data-id"),
  );
  if (focused !== "#/settings") failures.push(`launcher: Pfeiltasten ohne Wirkung (${focused})`);
  await page.keyboard.press("Enter");
  // eine Seite: Sprache, Ton, Darstellung und Steuerung als Felder
  const language = '.ui-screen[data-kind=form] [data-field="language"]';
  await page.waitForSelector(language);
  for (let i = 0; i < 4; i++) {
    if ((await page.locator(`${language} .ui-value`).textContent())?.includes("English")) break;
    await page.click(language);
    await page.waitForTimeout(200);
  }
  await page.waitForFunction(() => document.querySelector(".ui-title")?.textContent === "Settings");
  const sections = await page.locator(".ui-screen[data-kind=form] .ui-group").allTextContents();
  if (sections.join("|") !== "Sound|Display|Controls|Gamepad")
    failures.push(`einstellungen: Abschnitte ${sections.join("|")}`);
  // SwiftShader ist WebGL ohne GPU: die Darstellung muss darauf hinweisen
  const software = await page
    .waitForSelector('.ui-info[data-info="software"][data-tone="warn"]', { timeout: 10_000 })
    .catch(() => null);
  if (!software) failures.push("einstellungen: Hinweis auf Software-Rendering fehlt");
  await page.click(action("keys:dovez"));
  const dovezKeys = await page
    .waitForSelector(".ui-screen[data-game=dovez] .ui-key", { timeout: 10_000 })
    .catch(() => null);
  if (!dovezKeys) failures.push("einstellungen: Tastenbelegung DoveZ fehlt");
  await page.keyboard.press("Escape");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.click(action("offline"));
  for (const [id, timeout] of [
    ["dove", 120_000],
    ["dovez", 300_000],
  ] as const) {
    await page.waitForSelector(`${item(`install:${id}`)}:not([disabled])`);
    await page.click(item(`install:${id}`));
    await page.waitForSelector(`${item(`install:${id}`)}[disabled]`, { timeout });
  }
  console.log("Offline-Installation abgeschlossen (DOVE und DoveZ).");
  // dieselbe Sitzung, die den Hinweis auf Software-Rendering zeigt, spielt DOVE
  await page.goto(`${ORIGIN}/${DOVE_LEVEL}`);
  await page.waitForSelector("body[data-game=dove]", { timeout: 30_000 });
  if (!(await levelShown(page))) failures.push("software: DOVE-Level nicht zu sehen");

  // 3. Server beenden: DOVE und das DoveZ-Hauptmenü müssen vollständig aus dem Cache starten
  server.kill();
  await server.exited;
  page.removeAllListeners("requestfailed");
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector('.ui-item[data-id="#/dove"]');
  await playDove(page, "offline");
  await playDoveZMenu(page, "offline-dovez");
  // und das Level der DoveZ-Spec aus dem Cache bis ins Bild
  await page.goto(`${ORIGIN}/${DOVEZ_LEVEL}`);
  await page.waitForSelector("body[data-game=dovez]", { timeout: 30_000 });
  const offlineLevel = await levelShown(page);
  console.log(`offline-dovez: Level ${offlineLevel ? "zu sehen" : "nicht zu sehen"}`);
  if (!offlineLevel) failures.push("offline-dovez: Level nicht zu sehen");
  await browser.close();
} catch (err) {
  failures.push(String(err));
} finally {
  server.kill();
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Smoke-Test bestanden.");
