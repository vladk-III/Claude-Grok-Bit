// Agents that run on a model downloaded to this phone.
import { newId, normalizeAgent, type Agent } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { LOCAL_PROVIDER_ID } from "./gguf";

export function ensureLocalProvider(app: CrewbitState) {
  if (!app.providers.some((p) => p.id === LOCAL_PROVIDER_ID)) {
    app.saveProvider({ id: LOCAL_PROVIDER_ID, name: "On this device", kind: "local", baseUrl: "", apiKey: "" });
  }
}

export function addLocalAgent(app: CrewbitState, file: string, extra: Partial<Agent> = {}): Agent {
  ensureLocalProvider(app);
  const agent = normalizeAgent({
    id: newId("agent"),
    name: file.replace(/\.gguf$/i, "").replace(/[-_]Q\d.*$/i, "").slice(0, 40),
    emoji: "📱",
    color: "#14b8a6",
    tagline: "Runs on this phone",
    systemPrompt: "You are a concise, helpful assistant running privately on the user's phone.",
    provider: LOCAL_PROVIDER_ID,
    model: file,
    ...extra,
  });
  app.saveAgent(agent);
  return agent;
}
