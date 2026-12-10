import {
  highscoreTable,
  settingsItems,
  type GameUi,
  type UiField,
  type UiImage,
  type UiItem,
  type UiReply,
  type UiScreen,
  type UiValues,
} from "@clove/core";
import type { DovezConfig } from "../config";
import { type HighscoreEntry, NAME_MAX } from "../highscore";
import type { Lang } from "../lang";
import { EMPTY_SLOT } from "../saveGame";
import {
  BONUS_ENTRIES,
  BONUS_LEVELS,
  type Rnd,
  bonusCount,
  newPlayerIds,
  playerName,
} from "./menuRules";
import { type MenuTexts, menuTexts } from "./menuTexts";

/**
 * Hauptmenü als HTML-Bildschirme der Shell (`GameHost.ui`): dieselben Seiten
 * und Texte wie `MenuLoop` (`0x559630`) — Neu → Spieler → Schiff → Namen,
 * Laden, Optionen, Bonuslevel, Highscore, Exit —, aber als Folge von
 * `ui.show`-Aufrufen statt der Knopfleiste im Canvas. Die Optionen werden bei
 * jeder Änderung gespeichert (wie bisher im Port) und stehen auf einer Seite:
 * Grundeinstellungen und Vibration als Felder, Tastenbelegung, Ton und
 * Darstellung sind die gemeinsamen Seiten der Shell (`ui.settings`).
 */

export type MenuResult =
  | {
      readonly kind: "new";
      readonly players: 1 | 2;
      readonly ship: 0 | 1;
      readonly names: readonly string[];
      readonly ids: readonly number[];
      /** Bonuslevel (`Me.1158`, `Lvl`), sonst Kampagne. */
      readonly bonus: string | undefined;
    }
  | { readonly kind: "load"; readonly slot: number }
  /** Osterei: „lov“ im Hauptmenü getippt (im Original L, O und V gleichzeitig). */
  | { readonly kind: "love" }
  | { readonly kind: "exit" };

/** Töne des Menüs (`LoadMenuSound`): `plingding` beim Bewegen, `dude` beim Bestätigen. */
type MenuSound = "dude" | "plingding";

export interface HtmlMenuOptions {
  readonly ui: GameUi;
  readonly lang: Lang;
  /** Die `Rnd`-Folge des Spiels (Spiel-IDs nach der Namenseingabe). */
  readonly rnd: Rnd;
  /** Geschaffte Durchgänge (`[0x588080]`): Bonus ab einem. */
  readonly passes: number;
  readonly highscores: readonly HighscoreEntry[];
  /** Beschriftungen der Plätze 1…21, `undefined` = kein Spielstand. */
  readonly slots: readonly (string | undefined)[];
  readonly config: DovezConfig;
  /** Spieleranzahl, Namen und IDs aus dem letzten Spiel der Sitzung. */
  readonly players: 1 | 2;
  readonly names: readonly string[];
  readonly ids: readonly number[];
  /** Jede geänderte Option (speichern, Tasten und Musikpegel übernehmen). */
  readonly onConfig: (c: DovezConfig) => void;
  readonly sound?: ((name: MenuSound) => void) | undefined;
  /** Anzahl der Gamepads mit Vibrationsmotor. */
  readonly pads?: (() => number) | undefined;
  readonly rumble?: ((pad: number, magnitude: number) => void) | undefined;
  readonly logo?: UiImage | undefined;
  /** Vorschau der Schiffsauswahl (0 D-Tonator, 1 D-Phyton). */
  readonly shipImage?: ((ship: 0 | 1) => UiImage | undefined) | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** Probeimpuls der Vibrationszeilen: 20 Durchläufe à 18 ms. */
const PULSE_MS = 360;

type Page = "main" | "players" | "ship" | "names" | "load" | "options" | "bonus" | "score";

/** Der Bildschirm wurde von außen geschlossen (Spiel beendet). */
const ABORTED = Symbol("aborted");

/** Die ersten drei Einträge des Hauptmenüs; danach Bonus bzw. Highscore und zuletzt Ende. */
const MAIN_IDS = ["new", "load", "options"] as const;

/** Ein Durchlauf des Hauptmenüs bis Spielstart, Laden, Osterei oder Exit. */
export function htmlMenu(o: HtmlMenuOptions): Promise<MenuResult> {
  return new HtmlMenu(o).run();
}

/**
 * Zwei Texte einer Umschaltzeile („Trägheit: Ein“/„Trägheit: Aus“) als Feld:
 * gemeinsame Wörter vorn werden die Beschriftung, der Rest die Werte.
 */
export function splitChoice(on: string, off: string): { label: string; on: string; off: string } {
  const a = on.split(" ");
  const b = off.split(" ");
  let n = 0;
  while (n < a.length - 1 && n < b.length - 1 && a[n] === b[n]) n++;
  return {
    label: a.slice(0, n).join(" ").replace(/:$/, ""),
    on: a.slice(n).join(" "),
    off: b.slice(n).join(" "),
  };
}

/** Umschaltzeile der Grundeinstellungen als Auswahlfeld (`on`/`off`). */
function choiceField(id: string, text: (v: boolean) => string, value: boolean): UiField {
  const s = splitChoice(text(true), text(false));
  return {
    kind: "choice",
    id,
    label: s.label,
    options: [
      { value: "on", label: s.on },
      { value: "off", label: s.off },
    ],
    value: value ? "on" : "off",
  };
}

class HtmlMenu {
  private config: DovezConfig;
  private players: 1 | 2;
  private ship: 0 | 1 = 0;
  private bonus: string | undefined;
  private bonusFrom: Page = "options";
  private readonly names: string[];
  /** Zuletzt gewählter Eintrag je Seite (Vorauswahl beim Zurückkehren). */
  private readonly chosen = new Map<Page, string>();
  private readonly t: MenuTexts;
  private readonly bonusOn: boolean;

  constructor(private readonly o: HtmlMenuOptions) {
    this.config = o.config;
    this.players = o.players;
    this.names = [o.names[0] ?? "", o.names[1] ?? ""];
    this.t = menuTexts(o.lang);
    this.bonusOn = o.passes !== 0;
  }

  async run(): Promise<MenuResult> {
    let page: Page = "main";
    try {
      for (;;) {
        const next = await this.page(page);
        if (typeof next !== "string") return next;
        page = next;
      }
    } catch (e) {
      if (e === ABORTED) return { kind: "exit" };
      throw e;
    }
  }

  /** Töne nach dem Abarbeiten der Änderung (der neue Pegel gilt schon). */
  private play(name: MenuSound): void {
    const s = this.o.sound;
    if (s) queueMicrotask(() => s(name));
  }

  private readonly sounds = {
    move: () => this.play("plingding"),
    select: () => this.play("dude"),
  };

  private async ask(page: Page, screen: UiScreen): Promise<UiReply> {
    const r = await this.o.ui.show(screen, this.o.signal);
    if (r.id === "aborted" || this.o.signal?.aborted) throw ABORTED;
    if (screen.kind === "menu") this.chosen.set(page, r.id);
    return r;
  }

  /** Menüseite: Titel, Einträge, Esc → `back`. */
  private menu(
    page: Page,
    title: string,
    items: readonly UiItem[],
    extra: { columns?: number; selected?: string } = {},
  ): Promise<UiReply> {
    return this.ask(page, {
      kind: "menu",
      title,
      items,
      back: "back",
      selected: this.chosen.get(page) ?? items.find((i) => !i.disabled)?.id ?? "",
      sounds: this.sounds,
      ...extra,
    });
  }

  private setConfig(c: DovezConfig): void {
    this.config = c;
    this.o.onConfig(c);
  }

  private page(p: Page): Promise<Page | MenuResult> {
    switch (p) {
      case "main":
        return this.main();
      case "players":
        return this.playersPage();
      case "ship":
        return this.shipPage();
      case "names":
        return this.namesPage();
      case "load":
        return this.loadPage();
      case "options":
        return this.optionsPage();
      case "bonus":
        return this.bonusPage();
      case "score":
        return this.scorePage();
    }
  }

  /**
   * Seite 3. Die Aktionen hängen hier an der Bedeutung, nicht am Index wie im
   * Original: das russische „Бонус“ öffnet die Bonusseite (im Original die Highscores).
   */
  private async main(): Promise<Page | MenuResult> {
    const m = this.t.main(this.bonusOn);
    const n = m.entries.length;
    const items = m.entries.map((label, i) => ({
      id: MAIN_IDS[i] ?? (i === n - 1 ? "exit" : this.o.lang === "ru" ? "bonus" : "score"),
      label,
    }));
    const r = await this.ask("main", {
      kind: "menu",
      title: m.title,
      items,
      selected: this.chosen.get("main") ?? "new",
      back: "exit",
      // L + O + V (`0x546C30`): im HTML-Menü als getippte Folge
      secret: { lov: "love" },
      sounds: this.sounds,
      ...(this.o.logo ? { logo: this.o.logo } : {}),
      // wie das Titelmenü von DOVE: die Highscores daneben
      aside: [highscoreTable(this.o.highscores, { caption: "Highscore" })],
    });
    switch (r.id) {
      case "new":
        this.bonus = undefined;
        return "players";
      case "load":
        return "load";
      case "options":
        return "options";
      case "score":
        return "score";
      case "bonus":
        this.bonusFrom = "main";
        return "bonus";
      case "love":
        return { kind: "love" };
      default:
        return { kind: "exit" };
    }
  }

  /** Seite 10: Spieleranzahl. */
  private async playersPage(): Promise<Page> {
    const { title, entries } = this.t.players;
    const r = await this.menu(
      "players",
      title,
      [
        { id: "1", label: entries[0] },
        { id: "2", label: entries[1] },
        { id: "back", label: entries[2] },
      ],
      { selected: String(this.players) },
    );
    if (r.id === "1" || r.id === "2") {
      this.players = r.id === "1" ? 1 : 2;
      return "ship";
    }
    return this.bonus ? "bonus" : "main";
  }

  /** Seite 1: Schiff, mit Vorschaubild. */
  private async shipPage(): Promise<Page> {
    const { title, entries } = this.t.ship;
    const item = (ship: 0 | 1): UiItem => {
      const image = this.o.shipImage?.(ship);
      return { id: String(ship), label: entries[ship], ...(image ? { image } : {}) };
    };
    const r = await this.menu("ship", title, [item(0), item(1), { id: "back", label: entries[2] }]);
    if (r.id === "0" || r.id === "1") {
      this.ship = r.id === "0" ? 0 : 1;
      return "names";
    }
    return "players";
  }

  /** Seite 2: Namen (je Spieler höchstens 16 Zeichen, leer → „Bruce“), dann die Spiel-IDs. */
  private async namesPage(): Promise<Page | MenuResult> {
    const players = this.players;
    const fields = Array.from({ length: players }, (_, p) => ({
      id: `name${p}`,
      label: this.t.namePrompt(p + 1),
      max: NAME_MAX,
      value: this.names[p] ?? "",
    }));
    const r = await this.ask("names", {
      kind: "input",
      title: this.t.ship.entries[this.ship],
      fields,
      ok: "OK",
      back: "back",
      sounds: { select: this.sounds.select },
    });
    if (r.id !== "ok") return "ship";
    const names = fields.map((f) => playerName(String(r.values?.[f.id] ?? ""), this.o.lang));
    names.forEach((n, p) => (this.names[p] = n));
    const ids = newPlayerIds(this.o.rnd, players, this.o.passes, this.o.highscores, this.o.ids);
    return { kind: "new", players, ship: this.ship, names, ids, bonus: this.bonus };
  }

  /** Seite 20: 21 Plätze, leere gesperrt, Vorauswahl „Zurück“. */
  private async loadPage(): Promise<Page | MenuResult> {
    const items: UiItem[] = this.o.slots.map((s, i) => ({
      id: `slot${i + 1}`,
      label: s ?? EMPTY_SLOT,
      ...(s === undefined ? { disabled: true } : {}),
    }));
    items.push({ id: "back", label: this.t.back });
    const r = await this.menu("load", this.t.load.title, items, { columns: 3, selected: "back" });
    const slot = /^slot(\d+)$/.exec(r.id)?.[1];
    return slot ? { kind: "load", slot: Number(slot) } : "main";
  }

  /** Pads mit Vibrationsmotor, die die Optionen zeigen (höchstens zwei Spieler). */
  private pads(): number {
    return Math.min(2, this.o.pads?.() ?? 0);
  }

  /** Felder der Optionen: drei Schalter (Seite 31), je Pad mit Motor Vibration und Stärke (Seite 33). */
  private optionFields(pads: number): UiField[] {
    const g = this.t.game;
    const kt = this.t.keys;
    const c = this.config;
    const out: UiField[] = [
      choiceField("forceKey", g.forceKey, c.qNormal),
      choiceField("arrange", g.arrange, c.autoArrange),
      choiceField("inertia", g.inertia, c.realistic),
    ];
    for (let pad = 0; pad < pads; pad++) {
      const group = `${kt.vibration} Pad ${pad + 1}`;
      const s = c.vibrationStrength[pad]!;
      out.push(
        {
          kind: "choice",
          id: `vibration${pad}`,
          group,
          label: kt.vibration,
          options: [
            { value: "on", label: kt.bool[0] },
            { value: "off", label: kt.bool[1] },
          ],
          value: c.vibration[pad] ? "on" : "off",
        },
        {
          kind: "range",
          id: `strength${pad}`,
          group,
          label: kt.strength,
          min: 500,
          max: 10000,
          step: 500,
          value: s,
          text: (s / 1000).toFixed(1).replace(".", kt.decimal),
        },
      );
    }
    return out;
  }

  /** Übernimmt die Werte; das Pad des geänderten Felds (`changed`) bekommt einen Probeimpuls. */
  private applyOptions(v: UiValues, pads: number, changed?: string): void {
    const c = this.config;
    const flag = (id: string, d: boolean) => (v[id] === undefined ? d : v[id] === "on");
    const on: [boolean, boolean] = [c.vibration[0], c.vibration[1]];
    const s: [number, number] = [c.vibrationStrength[0], c.vibrationStrength[1]];
    for (let pad = 0; pad < pads; pad++) {
      on[pad] = flag(`vibration${pad}`, on[pad]!);
      const x = v[`strength${pad}`];
      if (x !== undefined) s[pad] = Math.max(500, Math.min(10000, Math.round(+x / 500) * 500));
    }
    const next: DovezConfig = {
      ...c,
      qNormal: flag("forceKey", c.qNormal),
      autoArrange: flag("arrange", c.autoArrange),
      realistic: flag("inertia", c.realistic),
      vibration: on,
      vibrationStrength: s,
    };
    if (
      next.qNormal !== c.qNormal ||
      next.autoArrange !== c.autoArrange ||
      next.realistic !== c.realistic ||
      on[0] !== c.vibration[0] ||
      on[1] !== c.vibration[1] ||
      s[0] !== c.vibrationStrength[0] ||
      s[1] !== c.vibrationStrength[1]
    )
      this.setConfig(next);
    const [, kind, pad] = /^(vibration|strength)(\d)$/.exec(changed ?? "") ?? [];
    if (pad !== undefined) {
      const p = Number(pad);
      this.pulse(p, kind === "strength" ? s[p]! / 10000 : 1);
    }
  }

  /**
   * Seite 30 als ein Formular: die Grundeinstellungen des Spiels und die Vibration
   * (nur mit Pad mit Motor) als Felder, jede Änderung gilt sofort; als Aktionen die
   * gemeinsamen Seiten der Shell (Tastenbelegung, Ton, Darstellung), (Bonus), Zurück.
   */
  private async optionsPage(): Promise<Page> {
    const m = this.t.options(this.bonusOn);
    const n = m.entries.length;
    const pads = this.pads();
    const r = await this.ask("options", {
      kind: "form",
      title: m.title,
      fields: this.optionFields(pads),
      actions: [
        ...(this.o.ui.settings ? settingsItems(this.o.lang) : []),
        // ohne „Lautstärke“ und „Tastenkonfiguration“ bleibt vom Original der Bonus (Index 3)
        ...(n === 5 ? [{ id: "bonus", label: m.entries[3]! }] : []),
        { id: "back", label: m.entries[n - 1]! },
      ],
      back: "back",
      sounds: this.sounds,
      onChange: (v, changed) => {
        this.applyOptions(v, pads, changed);
        return this.optionFields(pads);
      },
    });
    if (r.values) this.applyOptions(r.values, pads);
    switch (r.id) {
      case "keys":
      case "audio":
      case "display":
        await this.o.ui.settings?.(r.id, this.o.signal);
        if (this.o.signal?.aborted) throw ABORTED;
        return "options";
      case "bonus":
        this.bonusFrom = "options";
        return "bonus";
      default:
        return "main";
    }
  }

  private pulse(pad: number, magnitude: number): void {
    const rumble = this.o.rumble;
    if (!rumble) return;
    rumble(pad, magnitude);
    setTimeout(() => rumble(pad, 0), PULSE_MS);
  }

  /** Seite 40: freigeschaltete Bonuslevel, gestartet als Einzellevel. */
  private async bonusPage(): Promise<Page> {
    const items: UiItem[] = BONUS_ENTRIES.slice(0, bonusCount(this.o.passes)).map((label, i) => ({
      id: `bonus${i}`,
      label,
    }));
    items.push({ id: "back", label: this.t.bonus.back });
    const r = await this.menu("bonus", this.t.bonus.title, items);
    const i = /^bonus(\d)$/.exec(r.id)?.[1];
    if (i === undefined) return this.bonusFrom;
    this.bonus = BONUS_LEVELS[Number(i)];
    this.chosen.set("players", "1");
    return "players";
  }

  /** Seite 50: die zehn Plätze der Highscoreliste. */
  private async scorePage(): Promise<Page> {
    const title = this.o.lang === "ru" ? "Highscore" : (this.t.main(false).entries[3] ?? "");
    await this.ask("score", {
      kind: "menu",
      title,
      blocks: [highscoreTable(this.o.highscores)],
      items: [{ id: "back", label: this.t.scoreBack }],
      back: "back",
      sounds: this.sounds,
    });
    return "main";
  }
}
