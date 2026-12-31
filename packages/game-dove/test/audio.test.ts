import { afterEach, describe, expect, test } from "bun:test";
import type { AssetStore, AudioHost } from "@clove/core";
import { DoveAudio } from "../src/audio/DoveAudio";

const realNode = globalThis.AudioWorkletNode;
afterEach(() => {
  globalThis.AudioWorkletNode = realNode;
});

const node = () => ({
  connect: (n: unknown) => n,
  disconnect: () => undefined,
  gain: { value: 1, cancelScheduledValues: () => undefined },
});

/** Ton mit Attrappen: `played` nennt die abgespielten Module, `waiting` hält die Ladevorgänge an. */
async function setup() {
  const played: number[] = [];
  globalThis.AudioWorkletNode = class {
    connect = () => undefined;
    disconnect = () => undefined;
    port = {
      addEventListener: () => undefined,
      start: () => undefined,
      postMessage: (m: { cmd: string; val?: ArrayBuffer }) => {
        if (m.cmd === "play") played.push(new Uint8Array(m.val!)[0]!);
      },
    };
  } as unknown as typeof AudioWorkletNode;
  const context = {
    currentTime: 0,
    createGain: node,
    audioWorklet: { addModule: async () => undefined },
  };
  const waiting = new Map<string, ReturnType<typeof Promise.withResolvers<Uint8Array>>>();
  const assets = {
    has: (id: string) => id.startsWith("music/"),
    bytes: (id: string) => {
      const p = Promise.withResolvers<Uint8Array>();
      waiting.set(id, p);
      return p.promise;
    },
  };
  const audio = await DoveAudio.create(
    { context, music: node(), sfx: node(), moduleWorkletUrl: "" } as unknown as AudioHost,
    assets as unknown as AssetStore,
  );
  return { audio, played, waiting };
}

describe("Musik von DOVE", () => {
  test("ein spät geladenes Stück ersetzt das inzwischen gewünschte nicht", async () => {
    const { audio, played, waiting } = await setup();
    const level = audio.playMusic("music/s1");
    const title = audio.playMusic("music/titel");
    waiting.get("music/titel")!.resolve(new Uint8Array([2]));
    await title;
    waiting.get("music/s1")!.resolve(new Uint8Array([1]));
    await level;
    expect(played).toEqual([2]);
  });
});
