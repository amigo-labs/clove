import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Plugin } from "vite";

// als Variable: die Vite-Konfiguration gehört nicht zum TypeScript-Projekt
const CONFIG = "../vite.config";
const { default: config } = (await import(CONFIG)) as { default: { plugins: Plugin[] } };

const SCOPE = "https://spiel.test/";

interface FakeEvent {
  readonly request: { readonly method: string; readonly url: string; readonly mode: string };
  respondWith(r: Response | Promise<Response>): void;
}

const real = { self: globalThis.self, caches: globalThis.caches, fetch: globalThis.fetch };
let handlers: Record<string, (e: FakeEvent) => void> = {};

/** Lässt den Worker eine Anfrage beantworten. */
function answer(url: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    handlers["fetch"]!({
      request: new Request(SCOPE + url),
      respondWith: (r) => void Promise.resolve(r).then(resolve, reject),
    });
  });
}

/** `sw.js`, wie der Build es aus den Dateien `bundle` erzeugt. */
async function build(bundle: Record<string, string>): Promise<string> {
  const plugin = config.plugins.find((p) => p.name === "clove-service-worker")!;
  let script = "";
  const generate = plugin.generateBundle as unknown as (
    this: { emitFile(f: { source: string }): void },
    options: unknown,
    bundle: unknown,
  ) => Promise<void>;
  await generate.call(
    { emitFile: (f) => (script = f.source) },
    {},
    Object.fromEntries(Object.entries(bundle).map(([f, source]) => [f, { type: "asset", source }])),
  );
  return script;
}

const APP = { "index.html": "<html>", "vendor/chiptune3/chiptune3.worklet.js": "alt" };

describe("Service Worker", () => {
  beforeEach(async () => {
    handlers = {};
    Object.assign(globalThis, {
      self: {
        registration: { scope: SCOPE },
        clients: { claim: async () => undefined },
        addEventListener: (type: string, fn: (e: FakeEvent) => void) => (handlers[type] = fn),
      },
      // voller Speicher: lesen geht, jedes Ablegen scheitert
      caches: {
        open: async () => ({
          match: async () => undefined,
          put: async () => {
            throw new DOMException("voll", "QuotaExceededError");
          },
        }),
      },
      fetch: async () => new Response("inhalt"),
    });
    new Function(await build(APP))();
  });
  afterEach(() => void Object.assign(globalThis, real));

  test("bei vollem Speicher kommen Manifest und Assets trotzdem aus dem Netz", async () => {
    expect(await (await answer("dove/manifest.json")).text()).toBe("inhalt");
    expect(await (await answer("dove/image/a.1234.png")).text()).toBe("inhalt");
  });

  test("eine neue Datei ohne Hash im Namen ergibt einen neuen Worker", async () => {
    const worklet = "vendor/chiptune3/chiptune3.worklet.js";
    expect(await build(APP)).toBe(await build({ ...APP }));
    expect(await build({ ...APP, [worklet]: "neu" })).not.toBe(await build(APP));
  });
});
