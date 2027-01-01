// What the skill screens of the web and phone app share: the user's shelf, and making a skill step by step.
import { useState, useSyncExternalStore } from "react";
import { blanksIn, recipeIssue, type Recipe, type Skills } from "./skills";

/** Renders again when a skill is made, changed or removed. */
export function useShelf(skills: Skills) {
  useSyncExternalStore(skills.subscribe, skills.get, skills.get);
  return skills.list();
}

export const newRecipe = (id: string): Recipe => ({ id, name: "", icon: "🧩", about: "", kinds: [], words: [], asks: [], steps: [{ url: "" }], show: "", source: "", made: true });

/** Tries a skill and keeps what came back. */
export function useTry(skills: Skills) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const run = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError("");
    try {
      return await work();
    } catch (err) {
      setResult("");
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    result,
    error,
    /** With the examples, where nothing else is given. */
    go: (r: Recipe, values: Record<string, string> = {}) =>
      run(async () => setResult(await skills.run(r, { ...Object.fromEntries(r.asks.map((a) => [a.id, a.example])), ...values }))),
    run,
  };
}

export function useSkillDraft(skills: Skills, initial: Recipe) {
  const [draft, setDraft] = useState(initial);
  const [words, setWords] = useState(initial.words.join(", "));
  const [parts, setParts] = useState<{ path: string; sample: string }[] | null>(null);
  const tried = useTry(skills);
  const set = (patch: Partial<Recipe>) => setDraft((d) => ({ ...d, ...patch }));
  const named = { ...draft, name: draft.name.trim(), words: words.split(",").map((w) => w.trim()).filter(Boolean) };
  const missing = draft.asks.find((a) => !a.example.trim());
  // Enough to ask the service, before there is anything to show.
  const addressIssue = recipeIssue({ ...named, name: "x", words: ["x"], show: "x" }) ?? (missing ? `Give an example for "${missing.name}".` : null);
  return {
    draft,
    set,
    words,
    setWords,
    setUrl(n: number, url: string) {
      setParts(null);
      setDraft((d) => {
        const steps = d.steps.map((s, i) => (i === n ? { ...s, url } : s));
        const kept = new Set(steps.flatMap((s) => Object.keys(s.keep ?? {})));
        const asks = steps.flatMap((s) => blanksIn(s.url)).filter((b, i, all) => !kept.has(b.id) && all.findIndex((x) => x.id === b.id) === i);
        return { ...d, steps, asks: asks.map((b) => d.asks.find((x) => x.id === b.id) ?? b) };
      });
    },
    setAsk: (id: string, patch: { name?: string; example?: string }) => setDraft((d) => ({ ...d, asks: d.asks.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
    parts,
    addressIssue,
    /** Asks the service with the examples: first to see what there is, then to show the result. */
    test: () =>
      tried.run(async () => {
        const found = await skills.peek(named, Object.fromEntries(draft.asks.map((a) => [a.id, a.example])));
        setParts(found.parts);
        // The list is found by itself, unless the skill names one already.
        const next = { ...named, ...(!draft.show.trim() && { list: found.list }) };
        setDraft((d) => ({ ...d, list: next.list }));
        if (next.show.trim()) await tried.go(next);
      }),
    /** Adds a part of the answer to what is shown, or takes it out. */
    pick(path: string) {
      const blank = `{${path}}`;
      setDraft((d) => ({ ...d, show: d.show.includes(blank) ? d.show.replace(blank, "").replace(/^[\s,]+|[\s,]+$/g, "").replace(/,\s*,/g, ",") : [d.show.trim(), blank].filter(Boolean).join(", ") }));
    },
    picked: (path: string) => draft.show.includes(`{${path}}`),
    issue: missing ? `Give an example for "${missing.name}".` : recipeIssue(named),
    ready: { ...named, about: named.about.trim() || `Asks ${named.steps[0].url.match(/^https:\/\/([^/?#]+)/)?.[1] ?? "a website"}.` } as Recipe,
    tried,
  };
}
