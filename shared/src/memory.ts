// What Thingkin remembers about the user across chats: facts, how they like answers,
// and layouts of answers they want again. Nothing is kept without the user: they say
// "remember…", or say yes when the app suggests something. Suggestions only ever come
// from the user's own messages, never from web pages, emails or other tool results.
import { isStepwise } from "./connectors";
import { keywords } from "./engine/compact";
import { newId } from "./presets";
import type { Agent, ChatMessage, Memory, MemoryKind, Provider, RunRequest } from "./types";

/** How often the app asks whether to remember something. */
export type MemoryAsk = "often" | "sometimes" | "off";
/** The user's messages between two looks through the chat for things worth keeping. */
export const REVIEW_EVERY: Record<MemoryAsk, number> = { often: 2, sometimes: 6, off: Infinity };

export const MAX_MEMORIES = 100;
const MAX_TEXT = 300;
const MAX_OUTLINE = 1200;

export interface MemorySuggestion {
  id: string;
  kind: MemoryKind;
  /** The note, or for a layout the request it's for. */
  text: string;
  outline?: string;
  /** Memory this one would replace. */
  replaces?: string;
}

export const MEMORY_LABEL: Record<MemoryKind, { icon: string; name: string; ask: string }> = {
  fact: { icon: "🧠", name: "About you", ask: "Remember this about you?" },
  style: { icon: "✍️", name: "How you like answers", ask: "Answer you this way from now on?" },
  format: { icon: "📋", name: "Saved layouts", ask: "Use this layout for similar requests?" },
};

export function newMemory(s: Pick<MemorySuggestion, "kind" | "text" | "outline">): Memory {
  const now = Date.now();
  return { id: newId("mem"), kind: s.kind, text: s.text.trim().slice(0, MAX_TEXT), ...(s.outline && { outline: s.outline.slice(0, MAX_OUTLINE) }), createdAt: now, updatedAt: now };
}

// ---- noticing ------------------------------------------------------------------------

/** Things that must never be kept: memories are synced and go to every AI provider used. */
export function looksSecret(text: string): boolean {
  return (
    /\b(password|passcode|passphrase|pin( code| number)? (is|:)|cvv|cvc|social security|ssn|api key|secret key|private key|seed phrase|verification code|security code)\b/i.test(text) ||
    /\b\d(?:[ -]?\d){12,18}\b|\b\d{3}-\d{2}-\d{4}\b|\b(sk|ghp|gho|ck|AIza)[-_]?[A-Za-z0-9_-]{16,}/.test(text)
  );
}

const ABOUT_ANSWERS =
  /\b(answers?|repl(y|ies)|respon(d|ses?)|format(ted|ting)?|bullets?( points)?|tables?|tone|emojis?|concise|summar(y|ies|ize)|explain|jargon|units|metric|imperial|celsius|fahrenheit|sources|citations?|call me|address me|short|shorter|brief|long|detailed|step[- ]by[- ]step|plain (english|language))\b/i;
const kindOf = (text: string): MemoryKind => (ABOUT_ANSWERS.test(text) ? "style" : "fact");

const tidy = (text: string) => {
  const t = text.replace(/\s+/g, " ").replace(/^[\s,:;-]+|[\s,;:-]+$/g, "").trim();
  return t && t[0].toUpperCase() + t.slice(1);
};

const REMEMBER =
  /^\W*(?:(?:please|can you|could you|will you|hey|hi|ok(?:ay)?|also|and|now)[, ]+)*(?:always )?(?:remember|don['’]?t forget|keep in mind|make a note|take note|note|save (?:this |that )?(?:to|in) (?:your |my )?memory)(?:,| that| this| for (?:me|later|next time|the future))*\s*[:,-]?\s+(.{3,})$/is;

/** What the user asked to have remembered ("remember that I'm vegetarian"), or null. */
export function toldToRemember(message: string): { kind: MemoryKind; text: string } | null {
  const m = message.trim().match(REMEMBER)?.[1];
  // "Remember when we…?", "remember to buy milk" and questions are something else.
  if (!m || m.length > MAX_TEXT || /\?\s*$/.test(m) || /^(when|how|what|who|where|the time|to|me|us|if|whether|last|yesterday)\b/i.test(m)) return null;
  return { kind: kindOf(m), text: tidy(m) };
}

const KIN = "wife|husband|partner|girlfriend|boyfriend|son|daughter|mom|mum|mother|dad|father|brother|sister|dog|cat|boss";
const TELLING: RegExp[] = [
  /\b(from now on|going forward|in (the )?future|every time)\b/i,
  /^\W*(please )?(always|never|don['’]?t ever|stop) (\w+ ){0,3}(answer|reply|respond|use|using|give|write|writing|keep|call|include|add|adding|put|show|start|end|say|explain|format|summari[sz]e)\b/i,
  /\bi(['’]d)? (really |much |generally |usually |always )?(prefer|like it (better|when)|like (my|your|the) (answers|replies|reports|summaries)|hate|can['’]?t stand|can['’]?t eat|don['’]?t eat|never eat)\b/i,
  /\bi['’]?( a)?m (a |an )?(\w+ )?(vegetarian|vegan|pescatarian|diabetic|gluten[- ]free|celiac|coeliac|lactose intolerant|allergic to|left[- ]handed|colou?r[- ]?blind)\b/i,
  /\b(my name is|call me|i go by|my pronouns are|i live in|i['’]?m from|i work (as|at|for|in)|i['’]?m (a|an) (\w+ )?(teacher|nurse|doctor|engineer|developer|student|designer|lawyer|manager|writer|driver|electrician|plumber|accountant|scientist|researcher|artist|musician|photographer|chef|farmer|pilot|mechanic|parent))\b/i,
  new RegExp(`\\b[Mm]y (${KIN})(['’]s name)? is (named |called )?\\p{Lu}\\p{L}+`, "u"),
  /\bmy (birthday|anniversary) is\b/i,
];

/** Sentences in which the user states a lasting preference or fact, by plain rules. */
export function statedByUser(message: string): { kind: MemoryKind; text: string }[] {
  if (message.length > 1500) return []; // pasted text isn't the user talking about themselves
  return message
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= 200 && !s.endsWith("?") && !looksSecret(s) && TELLING.some((re) => re.test(s)))
    .slice(0, 2)
    .map((s) => ({ kind: kindOf(s), text: tidy(s) }));
}

/** Asking to have the last answer redone, and the lasting preference that hints at. */
const RESHAPE: [RegExp, string | null][] = [
  [/\b(as|in|into|with) (a )?(table|chart form|columns)\b/i, null],
  [/\b(bullets?|bullet points|bulleted|as a list)\b/i, null],
  [/\b(shorter|more concise|too long|tl;?dr|briefer|more brief|just the (answer|key points|highlights))\b/i, "I like short, to-the-point answers"],
  [/\b(more detail(s|ed)?|longer|too short|go deeper|elaborate more)\b/i, "I like detailed answers"],
  [/\b(simpler|in plain (english|language|words)|less technical|no jargon|like i['’]?m (five|5))\b/i, "I like plain language without jargon"],
  [/\b(less formal|more casual|friendlier)\b/i, "I like a casual, friendly tone"],
  [/\b(more formal|more professional)\b/i, "I like a formal, professional tone"],
  [/\b(no|without|stop using|fewer) emojis?\b/i, "I don't want emojis in answers"],
];
const PRAISE = /^\W*(perfect|great|awesome|excellent|amazing|love (it|this|that)|i (really )?(love|like) (it|this|that|how)|exactly|this is (great|perfect|exactly)|that['’]?s (great|perfect|exactly)|nice (format|layout)|much better|just what i)/i;

/** What kind of task a request is, so "compare A and B" finds the layout saved for "X vs Y". */
export function taskOf(request: string): string | null {
  const tasks: [string, RegExp][] = [
    ["compare", /\b(compar(e|ison|ing)|vs\.?|versus|difference between|pros and cons|better[,:]? .+ or )\b/i],
    ["news", /\b(news|headlines|what['’]?s (new|happening)|latest on|update on)\b/i],
    ["recipe", /\b(recipe|cook|bake|meal plan|dinner ideas?)\b/i],
    ["plan", /\b(plan|itinerary|schedule|agenda|roadmap|routine) (a|an|my|our|for|the|out)\b|\b(trip|workout|study) plan\b/i],
    ["summary", /\b(summar(y|i[sz]e)|recap|key points|tl;?dr)\b/i],
    ["review", /\b(review|feedback on|critique)\b/i],
    ["email", /\b(write|draft|send) .{0,30}\b(email|letter|message)\b/i],
    ["howto", /\b(how (do|can|to|should)|steps to|guide to|teach me)\b/i],
    ["explain", /\b(explain|what is|what are|how does)\b/i],
    ["ideas", /\b(ideas|suggest(ions)?|recommend(ations)?|brainstorm)\b/i],
  ];
  return tasks.find(([, re]) => re.test(request))?.[0] ?? null;
}

const overlap = (a: string, b: string) => {
  const x = keywords(a);
  const y = new Set(keywords(b));
  if (x.length === 0 || y.size === 0) return 0;
  return x.filter((w) => y.has(w)).length / Math.min(x.length, y.size);
};
const similarRequest = (a: string, b: string) => (taskOf(a) !== null && taskOf(a) === taskOf(b)) || overlap(a, b) >= 0.5;

/**
 * The shape of an answer without its content: headings, table columns, list lengths.
 * Null for plain paragraphs, which have no layout worth keeping.
 */
export function outlineOf(reply: string): string | null {
  const out: string[] = [];
  let bullets = 0;
  let numbered = 0;
  let structure = 0;
  let words = 0;
  const flush = () => {
    if (bullets > 0) out.push(`- (${bullets === 1 ? "1 bullet" : `about ${bullets} bullets`})`);
    if (numbered > 0) out.push(`1. (${numbered} numbered steps)`);
    if (bullets + numbered >= 3) structure++;
    bullets = numbered = 0;
  };
  const lines = reply.replace(/```[\s\S]*?(```|$)/g, "(code block)").split("\n").map((l) => l.trim());
  lines.forEach((line, i) => {
    words += line.split(/\s+/).filter(Boolean).length;
    if (!line) return;
    if (/^([-*•]|\d+[.)])\s/.test(line)) {
      if (/^\d/.test(line)) numbered++;
      else bullets++;
      return;
    }
    if (/^\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-")) return;
    if (line.includes("|") && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] ?? "")) {
      flush();
      structure += 2;
      out.push(`${line}\n(table rows)`);
      return;
    }
    if (line.startsWith("|")) return;
    flush();
    const heading = line.match(/^#{1,6}\s+(.+)/)?.[0] ?? (/^\*\*[^*]{2,60}\*\*:?$/.test(line) ? line : null);
    if (heading) {
      structure++;
      out.push(heading);
    } else if (out[out.length - 1] !== "(a short paragraph)") out.push("(a short paragraph)");
  });
  flush();
  if (structure < 2) return null;
  const length = words < 80 ? "under 80" : `about ${Math.round(words / 50) * 50}`;
  return `${out.join("\n").slice(0, MAX_OUTLINE - 40)}\n(${length} words in all)`;
}

/** A short name for the kind of request, from the request itself. */
const asRequest = (text: string) => tidy(text.split("\n")[0]).slice(0, 120);

// ---- suggesting ----------------------------------------------------------------------

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Leaves out what is known or was turned down, and marks what would update a memory. */
export function freshSuggestions(found: Omit<MemorySuggestion, "id">[], memories: Memory[], skipped: string[]): MemorySuggestion[] {
  const out: MemorySuggestion[] = [];
  const no = new Set(skipped.map(norm));
  for (const s of found) {
    if (!s.text || looksSecret(s.text) || no.has(norm(s.text))) continue;
    if (out.some((o) => o.kind === s.kind && overlap(o.text, s.text) >= 0.6)) continue;
    if (s.kind === "format") {
      if (memories.some((m) => m.kind === "format" && similarRequest(m.text, s.text))) continue;
      out.push({ ...s, id: newId("ask") });
      continue;
    }
    const near = memories.find((m) => m.kind !== "format" && overlap(m.text, s.text) >= 0.6);
    if (near && norm(near.text) === norm(s.text)) continue;
    // Everything new is already in there.
    if (near && keywords(s.text).every((w) => keywords(near.text).includes(w)) && NEGATIVE.test(s.text) === NEGATIVE.test(near.text)) continue;
    out.push({ ...s, id: newId("ask"), ...(near && { replaces: near.id }) });
  }
  return out;
}
const NEGATIVE = /\b(not|no longer|don['’]?t|never|stop|without|no)\b/i;

/** What the last exchange suggests keeping, by rules alone (free, and instant). */
export function noticed(messages: ChatMessage[], earlierRequests: string[], ask: MemoryAsk): Omit<MemorySuggestion, "id">[] {
  if (ask === "off") return [];
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1];
  if (!last || toldToRemember(last.text)) return [];
  const out: Omit<MemorySuggestion, "id">[] = statedByUser(last.text);
  const at = messages.indexOf(last);
  const reply = messages.slice(at + 1).filter((m) => m.text.trim() && !m.error).pop();
  const before = messages.slice(0, at).filter((m) => m.role === "agent" && m.text.trim()).pop();
  const beforeAsked = users[users.length - 2]?.text;

  if (before && beforeAsked && last.text.length <= 160) {
    const shape = RESHAPE.find(([re]) => re.test(last.text));
    if (shape?.[1]) out.push({ kind: "style", text: shape[1] });
    const outline = shape ? reply && outlineOf(reply.text) : PRAISE.test(last.text) ? outlineOf(before.text) : null;
    if (outline) out.push({ kind: "format", text: asRequest(beforeAsked), outline });
    if (outline || shape) return out;
  }
  // The same kind of request again: maybe it should look the same each time.
  const outline = reply && outlineOf(reply.text);
  const again = earlierRequests.filter((r) => taskOf(r) !== null && taskOf(r) === taskOf(last.text)).length;
  if (outline && again >= (ask === "often" ? 1 : 3)) out.push({ kind: "format", text: asRequest(last.text), outline });
  return out;
}

/** The layout of one reply, to keep for requests like the one it answered. */
export function layoutOf(messages: ChatMessage[], replyId: string): Omit<MemorySuggestion, "id"> | null {
  const at = messages.findIndex((m) => m.id === replyId);
  const outline = at >= 0 ? outlineOf(messages[at].text) : null;
  const asked = messages.slice(0, Math.max(0, at)).filter((m) => m.role === "user").pop();
  return outline && asked ? { kind: "format", text: asRequest(asked.text), outline } : null;
}

// ---- looking through the chat with the agent's own model ---------------------------------

export const REVIEWER = "memory-review";
export const REVIEW_PROMPT =
  "You read what a user wrote and pick out what is worth remembering for future chats, so they needn't repeat it. " +
  "Only lasting things the user said about themselves: who they are, people and pets in their life, work, home, health needs, tastes, goals, ongoing projects, and how they like answers. " +
  "Not what they asked about, not passing plans or moods, not guesses, no passwords or numbers of cards or accounts.\n" +
  "Reply with at most 2 lines, each a short sentence in the first person, as the user would say it:\n" +
  "FACT: I have a dog called Rex\nSTYLE: I want prices in euros\n" +
  "FACT is about the user; STYLE is how they like answers. If there is nothing lasting, reply only: NONE. Most of the time it is NONE.";

/** Small models follow worked examples better than rules, and say NONE to everything otherwise. */
export const SMALL_REVIEW_PROMPT =
  "Copy what the user says about themselves: job, home, family, pets, health, hobbies, likes and dislikes. One short sentence each, starting with FACT:. " +
  "If the user only asks something, reply NONE.\n\n" +
  "User: I'm a nurse in Boston, can you plan my week?\nFACT: I'm a nurse in Boston\n\n" +
  "User: Can you fix this sentence for me?\nNONE\n\n" +
  "User: what can I cook tonight? I can't eat gluten and my son Leo hates fish\nFACT: I can't eat gluten\nFACT: My son Leo hates fish\n\n" +
  "User: I need a present by Friday, I'm in a hurry\nNONE\n\n" +
  "User: how tall is Everest?\nNONE";

const smallReviewText = (messages: ChatMessage[], model: string) =>
  `User: ${messages.filter((m) => m.role === "user").slice(-3).map((m) => m.text.replace(/\s+/g, " ").slice(0, 400)).join(" ")}${/qwen3(?!\.5)/i.test(model) ? " /no_think" : ""}`;

export function reviewText(messages: ChatMessage[], memories: Memory[], model: string): string {
  const said = messages.filter((m) => m.role === "user").slice(-8).map((m) => `- ${m.text.replace(/\s+/g, " ").slice(0, 400)}`);
  const known = memories.filter((m) => m.kind !== "format").slice(-30).map((m) => `- ${m.text}`);
  return `${known.length > 0 ? `Already remembered (don't repeat):\n${known.join("\n")}\n\n` : ""}What the user wrote:\n${said.join("\n")}\n\nLasting things to remember, or NONE:${/qwen3(?!\.5)/i.test(model) ? " /no_think" : ""}`;
}

/** True only for now, or a request rather than a fact. */
const PASSING = /\b(today|tonight|tomorrow|yesterday|right now|at the moment|this (morning|afternoon|evening|week|weekend)|by (mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
const REQUEST = /^(i (want|need|can|could|would|asked|ask)|i['’]d (like|love|rather)|i['’]?( a)?m (looking|asking|wondering|trying to (find|get|figure)))\b/i;

/**
 * Reads the reviewer's reply. With `strict`, for small models, a line only counts if
 * most of its words are the user's own, since those models also make things up.
 */
export function parseReview(reply: string, messages: ChatMessage[], strict: boolean): Omit<MemorySuggestion, "id">[] {
  const said = keywords(messages.filter((m) => m.role === "user").slice(-8).map((m) => m.text).join(" "));
  const all = messages.map((m) => m.text).join(" ");
  const stem = (w: string) => w.slice(0, 5);
  const theirs = new Set(said.map(stem));
  return reply
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, "")
    .split("\n")
    .map((l) => l.match(/^\W*(FACT|STYLE)\W*:\s*(.{5,200})$/i))
    .filter((m): m is RegExpMatchArray => !!m && !/^none\b/i.test(m[2]) && !m[2].trim().endsWith("?"))
    .map((m) => ({ kind: m[1].toUpperCase() === "FACT" ? ("fact" as const) : ("style" as const), text: tidy(m[2].replace(/[*_"`]/g, "")) }))
    .filter((s) => {
      if (/\brex\b|prices in euros/i.test(s.text) && !/\brex\b|euro/i.test(all)) return false; // the example itself
      if (PASSING.test(s.text) || (strict && REQUEST.test(s.text))) return false;
      const words = keywords(s.text).filter((w) => !/^(user|like|likes|prefer|prefers|want|wants|have|has)$/.test(w));
      return !strict || (words.length > 0 && words.filter((w) => theirs.has(stem(w))).length / words.length >= 0.7);
    })
    .slice(0, 2);
}

/** Whether the user says anything about themselves at all; if not, no model needs to look. */
export const speaksOfSelf = (messages: ChatMessage[], last: number) =>
  messages.filter((m) => m.role === "user").slice(-last).some((m) => /\b(i|i['’](m|ve|d|ll)|my|mine|we|our)\b/i.test(m.text));

/** Asks the crew's own model what is worth keeping, without tools, search or the crew's memory. */
export function reviewRequest(agent: Agent, providers: Provider[], messages: ChatMessage[], memories: Memory[]): RunRequest {
  const provider = providers.find((p) => p.id === agent.provider);
  const small = isStepwise(provider);
  const reviewer: Agent = { ...agent, id: REVIEWER, name: "Memory", systemPrompt: small ? SMALL_REVIEW_PROMPT : REVIEW_PROMPT, connectors: [], webSearch: false, scout: false, effort: "low" };
  return {
    agents: [reviewer],
    providers: provider ? [provider] : [],
    crew: { agentIds: [REVIEWER], mode: "relay", rounds: 1 },
    history: [{ id: "review", role: "user", text: small ? smallReviewText(messages, agent.model) : reviewText(messages, memories, agent.model), createdAt: Date.now() }],
  };
}

// ---- where it may go -----------------------------------------------------------------

const OWN_HOST = /^(localhost|[\w-]+|[\w-]+\.local|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d{1,3}){2}|\[::1\])$/i;

/** Whether an address is this device or another one on the user's own network. */
export function isOwnAddress(url: string): boolean {
  const host = url.trim().match(/^https?:\/\/(\[[^\]]*\]|[^/:?#@\\]+)(:\d+)?([/?#]|$)/i)?.[1];
  return !!host && OWN_HOST.test(host);
}

/** Whether everyone in a run works on the user's own devices. One online agent is enough
 * for a no, because agents in a crew read each other's replies. */
export function staysHome(agents: Agent[], providers: Provider[], server?: string): boolean {
  if (server !== undefined && !isOwnAddress(server)) return false;
  return agents.every((a) => {
    const p = providers.find((x) => x.id === a.provider);
    if (!p || p.kind === "anthropic") return false;
    // Ollama passes models named "…-cloud" on to its own servers.
    return p.kind === "local" || (isOwnAddress(p.baseUrl) && !/[:-]cloud$/i.test(a.model));
  });
}

// ---- using it ------------------------------------------------------------------------

/** What an agent is told about the user, within `max` characters; empty when nothing is saved. */
export function memoryPrompt(memories: Memory[] | undefined, request: string, max: number): string {
  if (!memories?.length) return "";
  const newest = [...memories].sort((a, b) => b.updatedAt - a.updatedAt);
  let room = max;
  const take = (list: Memory[], line: (m: Memory) => string) => {
    const out: string[] = [];
    for (const m of list) {
      const l = line(m);
      if (l.length > room) continue;
      room -= l.length;
      out.push(l);
    }
    return out;
  };
  const styles = take(newest.filter((m) => m.kind === "style"), (m) => `- ${m.text}`);
  const layout = take(newest.filter((m) => m.kind === "format" && m.outline && similarRequest(m.text, request)).slice(0, 1), (m) => `Saved for requests like "${m.text}":\n${m.outline}`);
  // What this message is about comes first, in case not everything fits.
  const facts = take(
    newest.filter((m) => m.kind === "fact").sort((a, b) => overlap(b.text, request) - overlap(a.text, request)),
    (m) => `- ${m.text}`,
  );
  if (styles.length + layout.length + facts.length === 0) return "";
  return [
    "## What the user asked you to remember",
    'Notes from earlier chats, in the user\'s words ("I" is the user). Use them quietly where they help; don\'t recite them unless asked, and never put them in a web search or link. If their latest message says otherwise, follow that.',
    ...(facts.length > 0 ? ["About them:", ...facts] : []),
    ...(styles.length > 0 ? ["How they like answers:", ...styles] : []),
    ...(layout.length > 0 ? ["If this is such a request, lay your answer out like this, with new content:", ...layout] : []),
    "They can change these under Settings → Memory.",
  ].join("\n");
}
