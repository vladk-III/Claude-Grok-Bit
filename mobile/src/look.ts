// The look the user chose, for all screens.
import { useSyncExternalStore } from "react";
import { LOOK_KEY, lookOf, SIMPLE_KEY, type Look } from "@crewbit/shared";
import { storage } from "./runtime";

let look: Look = lookOf(null);
/** undefined until it is read; null while the user hasn't chosen one. */
let chosen: string | null | undefined;
const listeners = new Set<(l: Look) => void>();
const tell = () => listeners.forEach((fn) => fn(look));
const subscribe = (fn: (l: Look) => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const onLook = subscribe;

/** The user wants the whole app, also in a look that comes with the simple one. */
let whole = false;

void Promise.all([storage.getItem(LOOK_KEY), storage.getItem(SIMPLE_KEY)])
  .catch(() => [null, null])
  .then(([id, simple]) => {
    if (chosen !== undefined) return;
    whole = simple === "off";
    chosen = id;
    look = lookOf(id);
    tell();
  });

export function chooseLook(id: string) {
  // Another look starts out the way it comes.
  if (whole && id !== look.id) showWhole(false);
  chosen = id;
  look = lookOf(id);
  tell();
  void Promise.resolve(storage.setItem(LOOK_KEY, id)).catch(() => {});
}
export function showWhole(on: boolean) {
  whole = on;
  tell();
  void Promise.resolve(storage.setItem(SIMPLE_KEY, on ? "off" : "on")).catch(() => {});
}
/** The simple version of the app: in a look with characters, unless the user wants all of it. */
export const useSimple = () => useSyncExternalStore(subscribe, () => !!look.characters && !whole);
export const useLook = () => useSyncExternalStore(subscribe, () => look);
export const useChosenLook = () => useSyncExternalStore(subscribe, () => chosen);
