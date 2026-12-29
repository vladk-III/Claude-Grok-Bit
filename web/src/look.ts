// The look the user chose, as CSS variables on the page.
import { useSyncExternalStore } from "react";
import { LOOK_KEY, lookOf, soft, type Colors, type Look } from "@crewbit/shared";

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

const read = () => {
  try {
    return localStorage.getItem(LOOK_KEY);
  } catch {
    return null;
  }
};
let chosen = read();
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

/** Shows a look without settling on it. */
export function tryLook(id: string) {
  look = lookOf(id);
  apply();
}
export function chooseLook(id: string) {
  chosen = id;
  try {
    localStorage.setItem(LOOK_KEY, id);
  } catch {
    // Not kept, but shown.
  }
  tryLook(id);
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useLook = () => useSyncExternalStore(subscribe, () => look);
/** null while the user hasn't chosen one. */
export const useChosenLook = () => useSyncExternalStore(subscribe, () => chosen);
