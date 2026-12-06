import { type Draw, FIRE, H, SMOKE, W, lerp, noise, ramp, smooth, window } from "./kit";

/**
 * Die Zwischensequenzen als selbstgebaute Animationen: je Video des Originals
 * eine Szene aus den 2D-Grafiken des Spiels, nach dem Ablauf des Videos
 * nachgestellt. Die Länge gibt die Tonspur des Originals vor (`total`).
 */
export interface Scene {
  /** Atlanten (ohne `atlas/`), deren Grafiken die Szene braucht. */
  readonly atlases: readonly string[];
  /** Zeichnet das Bild zur Zeit `t` von `total` Sekunden. */
  draw(d: Draw, t: number, total: number): void;
}

const ZEPPELIN = "level1-2_zeppelin_boss";
const STATION = "level2-1_spacestation_i";
const INDUSTRY = "level3-1_industry_harbor";
const CITY = "level4-1_midtown_madness";
const OCEAN = "level5-1_atlantis";
const ICE = "level6-1_ice_palace";
const CAVES = "level6-2_caves";
const ALIEN = "level7-1_alienation";
const FINAL = "level7-4_finalboss";
const BASE = ["spiel", "standart", "loading"] as const;

/** So lange vor dem Ende blendet der Kapiteltitel ein. */
const TITLE = 3.4;

const TAU = Math.PI * 2;

/** Aufsteigende Rauchfahne ab (x, y). */
function plume(d: Draw, x: number, y: number, t: number, seed: number, scale = 1): void {
  for (let i = 0; i < 7; i++) {
    const u = (t * 0.25 + noise(i, seed)) % 1;
    d.img(
      "standart",
      SMOKE[i % SMOKE.length]!,
      x + 60 * u * (noise(i, seed + 1) - 0.3),
      y - 220 * u,
      {
        scale: scale * (1 + 3 * u),
        alpha: 0.5 * (1 - u),
        rot: 360 * noise(i, seed + 2) + 40 * t,
      },
    );
  }
}

/** Flackerndes Feuer um (x, y). */
function blaze(d: Draw, x: number, y: number, t: number, seed: number, size = 1): void {
  const flicker = 0.7 + 0.3 * Math.sin(t * 17 + seed * 3);
  d.glow(x, y, 90 * size * flicker, "#f60", 0.7);
  d.glow(x, y, 40 * size, "#fd6", 0.8 * flicker);
  for (let i = 0; i < 3; i++)
    d.film(
      "standart",
      FIRE,
      t + i * 0.13 + seed,
      10,
      x + 24 * size * (noise(i, seed) - 0.5),
      y - 14 * i * size,
      {
        scale: size * (1 + noise(i, seed + 1)),
        add: true,
        alpha: 0.8,
        rot: 360 * noise(i, seed + 2),
      },
    );
}

/** Schwarm kleiner Flieger aus einem Animationsfilm, von rechts nach links ziehend. */
function swarm(
  d: Draw,
  atlas: string,
  name: string,
  n: number,
  seed: number,
  t: number,
  speed: number,
  alpha = 1,
): void {
  const span = W + 200;
  for (let i = 0; i < n; i++) {
    const depth = 0.4 + 0.6 * noise(i, seed + 2);
    const x = span - ((noise(i, seed) * span + t * speed * depth) % span) - 100;
    const y = 60 + noise(i, seed + 1) * (H - 120) + 12 * Math.sin(t * 2 + i);
    d.img(atlas, name, x, y, { scale: depth, alpha: alpha * (0.4 + 0.6 * depth) });
  }
}

/** Erschütterung: Versatz in Pixeln. */
const shake = (t: number, amount: number, channel = 0): number =>
  amount * Math.sin(t * (47 + channel * 13)) * Math.cos(t * (31 + channel * 7));

/** Skyfight: die brennende Stadt bei Nacht, das Schiff steigt in den roten Himmel. */
const skyfight: Scene = {
  atlases: [...BASE, ZEPPELIN, CITY],
  draw(d, t, total) {
    const end = total - TITLE;
    d.full(ZEPPELIN, "background", 1, 0, -20 + 3 * t, 1.1);
    d.fill("linear-gradient(#0008, #0000 45%, #000c 85%)");
    // die Ruinen als Schattenriss, davor die Brände
    d.img(CITY, "hintergrstadt", 360 - 8 * t, 470, { scale: 1.2 });
    d.fill("linear-gradient(#0000 50%, #000d 72%, #000 100%)");
    for (let i = 0; i < 6; i++) {
      const x = 60 + i * 140 - 12 * t;
      const y = 450 + 70 * noise(i, 3);
      plume(d, x, y - 30, t, i * 5, 1.4);
      blaze(d, x, y, t, i, 0.8 + 0.6 * noise(i, 4));
    }
    // das Schiff startet aus den Trümmern und wird am Himmel klein
    const u = smooth(ramp(t, 1.5, end));
    d.player(lerp(120, 660, u), lerp(470, 130, u), lerp(1.6, 0.35, u), t, 1, lerp(-10, -32, u));
    d.black(1 - ramp(t, 0, 0.8));
    d.title("take1", t, end);
  },
};

/** Missing in Space: der Zeppelin zerbirst, dann der Steigflug durch die Wolken ins All. */
const missingInSpace: Scene = {
  atlases: [...BASE, ZEPPELIN],
  draw(d, t, total) {
    const end = total - TITLE;
    const climb = smooth(ramp(t, 3.6, end));
    d.fill(`linear-gradient(#${climb > 0.5 ? "02040c" : "1a3a7a"}, #6a9ad8)`);
    d.fill("linear-gradient(#01020a, #0a1a44)", climb);
    d.stars(110, 11, t, 0, 260 * climb, ramp(climb, 0.45, 0.9));
    d.clouds(7, 21, 120 + 900 * climb, -60 * t, 1.4, 0.9);
    d.clouds(6, 22, 380 + 1300 * climb, -110 * t, 1.8, 1);
    if (t < 4.2) {
      // der Zeppelin bricht in drei Schlägen auseinander
      const sink = 40 * ramp(t, 1.4, 4) ** 2;
      d.img(ZEPPELIN, "baloon", 400 + shake(t, 4 * ramp(t, 1, 2)), 250 + sink, {
        scale: 1.2,
        alpha: 1 - ramp(t, 2.4, 3.4),
        rot: 8 * ramp(t, 1.4, 4),
      });
      d.boom(330, 260, t - 1.3, 80, 1);
      d.boom(470, 240 + sink, t - 1.9, 110, 2);
      d.boom(400, 260 + sink, t - 2.5, 150, 3);
    }
    d.clouds(4, 23, 620 + 1700 * climb, -180 * t, 2.4, 0.9);
    const a = ramp(t, 3.2, 4.4);
    d.player(lerp(200, 430, climb), lerp(420, 260, climb), 1.5, t, a, lerp(-18, -52, climb));
    d.fill("#fff", 1 - ramp(t, 0, 0.6));
    d.title("take2", t, end);
  },
};

/** Take 3: Gefecht über der Erde, Blendung durch die Sonne, Abstieg ins Industriegebiet. */
const take3: Scene = {
  atlases: [...BASE, STATION, INDUSTRY],
  draw(d, t, total) {
    const end = total - TITLE;
    const down = ramp(t, 7.2, 8.2);
    if (down < 1) {
      d.fill("#01020a");
      d.stars(130, 31, t, -14 * t, 0);
      d.earth(150 - 6 * t, 620, 330);
      // das rote Schiff zieht vorbei und vergeht
      const ex = lerp(900, 430, smooth(ramp(t, 0, 3)));
      if (t < 3.2) {
        d.glow(ex + 80, 210, 60, "#f20", 0.7);
        d.img(STATION, "4 bomber1", ex, 210, { scale: 1.3 });
      }
      d.boom(430, 210, t - 3, 120, 7);
      const u = smooth(ramp(t, 1.6, 6.5));
      d.player(lerp(-80, 560, u), lerp(380, 250, u), 1.4, t, 1, -8);
      // die Sonne tritt hinter der Erde hervor und blendet
      const flare = ramp(t, 4.4, 7.4);
      d.glow(640, 150, 60 + 900 * flare ** 2, "#fff", flare);
      d.glow(640, 150, 30 + 300 * flare, "#ffd", flare);
    }
    if (down > 0) {
      const u = smooth(ramp(t, 7.4, end));
      d.full(INDUSTRY, "himmel", down, 0, -40 * u, 1.2);
      d.img(INDUSTRY, "hfabriken", 400 - 30 * u, lerp(760, 470, u), { scale: 1.25, alpha: down });
      for (let i = 0; i < 4; i++)
        plume(d, 110 + i * 190 - 30 * u, lerp(700, 400, u), t, 40 + i, 1.6);
      d.player(lerp(140, 470, u), lerp(120, 330, u), 1.3, t, down, 14);
      // der Staub der Fabriken
      d.fill("linear-gradient(#a8703a00, #a8703a)", 0.45 * down);
      d.fill("#fff", 1 - ramp(t, 8.2, 9.4));
    }
    d.black(1 - ramp(t, 0, 0.8));
    d.title("take3", t, end);
  },
};

/** Midtown Madness: durch graue Wolken hinab auf die Stadt bei Nacht, der Mond darüber. */
const midtownMadness: Scene = {
  atlases: [...BASE, CITY],
  draw(d, t, total) {
    const end = total - TITLE;
    const city = smooth(ramp(t, 2.6, 4.4));
    d.full(CITY, "hintergrund", 1, -10 * t, lerp(160, 0, city), 1.15);
    // Nacht: Blaustich, Mond und sein Schein
    d.fill("linear-gradient(#020818e6, #06103ab0 60%, #0a1430c0)");
    d.glow(610, lerp(260, 120, city), 150, "#9bd", 0.35);
    d.disc(610, lerp(260, 120, city), 46, "#fff", "#b8c8e0");
    d.stars(50, 41, t, 0, 0, 0.7 * city);
    d.img(CITY, "hintergrstadt", 420 - 40 * t, lerp(760, 500, city), { scale: 1.3 });
    d.fill("linear-gradient(#0000 55%, #02061ad0)");
    for (let i = 0; i < 26; i++) {
      // erleuchtete Fenster
      const lit = Math.sin(t * 0.7 + i * 2.1) > -0.6 ? 0.8 : 0.15;
      d.fill(
        "#fd8",
        lit * city,
        ((60 + i * 61 - 40 * t + 1600) % 860) - 30,
        440 + 110 * noise(i, 5),
        3,
        4,
      );
    }
    const u = smooth(ramp(t, 3.4, end));
    d.player(lerp(-60, 520, u), lerp(180, 300, u), 1.4, t, 1, 10 * (1 - u));
    // die Wolkendecke am Anfang
    const veil = 1 - city;
    d.fill("linear-gradient(#5a6068, #8a9098)", veil);
    d.clouds(8, 51, 120 - 500 * ramp(t, 0, 4.4), -220 * t, 2.2, veil);
    d.clouds(8, 52, 380 - 700 * ramp(t, 0, 4.4), -320 * t, 2.8, veil);
    d.black(1 - ramp(t, 0, 0.6));
    d.title("take4", t, end);
  },
};

/** Take 6: Sonne über dem Meer, das Schiff stürzt ins Wasser und sinkt in die Tiefe. */
const take6: Scene = {
  atlases: [...BASE, OCEAN],
  draw(d, t, total) {
    const end = total - TITLE;
    const hit = 6.2;
    const under = ramp(t, hit + 0.5, hit + 1.8);
    if (under < 1) {
      d.fill("linear-gradient(#2a6ac8, #9ad0f0 52%, #0a4a8a 52%, #02204a)");
      d.glow(560, 200, 260, "#ffe", 0.8);
      d.disc(560, 200, 44, "#fff", "#ffe9a0");
      for (let i = 0; i < 40; i++) {
        // Glitzern auf den Wellen
        const y = 320 + 270 * noise(i, 61) ** 1.5;
        const x = 560 + (noise(i, 62) - 0.5) * (200 + (y - 300) * 2.4);
        const a = 0.5 + 0.5 * Math.sin(t * (2 + 4 * noise(i, 63)) + i);
        d.img("standart", "strich", x, y, { scale: 0.4 + (y - 300) / 220, alpha: a, add: true });
      }
      // Sturzflug
      const u = ramp(t, 3.2, hit) ** 2;
      if (t < hit) d.player(lerp(-40, 330, u), lerp(60, 400, u), lerp(0.7, 1.5, u), t, 1, 42);
      const age = t - hit;
      if (age > 0)
        for (let i = 0; i < 14; i++) {
          // die Fontäne
          const vx = 160 * (noise(i, 64) - 0.5);
          const vy = -260 - 240 * noise(i, 65);
          d.glow(
            330 + vx * age,
            400 + vy * age + 420 * age * age,
            26 - 8 * age,
            "#fff",
            1 - ramp(age, 0.6, 1.5),
          );
        }
    }
    if (under > 0) {
      const u = ramp(t, hit + 0.5, end);
      d.full(OCEAN, "tiefe", under, 0, -30 * u, 1.15);
      d.fill("linear-gradient(#4ab0e0, #0000 70%)", 0.5 * under * (1 - u));
      const sx = 400 + 30 * Math.sin(t * 0.8);
      const sy = lerp(120, 380, u);
      for (let i = 0; i < 16; i++) {
        // Luftblasen
        const r = (t * (0.3 + 0.3 * noise(i, 66)) + noise(i, 67)) % 1;
        d.img(
          "standart",
          "a_kreis",
          sx - 30 + 60 * noise(i, 68) + 10 * Math.sin(t * 3 + i),
          sy - 420 * r,
          {
            scale: 0.1 + 0.2 * noise(i, 69),
            alpha: 0.5 * under * (1 - r),
            add: true,
          },
        );
      }
      swarm(d, OCEAN, "fisch1", 7, 70, t, 60, under);
      d.player(sx, sy, 1.4, 0, under * 0.9, 20 * (1 - u));
      d.fill("#02103a", 0.35 * under * u);
    }
    d.black(1 - ramp(t, 0, 0.8));
    d.title("take6", t, end);
  },
};

/** Take 7: der Vulkan bricht aus; dann das Schloss im Nebel der Berge. */
const take7: Scene = {
  atlases: [...BASE, OCEAN, ICE, CAVES],
  draw(d, t, total) {
    const end = total - TITLE;
    const cut = 5;
    if (t < cut + 0.6) {
      const q = ramp(t, 0.8, 1.6);
      d.full(OCEAN, "volcano_hintergrund2", 1, shake(t, 6 * q), shake(t, 6 * q, 1), 1.1);
      d.glow(400, 300, 420, "#f40", 0.35 + 0.25 * Math.sin(t * 9));
      d.img(OCEAN, "volcano", 400 + shake(t, 5 * q), 400 + shake(t, 5 * q, 1), { scale: 1.1 });
      for (let i = 0; i < 18; i++) {
        // Lavabrocken in hohem Bogen
        const age = (t - 1 + noise(i, 71) * 1.6) % 1.6;
        if (t < 1 || age < 0) continue;
        const vx = 420 * (noise(i, 72) - 0.5);
        const x = 400 + vx * age;
        const y = 250 - (360 + 260 * noise(i, 73)) * age + 420 * age * age;
        d.glow(x, y, 16 + 14 * noise(i, 74), "#fb3", 1 - ramp(age, 1, 1.6));
      }
      blaze(d, 400, 240, t, 1, 2.2 * q);
      d.boom(400, 230, t - 0.9, 150, 5);
      d.boom(360, 250, t - 2.6, 120, 6);
      plume(d, 400, 200, t, 77, 3 * q);
      d.fill("#fff", ramp(t, cut - 0.5, cut) * (1 - ramp(t, cut, cut + 0.6)));
    }
    if (t >= cut) {
      const u = ramp(t, cut, end);
      d.fill("linear-gradient(#aab4c4, #e4e8f0 60%, #c8d0dc)");
      d.img(ICE, "hintergrundberge", 400 - 20 * u, 300, { scale: 1.3 });
      d.fill("#e8ecf2", 0.45);
      d.img(CAVES, "ruine", 430 - 50 * u, 420, { scale: lerp(0.9, 1.1, u) });
      // Nebelschwaden und Schnee
      for (let i = 0; i < 5; i++)
        d.glow(
          ((((i * 230 - 40 * t) % 1200) + 1200) % 1200) - 200,
          470 + 40 * noise(i, 78),
          220,
          "#fff",
          0.5,
          false,
        );
      for (let i = 0; i < 70; i++) {
        const fall = (t * (0.12 + 0.12 * noise(i, 79)) + noise(i, 80)) % 1;
        d.fill("#fff", 0.8, (noise(i, 81) * W + 60 * fall) % W, fall * H, 2, 2);
      }
      d.fill("#fff", 1 - ramp(t, cut, cut + 0.8));
    }
    d.black(1 - ramp(t, 0, 0.6));
    d.title("take7", t, end);
  },
};

/** Take 8: der überwucherte Gang der Station, dann die dunkle Höhle mit dem Lichtstrahl. */
const take8: Scene = {
  atlases: [...BASE, ALIEN, FINAL],
  draw(d, t, total) {
    const end = total - TITLE;
    const cut = 5.6;
    if (t < cut + 0.8) {
      d.full(FINAL, "background", 1, -24 * t, 0, 1.3);
      d.fill("#000", 0.35);
      for (let i = 0; i < 4; i++) {
        // das Gewächs pulsiert orange
        const x = 180 + i * 260 - 70 * t;
        const pulse = 0.6 + 0.4 * Math.sin(t * 2.4 + i * 1.7);
        d.glow(x, 380, 240, "#f70", 0.45 * pulse);
        d.img(FINAL, "macki", x, 390, { scale: 0.9 + 0.04 * pulse, rot: i % 2 ? 8 : -6 });
      }
      d.fill("linear-gradient(#000c, #0000 30%, #0000 70%, #000c)");
    }
    if (t >= cut) {
      const a = ramp(t, cut, cut + 0.8);
      const u = ramp(t, cut, end);
      d.full(ALIEN, "background", a, -30 * u, 0, 1.2);
      d.fill("#000", 0.72 * a);
      // der Lichtstrahl von oben
      d.fill(
        "linear-gradient(100deg, #0000 38%, #bcd8ff50 46%, #e8f4ff90 50%, #bcd8ff50 54%, #0000 62%)",
        a * (0.7 + 0.3 * Math.sin(t * 1.3)),
      );
      d.glow(430, 520, 180, "#bdf", 0.35 * a);
      d.img(ALIEN, "claw_02", 640, 520 - 20 * Math.sin(t * 1.1), {
        scale: 0.7,
        alpha: a,
        rot: -12,
      });
      d.img(ALIEN, "claw_02", 110, 80 + 14 * Math.sin(t * 0.9), {
        scale: 0.55,
        alpha: a,
        rot: 170,
      });
      const p = smooth(ramp(t, cut + 0.6, end));
      d.player(lerp(-60, 380, p), lerp(360, 300, p), 1.3, t, a);
      d.fill("radial-gradient(circle, #0000 40%, #000 100%)", a);
    }
    d.black(1 - ramp(t, 0, 0.8));
    d.title("take8", t, end);
  },
};

/** Escape: Blitze am Reaktor, die weiße Explosion wächst, das Schiff flieht durchs Feuer. */
const escape: Scene = {
  atlases: [...BASE, FINAL],
  draw(d, t, total) {
    const burst = ramp(t, 8.5, 15) ** 2;
    const fire = ramp(t, 15, 17);
    if (fire < 1) {
      const q = 2 + 10 * ramp(t, 3, 12);
      d.full(FINAL, "background", 1, shake(t, q), shake(t, q, 1), 1.15);
      d.img(FINAL, "reactor", 400 + shake(t, q), 310 + shake(t, q, 1), { scale: 1 });
      const core = 0.6 + 0.4 * Math.sin(t * 11);
      d.glow(400, 330, 110 + 60 * core + 200 * burst, "#8cf", 0.8);
      for (let i = 0; i < 7; i++) {
        // Blitze: kurze, wechselnde Zacken aus dem Kern
        const slot = Math.floor(t * 9 + i * 0.37);
        if (noise(slot, i) > 0.55) continue;
        const dir = noise(slot, 90 + i) * TAU;
        let x = 400;
        let y = 330;
        for (let k = 0; k < 6; k++) {
          const len = 34 + 30 * noise(slot + k, 91 + i);
          const bend = dir + (noise(slot + k, 92 + i) - 0.5) * 1.6;
          const nx = x + Math.cos(bend) * len;
          const ny = y + Math.sin(bend) * len;
          d.out.push({
            kind: "fill",
            x: (x + nx) / 2 - len / 2,
            y: (y + ny) / 2 - 1.5,
            w: len,
            h: 3,
            color: "#dff",
            add: true,
            rotate: (bend * 180) / Math.PI,
          });
          d.glow(nx, ny, 16, "#8df", 0.8);
          x = nx;
          y = ny;
        }
      }
      d.glow(400, 330, 40 + 1400 * burst, "#fff", ramp(t, 8.5, 9.5));
      d.fill("#fff", ramp(t, 12.5, 15));
    }
    if (fire > 0) {
      // die Flucht: Feuerwand von links, das Schiff knapp davor
      const u = ramp(t, 15, total);
      d.fill("linear-gradient(90deg, #fff4c0, #f60 35%, #a00 70%, #300)", fire);
      for (let i = 0; i < 26; i++) {
        const x =
          ((((noise(i, 95) * 1000 - 380 * t * (0.5 + noise(i, 96))) % 1000) + 1000) % 1000) - 100;
        d.film("standart", FIRE, t + i * 0.11, 12, x, noise(i, 97) * H, {
          scale: 1.5 + 3 * noise(i, 98),
          alpha: 0.45 * fire,

          rot: 360 * noise(i, 99),
        });
      }
      d.glow(-60 + 200 * u, 300, 420, "#fff", 0.9 * fire);
      d.player(lerp(300, 560, smooth(u)) + shake(t, 5), 300 + shake(t, 8, 1), 1.5, t, fire);
      d.fill("#fff", 1 - ramp(t, 15, 16.5));
    }
    d.black(1 - ramp(t, 0, 0.8));
    d.black(ramp(t, total - 1.6, total - 0.2));
  },
};

/** Die Texttafeln des Vorspanns: Zeile(n) je Tafel. */
const INTRO_CARDS: readonly (readonly string[])[] = [
  ["Intergenies", "presents"],
  ["a game by", "Markus Madeja"],
  [
    "graphics by",
    "Sebastian “EraXion” Kaulitzki",
    "Malte “Mako” Kollmann",
    "Mateusz “Velogfx” Gorecki",
  ],
  ["additional graphics", "Sandro “FASA” Falcone"],
  ["Music and Sounddesign by", "Boris “Toxeen” Nonte"],
  [
    "Intro by Sebastian “EraXion” Kaulitzki",
    "Cutscenes by Mateusz “Velogfx” Gorecki",
    "Outro by Patrick Malicek",
  ],
];

/** Das Mutterschiff der Fremden mit grünem Schein. */
function mothership(d: Draw, x: number, y: number, scale: number, t: number, alpha = 1): void {
  d.glow(x, y, 300 * scale, "#3f6", 0.35 * alpha * (0.8 + 0.2 * Math.sin(t * 2)));
  d.img(ALIEN, "ship", x, y, { scale, alpha });
  d.glow(x - 150 * scale, y + 10 * scale, 50 * scale, "#8f8", 0.8 * alpha);
}

/** Trudelnde Asteroiden (Epilog-Grafiken), mit `dx` verschoben. */
function asteroids(d: Draw, n: number, seed: number, t: number, dx: number, alpha = 1): void {
  const span = W + 300;
  for (let i = 0; i < n; i++) {
    const depth = 0.4 + 1.6 * noise(i, seed + 2) ** 2;
    const x = ((((noise(i, seed) * span + dx * depth) % span) + span) % span) - 150;
    const frame = 1 + (Math.floor(t * 8 + i * 3) % 9);
    d.img("epilog", `kasteroid${1 + (i % 2)}-${frame}`, x, noise(i, seed + 1) * H, {
      scale: depth,
      alpha,
    });
  }
}

/**
 * Vorspann (rund zwei Minuten): Sternenfeld mit den Namen, Raumstation und
 * Asteroiden, Erde und Sonne, der Satellit, die Fremden nähern sich, der rote
 * Schuss, das Gefecht, grüner Blitz und das DoveZ-Logo. Die Abschnitte liegen
 * als Anteile der Gesamtlänge fest, so passen beide Sprachfassungen.
 */
const intro: Scene = {
  atlases: [...BASE, "epilog", STATION, ALIEN],
  draw(d, t, total) {
    const k = total / 120;
    const s = t / k; // Zeit auf 120 s normiert
    d.fill("#01020a");
    d.stars(170, 101, t, -9 * t, 0);

    // 1 – die Namen (0…44)
    INTRO_CARDS.forEach((lines, i) => {
      const a = window(s, 2 + i * 7, 8.2 + i * 7, 1.2);
      lines.forEach((line, n) => {
        const head = i === 0 ? n === 1 : n === 0 && lines.length > 1 && i !== 5;
        d.text(
          line,
          W / 2,
          300 - lines.length * 17 + n * 34,
          head ? 18 : 26,
          a,
          head ? "#9ab" : "#eef",
        );
      });
    });

    // 2 – die Station zieht vorbei, dahinter Asteroiden (44…66)
    const pass = ramp(s, 44, 64);
    if (pass > 0 && pass < 1) {
      asteroids(d, 12, 110, t, -70 * (s - 44), window(s, 46, 66, 2));
      const x = lerp(1150, -420, pass);
      d.img(STATION, "2antriebbigoben", x, 420, { scale: 1.4 });
      d.img(STATION, "1hradarbig", x + 330, 330, { scale: 0.9 });
      d.glow(x - 250, 400, 60, "#8cf", 0.6 + 0.3 * Math.sin(t * 20));
    }

    // 3 – Erde und Sonne, der Satellit (58…90)
    const home = ramp(s, 58, 64);
    if (home > 0) {
      const rise = smooth(ramp(s, 58, 76));
      d.glow(640, 150, 240, "#ffd", 0.7 * home);
      d.disc(640, 150, 30, "#fff", "#ffe9a0", home);
      d.earth(240, lerp(900, 640, rise), 360, home);
      const sat = window(s, 62, 90, 2);
      d.img(STATION, "4ufo1", lerp(520, 440, ramp(s, 62, 90)), 250 + 8 * Math.sin(t), {
        scale: 1.6,
        alpha: sat * (s < 88.6 ? 1 : 0),
        rot: 12 * t,
      });
    }

    // 4 – die Fremden nähern sich (66…108)
    const come = smooth(ramp(s, 66, 86));
    if (come > 0 && s < 110) {
      swarm(d, "epilog", "slayer0000", 9, 120, t, 40, come);
      mothership(d, lerp(1200, 600, come), 300, lerp(0.5, 1, come), t, come);
      // der rote Schuss trifft den Satelliten (88)
      const shot = window(s, 87.8, 88.8, 0.2);
      d.out.push({
        kind: "fill",
        x: 440,
        y: 249,
        w: 60,
        h: 4,
        color: "#f22",
        alpha: shot,
        add: true,
        glow: false,
      });
      d.glow(445, 250, 30, "#f44", shot);
      d.boom(445, 250, (s - 88.6) * k, 70, 130);
    }

    // 5 – das Gefecht (90…108)
    if (s > 90 && s < 110) {
      const a = ramp(s, 90, 92);
      for (let i = 0; i < 3; i++) {
        const u = ((s - 90) * 0.09 + i * 0.31) % 1;
        d.player(
          lerp(-80, 880, u),
          180 + i * 120 + 40 * Math.sin(u * TAU + i),
          1.1,
          t + i,
          a,
          12 * Math.cos(u * TAU + i),
        );
      }
      for (let i = 0; i < 9; i++)
        d.boom(
          180 + 520 * noise(i, 140),
          120 + 360 * noise(i, 141),
          (s - 92 - i * 1.7) * k,
          60,
          150 + i,
        );
    }

    // 6 – grüner Blitz, das Logo auf Weiß, Ausklang (106…120)
    d.glow(560, 300, 2000 * ramp(s, 106, 109) ** 2, "#6f8", ramp(s, 106, 107));
    d.fill("#fff", ramp(s, 108, 110));
    if (s >= 109) {
      d.fill("#04060e", ramp(s, 112, 117));
      d.img("standart", "logo", W / 2, H / 2, {
        scale: lerp(1.5, 1.7, ramp(s, 109, 120)),
        alpha: ramp(s, 109.5, 111),
      });
    }
    d.black(1 - ramp(t, 0, 1.5));
    d.black(ramp(t, total - 1.5, total - 0.2));
  },
};

/** Drei Schiffe im Verband. */
function wing(d: Draw, x: number, y: number, scale: number, t: number, alpha = 1, rot = 0): void {
  d.player(x - 70 * scale, y - 50 * scale, scale * 0.85, t + 1, alpha, rot);
  d.player(x - 80 * scale, y + 46 * scale, scale * 0.85, t + 2, alpha, rot);
  d.player(x, y, scale, t, alpha, rot);
}

/** Heimkehr: die Schiffe halten auf die Erde zu. */
function homecoming(d: Draw, t: number, u: number, alpha: number): void {
  d.fill("#01020a", alpha);
  d.stars(140, 201, t, -6 * t, 0, alpha);
  d.glow(120, 110, 200, "#ffd", 0.6 * alpha);
  d.earth(560, 330, lerp(90, 250, smooth(u)), alpha);
  const s = lerp(1.3, 0.25, smooth(u));
  wing(d, lerp(120, 500, smooth(u)), lerp(470, 350, smooth(u)), s, t, alpha, -14);
}

/** Outro: das Mutterschiff vergeht vor der Sonne, die Schiffe kehren heim – „The End“. */
const outro: Scene = {
  atlases: [...BASE, "epilog", ALIEN],
  draw(d, t, total) {
    const k = total / 35;
    const s = t / k;
    if (s < 15) {
      d.fill("#06040a");
      d.stars(90, 211, t, -5 * t, 0);
      d.glow(400, 320, 420, "#fc3", 0.8);
      d.glow(400, 320, 170 + 500 * ramp(s, 8, 14) ** 2, "#fff", 0.9);
      swarm(d, "epilog", "slayer0000", 12, 212, t, 50);
      swarm(d, "epilog", "hugger0000", 5, 213, t, 30, 0.9);
      const q = 8 * ramp(s, 4, 12);
      mothership(d, 420 + shake(t, q), 290 + shake(t, q, 1), 1.1, t, 1 - ramp(s, 11, 13));
      for (let i = 0; i < 8; i++)
        d.boom(
          300 + 260 * noise(i, 214),
          220 + 150 * noise(i, 215),
          (s - 4 - i * 1.1) * k,
          70 + 12 * i,
          216 + i,
        );
      const u = ramp(s, 7, 13) ** 2;
      wing(d, lerp(380, 950, u), lerp(330, 160, u), lerp(0.5, 1.5, u), t, ramp(s, 7, 8), -16);
      d.fill("#fff", ramp(s, 12, 14.5));
    } else {
      homecoming(d, t, ramp(s, 15, 28), 1);
      d.fill("#fff", 1 - ramp(s, 15, 17.5));
      d.black(ramp(s, 26.5, 29));
      d.text("The End", W / 2, 270, 46, window(s, 28.5, 34.5, 1.2), "#eef");
    }
    d.black(1 - ramp(t, 0, 1));
  },
};

/** Zweites Outro: der Sonnenstrahl trifft das Mutterschiff, Flug durch den Dunst, Heimkehr. */
const outro2: Scene = {
  atlases: [...BASE, "epilog", ALIEN],
  draw(d, t, total) {
    const k = total / 46;
    const s = t / k;
    if (s < 17) {
      d.fill("#06040a");
      d.stars(90, 221, t, -5 * t, 0);
      d.glow(130, 300, 330, "#fc3", 0.85);
      d.disc(130, 300, 70, "#fff", "#ffd24a");
      asteroids(d, 16, 222, t, -40 * t);
      const q = 10 * ramp(s, 11, 15);
      mothership(d, 540 + shake(t, q), 300 + shake(t, q, 1), 1, t, 1 - ramp(s, 14.5, 16));
      // der Strahl der Sonne
      const beam = window(s, 10, 16, 1);
      d.fill(
        "linear-gradient(#0000, #ffe9a0 40%, #fff 50%, #ffe9a0 60%, #0000)",
        beam,
        130,
        300 - 26 * beam,
        520,
        52 * beam,
      );
      d.glow(560, 300, 160 * beam, "#fff", beam);
      for (let i = 0; i < 6; i++)
        d.boom(
          460 + 180 * noise(i, 223),
          240 + 120 * noise(i, 224),
          (s - 12 - i * 0.7) * k,
          80 + 14 * i,
          225 + i,
        );
      d.fill("#fff", ramp(s, 15, 17));
    } else if (s < 28) {
      // grauer Dunst
      d.fill("linear-gradient(#7c838c, #b4bac2)");
      for (let i = 0; i < 9; i++)
        d.glow(
          ((((i * 170 - 260 * t * (0.5 + noise(i, 226))) % 1300) + 1300) % 1300) - 250,
          100 + 400 * noise(i, 227),
          260,
          "#fff",
          0.45,
          false,
        );
      wing(d, 400 + 30 * Math.sin(t * 0.7), 300 + 16 * Math.sin(t * 1.1), 1.4, t);
      for (let i = 0; i < 5; i++)
        d.glow(
          ((((i * 290 - 520 * t) % 1400) + 1400) % 1400) - 300,
          80 + 440 * noise(i, 228),
          300,
          "#fff",
          0.4,
          false,
        );
      d.fill("#fff", Math.max(1 - ramp(s, 17, 19), ramp(s, 25.5, 28)));
    } else {
      homecoming(d, t, ramp(s, 28, 42), 1);
      d.fill("#fff", 1 - ramp(s, 28, 30.5));
      d.black(ramp(s, 40, 44.5));
    }
    d.black(1 - ramp(t, 0, 1));
  },
};

/** Szene je Video (`video/<name>`); die Sprachfassungen teilen sich das Bild. */
export const SCENES: Readonly<Record<string, Scene>> = {
  "video/skyfight": skyfight,
  "video/missing_in_space": missingInSpace,
  "video/take_3": take3,
  "video/midtown_madness": midtownMadness,
  "video/take_6": take6,
  "video/take_7": take7,
  "video/take_8": take8,
  "video/escape": escape,
  "video/introd": intro,
  "video/introe": intro,
  "video/outrod": outro,
  "video/outroe": outro,
  "video/outro2d": outro2,
  "video/outro2e": outro2,
};
