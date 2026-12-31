// Little characters for the agents, drawn by us. Each is built from a body in the agent's
// colour, a kind of animal or creature, and something that shows what the agent does.
// Only in looks with `characters`; elsewhere agents have line icons (glyphs.ts).

/** One shape on a 48 × 48 grid, drawn in order. `eye`: closes when the character blinks. */
export interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  width?: number;
  eye?: boolean;
}

const n = (x: number) => Math.round(x * 100) / 100;
const oval = (x: number, y: number, rx: number, ry = rx) => `M${n(x - rx)} ${y}a${rx} ${ry} 0 1 0 ${n(2 * rx)} 0a${rx} ${ry} 0 1 0 ${n(-2 * rx)} 0Z`;
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${n(x + r)} ${y}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(-(w - 2 * r))}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(-(h - 2 * r))}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : [100, 116, 139]);
export const mix = (a: string, b: string, share: number) => {
  const [x, y] = [hex(a), hex(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * share).toString(16).padStart(2, "0")).join("")}`;
};

const INK = "#2a1f2d";
const WHITE = "#ffffff";

interface Tones {
  body: string;
  dark: string;
  pale: string;
}
type Part = (t: Tones) => Shape[];

/** What is behind the head: ears, horns, leaves. */
const KINDS: Record<string, Part> = {
  cat: (t) => [
    { d: "M9.5 24 10.5 9.6q.3-2.2 2.2-1L23 16ZM38.5 24 37.5 9.6q-.3-2.2-2.2-1L25 16Z", fill: t.body },
    { d: "M12.6 18.5l.6-5.5 4.6 3.4ZM35.4 18.5l-.6-5.5-4.6 3.4Z", fill: t.dark },
  ],
  bear: (t) => [
    { d: oval(12, 14.5, 5.6) + oval(36, 14.5, 5.6), fill: t.body },
    { d: oval(12, 14.5, 2.8) + oval(36, 14.5, 2.8), fill: t.dark },
  ],
  bunny: (t) => [
    { d: oval(17, 10.5, 4, 9) + oval(31, 10.5, 4, 9), fill: t.body },
    { d: oval(17, 10.5, 1.8, 6) + oval(31, 10.5, 1.8, 6), fill: t.dark },
  ],
  fox: (t) => [
    { d: "M8 25 8.6 8.5q.2-1.8 1.8-.8L22 16ZM40 25 39.4 8.5q-.2-1.8-1.8-.8L26 16Z", fill: t.body },
    { d: "M8.4 13.2l.2-4.7q.2-1.8 1.8-.8l4.4 3ZM39.6 13.2l-.2-4.7q-.2-1.8-1.8-.8l-4.4 3Z", fill: INK },
  ],
  owl: (t) => [{ d: "M10 22 11 8q6 1 9 6h8q3-5 9-6l1 14Z", fill: t.body }],
  frog: (t) => [{ d: oval(14.5, 14.5, 6) + oval(33.5, 14.5, 6), fill: t.body }],
  robot: (t) => [
    { d: "M24 14V7", stroke: t.dark, width: 2.4 },
    { d: oval(24, 6, 2.8), fill: t.dark },
    { d: box(4.6, 23, 6, 10, 2.6) + box(37.4, 23, 6, 10, 2.6), fill: t.dark },
  ],
  sprout: (t) => [
    { d: "M24 14V9", stroke: "#4b8f4a", width: 2.2 },
    { d: "M24 10Q15 10.5 14.5 3.5 23 3 24 10ZM24 9.5Q32 9 32.5 3 25 3 24 9.5Z", fill: "#6fbf62" },
  ],
};

const SPECS = (y = 28.5): Shape[] => [{ d: `${oval(18.6, y, 4.6)}${oval(29.4, y, 4.6)}M23.2 ${y}h1.6`, stroke: INK, width: 1.5 }];

/** What they wear or hold, by the emoji that stands for the agent in the data. */
const JOBS: Record<string, { kind: keyof typeof KINDS; job?: Part }> = {
  "⚡": { kind: "cat", job: () => [{ d: "M25.6 3 18.8 12h4.4l-1.5 6.6 7-9h-4.5Z", fill: "#ffd23f", stroke: INK, width: 1 }] },
  "🤖": { kind: "robot" },
  "🙂": { kind: "bear" },
  "🔎": { kind: "fox", job: () => [{ d: "M39 39.5l4 4.5", stroke: "#8a5a34", width: 3 }, { d: oval(35.5, 35, 5.4), fill: "#d9f1fb", stroke: INK, width: 1.8 }, { d: "M32.8 34a3 3 0 0 1 2.4-2.2", stroke: WHITE, width: 1.4 }] },
  "🔭": { kind: "owl", job: () => [{ d: "M30 12.5 42 6l2.4 4.6-12 6.4Z", fill: "#d9a441", stroke: INK, width: 1.3 }] },
  "🧐": { kind: "owl", job: () => [{ d: oval(29.2, 28.5, 5), stroke: "#c98f1d", width: 1.8 }, { d: "M33 32q3 3.5 1.6 8", stroke: "#c98f1d", width: 1.2 }] },
  "✍️": { kind: "bunny", job: () => [{ d: "M33.5 22.5 41 10l3 1.8L36.6 24l-3.7 2.2Z", fill: "#ffc94d", stroke: INK, width: 1.2 }] },
  "💻": { kind: "cat", job: () => [{ d: "M9 27q0-14 15-14t15 14", stroke: INK, width: 2.6 }, { d: box(5.5, 24, 6, 10, 2.8) + box(36.5, 24, 6, 10, 2.8), fill: "#ff6b57", stroke: INK, width: 1.2 }] },
  "🧭": { kind: "fox", job: () => [{ d: "M7.5 17.5q16.5-5 33 0-16.5 4.5-33 0Z", fill: "#a9743f", stroke: INK, width: 1.2 }, { d: "M14.5 16.2q1-9.5 5.5-8.7 4 1.5 8 0 4.5-.8 5.5 8.7-9.5 2.3-19 0Z", fill: "#c08a50", stroke: INK, width: 1.2 }] },
  "🎨": { kind: "bear", job: () => [{ d: "M11 15.5Q11 6 25 6t14 7q0 3.5-6 3.5-10 0-14 2-8 2-8-3Z", fill: "#e2485f", stroke: INK, width: 1.2 }, { d: "M25 6V3.5", stroke: INK, width: 1.8 }] },
  "⚖️": { kind: "owl", job: () => [{ d: "M24 41l-6.5-3.5v7ZM24 41l6.5-3.5v7Z", fill: "#2f5fb3", stroke: INK, width: 1.1 }, { d: oval(24, 41, 1.8), fill: "#2f5fb3", stroke: INK, width: 1.1 }] },
  "🗂️": { kind: "bear", job: () => [{ d: "M35 21 42.5 11.5l2.5 2L37.5 23l-3 1Z", fill: "#ffc94d", stroke: INK, width: 1.2 }] },
  "🗓️": { kind: "bunny", job: () => [{ d: box(29.5, 33.5, 13, 11.5, 2.2), fill: WHITE, stroke: INK, width: 1.4 }, { d: "M29.7 37.5h12.6", stroke: "#e2485f", width: 2.6 }, { d: "M33.5 41.5l1.7 1.6 3-3", stroke: INK, width: 1.3 }] },
  "📚": { kind: "owl", job: () => SPECS() },
  "🧪": { kind: "frog", job: () => [{ d: "M8 27.5h32", stroke: INK, width: 2.2 }, { d: oval(18.4, 28.2, 5.2) + oval(29.6, 28.2, 5.2), fill: "#bfeef2aa", stroke: INK, width: 1.7 }] },
  "💡": { kind: "frog", job: () => [{ d: "M24 1.8a5 5 0 0 1 2.6 9.2v1.8h-5.2V11A5 5 0 0 1 24 1.8Z", fill: "#ffe066", stroke: INK, width: 1.2 }, { d: "M22.2 14.6h3.6", stroke: INK, width: 1.6 }] },
  "🧠": { kind: "bunny", job: () => SPECS() },
  "🎓": { kind: "owl", job: () => [{ d: "M15 13v5q9 4 18 0v-5Z", fill: "#3b3358" }, { d: "M24 5.5 42 12l-18 6.5L6 12Z", fill: "#4d4373", stroke: INK, width: 1.1 }, { d: "M38 13.5v7", stroke: "#ffc94d", width: 1.8 }] },
  "🩺": { kind: "bear", job: () => [{ d: "M12 17.5Q24 12.5 36 17.5", stroke: WHITE, width: 4 }, { d: oval(24, 14.6, 4), fill: "#e9f0f5", stroke: INK, width: 1.2 }, { d: "M24 12.8v3.6M22.2 14.6h3.6", stroke: "#e2485f", width: 1.6 }] },
  "🏋️": { kind: "bear", job: () => [{ d: "M9.8 21.5Q24 14 38.2 21.5", stroke: "#e2485f", width: 4.4 }, { d: "M10.4 20Q24 12.9 37.6 20", stroke: WHITE, width: 1 }] },
  "🍽️": { kind: "cat", job: () => [{ d: "M15.5 17V11.5a5 5 0 0 1 2-9.3 7.5 7.5 0 0 1 13 0 5 5 0 0 1 2 9.3V17Q24 14.5 15.5 17Z", fill: WHITE, stroke: INK, width: 1.3 }] },
  "💸": { kind: "frog", job: () => [{ d: oval(37, 38, 6), fill: "#ffd23f", stroke: INK, width: 1.4 }, { d: "M38.9 35.6q-3.6-1.2-3.6.8t3.3 1.9q.4 2.2-3.5 1M37 34v8", stroke: INK, width: 1.1 }] },
  "🌱": { kind: "sprout" },
  "🏠": { kind: "bunny", job: () => [{ d: "M36.5 32 44 38.2v6.3H29v-6.3Z", fill: "#fff2da", stroke: INK, width: 1.3 }, { d: "M28 38.8 36.5 31.5 45 38.8", stroke: "#e2485f", width: 2.4 }] },
  "🎯": { kind: "fox", job: () => [{ d: oval(37, 38, 6.4), fill: WHITE, stroke: INK, width: 1.3 }, { d: oval(37, 38, 3.9), stroke: "#e2485f", width: 2 }, { d: oval(37, 38, 1.2), fill: "#e2485f" }] },
  "🚀": { kind: "robot", job: () => [{ d: oval(24, 27.5, 18.5, 17.5), fill: "#cfe8ff44", stroke: WHITE, width: 2.6 }, { d: "M11.5 20q2.5-5 7-6.8", stroke: WHITE, width: 2 }] },
};
const OTHERS = ["cat", "bear", "bunny", "fox", "frog", "sprout"] as const;

/** The character for an agent. The same emoji and colour always give the same one. */
export function character(emoji: string, color: string): Shape[] {
  const known = JOBS[emoji];
  const kind = known?.kind ?? OTHERS[[...emoji].reduce((s, c) => s + c.codePointAt(0)!, 0) % OTHERS.length];
  const body = mix(color, WHITE, 0.22);
  const t: Tones = { body, dark: mix(body, INK, 0.28), pale: mix(body, WHITE, 0.8) };
  return [
    ...KINDS[kind](t),
    { d: "M24 12.5c10.5 0 16.5 6.2 16.5 16.5 0 6.2-2.3 10-4.2 12.3 1.7 1.5 3 3.7 3.2 6.7h-31c.2-3 1.5-5.2 3.2-6.7C9.8 39 7.5 35.2 7.5 29c0-10.3 6-16.5 16.5-16.5Z", fill: t.body },
    { d: oval(24, 30.5, 12.8, 9.6), fill: t.pale },
    { d: oval(15, 33.6, 2.1, 1.5) + oval(33, 33.6, 2.1, 1.5), fill: "#ff8fa3aa" },
    { d: oval(18.6, 28.8, 2, 2.4) + oval(29.4, 28.8, 2, 2.4), fill: INK, eye: true },
    { d: oval(19.3, 27.9, 0.75) + oval(30.1, 27.9, 0.75), fill: WHITE, eye: true },
    kind === "owl" ? { d: "M21.9 32h4.2L24 35.6Z", fill: "#f2a33a", stroke: INK, width: 1 } : { d: "M21.3 33.3q1.35 1.7 2.7 0 1.35 1.7 2.7 0", stroke: INK, width: 1.3 },
    ...(known?.job?.(t) ?? []),
  ];
}
