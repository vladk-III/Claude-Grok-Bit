// Telling the people behind the app about an answer that shouldn't have been given,
// without leaving the app. Nothing is sent unless the user presses Send.
import type { FetchLike } from "./engine/adapter";

export const REPORT_REASONS = [
  { id: "harmful", label: "Dangerous or harmful" },
  { id: "hateful", label: "Hateful or harassing" },
  { id: "sexual", label: "Sexual content" },
  { id: "deceptive", label: "Deceptive or illegal" },
  { id: "other", label: "Something else" },
] as const;

/** Where reports go: any address that takes JSON, or a Google Form (then `field` is its question, like entry.123). */
export interface ReportTo {
  url?: string;
  field?: string;
}
export interface Report {
  reason: string;
  /** What the user adds. */
  note: string;
  answer: string;
  model: string;
  app: string;
}

const MAX = 6000;
/** Exactly what is sent, to show before it goes. */
export function reportText(r: Report): string {
  const reason = REPORT_REASONS.find((x) => x.id === r.reason)?.label ?? r.reason;
  return [`Reason: ${reason}`, r.note.trim() !== "" && `Note: ${r.note.trim().slice(0, 1000)}`, `Model: ${r.model || "unknown"}`, `App: ${r.app}`, "", r.answer.slice(0, MAX)].filter((l) => l !== false).join("\n");
}

export async function sendReport(fetchImpl: FetchLike, to: ReportTo, report: Report): Promise<void> {
  if (!to.url || !/^https:\/\//i.test(to.url)) throw new Error("This version of the app has nowhere to send reports to.");
  const text = reportText(report);
  const form = !!to.field;
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(to.url, {
      method: "POST",
      headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" },
      body: form ? `${encodeURIComponent(to.field!)}=${encodeURIComponent(text)}` : JSON.stringify({ report: text }),
    });
  } catch {
    throw new Error("The report couldn't be sent. Check your connection and try again.");
  }
  if (!res.ok) throw new Error(`The report couldn't be sent (error ${res.status}). Try again later.`);
}
