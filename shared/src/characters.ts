// Little characters for the agents, drawn by us: the tool of each job, come to life and busy.
// Ink lines, one spot of the agent's colour, and a light on the head that shows what the agent
// is up to. Only in looks with `characters`; elsewhere agents have line icons (glyphs.ts).

import type { JobState } from "./board";

/** One shape on a 48 × 48 grid, drawn in order. */
export interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  width?: number;
  /** Closes when the character blinks. */
  eye?: boolean;
  /** Glows while the character thinks. */
  light?: boolean;
}

/** What a character is up to, for a job on the board. */
export const moodOf = (s: JobState): Mood => (s === "needs" ? "ask" : s === "working" ? "think" : s === "done" ? "done" : s === "next" ? "rest" : "busy");

/** What a character is up to. `busy`: at its job, for wherever nothing is known. */
export type Mood = "busy" | "rest" | "think" | "ask" | "done";

const INK = "#1d1a22";
const WHITE = "#ffffff";
const LINE = 3.4;

const n = (x: number) => Math.round(x * 100) / 100;
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : [100, 116, 139]);
export const mix = (a: string, b: string, share: number) => {
  const [x, y] = [hex(a), hex(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * share).toString(16).padStart(2, "0")).join("")}`;
};

// Drawn on a grid of 100, around the middle of the body.
const oval = (x: number, y: number, rx: number, ry = rx) => `M${n(x - rx)} ${y}a${rx} ${ry} 0 1 0 ${n(2 * rx)} 0a${rx} ${ry} 0 1 0 ${n(-2 * rx)} 0Z`;
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${n(x + r)} ${y}l${n(w - 2 * r)} 0a${r} ${r} 0 0 1 ${r} ${r}l0 ${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}l${n(-(w - 2 * r))} 0a${r} ${r} 0 0 1 ${-r} ${-r}l0 ${n(-(h - 2 * r))}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
const line = (d: string, width = LINE, stroke = INK): Shape => ({ d, stroke, width });
const inked = (d: string, fill = WHITE, width = LINE): Shape => ({ d, fill, stroke: INK, width });
const flat = (d: string, fill = INK): Shape => ({ d, fill });

const SIZE: Record<string, number> = { M: 2, L: 2, T: 2, Q: 4, S: 4, C: 6, A: 7, Z: 0 };
/** Moves, turns and resizes a path. Made for the commands used here: all but H and V. */
function movePath(d: string, x: number, y: number, k: number, turn: number): string {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180) * k, Math.sin((turn * Math.PI) / 180) * k];
  return d.replace(/([a-z])([^a-z]*)/gi, (_, c: string, rest: string) => {
    const v = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const size = SIZE[c.toUpperCase()];
    const out: number[] = [];
    for (let i = 0; size && i + size <= v.length; i += size) {
      let j = i;
      if (size === 7) {
        out.push(n(v[i] * k), n(v[i + 1] * k), v[i + 2] + turn, v[i + 3], v[i + 4]);
        j += 5;
      }
      for (; j < i + size; j += 2) {
        const at = c === c.toUpperCase() ? [x, y] : [0, 0];
        out.push(n(v[j] * cos - v[j + 1] * sin + at[0]), n(v[j] * sin + v[j + 1] * cos + at[1]));
      }
    }
    return c + out.join(" ");
  });
}
const put = (shapes: Shape[], x: number, y: number, k = 1, turn = 0): Shape[] =>
  shapes.map((s) => ({ ...s, d: movePath(s.d, x, y, k, turn), ...(s.width && { width: n(s.width * k) }) }));

const eyesAt = (x: number, y: number, d: number, mood: Mood): Shape[] => {
  const each = (draw: (x: number) => Shape[]) => [x - d, x + d].flatMap(draw);
  if (mood === "rest") return each((a) => [line(`M${a - 3} ${y}q3 3 6 0`, 2.6)]);
  if (mood === "done") return each((a) => [line(`M${a - 3} ${y + 1.5}q3-5 6 0`, 2.6)]);
  if (mood === "think") return each((a) => [{ ...inked(oval(a, y - 1, 4.2, 4.6), WHITE, 2.2), eye: true }, { ...flat(oval(a + 1.2, y - 2.8, 2.1)), eye: true }]);
  return each((a) => [{ ...flat(oval(a, y, 2.5, 3.4)), eye: true }]);
};
const mouthAt = (x: number, y: number, mood: Mood, open?: boolean): Shape =>
  mood === "think"
    ? line(`M${x - 3} ${y + 8}l6 0`, 2.6)
    : mood === "ask" || mood === "done" || (open && mood === "busy")
      ? flat(`M${x - 4.5} ${y + 6}l9 0q-.5 7-4.5 7t-4.5-7Z`)
      : line(`M${x - 4} ${y + 6}q4 4.5 8 0`, 2.6);

interface Tool {
  /** In the agent's colour `c`. */
  body: (c: string) => Shape[];
  /** Where the eyes are, and how far each is from the middle. */
  face: [x: number, y: number, d: number];
  /** Top of the head, underside, and half the width, from the middle of the body. */
  top: number;
  under: number;
  side: number;
  mid?: number;
  /** In the right hand when busy. */
  holds?: (c: string) => Shape[];
  /** Instead of standing and holding: the whole pose, arms and legs included. */
  pose?: (c: string) => { behind?: Shape[]; front?: Shape[]; body?: Shape[]; light?: [number, number]; x?: number; y?: number };
  open?: boolean;
}

const legs = (t: Tool) => line(`M${(t.mid ?? 0) - 8} ${t.under - 2}l0 12l-5 0M${(t.mid ?? 0) + 8} ${t.under - 2}l0 12l5 0`);
const armDown = (t: Tool, side: 1 | -1) => line(`M${(t.mid ?? 0) + side * t.side} 6q${9 * side} 4 ${6 * side} 14`);
const armUp = (t: Tool, side: 1 | -1) => line(`M${(t.mid ?? 0) + side * t.side} 6Q${(t.mid ?? 0) + side * (t.side + 12)} 3 ${(t.mid ?? 0) + side * (t.side + 9)}-11`);

// Things to hold, around the hand.
const pencil = (c: string) => put([inked("M-4-18L4-18L4 8L-4 8Z", c, 2.8), inked("M-4 8L4 8L0 16Z", WHITE, 2.8)], 0, 0, 1, 24);
const paper = (c: string) => put([inked(box(-7, -10, 15, 19, 2), WHITE, 2.8), line("M-3-4l7 0M-3 1l7 0M-3 5l4 0", 2.2, c)], 2, 0, 1, 8);
const book = (c: string) => [inked("M-11-8L0-4L11-8L11 5L0 9L-11 5Z", c, 2.8), line("M0-4l0 13", 2.2)];
const spoon = (c: string) => put([line("M0 9L0-8", 3), inked(oval(0, -12, 5, 6), c, 2.8)], 0, 0, 1, 14);
const flag = (c: string) => [line("M0 10L0-20", 3), inked("M0-20L16-15L0-9Z", c, 2.8)];
const coin = (c: string) => [inked(oval(2, -2, 8), c, 2.8), line("M2-6l0 8", 2.6)];
const tube = (c: string) => put([inked("M-4-13L4-13L4 4Q4 9 0 9Q-4 9-4 4Z", WHITE, 2.8), flat("M-2.500-3L2.500-3L2.500 4Q2.500 7.400 0 7.400Q-2.500 7.400-2.500 4Z", c)], 0, 0, 1, 16);
const brush = (c: string) => put([line("M0 10L0-8", 3.2), inked("M-4-8L4-8Q5-15 0-20Q-5-15-4-8Z", c, 2.8)], 0, 0, 1, 18);
const heart = (c: string) => [inked("M2 6C-12-3-5-13 2-7C9-13 16-3 2 6Z", c, 2.8)];
const tick = (c: string) => [inked(oval(3, -3, 9), c, 2.8), line("M-1-3l3 3.500l5-6", 2.8, WHITE)];
const dart = (c: string) => put([line("M0 12L0-6", 2.8), inked("M-5-6L0-10L5-6L5-17L0-13L-5-17Z", c, 2.6)], 0, 0, 1, 34);

const handle = (d: string, c: string): Shape[] => [line(d, 11), line(d, 4.4, c)];

const TOOLS = {
  calendar: {
    body: (c) => [inked(box(-22, -19, 44, 41, 7)), inked("M-22-4L-22-12Q-22-19-15-19L15-19Q22-19 22-12L22-4Z", c), line("M-10-24l0 9M10-24l0 9", 4.2)],
    face: [0, 5, 8], top: -19, under: 22, side: 22, holds: pencil,
  },
  magnifier: {
    body: (c) => [...handle("M12 12L25 25", WHITE), inked(oval(-3, -4, 21), c), inked(oval(-3, -4, 14.5), WHITE, 2.6)],
    face: [-3, -6, 6], top: -25, under: 16, side: 21, mid: -3,
    // On the trail of footprints.
    pose: (c) => ({
      front: [line("M-23 4Q-33 8-29 19"), flat(oval(-36, 27, 4, 2.4), c), flat(oval(-25, 31, 4, 2.4), c), line("M-2 15L-12 31l-6 0M6 14l6 17l6 0")],
    }),
  },
  pot: {
    body: (c) => [line("M-27 3L27 3", 6.5), inked("M-21-4L21-4L21 12Q21 22 11 22L-11 22Q-21 22-21 12Z"), ...put([inked("M-20-5Q-18-17 0-17T20-5Z", c)], 0, 0, 1, -4)],
    face: [0, 5, 8], top: -17, under: 22, side: 24, holds: spoon, open: true,
    // Lifts its lid: something good is jumping around in there.
    pose: (c) => ({
      body: [line("M-27 3L27 3", 6.5), inked("M-21-4L21-4L21 12Q21 22 11 22L-11 22Q-21 22-21 12Z")],
      behind: [line("M26 4Q40-2 34-20")],
      front: [...put([inked("M-20 4Q-18-8 0-8T20 4Z", c)], 21, -22, 1, 20), inked(oval(-13, -17, 4.4), c, 2.6), inked(oval(-4, -27, 3.6), c, 2.6), inked(oval(3, -14, 3), c, 2.6), line("M-26 4Q-37 8-32 19")],
      light: [24, -30],
      y: 62,
    }),
  },
  house: {
    body: (c) => [inked("M8-26L15-26L15-8L8-8Z"), inked("M-18-5L18-5L18 22L-18 22Z"), inked("M0-26L26-3Q27 1 22 1L-22 1Q-27 1-26-3Z", c)],
    face: [0, 9, 7.5], top: -26, under: 22, side: 18,
    // Waters the flowers.
    pose: (c) => ({
      front: [
        line("M18 8L27 4"),
        ...put([line("M-8-5q-9 2-8 9t8 5", 2.8), inked("M-8-7L8-7L8 9L-8 9Z", c, 3), line("M8 5L18-3M15-6l6 5", 3)], 33, 0, 0.85, 18),
        line("M44 33l0-10M44 30q5 0 5-4", 2.8),
        inked(`${oval(44, 15, 3)}${oval(40, 19, 3)}${oval(48, 19, 3)}${oval(44, 23, 3)}`, c, 2),
        line("M-18 8Q-28 11-25 21"),
      ],
      x: 39,
    }),
  },
  kettlebell: {
    body: (c) => [...handle("M-11-5C-17-29 17-29 11-5", WHITE), inked(oval(0, 6, 21, 18)), flat("M-19 13L19 13Q14 23 0 23T-19 13Z", c), line("M-19.500 13L19.500 13", 2.8)],
    face: [0, 2, 8], top: -25, under: 24, side: 20,
    pose: (c) => ({
      front: [line("M-20 8Q-34-10-25-46M20 8Q34-10 25-46"), line("M-36-46L36-46"), inked(box(-41, -55, 8, 18, 3), c), inked(box(33, -55, 8, 18, 3), c), line("M-9 21l-7 6l0 6l-5 0M9 21l7 6l0 6l5 0")],
      y: 61,
    }),
  },
  openBook: {
    body: (c) => [inked("M-27-15q15-5 27 3q12-8 27-3L27 20q-15-4-27 3q-12-7-27-3Z", c), inked("M-22-19q12-3 22 4q10-7 22-4L22 13q-12-3-22 4q-10-7-22-4Z", WHITE, 2.8), line("M0-14l0 4M0 10l0 6", 2.2), inked("M12-20l0 11l3-2.500l3 2.500l0-11Z", c, 2)],
    face: [0, -3, 9], top: -15, under: 20, side: 27, holds: (c) => put(book(c), 0, 0, 0.85),
  },
  battery: {
    body: (c) => [inked(box(-8, -27, 16, 10, 3)), inked(box(-18, -21, 36, 43, 8)), flat("M-16.300 9L16.300 9L16.300 14Q16.300 20.300 10 20.300L-10 20.300Q-16.300 20.300-16.300 14Z", c), line("M-17 9L17 9", 2.8)],
    face: [0, -6, 7.5], top: -27, under: 22, side: 18, holds: (c) => [inked("M6-20L-7-2L1-2L-3 12L12-7L4-7Z", c, 2.8)],
  },
  robot: {
    body: (c) => [inked(box(-27, -4, 8, 14, 3), c), inked(box(19, -4, 8, 14, 3), c), inked(box(-22, -18, 44, 40, 10), c), inked(box(-16, -11, 32, 26, 7), WHITE, 2.8)],
    face: [0, 0, 7], top: -18, under: 22, side: 27, holds: (c) => put([line("M0 11L0-5", 4), inked("M-7-5Q-9-16-3-17L-3-10L3-10L3-17Q9-16 7-5Q0 0-7-5Z", c, 2.8)], 0, 0, 1, 14),
  },
  mug: {
    body: (c) => [line("M17-7Q33-9 31 4T16 13", 4), inked("M-20-16L18-16L18 10Q18 22 6 22L-8 22Q-20 22-20 10Z"), inked("M-20-16L18-16L18-7L-20-7Z", c)],
    face: [-1, 4, 7.5], top: -16, under: 22, side: 20, mid: -1,
    pose: (c) => ({ front: [line("M-21 7Q-36 4-31-11"), ...put(heart(c), 33, -20, 0.9), line("M-10 20l0 12l-5 0M8 20l0 12l5 0")],
      x: 48 }),
  },
  binoculars: {
    body: (c) => [inked(box(-7, -14, 14, 12, 2), c), inked("M-20-20L-7-20L-3 14Q-3 22-13 22T-24 14Z", c), inked("M20-20L7-20L3 14Q3 22 13 22T24 14Z", c), inked(oval(-13, 5, 10), WHITE, 2.8), inked(oval(13, 5, 10), WHITE, 2.8)],
    face: [0, 5, 12], top: -14, under: 22, side: 23, holds: flag,
  },
  clipboard: {
    body: (c) => [inked(box(-20, -21, 40, 43, 5), c), inked("M-14-14L14-14L14 16L-14 16Z", WHITE, 2.6), inked(box(-9, -26, 18, 9, 3), WHITE)],
    face: [0, -2, 7], top: -26, under: 22, side: 20, holds: tick,
  },
  pencil: {
    body: (c) => [inked("M-13 8L0 24L13 8Z"), flat("M-4.500 18.500L4.500 18.500L0 24Z"), inked("M-13-20L13-20L13 10Q6.500 5 0 10T-13 10Z", c), inked(box(-13, -28, 26, 10, 4))],
    face: [0, -8, 6], top: -28, under: 18, side: 13, holds: paper,
  },
  laptop: {
    body: (c) => [inked(box(-22, -22, 44, 34, 5), c), inked(box(-16.500, -16.500, 33, 23, 2), WHITE, 2.6), inked("M-25 12L25 12L29 20Q29 23 26 23L-26 23Q-29 23-29 20Z")],
    face: [0, -8, 7], top: -22, under: 23, side: 24, holds: (c) => put([line("M-5-6l-6 6l6 6M5-6l6 6l-6 6M1.500-9l-3 18", 3.2, c)], 5, -3),
  },
  compass: {
    body: (c) => [inked(oval(0, 1, 22), c), inked(oval(0, 1, 16), WHITE, 2.8), line("M0-22l0 4", 2.8), flat("M0-13L3.500-8L-3.500-8Z", c)],
    face: [0, 1, 6.5], top: -21, under: 22, side: 22, holds: (c) => put([inked("M-12-8L-4-11L4-8L12-11L12 6L4 9L-4 6L-12 9Z", WHITE, 2.8), line("M-4-11l0 17M4-8l0 17", 2), line("M7-3l3 3m0-3l-3 3", 2.2, c)], 5, -1, 0.95),
  },
  palette: {
    body: (c) => [inked("M0-21C18-21 26-10 25 2C24 12 14 8 10 13C7 18 12 23 0 23C-16 23-25 13-25 1S-16-21 0-21Z"), flat(oval(-13, -11, 3.6), c), flat(oval(-2, -15, 3.6), mix(c, WHITE, 0.45)), flat(oval(10, -13, 3.6), mix(c, INK, 0.35)), flat(oval(-18, 0, 3.2), mix(c, WHITE, 0.45))],
    face: [-3, 2, 7], top: -21, under: 22, side: 23, holds: brush,
  },
  scales: {
    body: (c) => [inked("M-26-20L26-20Q24-10 12-10L-12-10Q-24-10-26-20Z", c), line("M0-10l0 5", 5), inked("M-15-6L15-6L22 17Q23 22 18 22L-18 22Q-23 22-22 17Z"), line("M-12 17l0 0M0 18.500l0 0M12 17l0 0", 2.6, c)],
    face: [0, 3, 7], top: -20, under: 22, side: 19, holds: tick,
  },
  books: {
    body: (c) => [inked(box(-17, -24, 32, 11, 3), c), inked(box(-22, -13, 42, 25, 4)), line("M-15-12l0 23", 2.4), inked(box(-20, 12, 42, 11, 3), c)],
    face: [3, -3, 7.5], top: -24, under: 23, side: 21, holds: (c) => put(book(WHITE), 0, 0, 0.85).concat(line("M-5-1l3 1M3 0l3-1", 2, c)),
  },
  flask: {
    body: (c) => [inked("M-8-26L8-26L8-12L23 15Q26 22 18 22L-18 22Q-26 22-23 15L-8-12Z"), flat("M-15.300 5L15.300 5L21.500 16Q23 20.300 18 20.300L-18 20.300Q-23 20.300-21.500 16Z", c), line("M-11-26L11-26", 4.2)],
    face: [0, 5, 7], top: -26, under: 22, side: 17, holds: tube,
  },
  bulb: {
    body: (c) => [inked(box(-9, 10, 18, 13, 4), c), line("M-9 16.500l18 0", 2.4), inked("M0-25C14-25 22-16 22-5C22 5 13 7 11 13L-11 13C-13 7-22 5-22-5C-22-16-14-25 0-25Z"), line("M-15-7Q-14-16-6-18", 3, c)],
    face: [0, -5, 7.5], top: -25, under: 23, side: 20, holds: (c) => [inked("M3-18l3.500 7l7.500 1l-5.500 5l1.500 7.500l-7-3.500l-7 3.500l1.500-7.500L-8-10l7.500-1Z", c, 2.8)],
  },
  brain: {
    body: (c) => [inked("M0-19C6-26 17-23 18-15C26-13 27-3 23 2C27 12 19 20 11 18C7 24-7 24-11 18C-19 20-27 12-23 2C-27-3-26-13-18-15C-17-23-6-26 0-19Z", mix(c, WHITE, 0.55)), line("M0-18l0 7M-17-5q5-1 6-6M17-5q-5-1-6-6M-16 12q5 0 6 4M16 12q-5 0-6 4", 2.6)],
    face: [0, 2, 7.5], top: -19, under: 21, side: 23, holds: book,
  },
  firstAid: {
    body: (c) => [line("M-9-15L-9-22Q-9-25-6-25L6-25Q9-25 9-22L9-15", 4), inked(box(-24, -16, 48, 38, 7)), flat("M-4-13L4-13L4-9.500L8-9.500L8-4L4-4L4 0L-4 0L-4-4L-8-4L-8-9.500L-4-9.500Z", c)],
    face: [0, 8, 9], top: -25, under: 22, side: 24, holds: heart,
  },
  calculator: {
    body: (c) => [inked(box(-19, -23, 38, 45, 6)), inked(box(-14, -18, 28, 20, 3), mix(c, WHITE, 0.7), 2.6), ...[-9, 0, 9].flatMap((x) => [8.5, 15.5].map((y) => line(`M${x} ${y}l0 0`, 5, c)))],
    face: [0, -10.5, 6.5], top: -23, under: 22, side: 19, holds: coin,
  },
  plant: {
    body: (c) => [inked("M-20-4L20-4L15 18Q14 22 10 22L-10 22Q-14 22-15 18Z"), inked(box(-23, -12, 46, 10, 3), c), line("M0-12L0-22", 3), inked("M0-17Q-14-16-15-27Q-2-28 0-17ZM0-17Q13-16 15-26Q3-28 0-17Z", "#6fbf62", 2.6)],
    face: [0, 5, 7], top: -20, under: 22, side: 19, holds: (c) => put([line("M0-4L0-14", 3.6), inked("M-6-4L6-4L5 6Q0 14-5 6Z", c, 2.8)], 0, 0, 1, -14),
  },
  target: {
    body: (c) => [inked(oval(0, 0, 23), c), inked(oval(0, 0, 16.5), WHITE, 2.8)],
    face: [0, -1, 6.5], top: -23, under: 21, side: 23, holds: dart,
  },
  rocket: {
    body: (c) => [inked("M-13 4L-24 15L-22 22L-11 17ZM13 4L24 15L22 22L11 17Z", c), inked("M0-31C12-22 16-8 13 12Q12 19 8 19L-8 19Q-12 19-13 12C-16-8-12-22 0-31Z"), inked("M0-31C5-27 9-22 11-17L-11-17C-9-22-5-27 0-31Z", c)],
    face: [0, -3, 5.8], top: -31, under: 19, side: 15, holds: flag,
  },
  folder: {
    body: (c) => [inked("M-22-14L-22-18Q-22-22-18-22L-6-22L-2-16L18-16Q22-16 22-12L22 0L-22 0Z", mix(c, INK, 0.12)), inked("M-15-16L15-16L15 0L-15 0Z", WHITE, 2.6), inked("M-25-7L25-7L21 18Q20 22 16 22L-16 22Q-20 22-21 18Z", c)],
    face: [0, 4, 8], top: -22, under: 22, side: 22, holds: paper,
  },
} satisfies Record<string, Tool>;

/** Which tool an agent is, by the emoji that stands for it in the data. */
const JOBS: Record<string, keyof typeof TOOLS> = {
  "⚡": "battery",
  "🤖": "robot",
  "🙂": "mug",
  "🔎": "magnifier",
  "🔭": "binoculars",
  "🧐": "clipboard",
  "✍️": "pencil",
  "💻": "laptop",
  "🧭": "compass",
  "🎨": "palette",
  "⚖️": "scales",
  "🗂️": "folder",
  "🗓️": "calendar",
  "📚": "books",
  "🧪": "flask",
  "💡": "bulb",
  "🧠": "brain",
  "🎓": "openBook",
  "🩺": "firstAid",
  "🏋️": "kettlebell",
  "🍽️": "pot",
  "💸": "calculator",
  "🌱": "plant",
  "🏠": "house",
  "🎯": "target",
  "🚀": "rocket",
};
const OTHERS = ["robot", "mug", "battery", "clipboard", "compass", "target"] as const;

/** The light on the head. Off while it rests. */
const light = (x: number, top: number, c: string, mood: Mood): Shape[] => [
  line(`M${x} ${top}q-3-3 0-7`, 2.8),
  { ...inked(oval(x, top - 12, 5.6), mood === "rest" ? WHITE : c, 2.8), light: mood !== "rest" },
  ...(mood === "rest" ? [] : [line(`M${n(x - 2.4)} ${top - 12.5}q.3-2.300 2.300-2.500`, 1.7, WHITE)]),
  ...(mood === "think" ? [{ ...line(`M${x - 10} ${top - 17}l-4-2.500M${x + 10} ${top - 17}l4-2.500M${x - 11} ${top - 10}l-4 0M${x + 11} ${top - 10}l4 0`, 2.6, c), light: true }] : []),
];

const drawn = new Map<string, Shape[]>();
/** The character for an agent. The same emoji, colour and mood always give the same one. */
export function character(emoji: string, color: string, mood: Mood = "busy"): Shape[] {
  const key = `${emoji} ${color} ${mood}`;
  const have = drawn.get(key);
  if (have) return have;
  const t: Tool = TOOLS[JOBS[emoji] ?? OTHERS[[...emoji].reduce((s, c) => s + c.codePointAt(0)!, 0) % OTHERS.length]];
  const c = mix(color, WHITE, 0.08);
  const pose = mood === "busy" ? t.pose?.(c) : undefined;
  const mid = t.mid ?? 0;
  const ownLegs = pose?.front?.length && t !== TOOLS.pot && t !== TOOLS.house;
  const hand: [number, number] = [mid + t.side + 11, 5];
  const figure: Shape[] = [
    ...(ownLegs ? [] : [legs(t)]),
    ...(pose?.behind ?? []),
    ...(pose ? [] : [armDown(t, -1)].filter(() => mood !== "done")),
    ...(mood === "done" ? [armUp(t, -1)] : []),
    ...(mood === "done" || mood === "ask" ? [armUp(t, 1)] : mood === "busy" && !pose ? [line(`M${mid + t.side} 6q6 6 11 0`)] : pose ? [] : [armDown(t, 1)]),
    ...light(...(pose?.light ?? [mid, t.top + 1]) as [number, number], c, mood),
    ...(pose?.body ?? t.body(c)),
    ...eyesAt(...t.face, mood),
    mouthAt(t.face[0], t.face[1], mood, t.open),
    ...(pose ? (pose.front ?? []) : mood === "busy" && t.holds ? put(t.holds(c), ...hand) : []),
  ];
  const placed = put(figure, pose?.x ?? (mood === "busy" && !pose ? 43 : 50), pose?.y ?? 58);
  const marks: Shape[] =
    mood === "ask" ? [line("M83 15l0 11", 6, "#e5484d"), flat(oval(83, 36, 3.4), "#e5484d")] : mood === "done" ? [line("M72 22l5 6l10-12", 5.5, "#1f9d61")] : mood === "rest" ? [line("M70 26l7 0l-7 8l7 0M81 15l6 0l-6 7l6 0", 2.8, "#8b8492")] : [];
  const all = [...placed, ...marks];
  // A white rim around everything, like a sticker: the ink lines show on dark backgrounds too.
  const rim = [LINE + 4.5, 8 + LINE].map((width, wide) => ({ d: all.filter((s) => (s.width ?? 0) > 5 === !!wide).map((s) => s.d).join(""), stroke: WHITE, width })).filter((s) => s.d);
  const shapes = put([...rim, ...all], 0, 0, 0.48);
  if (drawn.size > 500) drawn.clear();
  drawn.set(key, shapes);
  return shapes;
}
