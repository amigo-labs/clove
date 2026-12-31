import type { KeyValueStore, SaveData } from "@clove/core";

/** Spielstände liegen in `localStorage` unter `clove:<spiel>:<schlüssel>`. */
const PREFIX = "clove:";

type WebStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

/** `localStorage`, falls zugänglich (privates Fenster, gesperrte Cookies: `undefined`). */
export function webStorage(): WebStorage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Speicher eines Spiels; ohne `localStorage` bleibt alles flüchtig im Speicher. */
export function storageFor(storage: WebStorage | undefined, game: string): KeyValueStore {
  /** Was der Speicher nicht annahm; geht seinem älteren Inhalt vor. */
  const memory = new Map<string, string>();
  const key = (k: string) => `${PREFIX}${game}:${k}`;
  return {
    get(k) {
      const unsaved = memory.get(k);
      if (unsaved !== undefined) return unsaved;
      try {
        return storage?.getItem(key(k)) ?? null;
      } catch {
        return null;
      }
    },
    set(k, value) {
      memory.set(k, value);
      try {
        if (!storage) return;
        storage.setItem(key(k), value);
        memory.delete(k);
      } catch {
        // Speicher voll oder gesperrt: gilt nur für diese Sitzung
      }
    },
  };
}

function keysOf(storage: WebStorage): string[] {
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k !== null) out.push(k);
  }
  return out;
}

/** Alle Spielstände für den Export (Einstellungen `clove:settings` gehören nicht dazu). */
export function collectSaves(storage: WebStorage): SaveData {
  const games: Record<string, Record<string, string>> = {};
  for (const k of keysOf(storage).toSorted()) {
    const m = /^clove:([a-z0-9-]+):(.+)$/.exec(k);
    const value = storage.getItem(k);
    if (!m || value === null) continue;
    const [, game = "", key = ""] = m;
    (games[game] ??= {})[key] = value;
  }
  return games;
}

/**
 * Import: jedes Spiel in der Datei ersetzt seine Stände vollständig, Spiele,
 * die in der Datei fehlen, bleiben unberührt. Scheitert das Schreiben (Speicher
 * voll), stehen die alten Stände wieder da, und der Fehler geht an den Aufrufer.
 */
export function restoreSaves(storage: WebStorage, games: SaveData): void {
  const clear = () => {
    for (const game of Object.keys(games))
      for (const k of keysOf(storage)) if (k.startsWith(`${PREFIX}${game}:`)) storage.removeItem(k);
  };
  const before = collectSaves(storage);
  const write = (data: SaveData) => {
    for (const game of Object.keys(games))
      for (const [k, v] of Object.entries(data[game] ?? {}))
        storage.setItem(`${PREFIX}${game}:${k}`, v);
  };
  clear();
  try {
    write(games);
  } catch (err) {
    clear();
    write(before);
    throw err;
  }
}
