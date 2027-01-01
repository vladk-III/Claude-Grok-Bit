// The look the user chose, as CSS variables on the page.
import { useSyncExternalStore } from "react";
import { LOOK_KEY, lookOf, SIMPLE_KEY, soft, type Colors, type Look } from "@crewbit/shared";

const FONT = {
  sans: "var(--font)",
  serif: 'ui-serif, Georgia, "Noto Serif", "Times New Roman", serif',
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};
const FACE = { system: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', hanken: '"Hanken Grotesk Variable", system-ui, sans-serif' };
const colors = (c: Colors) =>
  Object.entries({
    bg: c.bg,
    panel: c.panel,
    "panel-2": c.panel2,
    border: c.border,
    text: c.text,
    muted: c.muted,
    accent: c.accent,
    "accent-fill": c.accentFill,
    "on-accent": c.onAccent,
    "accent-soft": soft(c.accent),
    ok: c.ok,
    warn: c.warn,
    "warn-soft": soft(c.warn),
    danger: c.danger,
    "danger-soft": soft(c.danger),
  })
    .map(([k, v]) => `--${k}:${v};`)
    .join("");
/** The rules for a look, for the whole page or one part of it. */
export const lookCss = (l: Look, at = ":root") => `
${at}{${colors(l.dark)}--radius:${l.card}px;--rb:${l.button}px;--rc:${Math.min(l.button, 16)}px;--pill:${l.button ? 999 : 0}px;--ra:${l.avatar * 100}%;
--font:${FACE[l.font ?? "system"]};--head-font:${FONT[l.head.family]};--head-weight:${l.head.weight};--head-spacing:${l.head.spacing / 20}em;}
@media (prefers-color-scheme: light){${at}{${colors(l.light)}}}`;

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept, but shown.
  }
};
let chosen = read(LOOK_KEY);
/** The user wants the whole app, also in a look that comes with the simple one. */
let whole = read(SIMPLE_KEY) === "off";
let look = lookOf(chosen);
const listeners = new Set<() => void>();
const sheet = document.createElement("style");

function apply() {
  sheet.textContent = lookCss(look);
  document.documentElement.dataset.cards = look.cards;
  for (const mode of ["light", "dark"] as const) document.querySelector(`meta[name="theme-color"][media*="${mode}"]`)?.setAttribute("content", look[mode].bg);
  listeners.forEach((fn) => fn());
}
document.head.append(sheet);
apply();

export function showWhole(on: boolean) {
  whole = on;
  keep(SIMPLE_KEY, on ? "off" : "on");
  apply();
}
export function chooseLook(id: string) {
  // Another look starts out the way it comes.
  if (whole && id !== look.id) showWhole(false);
  chosen = id;
  look = lookOf(id);
  keep(LOOK_KEY, id);
  apply();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useLook = () => useSyncExternalStore(subscribe, () => look);
/** null while the user hasn't chosen one. */
export const useChosenLook = () => useSyncExternalStore(subscribe, () => chosen);
/** The simple version of the app: in a look with characters, unless the user wants all of it. */
export const useSimple = () => useSyncExternalStore(subscribe, () => !!look.characters && !whole);
