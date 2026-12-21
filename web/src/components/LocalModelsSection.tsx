import { useEffect, useState } from "react";
import { normalizeAgent, newId } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import {
  cpuOnly,
  gpuOnlyDtype,
  setCpuOnly,
  LOCAL_PROVIDER_ID,
  SUGGESTED_MODELS,
  deleteAllModels,
  deleteModel,
  detectDevice,
  downloadModel,
  downloadedModels,
  planDownload,
  searchHub,
  storageEstimate,
  type HubModel,
  type LocalModel,
} from "../local/runtime";

const HF_TOKEN_KEY = "crewbit:hf-token";

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

function readToken(): string {
  try {
    return localStorage.getItem(HF_TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function LocalModelsSection({ app }: { app: CrewbitState }) {
  const [device, setDevice] = useState<Awaited<ReturnType<typeof detectDevice>> | null>(null);
  const [models, setModels] = useState<LocalModel[]>(downloadedModels);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HubModel[] | null>(null);
  const [busy, setBusy] = useState<{ id: string; progress: number; size: number } | null>(null);
  const [status, setStatus] = useState("");
  const [token, setToken] = useState(readToken);
  const [cpu, setCpu] = useState(cpuOnly);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    void detectDevice().then(setDevice);
    void storageEstimate().then(setStorage);
  }, []);

  const search = async () => {
    setStatus("Searching Hugging Face…");
    try {
      setResults(await searchHub(query, token));
      setStatus("");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const usedBy = (model: string) => {
    const names = app.agents.filter((a) => a.provider === LOCAL_PROVIDER_ID && a.model === model).map((a) => a.name);
    return names.length ? `\n\nUsed by: ${names.join(", ")}. Those agents will need another model.` : "";
  };

  const ensureProvider = () => {
    if (!app.providers.some((p) => p.id === LOCAL_PROVIDER_ID)) {
      app.saveProvider({ id: LOCAL_PROVIDER_ID, name: "On this device", kind: "local", baseUrl: "", apiKey: "" });
    }
  };

  const download = async (id: string) => {
    if (busy) return;
    try {
      setStatus("Checking the model's files…");
      const plan = await planDownload(id, device ?? (await detectDevice()), token);
      const est = await storageEstimate();
      if (est && est.quota - est.usage < plan.sizeBytes * 1.1) {
        throw new Error(`Not enough space: ${formatBytes(plan.sizeBytes)} needed, ${formatBytes(est.quota - est.usage)} free.`);
      }
      if (plan.sizeBytes > 1.5e9 && !confirm(`${id} is ${formatBytes(plan.sizeBytes)}. Large models may not fit in a phone's memory. Download anyway?`)) {
        setStatus("");
        return;
      }
      setStatus("");
      setBusy({ id, progress: 0, size: plan.sizeBytes });
      await downloadModel(id, plan.dtype, plan.sizeBytes, (p) => setBusy({ id, progress: p, size: plan.sizeBytes }));
      ensureProvider();
      setModels(downloadedModels());
      setStatus(`✓ ${id} is ready. Pick it for an agent (provider "On this device"), or tap "New agent".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/Could not find an implementation|no available backend/i.test(msg)) {
        // Don't leave hundreds of MB of unusable files behind.
        await deleteModel(id);
        setStatus(
          `${id} can't run on this device without a GPU. Try onnx-community/Qwen3-0.6B-ONNX, which runs on the CPU too.`,
        );
      } else if (/Failed to fetch|NetworkError|network/i.test(msg)) {
        setStatus("The download was interrupted. Check your connection (Wi-Fi recommended) and try again.");
      } else {
        setStatus(msg);
      }
    } finally {
      setBusy(null);
      void storageEstimate().then(setStorage);
    }
  };

  const newAgent = (m: LocalModel) => {
    ensureProvider();
    const short = m.id.split("/").pop()!.replace(/-ONNX$/i, "");
    app.saveAgent(
      normalizeAgent({
        id: newId("agent"),
        name: short.slice(0, 40),
        emoji: "📱",
        color: "#14b8a6",
        tagline: "Runs on this device",
        systemPrompt: "You are a concise, helpful assistant running privately on the user's device.",
        provider: LOCAL_PROVIDER_ID,
        model: m.id,
      }),
    );
    setStatus(`Added agent "${short}". Add it to a crew under Crews.`);
  };

  const list: (HubModel & { note?: string })[] =
    results ?? SUGGESTED_MODELS.map((s) => ({ id: s.id, downloads: 0, likes: 0, gated: false, note: s.note }));

  return (
    <section className="section" id="local-models">
      <h3>On-device models</h3>
      <p className="muted small">
        Download open models from Hugging Face and run them on this device: private, free, and they work
        offline. Small models (under ~2 GB) are much weaker than cloud models, but fine for quick tasks.
      </p>
      {device && (
        <p className={`note ${device.device === "webgpu" ? "" : "warn"}`}>
          {device.device === "webgpu"
            ? "✓ This device can use its GPU (WebGPU) for fast on-device models."
            : "No usable GPU found (WebGPU), so models run on the CPU: slower, and they download larger 8-bit files. For the best speed use an up-to-date Chrome on Android, or Safari on iOS 26 or later."}
          {storage && ` Storage: ${formatBytes(storage.usage)} used of ${formatBytes(storage.quota)} available.`}
        </p>
      )}

      <label className="check">
        <input
          type="checkbox"
          checked={cpu}
          onChange={async (e) => {
            setCpuOnly(e.target.checked);
            setCpu(e.target.checked);
            setDevice(await detectDevice());
          }}
        />
        <span>
          Run models on the CPU{" "}
          <span className="muted small">
            Slower, but avoids graphics-driver problems on some phones. Models need re-downloading in a CPU version.
          </span>
        </span>
      </label>

      {models.length > 0 && (
        <>
          <strong>Downloaded</strong>
          {models.map((m) => (
            <div key={m.id} className="provider-row">
              <span>
                {m.id} <span className="muted small">{formatBytes(m.sizeBytes)} · {m.dtype}</span>
              </span>
              <span className="inline">
                {device?.device === "wasm" && gpuOnlyDtype(m.dtype) ? (
                  <button
                    className="btn"
                    disabled={!!busy}
                    onClick={async () => {
                      await deleteModel(m.id);
                      setModels(downloadedModels());
                      await download(m.id);
                    }}
                  >
                    Re-download for CPU
                  </button>
                ) : (
                  <button className="btn" onClick={() => newAgent(m)}>
                    New agent
                  </button>
                )}
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!confirm(`Delete ${m.id} (${formatBytes(m.sizeBytes)}) from this device?${usedBy(m.id)}`)) return;
                    await deleteModel(m.id);
                    setModels(downloadedModels());
                    void storageEstimate().then(setStorage);
                  }}
                >
                  Delete
                </button>
              </span>
            </div>
          ))}
        </>
      )}
      {(models.length > 0 || (storage?.usage ?? 0) > 50e6) && (
        <button
          className="btn danger"
          disabled={!!busy}
          onClick={async () => {
            if (!confirm("Delete all downloaded models, including unfinished downloads? Agents that use them will need another model.")) return;
            await deleteAllModels();
            setModels(downloadedModels());
            void storageEstimate().then(setStorage);
            setStatus("✓ All on-device models deleted.");
          }}
        >
          Delete all models
        </button>
      )}

      <div className="inline">
        <input
          value={query}
          placeholder="Search Hugging Face (e.g. qwen, llama, gemma, phi)"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void search()}
        />
        <button className="btn" onClick={() => void search()}>
          Search
        </button>
      </div>
      <p className="muted small">{results ? "Search results (most downloaded first):" : "Suggested:"}</p>
      {list.map((m) => {
        const have = models.some((x) => x.id === m.id);
        return (
          <div key={m.id} className="provider-row">
            <span>
              <a href={`https://huggingface.co/${m.id}`} target="_blank" rel="noreferrer">
                {m.id}
              </a>{" "}
              <span className="muted small">
                {m.note ?? `${m.downloads.toLocaleString()} downloads${m.gated ? " · needs token" : ""}`}
              </span>
              {busy?.id === m.id && (
                <span className="progress">
                  <span style={{ width: `${Math.round(busy.progress * 100)}%` }} />
                </span>
              )}
            </span>
            <button className="btn" disabled={have || !!busy} onClick={() => void download(m.id)}>
              {have ? "Downloaded" : busy?.id === m.id ? `${Math.round(busy.progress * 100)}%` : "Download"}
            </button>
          </div>
        );
      })}
      {status && <p className="note">{status}</p>}
      <details className="small">
        <summary>Hugging Face token (only for gated models)</summary>
        <label className="field">
          Token from huggingface.co/settings/tokens (read access). Stored only in this browser.
          <input
            type="password"
            value={token}
            placeholder="hf_…"
            onChange={(e) => {
              setToken(e.target.value);
              try {
                localStorage.setItem(HF_TOKEN_KEY, e.target.value.trim());
              } catch {
                /* ignore */
              }
            }}
          />
        </label>
      </details>
      <p className="muted small">
        Tip: download on Wi-Fi. Models are saved in the browser's storage, so they survive restarts, but clearing
        site data removes them.
      </p>
    </section>
  );
}
