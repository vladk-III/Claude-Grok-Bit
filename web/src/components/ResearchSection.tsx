import { useState } from "react";
import { SEARCH_SERVICES, X_COMPARE, X_DEFAULTS, X_PER_DAY, X_STEPS, xCost, type ResearchConfig, type SearchService } from "@crewbit/shared";
import { loadResearchConfig, saveResearchConfig } from "../connectors/research";
import { Glyph } from "./Icon";

const KEY_FIELD: Record<SearchService, keyof ResearchConfig> = {
  tavily: "tavilyKey",
  serper: "serperKey",
  brave: "braveKey",
};
const KEY_LINK: Record<SearchService, string> = {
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
  const keyField = KEY_FIELD[cfg.search];

  return (
    <section className="section" id="research">
      <h3>Web &amp; research</h3>
      <p className="muted small">
        Agents with <strong>Search the web</strong> turned on can search the internet and read pages; agents with{" "}
        <strong><Glyph icon="📚" /> Research papers &amp; Wikipedia</strong> can search 250M+ scholarly papers and Wikipedia. Both work
        with no setup. Claude agents use Claude's own web search; other agents use the service below.
      </p>
      <label className="field">
        Search service for non-Claude agents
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
      <label className="field">
        {service.name} API key{service.needsKey ? "" : " (optional)"}
        <input
          type="password"
          autoComplete="off"
          placeholder={service.needsKey ? "Required" : "Leave empty to use the free shared allowance"}
          value={(cfg[keyField] as string | undefined) ?? ""}
          onChange={(e) => update({ [keyField]: e.target.value.trim() || undefined })}
        />
      </label>
      <p className="muted small">
        Get one at{" "}
        <a href={KEY_LINK[cfg.search]} target="_blank" rel="noreferrer">
          {KEY_LINK[cfg.search].replace("https://", "")}
        </a>
        . Reading a page from the web app goes through Tavily too (browsers can't open other sites directly).
      </p>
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
        Ask any agent with <strong>Search the web</strong> on, for example, <em>top 10 posts on X about home batteries</em>. Without a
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
        Search queries and the links agents open are sent to these services. Agents are told never to put your private
        data into a search.
      </p>
    </section>
  );
}
