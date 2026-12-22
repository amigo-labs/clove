import { afterEach, describe, expect, test } from "bun:test";
import { StreamPlayer } from "../src/index";

const realAudio = globalThis.Audio;
afterEach(() => {
  globalThis.Audio = realAudio;
});

/** `<audio>`, das wie ein Browser ohne Nutzergeste das Abspielen verweigert. */
class FakeAudio {
  static last: FakeAudio;
  static allowed = false;
  plays = 0;
  paused = true;
  loop = false;
  src = "";
  currentTime = 0;
  constructor() {
    FakeAudio.last = this;
  }
  play(): Promise<void> {
    this.plays++;
    if (!FakeAudio.allowed) return Promise.reject(new DOMException("", "NotAllowedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  removeAttribute(): void {}
  load(): void {}
}

function setup() {
  FakeAudio.allowed = false;
  globalThis.Audio = FakeAudio as unknown as typeof Audio;
  const node = { connect: (n: unknown) => n, disconnect: () => undefined };
  const context = Object.assign(new EventTarget(), {
    state: "suspended",
    createMediaElementSource: () => node,
    createGain: () => node,
  });
  const player = new StreamPlayer(context as unknown as AudioContext, node as unknown as AudioNode);
  const gesture = () => {
    FakeAudio.allowed = true;
    context.state = "running";
    context.dispatchEvent(new Event("statechange"));
  };
  return { player, gesture, element: FakeAudio.last };
}

describe("Gestreamte Musik ohne Nutzergeste", () => {
  test("setzt mit der ersten Geste ein, wenn der Browser sie vorher verweigerte", async () => {
    const { player, gesture, element } = setup();
    player.play("menu.ogg");
    await Promise.resolve();
    await Promise.resolve();
    expect(element.paused).toBe(true);
    gesture();
    expect(element.paused).toBe(false);
    expect(element.plays).toBe(2);
  });

  test("bleibt still, wenn sie inzwischen angehalten oder freigegeben ist", async () => {
    for (const end of ["stop", "dispose"] as const) {
      const { player, gesture, element } = setup();
      player.play("menu.ogg");
      await Promise.resolve();
      await Promise.resolve();
      player[end]();
      gesture();
      expect(element.plays).toBe(1);
    }
  });
});
