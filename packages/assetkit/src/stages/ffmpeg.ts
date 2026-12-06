import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * ffmpeg als externes Programm (Spec: kein ffmpeg.wasm). Nur zum Kodieren
 * nötig: Opus und VP9 sind zwischen Maschinen nicht bitgenau, ihre Jobs sind
 * `volatile`, und `assets:check` übernimmt sie aus dem Baum, statt zu kodieren.
 */
function probeVersion(): string {
  try {
    const r = Bun.spawnSync(["ffmpeg", "-hide_banner", "-version"]);
    const line = new TextDecoder().decode(r.stdout).split("\n")[0] ?? "";
    return /^ffmpeg version (\S+)/.exec(line)?.[1] ?? "unknown";
  } catch {
    return "missing";
  }
}

const FFMPEG_VERSION = probeVersion();

function requireFfmpeg(): void {
  if (FFMPEG_VERSION === "missing") {
    throw new Error(
      "ffmpeg fehlt — für die DoveZ-Assets installieren (z. B. `apt install ffmpeg`)",
    );
  }
}

async function run(args: readonly string[], input?: Uint8Array): Promise<Uint8Array> {
  requireFfmpeg();
  const proc = Bun.spawn(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", ...args], {
    stdin: input ? "pipe" : "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (input && proc.stdin) {
    proc.stdin.write(input);
    await proc.stdin.end();
  }
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`ffmpeg ${args.join(" ")}: Exit ${code}\n${err}`);
  return new Uint8Array(out);
}

/** Keine Encoder-Tags, feste Ogg-Seriennummer: auf derselben Maschine bitgenau. */
const BITEXACT = ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact"];

interface OpusOptions {
  /** kbit/s. */
  readonly bitrate: number;
  /** Auf einen Kanal mischen (Sprache). */
  readonly mono: boolean;
}

/** WAV → Ogg Opus. */
export function encodeOpus(wav: Uint8Array, o: OpusOptions): Promise<Uint8Array> {
  return run(
    [
      "-f",
      "wav",
      "-i",
      "pipe:0",
      ...(o.mono ? ["-ac", "1"] : []),
      "-c:a",
      "libopus",
      "-b:a",
      `${o.bitrate}k`,
      ...BITEXACT,
      "-f",
      "ogg",
      "pipe:1",
    ],
    wav,
  );
}

interface TrackOptions {
  readonly audioBitrate: number;
}

interface TrackResult {
  readonly bytes: Uint8Array;
  readonly channels: number;
  /** Dauer in Sekunden. */
  readonly duration: number;
}

/**
 * Tonspur einer Zwischensequenz: AVI (DivX 5 + MP3) → Ogg Opus, das Bild entfällt
 * (die Sequenzen sind im Port HTML-Animationen). Über Temp-Dateien, weil der
 * AVI-Demuxer den Index am Dateiende braucht.
 */
export async function encodeTrack(avi: Uint8Array, o: TrackOptions): Promise<TrackResult> {
  const dir = await mkdtemp(join(tmpdir(), "clove-track-"));
  try {
    const input = join(dir, "in.avi");
    const output = join(dir, "out.ogg");
    await writeFile(input, avi);
    await run([
      "-i",
      input,
      "-vn",
      "-c:a",
      "libopus",
      "-b:a",
      `${o.audioBitrate}k`,
      "-map_metadata",
      "-1",
      ...BITEXACT,
      "-f",
      "ogg",
      output,
    ]);
    const probe = Bun.spawnSync([
      "ffprobe",
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=channels:format=duration",
      "-of",
      "json",
      output,
    ]);
    const info = JSON.parse(new TextDecoder().decode(probe.stdout)) as {
      streams: { channels: number }[];
      format: { duration: string };
    };
    const stream = info.streams[0];
    if (!stream) throw new Error("ffprobe: keine Tonspur");
    return {
      bytes: new Uint8Array(await readFile(output)),
      channels: stream.channels,
      duration: Number(info.format.duration),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
