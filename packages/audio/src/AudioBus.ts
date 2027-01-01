/**
 * Ein AudioContext, vier Pegel: Master → Musik, Effekte, Sprache. Die Shell
 * erzeugt den Bus (bei der ersten Nutzergeste), das Spiel spielt nur über ihn ab.
 */
export class AudioBus {
  readonly master: GainNode;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly voice: GainNode;

  constructor(readonly context: AudioContext) {
    this.master = context.createGain();
    this.music = context.createGain();
    this.sfx = context.createGain();
    this.voice = context.createGain();
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.voice.connect(this.master);
    this.master.connect(context.destination);
  }

  /**
   * Browser starten Kontexte ohne Nutzergeste angehalten; iOS hält einen laufenden
   * bei einem Anruf an und nennt das „interrupted“.
   */
  resume(): Promise<void> {
    const { state } = this.context;
    return state === "running" || state === "closed" ? Promise.resolve() : this.context.resume();
  }

  setVolume(channel: "master" | "music" | "sfx" | "voice", value: number): void {
    this[channel].gain.value = Math.max(0, Math.min(1, value));
  }

  dispose(): void {
    this.master.disconnect();
    void this.context.close();
  }
}
