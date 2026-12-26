// The parts of an app that run: its timer and calculator. Their state is kept with the
// app's data, so the app, its home-screen widget and the agents all work the same one.
import { evalFormula } from "./formula";
import { localDate, type AppTable, type MiniApp, type Value, type Widget } from "./spec";
import type { AppRequest } from "./store";

export type TimerWidget = Extract<Widget, { kind: "timer" }>;
export type CalcWidget = Extract<Widget, { kind: "calc" }>;

/** `since`: running from then on; `before`: milliseconds counted until then. */
export interface TimerState {
  since: number;
  before: number;
}
export type TimerStep = "start" | "pause" | "save" | "reset";

export const timerKey = (w: TimerWidget) => `timer:${w.table}/${w.field}`;
export const calcKey = (input: string) => `calc:${input}`;

export function timerState(kept: Record<string, string>, w: TimerWidget): TimerState {
  try {
    const { since, before } = JSON.parse(kept[timerKey(w)] || "{}") as Partial<TimerState>;
    return { since: Number(since) || 0, before: Number(before) || 0 };
  } catch {
    return { since: 0, before: 0 };
  }
}
export const timerMs = (s: TimerState, now: number) => s.before + (s.since ? Math.max(0, now - s.since) : 0);

/** What to store for a step of the timer. "save" adds an entry with the time counted. */
export function timerRequests(w: TimerWidget, table: AppTable, state: TimerState, step: TimerStep, now: number): AppRequest[] {
  const keep = (s: TimerState | null): AppRequest => ({ op: "keep", key: timerKey(w), value: s && JSON.stringify(s) });
  if (step === "start") return state.since ? [] : [keep({ since: now, before: state.before })];
  if (step === "pause") return state.since ? [keep({ since: 0, before: timerMs(state, now) })] : [];
  const ms = timerMs(state, now);
  if (step === "reset" || ms < 1000) return [keep(null)];
  const minutes = Math.max(0.1, Math.round(ms / 6000) / 10);
  const values: Record<string, Value> = { [w.field]: /hour/.test(w.field) ? Math.round((minutes / 60) * 100) / 100 : minutes };
  for (const f of table.fields) if (f.type === "date") values[f.name] = localDate(new Date(now));
  return [{ op: "add", table: table.name, values }, keep(null)];
}

export function calcInputs(w: CalcWidget, kept: Record<string, string>): Record<string, number> {
  return Object.fromEntries(w.inputs.map((x) => [x.name, kept[calcKey(x.name)] === undefined ? x.value : Number(kept[calcKey(x.name)]) || 0]));
}
export function calcResults(w: CalcWidget, inputs: Record<string, number>): { name: string; value: number | null }[] {
  const env = { ...inputs };
  return w.results.map((r) => {
    const v = (env[r.name] = evalFormula(r.tree, env));
    return { name: r.name, value: Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null };
  });
}

export const partOf = <K extends Widget["kind"]>(app: MiniApp, kind: K) => app.widgets.find((w): w is Extract<Widget, { kind: K }> => w.kind === kind);
