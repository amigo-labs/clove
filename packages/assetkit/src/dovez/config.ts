/**
 * Asset-Tabelle für DoveZ: welches Paket in welches Bundle wandert und wie es
 * konvertiert wird. Jede Datei in jedem Paket muss hier einen Weg finden —
 * eine unbekannte Endung oder ein unbekanntes Paket ist ein Buildfehler.
 *
 * Ein Job je Paket: Bilder eines Pakets werden zu einem Atlas gepackt, `.r`
 * zu einem Kontur-Sidecar, WAVs zu Ogg Opus. Musik bleibt unverändert, von den
 * Videos bleibt die Tonspur (Ogg Opus; vom Hash-Gate ausgenommen, `volatile`):
 * das Bild dazu baut das Spiel aus seinen Grafiken nach.
 */
import {
  containerRecords,
  decodeCp1252,
  decodeWav,
  dovezSlug,
  dovezSpriteKey,
  maskName,
  parsePlayScript,
  parseRadioText,
  parseRadioTextRu,
  readContainer,
  type ContainerEntry,
  type MaskOffset,
} from "@clove/formats";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { constants, inflateSync } from "node:zlib";
import { jsonBytes, listFiles } from "../files";
import type { Job, JobOutput, OutputSpec } from "../job";
import {
  ATLAS_CONVERTER_VERSION,
  ATLAS_PADDING,
  ATLAS_PAGE_SIZE,
  atlasJson,
  buildAtlas,
  buildContours,
  planAtlas,
} from "../stages/atlas";
import { encodeOpus, encodeTrack } from "../stages/ffmpeg";
import { LIBWEBP_VERSION } from "../stages/image";

export const DOVEZ_DATA = "original-dovez/Data";

/** Eingefroren wie bei DOVE: eine Änderung schreibt jede Atlasseite neu. */
const DOVEZ_WEBP_EFFORT = 6;

/**
 * Spec: Sprache 48 kbit/s mono, Effekte 64 kbit/s. Opus und VP9 sind nicht
 * plattformübergreifend bitgenau (libopus/libvpx wählen SIMD-Pfade zur
 * Laufzeit; CI kodierte alle 243 Opus-Dateien mit anderen Bytes) — beide Jobs
 * sind `volatile`, und die ffmpeg-Version gehört nicht zum Cache-Schlüssel.
 */
const VOICE_OPUS = { bitrate: 48, mono: true };
const SFX_OPUS = { bitrate: 64, mono: false };
/**
 * Zwischensequenzen: nur die Tonspur (Opus 48 kbit/s). Das Bild zeichnet der Port
 * als HTML-Animation aus den Spielgrafiken (`game-dovez/src/game/cutscenes`).
 */
const TRACK = { audioBitrate: 48 };

const SOUND_OPUS_CONVERTER_VERSION = 1;
/** Version 1 war das Video (WebM); seit 2 nur noch die Tonspur. */
const VIDEO_CONVERTER_VERSION = 2;
const MUSIC_OGG_CONVERTER_VERSION = 1;
const DATA_CONVERTER_VERSION = 1;
/** Funktexte `{ de, en, ru }` (Version 1: nur `{ de, en }` im Atlas-Job, daher neu). */
const RADIO_CONVERTER_VERSION = 1;

/** Globale Grafikpakete → Bundle. */
const D2P_ATLAS_BUNDLES: Readonly<Record<string, string>> = {
  spiel: "core",
  standart: "core",
  pause: "core",
  menu: "menu",
  logo: "menu",
  loading: "loading",
};

/**
 * Masken mit abweichenden Maßen (Spec: Pflicht-Override statt stillem
 * Skalieren). `atlantis_saule2`: Bild 190×520, Maske 200×540. Ausschnitt oben
 * links, wie ein pixelweises Lesen im Original ihn ergäbe (*geschätzt*; der
 * am besten deckende Versatz wäre (6, 0) mit 91,7 % statt 88,3 %).
 */
const MASK_OFFSETS: Readonly<Record<string, MaskOffset>> = {
  "level5-1_atlantis/atlantis_saule2": { x: 0, y: 0 },
};

/**
 * Dateien, die wie eine Maske heißen, aber eigene Bilder sind: Das HUD zeichnet
 * `interface{0–3}_energy` per DirectDraw mit Farbschlüssel (ohne Alpha) und
 * `…_energyA` getrennt als Hintergrund des Balkens (`SpielDisplay` `0x510E10`).
 */
const NOT_MASKS: Readonly<Record<string, readonly string[]>> = {
  spiel: [0, 1, 2, 3].map((i) => `interface${i}_energya.bmp`),
};

const usedMaskOffsets = new Set<string>();

const inflate = (b: Uint8Array) => new Uint8Array(inflateSync(b));

/** Maße aus dem BMP-Kopf, ohne das Bild ganz zu entpacken. */
function bmpSize(compressed: Uint8Array): { width: number; height: number } {
  const head = inflateSync(compressed.subarray(0, Math.min(compressed.length, 512)), {
    finishFlush: constants.Z_SYNC_FLUSH,
  });
  if (head.length < 26 || head[0] !== 0x42 || head[1] !== 0x4d) throw new Error("kein BMP-Kopf");
  return { width: head.readInt32LE(18), height: Math.abs(head.readInt32LE(22)) };
}

interface Listing {
  readonly name: string;
  readonly compressed: Uint8Array;
}

/** Namen und Datenblöcke eines Pakets (nur die Namen werden entpackt). */
function listContainer(bytes: Uint8Array): Listing[] {
  const records = containerRecords(bytes);
  const out: Listing[] = [];
  for (let i = 0; i < records.length; i += 2) {
    out.push({
      name: decodeCp1252(inflate(records[i]!.compressed)),
      compressed: records[i + 1]!.compressed,
    });
  }
  return out;
}

const ext = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/**
 * Atlas-Job eines Pakets mit Grafik: Atlas-JSON, Seiten, Konturen und — bei
 * Levels — Level-Skript (roh, M7 dekodiert es). Die Funktexte (D/E/R) baut
 * `radioJob`.
 */
function atlasJob(path: string, slug: string, bundle: string, listing: readonly Listing[]): Job {
  const lower = new Set(listing.map((l) => l.name.toLowerCase()));
  const notMasks = NOT_MASKS[slug] ?? [];
  const masks = new Set(
    listing
      .map((l) => l.name.toLowerCase())
      .filter((n) => n.endsWith(".bmp") && lower.has(maskName(n)))
      .map(maskName)
      .filter((m) => !notMasks.includes(m)),
  );
  const sprites = listing.filter((l) => ext(l.name) === "bmp" && !masks.has(l.name.toLowerCase()));
  for (const key of Object.keys(MASK_OFFSETS).filter((k) => k.startsWith(`${slug}/`))) {
    const sprite = key.slice(slug.length + 1);
    if (!sprites.some((l) => dovezSpriteKey(l.name) === sprite && lower.has(maskName(l.name)))) {
      throw new Error(`MASK_OFFSETS: ${key} hat kein Sprite mit Maske`);
    }
    usedMaskOffsets.add(key);
  }
  const layout = planAtlas(
    sprites.map((l) => ({ name: dovezSpriteKey(l.name), ...bmpSize(l.compressed) })),
  );
  const contourFiles = listing.filter((l) => ext(l.name) === "r");
  const dats = listing.filter((l) => ext(l.name) === "dat");
  for (const l of listing) {
    if (!["bmp", "r", "dat", "txt"].includes(ext(l.name))) {
      throw new Error(`${path}: ${l.name} ist keinem Asset zugeordnet (dovez/config.ts)`);
    }
  }
  if (dats.length > 1) throw new Error(`${path}: mehr als ein Level-Skript`);
  const atlasId = `atlas/${slug}`;
  const pageIds = layout.pages.map((_, i) => `image/${slug}/${i}`);
  const contourId = `contours/${slug}`;
  const datId = `leveldat/${slug}`;
  const outputs: OutputSpec[] = [
    { id: atlasId, kind: "atlas", ext: "json" },
    ...pageIds.map((id) => ({ id, kind: "image" as const, ext: "webp" })),
    ...(contourFiles.length ? [{ id: contourId, kind: "binary" as const, ext: "bin" }] : []),
    ...(dats.length ? [{ id: datId, kind: "binary" as const, ext: "dat" }] : []),
  ];
  const options = {
    effort: DOVEZ_WEBP_EFFORT,
    libwebp: LIBWEBP_VERSION,
    pageSize: ATLAS_PAGE_SIZE,
    padding: ATLAS_PADDING,
    ...(notMasks.length ? { notMasks } : {}),
    maskOffsets: Object.fromEntries(
      Object.entries(MASK_OFFSETS).filter(([k]) => k.startsWith(`${slug}/`)),
    ),
  };
  return {
    bundles: [bundle],
    sources: [path],
    options,
    converterVersion: ATLAS_CONVERTER_VERSION,
    outputs,
    run: async ([bytes]) => {
      const entries = readContainer(bytes!, inflate);
      const byName = new Map(entries.map((e) => [e.name.toLowerCase(), e]));
      const atlas = await buildAtlas(
        entries
          .filter((e) => ext(e.name) === "bmp" && !masks.has(e.name.toLowerCase()))
          .map((e) => {
            const key = dovezSpriteKey(e.name);
            const mask = masks.has(maskName(e.name)) ? byName.get(maskName(e.name)) : undefined;
            const offset = MASK_OFFSETS[`${slug}/${key}`];
            return {
              name: key,
              bmp: e.data,
              ...(mask ? { mask: mask.data } : {}),
              ...(offset ? { maskOffset: offset } : {}),
            };
          }),
        layout,
        options,
      );
      const contours = buildContours(
        entries
          .filter((e) => ext(e.name) === "r")
          .map((e) => ({ name: dovezSpriteKey(e.name), bytes: e.data })),
      );
      const out: JobOutput[] = [
        {
          id: atlasId,
          kind: "atlas",
          ext: "json",
          bytes: atlasJson(pageIds, atlas.sprites, contours.index),
          meta: { pages: pageIds, ...(contourFiles.length ? { contours: contourId } : {}) },
          ...(atlas.warnings.length ? { warning: `${path}: ${atlas.warnings.join("; ")}` } : {}),
        },
        ...atlas.pages.map((page, i) => ({
          id: pageIds[i]!,
          kind: "image" as const,
          ext: "webp",
          bytes: page,
          meta: {
            width: layout.pages[i]!.width,
            height: layout.pages[i]!.height,
            colorKeyed: true,
          },
        })),
      ];
      if (contourFiles.length) {
        out.push({ id: contourId, kind: "binary", ext: "bin", bytes: contours.bytes, meta: {} });
      }
      const dat = entries.find((e) => ext(e.name) === "dat");
      if (dat) out.push({ id: datId, kind: "binary", ext: "dat", bytes: dat.data, meta: {} });
      return out;
    },
  };
}

/**
 * Funktexte eines Levels (`<Name>D/E/R.txt`) → `radio/<slug>` = `{ de, en, ru }`.
 * D und E sind CP1252, R ist CP1251 (`parseRadioTextRu`: Abschnittsnamen
 * byteweise wie die Level-Skripte, `;` im Untertitel toleriert). Alle drei
 * sind Pflicht, sobald ein Level Funktexte hat.
 */
function radioJob(
  path: string,
  slug: string,
  bundle: string,
  listing: readonly Listing[],
): Job | undefined {
  const texts = listing.filter((l) => ext(l.name) === "txt");
  if (texts.length === 0) return undefined;
  const find = (re: RegExp) => texts.find((t) => re.test(t.name));
  const textDe = find(/D\.txt$/i);
  const textEn = find(/E\.txt$/i);
  const textRu = find(/R\.txt$/i);
  for (const t of texts) {
    if (t !== textDe && t !== textEn && t !== textRu) {
      throw new Error(`${path}: Funktext ${t.name} ohne Sprachkennung D/E/R`);
    }
  }
  if (!textDe || !textEn || !textRu) throw new Error(`${path}: Funktexte D/E/R unvollständig`);
  const id = `radio/${slug}`;
  return {
    bundles: [bundle],
    sources: [path],
    options: { languages: ["de", "en", "ru"] },
    converterVersion: RADIO_CONVERTER_VERSION,
    outputs: [{ id, kind: "data", ext: "json" }],
    run: async ([bytes]) => {
      const byName = new Map(readContainer(bytes!, inflate).map((e) => [e.name.toLowerCase(), e]));
      const data = (t: Listing) => (byName.get(t.name.toLowerCase()) as ContainerEntry).data;
      return [
        {
          id,
          kind: "data" as const,
          ext: "json",
          bytes: jsonBytes({
            de: parseRadioText(decodeCp1252(data(textDe))),
            en: parseRadioText(decodeCp1252(data(textEn))),
            ru: parseRadioTextRu(data(textRu)),
          }),
          meta: {},
        },
      ];
    },
  };
}

/** WAVs eines Pakets → Ogg Opus, eine Ausgabe je Datei. */
function soundJob(
  path: string,
  prefix: string,
  bundle: string,
  listing: readonly Listing[],
  opus: typeof VOICE_OPUS,
): Job {
  for (const l of listing) {
    if (ext(l.name) !== "wav") throw new Error(`${path}: ${l.name} ist keine WAV`);
  }
  const id = (name: string) => `${prefix}/${dovezSlug(name)}`;
  return {
    bundles: [bundle],
    sources: [path],
    options: opus,
    converterVersion: SOUND_OPUS_CONVERTER_VERSION,
    volatile: true,
    outputs: listing.map((l) => ({ id: id(l.name), kind: "sound" as const, ext: "ogg" })),
    run: async ([bytes]) =>
      Promise.all(
        readContainer(bytes!, inflate).map(async (e) => {
          const pcm = decodeWav(e.data);
          return {
            id: id(e.name),
            kind: "sound" as const,
            ext: "ogg",
            bytes: await encodeOpus(e.data, opus),
            meta: {
              format: "opus",
              sampleRate: pcm.sampleRate,
              channels: opus.mono ? 1 : pcm.channels,
              frames: pcm.samples.length / pcm.channels,
            },
          };
        }),
      ),
  };
}

/** Tonspuren der Videos (`video/<slug>`), je eigenes Bundle: gestreamt, nie vorgeladen. */
function videoJob(path: string, outputs: readonly { name: string; id: string }[]): Job {
  return {
    bundles: [],
    sources: [path],
    options: TRACK,
    converterVersion: VIDEO_CONVERTER_VERSION,
    // die committeten Spuren stammen aus den früheren WebM-Dateien (Opus unverändert kopiert)
    volatile: true,
    outputs: outputs.map((o) => ({
      id: o.id,
      kind: "sound" as const,
      ext: "ogg",
      bundles: [o.id],
    })),
    run: async ([bytes]) => {
      const sources: { name: string; data: Uint8Array }[] = path.endsWith(".d2p")
        ? readContainer(bytes!, inflate)
        : [{ name: outputs[0]!.name, data: bytes! }];
      const out: JobOutput[] = [];
      for (const o of outputs) {
        const src = sources.find((s) => s.name === o.name);
        if (!src) throw new Error(`${path}: ${o.name} fehlt`);
        const r = await encodeTrack(src.data, TRACK);
        out.push({
          id: o.id,
          kind: "sound",
          ext: "ogg",
          bytes: r.bytes,
          meta: {
            format: "opus",
            sampleRate: 48000,
            channels: r.channels,
            frames: Math.round(r.duration * 48000),
          },
        });
      }
      return out;
    },
  };
}

/** Plant alle DoveZ-Jobs. Liest dafür jedes Paket (Namen und BMP-Köpfe). */
export function planDoveZ(root: string): Job[] {
  const heavy: Job[] = [];
  const jobs: Job[] = [];
  const containers = listFiles(root, DOVEZ_DATA, /\.(dlp|dfp|d2p)$/i).toSorted(
    (a, b) => statSync(join(root, b)).size - statSync(join(root, a)).size,
  );
  for (const path of containers) {
    const file = path.slice(DOVEZ_DATA.length + 1);
    const slug = dovezSlug(file);
    const listing = listContainer(new Uint8Array(readFileSync(join(root, path))));
    const kind = ext(file);
    if (kind === "dlp") {
      jobs.push(atlasJob(path, slug, `level/${slug}`, listing));
      const radio = radioJob(path, slug, `level/${slug}`, listing);
      if (radio) jobs.push(radio);
    } else if (kind === "dfp") {
      jobs.push(soundJob(path, `voice/${slug}`, `voice/${slug}`, listing, VOICE_OPUS));
    } else if (slug === "sound") {
      jobs.push(soundJob(path, "sound", "core", listing, SFX_OPUS));
    } else if (slug === "video") {
      heavy.push(
        videoJob(
          path,
          listing.map((l) => ({ name: l.name, id: `video/${dovezSlug(l.name)}` })),
        ),
      );
    } else if (slug === "play") {
      if (listing.length !== 1 || listing[0]!.name !== "Play.txt")
        throw new Error(`${path}: nur Play.txt erwartet`);
      jobs.push({
        bundles: ["core"],
        sources: [path],
        options: {},
        converterVersion: DATA_CONVERTER_VERSION,
        outputs: [{ id: "data/play", kind: "data", ext: "json" }],
        run: async ([bytes]) => [
          {
            id: "data/play",
            kind: "data",
            ext: "json",
            bytes: jsonBytes(
              parsePlayScript(decodeCp1252(readContainer(bytes!, inflate)[0]!.data)),
            ),
            meta: {},
          },
        ],
      });
    } else {
      const bundle = D2P_ATLAS_BUNDLES[slug];
      if (!bundle) throw new Error(`Paket ${file} ist keinem Bundle zugeordnet (dovez/config.ts)`);
      jobs.push(atlasJob(path, slug, bundle, listing));
    }
  }

  for (const path of listFiles(root, `${DOVEZ_DATA}/Video`, /\.avi$/i)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    heavy.push(videoJob(path, [{ name, id: `video/${dovezSlug(name)}` }]));
  }

  for (const path of listFiles(root, `${DOVEZ_DATA}/Sound`, /\.ogg$/i)) {
    const id = `music/${dovezSlug(path.slice(path.lastIndexOf("/") + 1))}`;
    jobs.push({
      bundles: ["music"],
      sources: [path],
      options: {},
      converterVersion: MUSIC_OGG_CONVERTER_VERSION,
      outputs: [{ id, kind: "music", ext: "ogg" }],
      run: async ([bytes]) => [
        { id, kind: "music", ext: "ogg", bytes: bytes!, meta: { format: "ogg" } },
      ],
    });
  }
  const unused = Object.keys(MASK_OFFSETS).filter((k) => !usedMaskOffsets.has(k));
  if (unused.length > 0) throw new Error(`MASK_OFFSETS ohne Paket: ${unused.join(", ")}`);
  return [...heavy, ...jobs];
}
