// The Kin House: what the card of a Thing says, which skills fit its spots, and who a skill suits.
import { chatsWith, jobOf, lineOf, type Contact, type JobState, type Live } from "./board";
import { openModelOf } from "./models";
import { CLAUDE_MODELS, COMPUTER_PROVIDER } from "./presets";
import { canLearn, hasSkill, skillsOf, SPOTS, withSkill, worksOn, type Skill } from "./skills";
import type { Agent, Provider } from "./types";
import { providerNeedsKey } from "./wizard";

export const HOUSE = { tab: "House", title: "Kin House" };

export interface Brain {
  /** "Llama 3.2 3B" */
  name: string;
  /** "on this device", or the service it's connected to. */
  where: string;
  place: "device" | "computer" | "online";
  /** Why it can't answer yet. */
  problem?: "none" | "gone" | "key";
}
export const BRAIN_PROBLEMS: Record<NonNullable<Brain["problem"]>, { text: string; fix: string }> = {
  none: { text: "No model yet", fix: "Choose a model" },
  gone: { text: "Its model isn't on this device", fix: "Choose a model" },
  key: { text: "Needs your API key", fix: "Add the key" },
};

/** A model's file or id, as a person would say it. */
function modelName(model: string, kind: Provider["kind"] | undefined): string {
  const known = openModelOf(model)?.model.name ?? CLAUDE_MODELS.find((m) => m.id === model)?.label.replace(/\s*\(.*\)$/, "");
  if (known) return known;
  const last = model.split("/").pop()!;
  if (kind !== "local" && !/\.gguf$/i.test(last)) return last;
  const words = last
    .replace(/\.gguf$/i, "")
    .replace(/[-_.](I?Q\d\w*|f16|ONNX|GGUF|instruct|it|chat|web)(?=[-_.]|$)/gi, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return words || last;
}

/** What a Thing thinks with. `have`: the models on this device, once they are known. */
export function brainOf(a: Pick<Agent, "provider" | "model">, providers: Provider[], have?: string[] | null): Brain {
  const p = providers.find((x) => x.id === a.provider);
  const place = p?.kind === "local" ? "device" : p && (p.id === COMPUTER_PROVIDER.id || p.baseUrl === COMPUTER_PROVIDER.baseUrl) ? "computer" : "online";
  const where = place === "device" ? "on this device" : place === "computer" ? "on your computer" : (p?.name ?? "");
  if (!p || !a.model.trim()) return { name: BRAIN_PROBLEMS.none.text, where, place, problem: "none" };
  const name = modelName(a.model, p.kind);
  if (place === "device" && have && !have.includes(a.model)) return { name, where, place, problem: "gone" };
  return providerNeedsKey(p) ? { name, where, place, problem: "key" } : { name, where, place };
}

/** The spots on a card, empty ones as null, and how many skills there are beyond them. */
export function spotsIn(a: Agent, all: Skill[]): { spots: (Skill | null)[]; more: number } {
  const mine = skillsOf(a, all);
  return { spots: Array.from({ length: SPOTS }, (_, i) => mine[i] ?? null), more: Math.max(0, mine.length - SPOTS) };
}

/** What could go in a spot of this Thing here, and what couldn't and why. `out`: the skill that is there now. */
export function fitsSpot(a: Agent, all: Skill[], provider: Provider | undefined, here: Parameters<typeof worksOn>[1], out?: Skill | null): { fits: Skill[]; not: { skill: Skill; why: string }[] } {
  const fits: Skill[] = [];
  const not: { skill: Skill; why: string }[] = [];
  for (const skill of all) {
    if (hasSkill(a, skill.id) || !worksOn(skill, here)) continue;
    const can = canLearn(a, skill, all, provider, out);
    if (can.ok) fits.push(skill);
    else not.push({ skill, why: can.why! });
  }
  return { fits, not };
}

/** Puts a skill in a spot, in place of the one that is there. */
export const swapSkill = (a: Agent, out: Skill | null | undefined, skill: Skill): Agent => withSkill(out ? withSkill(a, out, false) : a, skill, true);

/** Everyone, by what a skill means to them. */
export function whoCould(skill: Skill, agents: Agent[], all: Skill[], providers: Provider[]) {
  const out = { knows: [] as Agent[], can: [] as Agent[], full: [] as Agent[], not: [] as { agent: Agent; why: string }[] };
  for (const a of agents) {
    const can = canLearn(a, skill, all, providers.find((p) => p.id === a.provider));
    if (hasSkill(a, skill.id)) out.knows.push(a);
    else if (can.ok) out.can.push(a);
    else if (can.full) out.full.push(a);
    else out.not.push({ agent: a, why: can.why! });
  }
  return out;
}

/** What the members of a Kin know between them. */
export const knownBy = (members: Agent[], all: Skill[]): Skill[] => all.filter((s) => members.some((a) => hasSkill(a, s.id)));

/** The line on a card: what someone is busy with or has ready, else what they are for. */
export function cardLine(who: Contact, live: Live): { state: JobState; text: string } {
  const line = lineOf(who, live);
  if (line.state === "done" && !chatsWith(who, live).some((c) => jobOf(c, live).fresh)) {
    return { state: "empty", text: who.agent ? who.agent.tagline : who.members.map((m) => m.name).join(", ") };
  }
  return line;
}
