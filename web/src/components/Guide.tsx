// Getting a key somewhere, one step at a time: open the page, copy, paste.
import { useState, useSyncExternalStore } from "react";
import { checkSearchKey, cleanKey, searchLimit, SEARCH_GUIDE, type KeyGuide } from "@crewbit/shared";
import { loadResearchConfig, saveResearchConfig } from "../connectors/research";
import { browserFetch } from "../runtime";

export function GuideCard({ guide, onKey }: { guide: KeyGuide; /** Tries the key and keeps it; throws, in plain words, when it isn't right. */ onKey(key: string): Promise<void> }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<{ busy?: boolean; problem?: string }>({});
  const use = async (from: string) => {
    const key = cleanKey(from);
    if (!key) return setState({ problem: from.trim() ? "That doesn't look like a key. Copy it on the page first, then try again." : "Nothing came through. Copy the key on the page, then paste it in the box below." });
    setState({ busy: true });
    try {
      await onKey(key);
      setState({});
    } catch (err) {
      setState({ problem: err instanceof Error ? err.message : "That didn't work. Try again." });
    }
  };
  return (
    <section className="section guide">
      <h2>{guide.title}</h2>
      <p className="muted">{guide.why}</p>
      <ol>
        {guide.steps.map((s, i) => (
          <li key={s}>
            {s}
            {i === 0 && (
              <a className="btn" href={guide.url} target="_blank" rel="noopener noreferrer">
                {guide.open}
              </a>
            )}
          </li>
        ))}
      </ol>
      <button
        className="btn primary big"
        disabled={state.busy}
        onClick={() => void (navigator.clipboard?.readText ? navigator.clipboard.readText() : Promise.resolve("")).then(use, () => use(""))}
      >
        {state.busy ? "Checking…" : "Paste"}
      </button>
      {state.problem && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void use(text);
          }}
        >
          <p role="alert" className="warn-text">{state.problem}</p>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Or paste the key here" aria-label="The key" autoComplete="off" spellCheck={false} />
          {text.trim() && (
            <button className="btn" disabled={state.busy}>
              Use this key
            </button>
          )}
        </form>
      )}
    </section>
  );
}

export function SearchGuide({ onDone }: { onDone(): void }) {
  return (
    <GuideCard
      guide={SEARCH_GUIDE}
      onKey={async (key) => {
        await checkSearchKey(browserFetch, key);
        saveResearchConfig({ ...loadResearchConfig(), search: "tavily", tavilyKey: key });
        searchLimit.set(null);
        onDone();
      }}
    />
  );
}

/** Shown once the free searches are used up. */
export function MoreSearches({ onPress }: { onPress(): void }) {
  const at = useSyncExternalStore(searchLimit.subscribe, searchLimit.get);
  if (!at || Date.now() - at > 3_600_000) return null;
  return (
    <div className="banner warn">
      The free web searches are used up for this hour.{" "}
      <button className="link-btn accent" onClick={onPress}>
        Get 1,000 a month for free
      </button>
    </div>
  );
}
