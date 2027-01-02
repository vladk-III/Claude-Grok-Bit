// Settings for the web and research tools, kept in this browser only (never synced).
import { RESEARCH_CONFIG_KEY, X_KEY, createResearchTools, parseResearchConfig, type FetchLike, type ResearchConfig } from "@crewbit/shared";

export function loadResearchConfig(): ResearchConfig {
  try {
    return parseResearchConfig(localStorage.getItem(RESEARCH_CONFIG_KEY));
  } catch {
    return parseResearchConfig(null);
  }
}

export function saveResearchConfig(cfg: ResearchConfig) {
  try {
    localStorage.setItem(RESEARCH_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    /* private mode: settings last for this session only */
  }
}

export const webFetch = ((url, init) => fetch(url, init)) as FetchLike;

export const webResearch = createResearchTools({
  fetch: webFetch,
  config: loadResearchConfig,
  native: false,
  xMeter: {
    get: () => {
      try {
        return localStorage.getItem(X_KEY);
      } catch {
        return null;
      }
    },
    set: (v) => {
      try {
        localStorage.setItem(X_KEY, v);
      } catch {
        /* private mode: not counted */
      }
    },
  },
});
