// The apps agents built. One store for all of Crewbit's windows, so none works with old entries.
import { MiniAppStore } from "@crewbit/shared";
import { storage } from "./runtime";

export const appStore = new MiniAppStore(storage);
