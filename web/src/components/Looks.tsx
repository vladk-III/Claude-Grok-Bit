// Choosing how Thingkin looks.
import { LOOKS, type Look } from "@crewbit/shared";
import { Character } from "./Icon";
import { chooseLook, lookCss, tryLook, useChosenLook, useLook } from "../look";

const css = LOOKS.map((l) => lookCss(l, `.look-${l.id}`)).join("");

/** A small piece of the app in that look. */
const PALS = [{ emoji: "🔎", color: "#f97316" }, { emoji: "💻", color: "#3b82f6" }];

function Sample({ look }: { look: Look }) {
  return (
    <span className={`look-sample look-${look.id}`} data-cards={look.cards} aria-hidden>
      <span className="title">{look.name}</span>
      {["--warn", "--accent"].map((c, i) => (
        <span key={c} className="job" style={{ "--mark": `var(${c})` } as React.CSSProperties}>
          {look.characters ? <Character {...PALS[i]} /> : <i className="look-face" style={{ background: `var(${c})` }} />}
          <i className="look-line" />
        </span>
      ))}
      <span className="btn primary small-btn">Start</span>
    </span>
  );
}

export function LookPicker({ onPick = chooseLook }: { onPick?: (id: string) => void }) {
  const look = useLook();
  return (
    <div>
      <style>{css}</style>
      <div className="looks" role="radiogroup" aria-label="Look">
        {LOOKS.map((l) => (
          <button key={l.id} role="radio" aria-checked={l.id === look.id} aria-label={l.name} className="look-pick" onClick={() => onPick(l.id)}>
            <Sample look={l} />
          </button>
        ))}
      </div>
      <p className="muted look-about">{look.line}</p>
    </div>
  );
}

/** Asks once. Tapping a look shows it right away; the button settles it. */
export function LookQuestion() {
  const chosen = useChosenLook();
  const look = useLook();
  if (chosen !== null) return null;
  return (
    <section className="section">
      <h3>Pick your look</h3>
      <LookPicker onPick={tryLook} />
      <div>
        <button className="btn primary" onClick={() => chooseLook(look.id)}>
          Keep {look.name}
        </button>
      </div>
    </section>
  );
}
