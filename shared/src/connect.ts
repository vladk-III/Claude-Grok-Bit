// Which of the user's sources a message needs and an agent can't reach yet, so
// the chat can offer to switch it on right there.
import { CONNECTORS, type ConnectorId, type ConnectorInfo, type Platform, type ToolHost } from "./connectors";
import { actionConnector, actionIn } from "./engine/actions";
import { asksToConnect, personalPlan, SOURCE_CONNECTORS } from "./engine/personal";
import { reviewTopic } from "./engine/review";
import type { Agent, ChatMessage } from "./types";

export interface ConnectorOffer {
  connector: ConnectorInfo;
  /** "off": connected, but none of these agents may use it. "missing": not connected yet. */
  state: "off" | "missing";
}

export function connectorOffer(messages: ChatMessage[], agents: Agent[], host: ToolHost, platform: Platform): ConnectorOffer | null {
  if (agents.length === 0) return null;
  const chat = messages.map((m) => ({ role: m.role === "user" ? ("user" as const) : ("agent" as const), text: m.text }));
  const last = chat.filter((m) => m.role === "user").pop()?.text ?? "";
  const ready = new Set(host.available());
  const has = (c: ConnectorId) => ready.has(c) && agents.some((a) => a.connectors?.includes(c));
  const info = (c: ConnectorId) => CONNECTORS.find((x) => x.id === c)!;
  // A research review needs papers or the web.
  if (!agents.some((a) => a.webSearch || a.connectors?.includes("research")) && ready.has("research") && reviewTopic(chat) !== null)
    return { connector: info("research"), state: "off" };
  const wanted = asksToConnect(last);
  const action = wanted ? null : actionIn(chat);
  const plan = wanted || action ? null : personalPlan(chat);
  const groups: ConnectorId[][] = wanted ? [wanted] : action?.sure ? [[actionConnector(action)]] : plan?.sure ? plan.sources.map((s) => SOURCE_CONNECTORS[s]) : [];
  for (const group of groups) {
    const here = group.filter((c) => info(c).platforms.includes(platform));
    if (here.length === 0 || here.some(has)) continue;
    const off = here.find((c) => ready.has(c));
    return { connector: info(off ?? here[0]), state: off ? "off" : "missing" };
  }
  return null;
}

/** The agent with a connector switched on or off. */
export function withConnector(agent: Agent, id: ConnectorId, on: boolean): Agent {
  const others = (agent.connectors ?? []).filter((c) => c !== id);
  return { ...agent, connectors: on ? [...others, id] : others };
}
