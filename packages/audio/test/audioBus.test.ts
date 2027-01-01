import { expect, test } from "bun:test";
import { AudioBus } from "../src/AudioBus";

const node = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });

/** Ein AudioContext, von dem nur Zustand und `resume` zählen. */
function fakeContext(state: string): { context: AudioContext; resumed: () => number } {
  let resumed = 0;
  const context = {
    state,
    destination: {},
    createGain: node,
    resume: () => {
      resumed++;
      return Promise.resolve();
    },
  };
  return { context: context as unknown as AudioContext, resumed: () => resumed };
}

test("nach einem Anruf („interrupted“ unter iOS) setzt die nächste Eingabe den Ton fort", async () => {
  for (const [state, calls] of [
    ["suspended", 1],
    ["interrupted", 1],
    ["running", 0],
    ["closed", 0],
  ] as const) {
    const { context, resumed } = fakeContext(state);
    await new AudioBus(context).resume();
    expect([state, resumed()]).toEqual([state, calls]);
  }
});
