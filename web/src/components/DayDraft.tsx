import { useState } from "react";
import { clockHere, timeText, type DayDraft, type DayPrefs, type MiniAppStore } from "@crewbit/shared";
import { useDraft } from "@crewbit/shared/react";

const long = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);

/** A schedule an agent drafted: change the times, then use it or not. */
export function DraftCard({ store, draft, onClose }: { store: MiniAppStore; draft: DayDraft; onClose?: () => void }) {
  const d = useDraft(store, draft);
  if (d.slots.length === 0 && !onClose) return null;
  const day = new Date(`${draft.day}T12:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return (
    <section className="day-draft" aria-label="Draft of the day">
      <div className="day-draft-head">
        <strong>{d.accepted ? `Your plan for ${day}` : `Draft for ${day}`}</strong>
        {onClose && (
          <button className="step" aria-label="Close the draft" onClick={onClose}>
            ×
          </button>
        )}
      </div>
      {d.slots.map((s) => (
        <div key={s.row} className="day-slot">
          <div>
            <span>{s.title}</span>
            <span className="muted small">{`${timeText(s.time, clockHere())} · ${long(s.minutes)}`}</span>
          </div>
          {!d.accepted && !d.over && (
            <>
              <button className="step" aria-label={`${s.title} earlier`} onClick={() => d.move(s.row, -15)}>
                −
              </button>
              <button className="step" aria-label={`${s.title} later`} onClick={() => d.move(s.row, 15)}>
                +
              </button>
              <button className="step muted" aria-label={`Leave out ${s.title}`} onClick={() => d.leaveOut(s.row)}>
                ×
              </button>
            </>
          )}
        </div>
      ))}
      {draft.left.length > 0 && !d.accepted && <p className="muted small">No room for: {draft.left.join(", ")}</p>}
      {!d.over &&
        (d.accepted ? (
          <button className="btn" disabled={d.busy} onClick={() => void d.undo()}>
            Undo
          </button>
        ) : (
          <button className="btn primary" disabled={d.busy || d.slots.length === 0} onClick={() => void d.accept()}>
            Use this plan
          </button>
        ))}
    </section>
  );
}

/** The hours of a day, and what shows in it. */
export function DaySettings({ store }: { store: MiniAppStore }) {
  const [day, setDay] = useState(store.day);
  const keep = (change: Partial<DayPrefs>) => {
    const next = { ...day, ...change };
    setDay(next);
    void store.setDay(next);
  };
  return (
    <div className="day-settings">
      <label>
        Day begins
        <input type="time" value={day.from} onChange={(e) => e.target.value && keep({ from: e.target.value })} />
      </label>
      <label>
        Day ends
        <input type="time" value={day.to} onChange={(e) => e.target.value && keep({ to: e.target.value })} />
      </label>
      {day.to <= day.from && <p className="error small">The day has to end after it begins. Until then, plans use 8 AM to 8 PM.</p>}
      <label>
        Show birthdays, people, habits, shopping and unpaid jobs
        <input type="checkbox" checked={day.more} onChange={(e) => keep({ more: e.target.checked })} />
      </label>
      <p className="muted small">Notifications about your day are in the phone app, under the same settings.</p>
    </div>
  );
}
