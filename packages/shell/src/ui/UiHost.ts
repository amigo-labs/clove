import type {
  AudioHost,
  ControlsSheet,
  GameUi,
  UiBlock,
  UiBrand,
  UiConfirm,
  UiField,
  UiForm,
  UiImage,
  UiInput,
  UiItem,
  UiMenu,
  UiNotice,
  UiReply,
  UiScreen,
  UiStage,
  UiStageItem,
  UiText,
  UiValues,
} from "@clove/core";
import { h } from "../dom";
import {
  NAV_CODES,
  NavEdges,
  SecretMatcher,
  moveIndex,
  rangeValueAt,
  stageItemCss,
  type NavAction,
  type UiGateState,
} from "./model";

interface UiHostOptions {
  /** Hierhin zeichnet der UiHost: die Overlay-Schicht der Bühne bzw. eine Seite. */
  readonly mount: HTMLElement;
  /** Bekommt `data-ui="over"|"page"`, solange ein Bildschirm offen ist (Bühne: Canvas abblenden). */
  readonly frame: HTMLElement;
  /** Audio der Shell; Videos laufen über den Musik-Kanal. */
  readonly audio?: AudioHost | undefined;
  /** Gehaltene Navigationscodes von Pad und Touch-Tasten (Pfeile, Enter, Escape). */
  readonly polled: () => ReadonlySet<string>;
  /** Tastenübersicht als HTML (Pause, Launcher); `game` wählt die Belegung. */
  readonly controls: (sheet: ControlsSheet, game?: string) => HTMLElement;
  /** Weitere Navigationstasten aus der Tastenbelegung des Spiels (z. B. WASD, Feuer). */
  readonly navKeys?: () => ReadonlyMap<string, NavAction>;
}

/** Ein gezeichneter Bildschirm: Bedienelemente und eigene Reaktionen auf Aktionen. */
interface View {
  readonly el: HTMLElement;
  /** Fokussierbare Elemente in Navigationsreihenfolge. */
  focusables(): HTMLElement[];
  readonly columns?: number;
  /** Eigene Behandlung einer Aktion (Wert ändern, blättern); `true` = erledigt. */
  handle?(action: NavAction, focused: HTMLElement | undefined): boolean;
  /** Tastendruck vor der Navigation (Tastenaufnahme); `true` = verbraucht. */
  key?(e: KeyboardEvent): boolean;
  readonly initial?: HTMLElement | undefined;
  stop?(): void;
}

type Resolve = (reply: UiReply) => void;

const FIRST_FOCUS = "button:not([disabled]), input, [data-field], [tabindex='0']";

/** So weit (CSS-Pixel) neben dem Balken eines Reglers zählt ein Klick noch. */
const METER_SLACK = 10;
/** Ab diesem Weg (CSS-Pixel) zieht ein Finger den Regler, darunter scrollt oder tippt er. */
const TOUCH_SLOP = 6;

type KeyField = Extract<UiField, { kind: "key" }>;
type RangeField = Extract<UiField, { kind: "range" }>;

/** `data-field` des fokussierten Elements (Formularfeld), sonst `undefined`. */
const focusedField = (): string | undefined =>
  document.activeElement instanceof HTMLElement
    ? document.activeElement.dataset["field"]
    : undefined;

/** Codes eines Tastenfelds aus seinem Wert in `UiValues`. */
function keyCodes(v: string | number | undefined): string[] {
  return String(v ?? "")
    .split(" ")
    .filter((c) => c !== "");
}

/** Hintergrund-Position in Prozent: bleibt beim Skalieren des Elements richtig. */
function bgPos(off: number, size: number, sheet: number): string {
  return sheet === size ? "0%" : `${((off / (sheet - size)) * 100).toFixed(4)}%`;
}

/** CSS für einen Ausschnitt eines Bildes, skalierbar über die Breite des Elements. */
function imageNode(img: UiImage, cls = "ui-image"): HTMLElement {
  if ("url" in img) {
    return h("img", {
      class: cls,
      src: img.url,
      width: String(img.w),
      height: String(img.h),
      alt: img.alt ?? "",
      draggable: "false",
    });
  }
  const s = img.sprite;
  const el = h("span", { class: `${cls} ui-sprite`, role: "img", "aria-label": img.alt ?? "" });
  el.style.cssText = [
    `width:${s.w}px`,
    `aspect-ratio:${s.w} / ${s.h}`,
    `background-image:url("${encodeURI(s.url)}")`,
    `background-size:${((s.sheetW / s.w) * 100).toFixed(4)}% ${((s.sheetH / s.h) * 100).toFixed(4)}%`,
    `background-position:${bgPos(s.x, s.w, s.sheetW)} ${bgPos(s.y, s.h, s.sheetH)}`,
  ].join(";");
  return el;
}

/**
 * HTML-Bildschirme der Spiele (`GameHost.ui`): zeichnet sie über bzw. statt des
 * Canvas in die Overlay-Schicht der Bühne und bedient sie mit Tastatur, Maus, Touch
 * und Gamepad. Solange einer offen ist, sperrt `state()` die Spieltasten.
 */
export class UiHost implements GameUi {
  private readonly root = h("div", { class: "ui-root" });
  private generation = 0;
  private open: { view: View; screen: UiScreen; resolve: Resolve } | undefined;
  private readonly edges = new NavEdges();
  private raf = 0;
  private disposed = false;
  private secret: SecretMatcher | undefined;
  private brandInfo: UiBrand | undefined;
  /** Zuletzt fokussiertes Element: nach einem Klick ins Leere geht es dort weiter. */
  private lastFocus: HTMLElement | undefined;

  constructor(private readonly o: UiHostOptions) {
    o.mount.append(this.root);
    window.addEventListener("keydown", this.onKey, true);
    const poll = (now: number) => {
      if (this.open) for (const a of this.edges.next(o.polled(), now)) this.act(a);
      this.raf = requestAnimationFrame(poll);
    };
    this.raf = requestAnimationFrame(poll);
  }

  /** Marke für den Kopf der Seitenbildschirme (`GameUi.brand`). */
  brand(b: UiBrand | undefined): void {
    this.brandInfo = b;
  }

  state(): UiGateState {
    return { open: this.open !== undefined, generation: this.generation };
  }

  show(screen: UiScreen, signal?: AbortSignal): Promise<UiReply> {
    if (this.disposed) return new Promise(() => undefined);
    this.close({ id: "aborted" });
    // was den Bildschirm öffnete (Start am Pad, ⏸) oder noch feuert, bedient ihn nicht gleich
    this.edges.prime(this.o.polled());
    this.generation++;
    return new Promise<UiReply>((resolve) => {
      const view = this.render(screen);
      this.open = { view, screen, resolve };
      this.secret =
        screen.kind === "menu" && screen.secret ? new SecretMatcher(screen.secret) : undefined;
      const frame = h(
        "section",
        {
          class: "ui-screen",
          role: "dialog",
          "aria-modal": "true",
          "data-kind": screen.kind,
          ...(screen.theme ? { "data-game": screen.theme } : {}),
          ...(screen.chrome ? { "data-chrome": screen.chrome } : {}),
          ...(screen.title ? { "aria-label": screen.title } : {}),
        },
        view.el,
      );
      this.lastFocus = undefined;
      frame.addEventListener("focusin", (e) => {
        if (e.target instanceof HTMLElement) this.lastFocus = e.target;
      });
      this.root.replaceChildren(frame);
      this.o.frame.dataset["ui"] = screen.over === "level" ? "over" : "page";
      const first = view.initial ?? view.el.querySelector<HTMLElement>(FIRST_FOCUS) ?? undefined;
      first?.focus({ preventScroll: true });
      signal?.addEventListener("abort", () => {
        if (this.open?.view === view) this.close({ id: "aborted" });
      });
    });
  }

  /** Beantwortet den offenen Bildschirm. */
  private close(reply: UiReply): void {
    const cur = this.open;
    if (!cur) return;
    this.open = undefined;
    this.secret = undefined;
    cur.view.stop?.();
    this.root.replaceChildren();
    // folgt sofort der nächste Bildschirm (Untermenü), blitzt der Canvas nicht auf
    requestAnimationFrame(() => {
      if (!this.open) delete this.o.frame.dataset["ui"];
    });
    cur.resolve(reply);
  }

  /** Auswahlton, dann die Antwort. */
  private pick(s: UiScreen, id: string, values?: UiValues): void {
    s.sounds?.select?.();
    this.reply(id, values);
  }

  private reply(id: string, values?: UiValues): void {
    this.close(values ? { id, values } : { id });
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const cur = this.open;
    if (!cur) return;
    // Kürzel des Browsers bleiben ihm; Strg und Alt allein lassen sich als Taste belegen
    const chord = e.altKey || e.ctrlKey || e.metaKey;
    if (chord && !/^(Control|Alt)/.test(e.code)) return;
    if (cur.view.key?.(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (chord) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type === "text";
    // belegte Spieltasten (WASD, Feuer) bedienen mit, nur nicht beim Tippen
    const action = NAV_CODES[e.code] ?? (typing ? undefined : this.o.navKeys?.().get(e.code));
    // auch die Ziffern des Nummernblocks sind beim Tippen Zeichen
    if (typing && (action === "left" || action === "right" || e.key.length === 1)) return;
    if (action) {
      e.preventDefault();
      // gehaltene Enter/Esc (die die Pause öffnete) wiederholen nicht
      if (!e.repeat || (action !== "ok" && action !== "back")) this.act(action);
      return;
    }
    if (this.secret && e.key.length === 1) {
      const id = this.secret.feed(e.key);
      if (id) this.reply(id);
    }
  };

  private act(action: NavAction): void {
    const cur = this.open;
    if (!cur) return;
    const items = cur.view.focusables();
    const focused = items.find((el) => el === document.activeElement) ?? this.resume(items);
    if (cur.view.handle?.(action, focused)) return;
    if (action === "back") {
      if (cur.screen.back) this.reply(cur.screen.back);
      return;
    }
    if (action === "ok") {
      (focused ?? items[0])?.click();
      return;
    }
    const next = moveIndex(
      focused ? items.indexOf(focused) : -1,
      items.length,
      action,
      cur.view.columns,
    );
    const el = items[next];
    if (el && el !== document.activeElement) {
      el.focus();
      el.scrollIntoView?.({ block: "nearest" });
      cur.screen.sounds?.move?.();
    }
  }

  /**
   * Ohne Fokus (Klick ins Leere): der zuletzt gewählte Eintrag, damit Enter nicht den
   * ersten auslöst. Formularfelder zeichnen sich neu, sie gelten über ihre ID.
   */
  private resume(items: readonly HTMLElement[]): HTMLElement | undefined {
    const last = this.lastFocus;
    if (!last) return undefined;
    const field = last.dataset["field"];
    return items.find((el) => el === last || (field && el.dataset["field"] === field));
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKey, true);
    const cur = this.open;
    this.open = undefined;
    cur?.view.stop?.();
    this.root.remove();
    delete this.o.frame.dataset["ui"];
  }

  // ---- Zeichnen -----------------------------------------------------------

  private render(s: UiScreen): View {
    switch (s.kind) {
      case "menu":
        return this.menu(s);
      case "form":
        return this.form(s);
      case "text":
        return this.text(s);
      case "input":
        return this.input(s);
      case "confirm":
        return this.confirm(s);
      case "notice":
        return this.notice(s);
      case "stage":
        return this.stage(s);
    }
  }

  /** Kopf mit der Marke des Spiels: auf Seitenbildschirmen ohne eigenes großes Logo. */
  private brandHead(s: UiScreen): HTMLElement | false {
    const b = this.brandInfo;
    if (!b || s.over === "level" || s.chrome === "none" || (s.kind === "menu" && s.logo))
      return false;
    return h(
      "div",
      { class: "ui-brand" },
      b.logo
        ? imageNode(b.logo, "ui-image ui-brand-logo")
        : h("span", { class: "ui-brand-name" }, b.name),
    );
  }

  private panel(s: UiScreen, ...children: (Node | false | undefined)[]): HTMLElement {
    return h(
      "div",
      { class: "ui-panel" },
      this.brandHead(s),
      // großes Logo (Hauptmenü) über dem Titel, wie die Marke auf allen anderen Seiten
      s.kind === "menu" && s.logo ? h("div", { class: "ui-logo" }, imageNode(s.logo)) : false,
      s.title || s.subtitle
        ? h(
            "header",
            { class: "ui-head" },
            s.title ? h("h1", { class: "ui-title" }, s.title) : false,
            s.subtitle ? h("p", { class: "ui-subtitle" }, s.subtitle) : false,
          )
        : false,
      ...children,
    );
  }

  private block(b: UiBlock): HTMLElement {
    switch (b.kind) {
      case "lines":
        return h(
          "div",
          {
            class: `ui-lines${b.mono ? " mono" : ""}`,
            "data-tone": b.tone ?? "normal",
            "data-align": b.align ?? "left",
            ...(b.effect ? { "data-effect": b.effect } : {}),
          },
          b.heading ? h("h2", {}, b.heading) : false,
          ...b.lines.map((l) => h("p", {}, l === "" ? " " : l)),
        );
      case "table":
        return h(
          "table",
          { class: "ui-table" },
          b.caption ? h("caption", {}, b.caption) : false,
          b.head
            ? h("thead", {}, h("tr", {}, ...b.head.map((c) => h("th", { scope: "col" }, c))))
            : false,
          h(
            "tbody",
            {},
            ...b.rows.map((r, i) =>
              h(
                "tr",
                i === b.highlight ? { "data-highlight": true } : {},
                ...r.map((c) => h("td", {}, c)),
              ),
            ),
          ),
        );
      case "controls":
        return h("div", { class: "ui-controls" }, this.o.controls(b.sheet, b.game));
      case "image":
        return h("div", { class: "ui-figure" }, imageNode(b.image));
    }
  }

  private blocks(list: readonly UiBlock[] | undefined): HTMLElement | false {
    return list && list.length > 0
      ? h("div", { class: "ui-blocks" }, ...list.map((b) => this.block(b)))
      : false;
  }

  private itemButton(item: UiItem, onPick: () => void): HTMLButtonElement {
    return h(
      "button",
      {
        type: "button",
        class: "ui-item",
        "data-id": item.id,
        ...(item.theme ? { "data-game": item.theme } : {}),
        disabled: item.disabled === true,
        onclick: onPick,
      },
      item.icon ? h("span", { class: "ui-icon" }, imageNode(item.icon)) : false,
      h("span", { class: "ui-label" }, item.label),
      item.hint ? h("span", { class: "ui-hint" }, item.hint) : false,
    );
  }

  private menu(s: UiMenu): View {
    const preview = h("div", { class: "ui-preview", hidden: true });
    const showPreview = (item: UiItem) => {
      const parts = [
        ...(item.image ? [imageNode(item.image)] : []),
        ...(item.preview ?? []).map((b) => this.block(b)),
      ];
      preview.hidden = parts.length === 0;
      preview.replaceChildren(...parts);
    };
    const buttons = s.items.map((item) => {
      const b = this.itemButton(item, () => {
        this.pick(s, item.id);
      });
      b.addEventListener("focus", () => showPreview(item));
      return b;
    });
    const list = h("div", { class: "ui-items" }, ...buttons);
    if (s.columns && s.columns > 1) {
      list.dataset["grid"] = "";
      list.style.setProperty("--cols", String(s.columns));
    }
    // ohne eigene zweite Spalte steht eine Vorschau mit Inhalt (Tastenübersicht) daneben
    const sidePreview = !s.aside?.length && s.items.some((i) => i.preview?.length);
    const main = h(
      "div",
      { class: "ui-main" },
      this.blocks(s.blocks),
      list,
      !sidePreview && preview,
    );
    const aside = sidePreview
      ? h("aside", { class: "ui-aside" }, preview)
      : s.aside && s.aside.length > 0
        ? h("aside", { class: "ui-aside" }, ...s.aside.map((b) => this.block(b)))
        : false;
    const el = this.panel(s, h("div", { class: aside ? "ui-body split" : "ui-body" }, main, aside));
    const selected = buttons.find((b) => b.dataset["id"] === s.selected && !b.disabled);
    return {
      el,
      focusables: () => buttons.filter((b) => !b.disabled),
      ...(s.columns ? { columns: s.columns } : {}),
      initial: selected ?? buttons.find((b) => !b.disabled),
    };
  }

  private form(s: UiForm): View {
    let fields = s.fields;
    const values: Record<string, string | number> = {};
    const box = h("div", { class: "ui-fields" });
    let capture: { field: KeyField; row: HTMLElement } | undefined;
    const changed = (id: string) => {
      const next = s.onChange?.({ ...values }, id);
      const focusedId = focusedField();
      if (next) {
        fields = next;
        sync();
      }
      // auch ohne neue Felder: der geänderte Wert selbst muss zu sehen sein
      draw();
      if (focusedId !== undefined) focusField(focusedId);
    };
    const focusField = (id: string) =>
      box.querySelector<HTMLElement>(`[data-field="${id}"]`)?.focus({ preventScroll: true });
    const cycle = (f: Extract<UiField, { kind: "choice" }>, d: number) => {
      const i = f.options.findIndex((o) => o.value === values[f.id]);
      const n = f.options.length;
      values[f.id] = f.options[(((i + d) % n) + n) % n]!.value;
      s.sounds?.move?.();
      changed(f.id);
    };
    const step = (f: RangeField, d: number) =>
      setRange(f, Math.min(f.max, Math.max(f.min, Number(values[f.id]) + d * f.step)));
    const setRange = (f: RangeField, v: number) => {
      if (v === values[f.id]) return;
      values[f.id] = v;
      s.sounds?.move?.();
      changed(f.id);
    };

    const keyLabel = (code: string) => s.keyText?.(code) ?? code;
    /** Tastenfeld ändern: Taste dazu (voll: ersetzt die letzte) bzw. eine entfernen. */
    const setKeys = (f: KeyField, codes: readonly string[]) => {
      values[f.id] = codes.join(" ");
      s.sounds?.select?.();
      changed(f.id);
      focusField(f.id);
    };
    const addKey = (f: KeyField, code: string) => {
      const cur = keyCodes(values[f.id]);
      if (cur.includes(code)) return setKeys(f, cur);
      setKeys(f, cur.length >= f.max ? [...cur.slice(0, f.max - 1), code] : [...cur, code]);
    };
    const removeKey = (f: KeyField, code?: string) => {
      const cur = keyCodes(values[f.id]);
      setKeys(f, code === undefined ? cur.slice(0, -1) : cur.filter((c) => c !== code));
    };
    const stopCapture = () => {
      if (capture) delete capture.row.dataset["capture"];
      capture = undefined;
    };
    const keyRow = (f: KeyField): HTMLElement => {
      const codes = keyCodes(values[f.id]);
      const chips = codes.map((code) =>
        h(
          "kbd",
          {},
          keyLabel(code),
          h(
            "button",
            {
              type: "button",
              class: "ui-key-remove",
              tabindex: "-1",
              "aria-label": `${keyLabel(code)} ✕`,
              onclick: (e) => {
                e.stopPropagation();
                removeKey(f, code);
              },
            },
            "✕",
          ),
        ),
      );
      const el = h(
        "div",
        {
          class: "ui-field ui-key",
          role: "button",
          tabindex: "0",
          "data-field": f.id,
          ...(f.warn ? { "data-warn": "" } : {}),
          onclick: () => {
            stopCapture();
            capture = { field: f, row: el };
            el.dataset["capture"] = "";
          },
          // woanders weiter: die nächste Taste gehört nicht mehr diesem Feld
          onfocusout: () => {
            if (capture?.row === el) stopCapture();
          },
        },
        h("span", { class: "ui-label" }, f.label),
        h(
          "span",
          { class: "ui-value ui-keys" },
          ...(chips.length > 0 ? chips : [h("span", { class: "ui-key-empty" }, "—")]),
          h("span", { class: "ui-key-add", "aria-hidden": "true" }, "＋"),
        ),
      );
      return el;
    };

    /** Wert unter dem Zeiger, `undefined` neben dem Balken (beim Ziehen `anywhere`). */
    const valueAt = (f: RangeField, e: MouseEvent, anywhere = false): number | undefined => {
      const r = box.querySelector(`[data-field="${f.id}"] meter`)?.getBoundingClientRect();
      if (!r || r.width <= 0) return undefined;
      const inside = e.clientX >= r.left - METER_SLACK && e.clientX <= r.right + METER_SLACK;
      return inside || anywhere ? rangeValueAt(f, (e.clientX - r.left) / r.width) : undefined;
    };
    // Regler ziehen: am Kasten, weil sich die Zeilen bei jeder Änderung neu zeichnen
    let drag: { f: RangeField; id: number; x: number; moved: boolean } | undefined;
    /** Eben gezogen: der Klick beim Loslassen zählt nicht als eigener. */
    let dragged = false;
    const dragTo = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.abs(e.clientX - drag.x) < TOUCH_SLOP) return;
      drag.moved = true;
      const v = valueAt(drag.f, e, true);
      if (v !== undefined) setRange(drag.f, v);
    };
    box.addEventListener("pointerdown", (e) => {
      dragged = false;
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      const id = e.target.closest<HTMLElement>(".ui-range")?.dataset["field"];
      const f = fields.find((x) => x.id === id);
      if (f?.kind !== "range" || valueAt(f, e) === undefined) return;
      drag = { f, id: e.pointerId, x: e.clientX, moved: false };
    });
    const dragEnd = (e: PointerEvent) => {
      if (e.pointerId !== drag?.id) return;
      dragged = drag.moved;
      drag = undefined;
    };
    window.addEventListener("pointermove", dragTo);
    window.addEventListener("pointerup", dragEnd);
    window.addEventListener("pointercancel", dragEnd);
    // die Anzeige erkannter Pads folgt dem Anstecken
    const onPads = () => {
      if (!capture) changed("");
    };
    window.addEventListener("gamepadconnected", onPads);
    window.addEventListener("gamepaddisconnected", onPads);

    const row = (f: UiField): Node => {
      if (f.kind === "info")
        return h(
          "p",
          { class: "ui-info", "data-info": f.id, "data-tone": f.tone ?? "normal" },
          f.text,
        );
      if (f.kind === "key") return keyRow(f);
      values[f.id] ??= f.value;
      const label = h("span", { class: "ui-label" }, f.label);
      if (f.kind === "choice") {
        const current = f.options.find((o) => o.value === values[f.id]) ?? f.options[0];
        const b = h(
          "button",
          {
            type: "button",
            class: "ui-field ui-choice",
            "data-field": f.id,
            onclick: (e) =>
              cycle(f, e.target instanceof Element && e.target.closest("[data-prev]") ? -1 : 1),
          },
          label,
          h(
            "span",
            { class: "ui-value" },
            h("span", { class: "ui-arrow", "aria-hidden": "true", "data-prev": true }, "◀"),
            h("span", {}, current?.label ?? ""),
            h("span", { class: "ui-arrow", "aria-hidden": "true" }, "▶"),
          ),
        );
        return f.hint
          ? h("div", { class: "ui-hinted" }, b, h("p", { class: "ui-hint" }, f.hint))
          : b;
      }
      const b = h(
        "button",
        {
          type: "button",
          class: "ui-field ui-range",
          "data-field": f.id,
          onclick: (e) => {
            if (dragged) return;
            // Zeiger auf dem Balken: dorthin; Enter und Klick daneben: eine Stufe mehr
            const v = e instanceof MouseEvent && e.detail > 0 ? valueAt(f, e) : undefined;
            if (v === undefined) step(f, 1);
            else setRange(f, v);
          },
        },
        label,
        h(
          "span",
          { class: "ui-value" },
          h("meter", { min: String(f.min), max: String(f.max), value: String(values[f.id]) }),
          h("span", { class: "ui-range-text" }, f.text ?? String(values[f.id])),
        ),
      );
      return b;
    };
    const draw = () => {
      stopCapture();
      const out: Node[] = [];
      let group: string | undefined;
      for (const f of fields) {
        if (f.group && f.group !== group) {
          group = f.group;
          out.push(h("h2", { class: "ui-group" }, group));
        }
        out.push(row(f));
      }
      box.replaceChildren(...out);
    };
    // Werte der Felder übernehmen; abgeleitete Felder (`onChange`) setzen sie neu
    const sync = () => {
      for (const f of fields) {
        if (f.kind === "key") values[f.id] = f.value.join(" ");
        else if (f.kind !== "info") values[f.id] = f.value;
      }
    };
    sync();
    draw();
    const actions = s.actions.map((a) =>
      this.itemButton(a, () => {
        this.pick(s, a.id, { ...values });
      }),
    );
    const el = this.panel(
      s,
      this.blocks(s.blocks),
      box,
      h("div", { class: "ui-actions" }, ...actions),
    );
    const fieldOf = (id: string | undefined) => fields.find((f) => f.id === id);
    return {
      el,
      focusables: () => [
        ...box.querySelectorAll<HTMLElement>("[data-field]"),
        ...actions.filter((a) => !a.disabled),
      ],
      handle: (action, focused) => {
        const f = fieldOf(focused?.dataset["field"]);
        if (!f || (action !== "left" && action !== "right")) return false;
        const d = action === "left" ? -1 : 1;
        if (f.kind === "choice") cycle(f, d);
        else if (f.kind === "range") step(f, d);
        return true;
      },
      key: (e) => {
        if (!capture) {
          // Rücktaste auf einem Tastenfeld entfernt dessen letzte Taste
          const f = fieldOf(focusedField());
          if (f?.kind !== "key" || (e.code !== "Backspace" && e.code !== "Delete")) return false;
          removeKey(f);
          return true;
        }
        if (e.repeat) return true;
        const { field } = capture;
        stopCapture();
        if (e.code === "Backspace" || e.code === "Delete") removeKey(field);
        else if (e.code !== "Escape" && (s.acceptKey?.(e.code) ?? true)) addKey(field, e.code);
        return true;
      },
      stop: () => {
        window.removeEventListener("pointermove", dragTo);
        window.removeEventListener("pointerup", dragEnd);
        window.removeEventListener("pointercancel", dragEnd);
        window.removeEventListener("gamepadconnected", onPads);
        window.removeEventListener("gamepaddisconnected", onPads);
      },
    };
  }

  private text(s: UiText): View {
    const scroller = h(
      "div",
      { class: "ui-scroll", tabindex: "0" },
      this.blocks(s.blocks),
      s.image ? h("div", { class: "ui-figure" }, imageNode(s.image)) : false,
    );
    const done = this.itemButton({ id: "done", label: s.done }, () => this.reply("done"));
    const el = this.panel(s, scroller, h("div", { class: "ui-actions" }, done));
    let raf = 0;
    let end: ReturnType<typeof setTimeout> | undefined;
    /** Stelle des selbst laufenden Textes; hoch/runter verschiebt sie. */
    let pos = 0;
    if (s.scroll !== "manual") {
      const speed = s.scroll.pxPerSecond;
      el.dataset["auto"] = "";
      let last = performance.now();
      const tick = (now: number) => {
        pos += (speed * (now - last)) / 1000;
        last = now;
        scroller.scrollTop = pos;
        if (pos >= scroller.scrollHeight - scroller.clientHeight && end === undefined)
          end = setTimeout(() => this.reply("done"), 2500);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    return {
      el,
      focusables: () => [done],
      initial: done,
      handle: (action) => {
        if (action !== "up" && action !== "down") return false;
        const d = action === "up" ? -48 : 48;
        pos = Math.max(0, pos + d);
        if (s.scroll === "manual") scroller.scrollBy({ top: d });
        return true;
      },
      stop: () => {
        cancelAnimationFrame(raf);
        clearTimeout(end);
      },
    };
  }

  private input(s: UiInput): View {
    const inputs = s.fields.map((f) =>
      h("input", {
        type: "text",
        class: "ui-text",
        "data-field": f.id,
        maxlength: String(f.max),
        value: f.value ?? "",
        autocomplete: "off",
        spellcheck: "false",
        "aria-label": f.label,
      }),
    );
    const submit = () => {
      const values: Record<string, string> = {};
      s.fields.forEach((f, i) => (values[f.id] = inputs[i]!.value));
      this.pick(s, "ok", values);
    };
    const ok = this.itemButton({ id: "ok", label: s.ok }, submit);
    const el = this.panel(
      s,
      s.lines ? this.block({ kind: "lines", lines: s.lines }) : false,
      h(
        "div",
        { class: "ui-fields" },
        ...s.fields.map((f, i) =>
          h(
            "label",
            { class: "ui-field ui-input" },
            h("span", { class: "ui-label" }, f.label),
            inputs[i]!,
          ),
        ),
      ),
      h("div", { class: "ui-actions" }, ok),
    );
    return {
      el,
      focusables: () => [...inputs, ok],
      initial: inputs[0],
      handle: (action, focused) => {
        if (action !== "ok" || !(focused instanceof HTMLInputElement)) return false;
        const i = inputs.indexOf(focused);
        if (i >= 0 && i < inputs.length - 1) inputs[i + 1]!.focus();
        else submit();
        return true;
      },
    };
  }

  private confirm(s: UiConfirm): View {
    const buttons = s.items.map((item) =>
      this.itemButton(item, () => {
        this.pick(s, item.id);
      }),
    );
    const count = h("div", { class: "ui-countdown", "aria-live": "polite" });
    let timer: ReturnType<typeof setInterval> | undefined;
    const countdown = s.countdown;
    let n = countdown?.from ?? 0;
    const run = (ms: number) => {
      clearInterval(timer);
      timer = setInterval(() => {
        n--;
        count.textContent = String(Math.max(0, n));
        if (n < 0) this.reply("timeout");
      }, ms);
    };
    if (countdown) {
      count.textContent = String(n);
      run(countdown.ms);
    }
    const el = this.panel(
      s,
      s.image ? h("div", { class: "ui-figure" }, imageNode(s.image)) : false,
      s.lines ? this.block({ kind: "lines", lines: s.lines, align: "center" }) : false,
      s.countdown ? count : false,
      h("div", { class: "ui-items", "data-row": "" }, ...buttons),
    );
    return {
      el,
      focusables: () => buttons.filter((b) => !b.disabled),
      columns: buttons.length,
      initial: buttons.find((b) => b.dataset["id"] === s.selected) ?? buttons[0],
      handle: (action) => {
        if (action !== "back" || !countdown?.faster) return false;
        run(countdown.ms / countdown.faster);
        return true;
      },
      stop: () => clearInterval(timer),
    };
  }

  private notice(s: UiNotice): View {
    const bar = s.progress ? h("progress", { class: "ui-progress", max: "1", value: "0" }) : false;
    const prompt = s.prompt ? h("p", { class: "ui-prompt", hidden: true }, s.prompt) : false;
    const el = this.panel(
      s,
      s.image ? h("div", { class: "ui-figure" }, imageNode(s.image)) : false,
      s.lines ? this.block({ kind: "lines", lines: s.lines, align: "center" }) : false,
      this.blocks(s.blocks),
      bar,
      prompt,
    );
    el.tabIndex = 0;
    const ready = () => !s.progress || s.progress() >= 1;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (bar && s.progress) bar.value = Math.min(1, s.progress());
      if (ready()) {
        if (prompt) prompt.hidden = false;
        if (s.until === "progress") {
          this.reply("ok");
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    if (typeof s.until === "object") timer = setTimeout(() => this.reply("timeout"), s.until.ms);
    el.addEventListener("click", () => {
      if (s.until !== "progress" && ready()) this.reply("ok");
    });
    return {
      el,
      focusables: () => [],
      initial: el,
      key: (e) => {
        if (s.until !== "any" || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return false;
        if (ready()) this.reply("ok");
        return true;
      },
      handle: (action) => {
        if (action === "back" && s.back) return false;
        if (s.until === "progress") return true;
        if ((action === "ok" || action === "back") && ready()) this.reply("ok");
        return true;
      },
      stop: () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      },
    };
  }

  /**
   * Bühne: die Elemente des Spiels als absolut gesetzte HTML-Elemente in einer
   * Fläche fester logischer Größe, per `transform` in den Platz eingepasst.
   */
  private stage(s: UiStage): View {
    const board = h("div", { class: "ui-stage-board" });
    board.style.cssText = `width:${s.width}px;height:${s.height}px;background:${s.background ?? "#000"}`;
    const el = h("div", { class: "ui-stage" }, board);
    el.tabIndex = 0;
    const pool: HTMLElement[] = [];
    const css: string[] = [];
    const texts: string[] = [];
    let raf = 0;
    let start: number | undefined;
    let stopped = false;
    const fit = () => {
      const k = Math.min(el.clientWidth / s.width, el.clientHeight / s.height);
      if (k > 0) board.style.transform = `translate(-50%, -50%) scale(${k.toFixed(4)})`;
    };
    const draw = (items: readonly UiStageItem[]) => {
      items.forEach((it, i) => {
        let node = pool[i];
        if (!node) {
          node = h("div", { class: "ui-stage-item" });
          pool[i] = node;
          board.append(node);
        }
        const style = stageItemCss(it);
        if (css[i] !== style) {
          css[i] = style;
          node.style.cssText = style;
        }
        const text = it.kind === "text" ? it.text : "";
        if ((texts[i] ?? "") !== text) {
          texts[i] = text;
          node.textContent = text;
        }
      });
      for (let i = items.length; i < pool.length; i++) {
        if (css[i] !== "display:none") {
          css[i] = "display:none";
          pool[i]!.style.cssText = "display:none";
        }
      }
    };
    const tick = (now: number) => {
      if (stopped) return;
      start ??= now;
      fit();
      const items = s.frame(now - start);
      if (!items) {
        this.reply("done");
        return;
      }
      draw(items);
      raf = requestAnimationFrame(tick);
    };
    // erst zeichnen, wenn die Bilder da sind (höchstens 3 s warten)
    const loads = (s.preload ?? []).map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.addEventListener("load", () => resolve());
          img.addEventListener("error", () => resolve());
          img.src = url;
        }),
    );
    void Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 3000))]).then(() => {
      if (!stopped) raf = requestAnimationFrame(tick);
    });
    const skip = () => this.reply("skip");
    el.addEventListener("click", skip);
    return {
      el,
      focusables: () => [],
      initial: el,
      handle: (action) => {
        if (action === "ok" || action === "back") skip();
        return true;
      },
      stop: () => {
        stopped = true;
        cancelAnimationFrame(raf);
      },
    };
  }
}
