// Open models to download, with what each needs and how fast it should answer on this computer.
import { useMemo, useState } from "react";
import { COUNTRIES, countryOf, findModels, offer, paceLine, SMOOTH, VERSIONS, versionsOf, type Device, type ModelFilter, type Offer, type Version } from "@crewbit/shared";
import { formatBytes } from "./LocalModelsSection";

const TERMS = { own: "The maker's own terms", personal: "Personal use only" } as const;
const FIRST = 6;

export function ModelFinder({ device, measured, have, busy, togetherMb, onGet }: {
  device: Device;
  /** Whether its speed is known from a reply. */
  measured: boolean;
  have: Set<string>;
  busy: boolean;
  /** Memory for models on this computer and its helpers, when there are any. */
  togetherMb?: number;
  onGet(repo: string, file: string): void;
}) {
  const [filter, setFilter] = useState<ModelFilter>({ fits: true });
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // Free memory changes all the time; the list shouldn't.
  const room = Math.round((device.roomMb ?? 0) / 500) * 500;
  const list = useMemo(() => findModels(filter, { ...device, ...(room && { roomMb: room }) }), [filter, device.totalRamMb, device.gbps, room]);
  const set = (change: ModelFilter) => {
    setFilter((f) => ({ ...f, ...change }));
    setAll(false);
  };
  const chip = (label: string, on: boolean, change: ModelFilter) => (
    <button key={label} type="button" className={`chip toggle ${on ? "on" : ""}`} aria-pressed={on} onClick={() => set(change)}>
      {label}
    </button>
  );
  const fitLine = (o: Offer) =>
    o.fits
      ? `Needs ${o.ramGb} GB RAM · ${paceLine(o)}`
      : togetherMb && togetherMb >= o.needMb
        ? "Too big for this computer right now, but fits your devices together"
        : `Needs ${o.ramGb} GB RAM, more than this computer has free`;
  const get = (o: Offer) => (
    <button type="button" className="btn" disabled={busy || have.has(o.file)} onClick={() => onGet(o.model.repo, o.file)}>
      {have.has(o.file) ? "Downloaded" : "Download"}
    </button>
  );

  return (
    <div className="model-finder">
      <input value={filter.text ?? ""} placeholder="Model or maker" aria-label="Find a model" onChange={(e) => set({ text: e.target.value })} />
      <div className="who">
        {chip("Runs on this computer", !!filter.fits, { fits: !filter.fits, smooth: false })}
        {chip("Smooth", !!filter.smooth, { smooth: !filter.smooth })}
      </div>
      <div className="who">
        <span className="muted small">Version</span>
        {(["Q3_K_M", "Q4_0", "Q4_K_M", "Q6_K", "Q8_0"] as Version[]).map((v) => chip(v, filter.version === v, { version: filter.version === v ? undefined : v }))}
      </div>
      <div className="who">
        <span className="muted small">Made in</span>
        {COUNTRIES.map((c) => chip(c, filter.country === c, { country: filter.country === c ? undefined : c }))}
      </div>
      <p className="muted small">
        Smooth is {SMOOTH} tokens a second or more, a little faster than people read. Speeds are{" "}
        {measured ? "worked out from the last reply here" : "a guess until this computer has given its first reply; a graphics chip can be much faster"}.
      </p>
      {list.slice(0, all ? undefined : FIRST).map((o) => (
        <div key={o.model.id} className="finder-model">
          <div className="provider-row">
            <span>
              <strong>{o.model.name}</strong>{" "}
              <span className="muted small">
                {o.model.maker}, {countryOf(o.model)} · {formatBytes(o.sizeBytes)}
              </span>
              <span className={`small block ${o.fits ? "muted" : "warn-text"}`}>{fitLine(o)}</span>
              <span className="muted small block">
                {[o.model.note, o.model.thinks && "Thinks before it answers", o.model.terms && TERMS[o.model.terms]].filter(Boolean).join(" · ")}
              </span>
              <button type="button" className="link-btn" aria-expanded={open === o.model.id} onClick={() => setOpen(open === o.model.id ? null : o.model.id)}>
                {open === o.model.id ? "Hide versions" : `${versionsOf(o.model).length} versions`}
              </button>
            </span>
            {get(o)}
          </div>
          {open === o.model.id &&
            versionsOf(o.model).map((v) => {
              const x = offer(o.model, v, device);
              return (
                <div key={v} className="provider-row sub">
                  <span>
                    {v} · {formatBytes(x.sizeBytes)}
                    <span className="muted small block">{VERSIONS[v]}</span>
                    <span className={`small block ${x.fits ? "muted" : "warn-text"}`}>{fitLine(x)}</span>
                  </span>
                  {get(x)}
                </div>
              );
            })}
        </div>
      ))}
      {!list.length && <p className="muted small">No model matches. Take off a filter.</p>}
      {list.length > FIRST && !all && (
        <button type="button" className="btn" onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      )}
    </div>
  );
}
