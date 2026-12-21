// Guided, one-question-at-a-time flow. "Next" stays locked (and says why)
// until the current step has what it needs; finished steps stay clickable.
import { useEffect, useRef, type ReactNode } from "react";
import type { WizardStep } from "@crewbit/shared";

export function Wizard({
  title,
  steps,
  step,
  setStep,
  issue,
  onCancel,
  finish,
  children,
}: {
  title: string;
  steps: WizardStep[];
  step: number;
  setStep: (i: number) => void;
  /** Why a step can't be left yet, or null. */
  issue: (stepId: string) => string | null;
  onCancel: () => void;
  /** The last step's buttons (primary first). */
  finish: ReactNode;
  children: ReactNode;
}) {
  const current = steps[step];
  const blocked = issue(current.id);
  const last = step === steps.length - 1;
  // A step is reachable when every step before it is complete.
  const reachable = (i: number) => steps.slice(0, i).every((s) => issue(s.id) === null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Put the cursor in the step's first field, so typing can start right away.
  useEffect(() => {
    const el = bodyRef.current?.querySelector<HTMLElement>("[data-autofocus]");
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, [step]);

  const next = () => {
    if (!blocked && !last) setStep(step + 1);
  };

  return (
    <div className="page wizard">
      <div className="wizard-top">
        <h2 className="wizard-title">{title}</h2>
        <button type="button" className="link-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <ol className="stepper" aria-label="Steps">
        {steps.map((s, i) => {
          const done = i < step && issue(s.id) === null;
          const open = reachable(i);
          return (
            <li key={s.id} className={`${i === step ? "current" : ""} ${done ? "done" : ""} ${open ? "" : "locked"}`}>
              <button
                type="button"
                disabled={!open}
                aria-current={i === step ? "step" : undefined}
                onClick={() => open && setStep(i)}
                title={open ? s.title : "Finish the earlier steps first"}
              >
                <span className="dot">{done ? "✓" : open ? i + 1 : "🔒"}</span>
                <span className="label">{s.title}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="progress" aria-hidden>
        <span style={{ width: `${((step + (blocked ? 0 : 1)) / steps.length) * 100}%` }} />
      </div>

      <form
        className="wizard-body"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <p className="wizard-hint">
          <span className="muted small">
            Step {step + 1} of {steps.length}
          </span>
          <br />
          <strong>{current.hint}</strong>
        </p>
        <div ref={bodyRef} className="wizard-content">
          {children}
        </div>

        <div className="wizard-footer">
          {step > 0 && (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              ← Back
            </button>
          )}
          <div className="push" />
          {last ? (
            finish
          ) : (
            <button type="submit" className="btn primary lg" disabled={!!blocked}>
              Next: {steps[step + 1].title} →
            </button>
          )}
        </div>
        {blocked && !last && (
          <p className="wizard-lock" role="status">
            🔒 {blocked}
          </p>
        )}
      </form>
    </div>
  );
}
