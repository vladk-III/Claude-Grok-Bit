// Settings for the web and research tools, kept in this browser only (never synced).
import { RESEARCH_CONFIG_KEY, createResearchTools, parseResearchConfig, type FetchLike, type ResearchConfig } from "@crewbit/shared";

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

export const webResearch = createResearchTools({
  fetch: ((url, init) => fetch(url, init)) as FetchLike,
  config: loadResearchConfig,
  native: false,
});
