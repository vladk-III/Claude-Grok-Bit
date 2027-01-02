import { useState } from "react";
import { asksWholeWeb, SEARCH_SERVICES, siteAddress, trySearch, X_COMPARE, X_DEFAULTS, X_PER_DAY, X_STEPS, xCost, type ResearchConfig, type SearchService } from "@crewbit/shared";
import { loadResearchConfig, saveResearchConfig, webFetch } from "../connectors/research";
import { Glyph } from "./Icon";

const KEY_FIELD: Record<Exclude<SearchService, "own">, keyof ResearchConfig> = {
  tavily: "tavilyKey",
  serper: "serperKey",
  brave: "braveKey",
};
const KEY_LINK: Record<Exclude<SearchService, "own">, string> = {
  tavily: "https://app.tavily.com",
  serper: "https://serper.dev",
  brave: "https://api-dashboard.search.brave.com",
};

export function ResearchSection() {
  const [cfg, setCfg] = useState<ResearchConfig>(loadResearchConfig);
  const [saved, setSaved] = useState(false);
  const update = (patch: Partial<ResearchConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveResearchConfig(next);
    setSaved(true);
  };
  const service = SEARCH_SERVICES.find((s) => s.id === cfg.search)!;
  const keyed = cfg.search === "own" ? null : cfg.search;

  return (
    <section className="section" id="research">
      <h3>Web &amp; research</h3>
      <p className="muted small">
        Things with <strong>Search the web</strong> turned on can search the internet and read pages; Things with{" "}
        <strong><Glyph icon="📚" /> Research papers &amp; Wikipedia</strong> can search 250M+ scholarly papers and Wikipedia. Both work
        with no setup. Claude Things use Claude's own web search; other Things use the service below.
      </p>
      <label className="field">
        Search service for non-Claude Things
        <select value={cfg.search} onChange={(e) => update({ search: e.target.value as SearchService })}>
          {SEARCH_SERVICES.map((s) => (
            <option key={s.id} value={s.id} disabled={!s.browser}>
              {s.name}
              {s.browser ? "" : " (phone app only)"}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">{service.note}</p>
      {!keyed && <OwnSearchSettings cfg={cfg} update={update} />}
      {keyed && (
        <>
      <label className="field">
        {service.name} API key{service.needsKey ? "" : " (optional)"}
        <input
          type="password"
          autoComplete="off"
          placeholder={service.needsKey ? "Required" : "Leave empty to use the free shared allowance"}
          value={(cfg[KEY_FIELD[keyed]] as string | undefined) ?? ""}
          onChange={(e) => update({ [KEY_FIELD[keyed]]: e.target.value.trim() || undefined })}
        />
      </label>
      <p className="muted small">
        Get one at{" "}
        <a href={KEY_LINK[keyed]} target="_blank" rel="noreferrer">
          {KEY_LINK[keyed].replace("https://", "")}
        </a>
        . Reading a page from the web app goes through Tavily too (browsers can't open other sites directly).
      </p>
        </>
      )}
      <label className="field">
        OpenAlex key for paper search (optional)
        <input
          type="password"
          autoComplete="off"
          placeholder="Leave empty to use the free shared allowance"
          value={cfg.openalexKey ?? ""}
          onChange={(e) => update({ openalexKey: e.target.value.trim() || undefined })}
        />
      </label>
      <p className="muted small">
        Without a key, everyone on your network shares a small daily allowance. A free key from{" "}
        <a href="https://openalex.org/settings/api" target="_blank" rel="noreferrer">
          openalex.org
        </a>{" "}
        gives you your own. Keys stay in this browser and are never synced.
        {saved && " Saved."}
      </p>
      <label className="field">
        Finnhub key for stock prices (optional)
        <input
          type="password"
          autoComplete="off"
          placeholder="Leave empty to use web search for prices"
          value={cfg.finnhubKey ?? ""}
          onChange={(e) => update({ finnhubKey: e.target.value.trim() || undefined })}
        />
      </label>
      <p className="muted small">
        Get a free key at{" "}
        <a href="https://finnhub.io/register" target="_blank" rel="noreferrer">
          finnhub.io
        </a>
        . The Android app looks up prices without one.
      </p>
      <h4>Posts on X</h4>
      <p className="muted small">
        Ask any Thing with <strong>Search the web</strong> on, for example, <em>top 10 posts on X about home batteries</em>. Without a
        token, a web search looks for posts, which can't rank them by likes. With your own X token, posts from the last 7 days are
        ranked by likes, reposts and replies. X charges for this, and browsers may not be able to reach X, so the phone app is the
        place for ranked posts.
      </p>
      <ol className="muted small">
        {X_STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <label className="field">
        X Bearer Token (optional)
        <input
          type="password"
          autoComplete="off"
          placeholder="Leave empty to use web search"
          value={cfg.xToken ?? ""}
          onChange={(e) => update({ xToken: e.target.value.trim() || undefined })}
        />
      </label>
      {cfg.xToken && (
        <>
          <label className="field">
            Posts to compare per search
            <select value={cfg.xCompare ?? X_DEFAULTS.compare} onChange={(e) => update({ xCompare: Number(e.target.value) })}>
              {X_COMPARE.map((n) => (
                <option key={n} value={n}>
                  {n} (up to ${xCost({ xCompare: n }).toFixed(2)})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Most searches a day
            <select value={cfg.xPerDay ?? X_DEFAULTS.perDay} onChange={(e) => update({ xPerDay: Number(e.target.value) })}>
              {X_PER_DAY.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">
            At most ${(xCost(cfg) * (cfg.xPerDay ?? X_DEFAULTS.perDay)).toFixed(2)} a day for lists of ten, at X's prices of December 2026.
          </p>
        </>
      )}
      <p className="note">
        Search queries and the links Things open are sent to these services. Things are told never to put your private
        data into a search.
      </p>
    </section>
  );
}

/** Thingkin Search: the user's own sites and search computer, and a way to try it. */
function OwnSearchSettings({ cfg, update }: { cfg: ResearchConfig; update: (patch: Partial<ResearchConfig>) => void }) {
  const [searx, setSearx] = useState(cfg.searx ?? "");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const address = searx.trim() ? siteAddress(searx) ?? (/^https?:\/\/[^\s/]+/.test(searx.trim()) ? searx.trim() : null) : undefined;
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={!!cfg.ownOnly} onChange={(e) => update({ ownOnly: e.target.checked || undefined })} />
        <span>
          Never use a search company <span className="muted small">Otherwise Tavily helps out when nothing is found.</span>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={asksWholeWeb(cfg)} onChange={(e) => update({ wholeWeb: e.target.checked })} />
        <span>
          Search the whole web{" "}
          <span className="muted small">
            Asks <a href="https://puri.li/privacy" target="_blank" rel="noreferrer">Purili</a>, a small European search engine with its own index. It builds no profiles and deletes its logs, which hold your
            internet address and the search, after 7 days.
          </span>
        </span>
      </label>
      <label className="field">
        Your own SearXNG server (optional)
        <input
          value={searx}
          inputMode="url"
          spellCheck={false}
          placeholder="http://192.168.1.20:8888"
          onChange={(e) => setSearx(e.target.value)}
          onBlur={() => address !== null && update({ searx: address })}
        />
      </label>
      {address === null && <p className="note danger">Start the address with http:// or https://</p>}
      <p className="muted small">
        SearXNG is a free program for a computer at home that asks Google, Bing and others for you.{" "}
        <a href="https://docs.searxng.org/admin/installation.html" target="_blank" rel="noreferrer">
          How to install it
        </a>
        . Browsers often block it and can't read news sites for you, so that part works best in the phone app.
      </p>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          setFound(null);
          trySearch({ fetch: webFetch, native: false }, cfg, query).then(
            (text) => setFound([...text.matchAll(/^\*\*\[(.*?)\]\(/gm)].map((m) => m[1])),
            (err) => setError(err instanceof Error ? err.message : String(err)),
          );
        }}
      >
        <input aria-label="Try a search" value={query} placeholder="Try a search" onChange={(e) => setQuery(e.target.value)} />
        <button className="btn" disabled={!query.trim()}>
          Try
        </button>
      </form>
      {error && <p className="note danger">{error}</p>}
      {found && <p className="note">{found.length ? found.join(" · ") : "Nothing found."}</p>}
    </>
  );
}
