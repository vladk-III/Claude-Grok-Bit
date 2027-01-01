// The looks the user can choose from: colours for dark and light, and shapes.
export interface Colors {
  /** Surfaces, from back to front. */
  bg: string;
  panel: string;
  panel2: string;
  border: string;
  text: string;
  muted: string;
  /** Where you are, links, what is being worked on. */
  accent: string;
  /** Behind the main action, and what is written on it. */
  accentFill: string;
  onAccent: string;
  ok: string;
  warn: string;
  danger: string;
}
export interface Look {
  id: string;
  name: string;
  /** What it is like, in a few words. */
  line: string;
  dark: Colors;
  light: Colors;
  /** Corners in pixels: cards, buttons and boxes, and avatars as a share of their size. */
  card: number;
  button: number;
  avatar: number;
  /** How things in a list are set apart. */
  cards: "line" | "fill" | "stripe" | "rule";
  /** A bundled typeface for everything; without one, the device's own. */
  font?: "hanken";
  /** Agents are little characters instead of line icons. */
  characters?: boolean;
  /** Headings. */
  head: { family: "sans" | "serif" | "mono"; weight: "400" | "500" | "600" | "700" | "800"; spacing: number };
}

export const LOOKS: Look[] = [
  {
    id: "ink",
    name: "Ink",
    line: "Black, white and thin lines. Colour is kept for your Things and what needs you.",
    dark: { bg: "#000000", panel: "#0c0c0c", panel2: "#1c1c1c", border: "#383838", text: "#ffffff", muted: "#ababab", accent: "#ffffff", accentFill: "#ffffff", onAccent: "#000000", ok: "#62d995", warn: "#ffc04d", danger: "#ff7272" },
    light: { bg: "#ffffff", panel: "#ffffff", panel2: "#f0f0f0", border: "#cccccc", text: "#000000", muted: "#565656", accent: "#000000", accentFill: "#000000", onAccent: "#ffffff", ok: "#0b6b3a", warn: "#8a4a00", danger: "#c01818" },
    card: 0,
    button: 0,
    avatar: 0,
    cards: "rule",
    font: "hanken",
    head: { family: "sans", weight: "700", spacing: -0.4 },
  },
  {
    id: "signal",
    name: "Signal",
    line: "Black and electric lime, like a control room. Tight corners, a colour stripe for every state.",
    dark: { bg: "#0b0d0c", panel: "#131614", panel2: "#1e231f", border: "#2c332d", text: "#eef2ee", muted: "#9da89f", accent: "#c8f542", accentFill: "#c8f542", onAccent: "#10140a", ok: "#4fdcb0", warn: "#ffb454", danger: "#ff7a7a" },
    light: { bg: "#f4f6f2", panel: "#ffffff", panel2: "#e8ece5", border: "#d3dacf", text: "#121512", muted: "#525c54", accent: "#466000", accentFill: "#1a2110", onAccent: "#d4fb5a", ok: "#0a7050", warn: "#864800", danger: "#bb2229" },
    card: 5,
    button: 5,
    avatar: 0.14,
    cards: "stripe",
    head: { family: "mono", weight: "700", spacing: -0.6 },
  },
  {
    id: "moss",
    name: "Moss",
    line: "Forest green and butter yellow, like a field notebook. Calm, with book-like headings.",
    dark: { bg: "#0f1a14", panel: "#16241c", panel2: "#20332a", border: "#2d4438", text: "#f1f3e6", muted: "#a6b6a6", accent: "#f3d95b", accentFill: "#f3d95b", onAccent: "#1a210f", ok: "#7ddc9a", warn: "#ffab7a", danger: "#ff8b80" },
    light: { bg: "#f3f5ec", panel: "#fcfdf7", panel2: "#e6ebdc", border: "#d2dac4", text: "#17251c", muted: "#516056", accent: "#1f5a3c", accentFill: "#1f5a3c", onAccent: "#fbf3c4", ok: "#1a6e3f", warn: "#94400d", danger: "#b3261e" },
    card: 14,
    button: 10,
    avatar: 0.32,
    cards: "line",
    head: { family: "serif", weight: "600", spacing: -0.2 },
  },
  {
    id: "cobalt",
    name: "Cobalt",
    line: "Deep navy and bright blue. Big, bold and round, with solid cards instead of outlines.",
    dark: { bg: "#0a0f1f", panel: "#131b36", panel2: "#1e2849", border: "#2a3660", text: "#eef1fb", muted: "#a2aed2", accent: "#93acff", accentFill: "#3a5cf0", onAccent: "#ffffff", ok: "#4cd7a5", warn: "#ffc46b", danger: "#ff8794" },
    light: { bg: "#f3f6ff", panel: "#ffffff", panel2: "#e6ecfe", border: "#d2dbf7", text: "#0c1330", muted: "#4f5b85", accent: "#1f45e0", accentFill: "#1f45e0", onAccent: "#ffffff", ok: "#08704f", warn: "#874600", danger: "#c01f3a" },
    card: 20,
    button: 24,
    avatar: 0.5,
    cards: "fill",
    head: { family: "sans", weight: "800", spacing: -0.7 },
  },
  {
    id: "dusk",
    name: "Dusk",
    line: "Aubergine and pink, like the sky after sunset. Very soft shapes and light headings.",
    dark: { bg: "#171021", panel: "#22182f", panel2: "#312344", border: "#423159", text: "#f6effb", muted: "#bbabcc", accent: "#ff94c2", accentFill: "#ff7fb6", onAccent: "#2c0a1c", ok: "#7fe0c0", warn: "#ffcb70", danger: "#ff8f8f" },
    light: { bg: "#fbf5fb", panel: "#ffffff", panel2: "#f2e6f3", border: "#e3d1e7", text: "#25122f", muted: "#695374", accent: "#a21961", accentFill: "#a21961", onAccent: "#ffffff", ok: "#0d6e55", warn: "#844700", danger: "#b8232f" },
    card: 26,
    button: 24,
    avatar: 0.5,
    cards: "fill",
    head: { family: "sans", weight: "400", spacing: -0.3 },
  },
  {
    id: "pals",
    name: "Pals",
    line: "The simple version: it sets itself up, and every Thing is a busy little tool with a light on its head.",
    dark: { bg: "#17161f", panel: "#232230", panel2: "#312f40", border: "#434055", text: "#fbf6ee", muted: "#b9b2c4", accent: "#ff9d80", accentFill: "#ff8a68", onAccent: "#2b0d04", ok: "#7fe0b0", warn: "#ffd166", danger: "#ff8589" },
    light: { bg: "#fff9f0", panel: "#ffffff", panel2: "#fbeedd", border: "#eedcc4", text: "#2b2118", muted: "#6b5c4c", accent: "#b03c1b", accentFill: "#ff8462", onAccent: "#2b0d04", ok: "#1a6e45", warn: "#845000", danger: "#bb2323" },
    card: 22,
    button: 20,
    avatar: 0.36,
    cards: "fill",
    characters: true,
    font: "hanken",
    head: { family: "sans", weight: "800", spacing: -0.6 },
  },
];
export const LOOK_KEY = "crewbit:look";
export const lookOf = (id: string | null | undefined): Look => LOOKS.find((l) => l.id === id) ?? LOOKS[0];
/** A faint tint of a colour, as a background. */
export const soft = (color: string) => `${color}20`;
