import { useState } from "react";
import { contextText, type ContextUse } from "@crewbit/shared";

/** How much more the chat can hold before its agents start to forget. */
export function ContextBar({ use }: { use: ContextUse }) {
  const [open, setOpen] = useState(false);
  const { percent, label, detail, low } = contextText(use);
  return (
    <div className={`context ${low ? "low" : ""}`}>
      <button type="button" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <span className="context-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Context left">
          <span style={{ width: `${percent}%` }} />
        </span>
        {label}
      </button>
      {open && <p>{detail}</p>}
    </div>
  );
}
