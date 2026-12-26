// Speaking instead of typing: what was heard goes into the message box, where
// the user can change it before sending.

/** The draft with what was heard added at its end. */
export function withSpoken(draft: string, heard: string): string {
  const said = heard.replace(/\s+/g, " ").trim();
  if (!said) return draft;
  const before = draft.replace(/[ \t]+$/, "");
  const starts = before === "" || /[.!?\n]$/.test(before);
  const text = starts ? said[0].toUpperCase() + said.slice(1) : said;
  return before === "" || before.endsWith("\n") ? before + text : /^[,.!?;:]/.test(text) ? before + text : `${before} ${text}`;
}
