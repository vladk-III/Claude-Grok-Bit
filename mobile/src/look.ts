// The look the user chose, for all screens.
import { useSyncExternalStore } from "react";
import { LOOK_KEY, lookOf, type Look } from "@crewbit/shared";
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

void Promise.resolve(storage.getItem(LOOK_KEY))
  .catch(() => null)
  .then((id) => {
    if (chosen !== undefined) return;
    chosen = id;
    look = lookOf(id);
    tell();
  });

export function chooseLook(id: string) {
  chosen = id;
  look = lookOf(id);
  tell();
  void Promise.resolve(storage.setItem(LOOK_KEY, id)).catch(() => {});
}
/** Shows a look without settling on it. */
export function tryLook(id: string) {
  look = lookOf(id);
  tell();
}
export const useLook = () => useSyncExternalStore(subscribe, () => look);
export const useChosenLook = () => useSyncExternalStore(subscribe, () => chosen);
