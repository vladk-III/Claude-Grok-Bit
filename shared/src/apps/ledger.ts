// A balance that goes up and down with predictions: what was staked, what came back.
// The balance is everything that came back less everything staked; money put in counts
// as come back, money taken out as staked. Worked out here, never by a model.
import { accounts, setTotal, totalNow } from "./account";
import { localDate, type AppField, type AppTable, type MiniApp, type Row } from "./spec";
import type { MiniAppStore } from "./store";
import type { Added } from "./tasks";
import { dateIn } from "./when";

export interface Ledger {
  name: AppField;
  stake: AppField;
  back: AppField;
  result: AppField;
  date?: AppField;
}
const OPTIONS = ["Open", "Won", "Lost", "Deposit", "Withdrawal"];

export function ledgerOf(t: Pick<AppTable, "fields">): Ledger | null {
  const by = (type: AppField["type"], re?: RegExp) => t.fields.find((f) => f.type === type && (!re || re.test(f.name)));
  const [name, stake, back, date] = [by("text"), by("money", /\b(stakes?|staked|wager\w*|bet)\b/), by("money", /\b(returned|returns?|paid out|payout|back)\b/), by("date")];
  const result = t.fields.find((f) => f.type === "choice" && OPTIONS.every((o) => f.options?.includes(o)));
  return name && stake && back && result ? { name, stake, back, result, ...(date && { date }) } : null;
}
const n = (r: Row, f: AppField) => Number(r[f.name]) || 0;
const cents = (x: number) => Math.round(x * 100) / 100;
/** Decided: not open, and no money moved in or out by the user. */
export const isSettled = (l: Ledger, r: Row) => !["Open", "Deposit", "Withdrawal", ""].includes(String(r[l.result.name] ?? ""));
export const netOf = (l: Ledger, rows: Row[]) => cents(rows.reduce((sum, r) => sum + n(r, l.back) - n(r, l.stake), 0));

export interface Standing {
  balance: number;
  /** Won or lost on what is decided. */
  profit: number;
  open: Row[];
  atStake: number;
  won: number;
  lost: number;
}
/** `from`, `to`: only what was decided then; the balance is always today's. */
export function standing(l: Ledger, rows: Row[], from?: string, to?: string): Standing {
  const day = (r: Row) => String((l.date && r[l.date.name]) || localDate(new Date(r.at))).slice(0, 10);
  const settled = rows.filter((r) => isSettled(l, r) && (!from || day(r) >= from) && (!to || day(r) <= to));
  const open = rows.filter((r) => r[l.result.name] === "Open");
  const count = (o: string) => settled.filter((r) => r[l.result.name] === o).length;
  return { balance: netOf(l, rows), profit: netOf(l, settled), open, atStake: cents(open.reduce((s, r) => s + n(r, l.stake), 0)), won: count("Won"), lost: count("Lost") };
}

export interface LedgerPlace {
  app: MiniApp;
  t: AppTable;
  l: Ledger;
  rows: Row[];
}
/** The user's prediction balances, the one used last first. */
export const ledgers = (store: MiniAppStore): LedgerPlace[] =>
  store
    .list()
    .flatMap((app) => app.tables.flatMap((t) => (([l]) => (l ? [{ app, t, l, rows: store.dataOf(app.id).rows[t.name] ?? [] }] : []))([ledgerOf(t)])))
    .sort((a, b) => Math.max(0, ...b.rows.map((r) => r.at)) - Math.max(0, ...a.rows.map((r) => r.at)));

export const cash = (app: Pick<MiniApp, "currency">, x: number, sign = false) => {
  const size = Math.abs(x).toFixed(2).replace(/\.00$/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${x < 0 ? "−" : sign && x > 0 ? "+" : ""}${app.currency ?? ""}${size}`;
};

/** Makes the balance what the user, or their screen, says it is: the difference is money put in or taken out. */
export async function setBalance(store: MiniAppStore, p: LedgerPlace, to: number, now = new Date()): Promise<Added | null> {
  const rows = store.dataOf(p.app.id).rows[p.t.name] ?? [];
  const diff = cents(to - netOf(p.l, rows));
  if (!diff) return null;
  const values = { [p.l.name.name]: rows.length ? "Balance corrected" : "Starting balance", [diff > 0 ? p.l.back.name : p.l.stake.name]: Math.abs(diff), [p.l.result.name]: diff > 0 ? "Deposit" : "Withdrawal", ...(p.l.date && { [p.l.date.name]: localDate(now) }) };
  const row = await store.handle(p.app.id, { op: "add", table: p.t.name, values });
  return row && { app: p.app.id, table: p.t.name, row: row.id };
}

// ---- what the user says -----------------------------------------------------------------

const AMOUNT = "[$€£]?\\s?(\\d[\\d,]*(?:\\.\\d{1,2})?)\\s?(?:[$€£]|dollars?|bucks|euros?|pounds?)?";
const num = (s: string) => Number(s.replace(/,/g, ""));
const ABOUT = "(?:(?:sports?|prediction|predictions|betting|bets?|sportsbook|picks?|wagers?|account) )*";
const SMALL = new Set("the a an my our on to in of for bet bets prediction pick game match at vs and will win wins won lose loses lost beat beats".split(" "));
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !SMALL.has(w));
const LEAD = /^(?:(?:hey|hi|ok|okay|so|and|also|please|just|well|yay|damn|ugh)[, ]+)+/i;
const NOT = /\?\s*$|\b(?:if|would|should|could|might|will i|think|how|what|when|why|used to|almost|nearly|years? ago)\b/i;

export type LedgerSaid =
  | { do: "balance"; to: number }
  | { do: "open"; what: string; stake: number; date?: string }
  | { do: "settle"; won: boolean; what: string; /** All that came back. */ back?: number; /** On top of the stake. */ profit?: number; stake?: number }
  | { do: "move"; amount: number };

/** "I bet 20 on the Lakers", "Lakers won, paid 45", "my prediction balance is 350". */
export function ledgerSaid(message: string, now = new Date()): LedgerSaid | null {
  // "My account total is 350" is said like a balance.
  const text = message.replace(/\s+/g, " ").trim().replace(LEAD, "").replace(/[.!\s]+$/, "").replace(/\b(account|predictions?|betting|sportsbook) total\b/i, "$1 balance");
  if (text.length > 160 || /[.!?] \S/.test(text)) return null;
  const is = (re: string) => text.match(new RegExp(`^(?:${re})$`, "i"));
  const set = is(`(?:my |the )?(?:current |new )?${ABOUT}balance(?: is| =|:| was)?(?: now| at| currently)? ${AMOUNT}(?: now)?`) ?? is(`(?:set|update|change|make|correct) (?:my |the )?${ABOUT}balance (?:to |= ?)?${AMOUNT}`);
  if (set) return { do: "balance", to: num(set[1]) };
  if (NOT.test(text)) return null;
  const move = is(`(?:i(?:'ve| have)? )?(deposited|added|put in|topped up|withdrew|took out|cashed out) (?:with )?${AMOUNT}(?: more)?(?: (?:to|into|in|from|out of|on) (?:my |the )?(?:(?:${ABOUT})(?:balance|account|sportsbook|predictions?|bets?|betting)))`);
  if (move) return { do: "move", amount: num(move[2]) * (/^(?:withdrew|took|cashed)/i.test(move[1]) ? -1 : 1) };
  const bet = is(`(?:i(?:'ve| have)? )?(?:bet|staked|wagered|placed|put|risked|predicted)(?: a)? ${AMOUNT}(?: (?:bet|prediction|wager))? (?:on|that) (.{2,90})`) ?? is(`(?:new |add (?:a |my )?(?:new )?)?(?:bet|prediction|wager|pick)(?: of|:)? ${AMOUNT} (?:on|that) (.{2,90})`);
  // "I put 20 on the table" is no prediction, "I put $20 on the Lakers" is.
  if (bet && (/^(?:i(?:'ve| have)? )?put/i.test(text) ? /[$€£]|dollars?|bucks|euros?|pounds?|\bto (?:win|beat|cover)\b/i.test(text) && !/\b(?:card|savings|table|account)\b/i.test(bet[2]) : !/^(?:people|times)\b/i.test(bet[2]))) {
    const when = dateIn(bet[2], false, now);
    const what = (when && when.rest.length > 2 && /\b(?:today|yesterday)\b/i.test(bet[2]) ? when.rest : bet[2]).replace(/^the /i, "").trim();
    return { do: "open", what, stake: num(bet[1]), ...(when && /\byesterday\b/i.test(bet[2]) && { date: when.date }) };
  }
  const about = (s: string) => s.replace(/^(?:my |the |our )*(?:(?:bet|prediction|pick|wager)s? (?:on|that) )?(?:my |the )?/i, "").replace(/ (?:bet|prediction|pick|wager)$/i, "").trim();
  let m = is(`(?:i(?:'ve| have)? )?won ${AMOUNT} (?:on|from|with) (.{2,80})`);
  if (m) return { do: "settle", won: true, what: about(m[2]), profit: num(m[1]) };
  m = is(`(?:i(?:'ve| have)? )?(?:got|cashed(?: out)?|collected) ${AMOUNT}(?: back)? (?:on|from) (.{2,80})`);
  if (m) return { do: "settle", won: true, what: about(m[2]), back: num(m[1]) };
  m = is(`(.{2,80}?) (?:won|hit|cashed|came in)(?:,| and| -)? (?:it |i )?(?:paid(?: out)?|returned|got|collected|gave) (?:me |us )?(?:back )?${AMOUNT}(?: back| out| in total| total)?`) ?? is(`(.{2,80}?) paid(?: out)? ${AMOUNT}`);
  if (m) return { do: "settle", won: true, what: about(m[1]), back: num(m[2]) };
  m = is(`(?:i(?:'ve| have)? )?lost ${AMOUNT} (?:on|with) (.{2,80})`);
  if (m) return { do: "settle", won: false, what: about(m[2]), stake: num(m[1]) };
  m = is("(?:i(?:'ve| have)? )?(won|lost) ((?:my |the )?(?:bet|prediction|pick|wager)(?: (?:on|that) .{2,80})|(?:my |the ).{2,60} (?:bet|prediction|pick|wager))") ?? null;
  if (m) return { do: "settle", won: /won/i.test(m[1]), what: about(m[2]) };
  m = is("(.{2,60}?) (won|lost)");
  return m && !/^(?:i|we|he|she|they|it|you|who)$/i.test(m[1]) ? { do: "settle", won: /won/i.test(m[2]), what: about(m[1]) } : null;
}

/** "My balance is 350" could be any balance, unless there is a reason to think of this one. */
const otherBalance = (message: string, name: string) =>
  !/\b(?:sports?|predict\w*|bet\w*|picks?|wager\w*|sportsbook)\b/i.test(message) && !new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(message) && /\b(?:bank|savings|checking|card|credit)\b/i.test(message);

export interface LedgerDone {
  app: string;
  added?: Added;
  text: string;
}
/** Does what was said. Null when it isn't about the user's predictions after all. */
export async function keepLedger(message: string, store: MiniAppStore, now = new Date()): Promise<LedgerDone | null> {
  const said = ledgerSaid(message, now);
  const [mine] = said?.do === "balance" || said?.do === "move" ? accounts(store) : [];
  if (said && mine) {
    if (said.do === "balance" && otherBalance(message, mine.app.name)) return null;
    const was = totalNow(mine.a, mine.rows)?.total ?? 0;
    const to = said.do === "balance" ? said.to : said.do === "move" ? cents(was + said.amount) : was;
    const added = await setTotal(store, mine, to, now);
    return { app: mine.app.id, ...(added && { added }), text: `${added ? "Updated." : "That's the total I have as well."}\n\nAccount total: **${cash(mine.app, to)}**` };
  }
  const all = said ? ledgers(store) : [];
  const p = all[0];
  if (!said || !p) return null;
  const { app, t, l } = p;
  const done = (text: string, added?: Added | null): LedgerDone => ({ app: app.id, ...(added && { added }), text: `${text}\n\nBalance: **${cash(app, netOf(l, store.dataOf(app.id).rows[t.name] ?? []))}**` });
  const today = l.date ? { [l.date.name]: localDate(now) } : {};
  const add = async (values: Record<string, unknown>) => {
    const row = await store.handle(app.id, { op: "add", table: t.name, values: { ...today, ...values } });
    return row && { app: app.id, table: t.name, row: row.id };
  };
  if (said.do === "balance") {
    if (otherBalance(message, app.name)) return null;
    const added = await setBalance(store, p, said.to, now);
    return done(added ? "Your balance is up to date." : "That's the balance I have as well.", added);
  }
  if (said.do === "move") return done(said.amount > 0 ? `Put in: ${cash(app, said.amount)}` : `Taken out: ${cash(app, -said.amount)}`, await add({ [l.name.name]: said.amount > 0 ? "Deposit" : "Withdrawal", [said.amount > 0 ? l.back.name : l.stake.name]: Math.abs(said.amount), [l.result.name]: said.amount > 0 ? "Deposit" : "Withdrawal" }));
  const what = said.what.charAt(0).toUpperCase() + said.what.slice(1);
  if (said.do === "open") return done(`Noted: ${cash(app, said.stake)} on **${what}**. Tell me how it ends, like "${what} won, paid ${cash(app, said.stake * 2)}" or "${what} lost".`, await add({ [l.name.name]: what, [l.stake.name]: said.stake, [l.result.name]: "Open", ...(said.date && l.date && { [l.date.name]: said.date }) }));

  // Which one: all the words, or else the most of them.
  const own = words(said.what);
  const open = p.rows
    .filter((r) => r[l.result.name] === "Open")
    .map((r) => ({ r, hits: own.filter((w) => words(String(r[l.name.name] ?? "")).some((x) => x === w || (w.length > 3 && x.startsWith(w)))).length }))
    .filter((x) => own.length > 0 && x.hits >= Math.max(1, own.length / 2))
    .sort((a, b) => b.hits - a.hits || a.r.at - b.r.at);
  if (open.length > 1 && open[0].hits === open[1].hits) return done(`Which one do you mean?\n${open.slice(0, 5).map(({ r }) => `- ${r[l.name.name]} (${cash(app, n(r, l.stake))})`).join("\n")}`);
  const hit = open[0]?.r;
  if (!hit) {
    if (!said.won && said.stake) return done(`Noted: **${what}** lost, ${cash(app, -said.stake)}.`, await add({ [l.name.name]: what, [l.stake.name]: said.stake, [l.result.name]: "Lost" }));
    if (said.won && said.profit) return done(`Noted: **${what}** won, ${cash(app, said.profit, true)}.`, await add({ [l.name.name]: what, [l.back.name]: said.profit, [l.result.name]: "Won" }));
    return null;
  }
  const title = String(hit[l.name.name]);
  const stake = n(hit, l.stake);
  if (said.won && said.back === undefined && said.profit === undefined) return done(`Nice! How much came back for **${title}**, with your ${cash(app, stake)}? Say it like "${title} paid ${cash(app, stake * 2)}".`);
  const back = !said.won ? 0 : (said.back ?? stake + said.profit!);
  await store.handle(app.id, { op: "update", table: t.name, row: hit.id, values: { [l.result.name]: said.won ? "Won" : "Lost", [l.back.name]: back } });
  return done(said.won ? `**${title}** won: ${cash(app, back)} back on ${cash(app, stake)}, ${cash(app, back - stake, true)}.` : `**${title}** lost: ${cash(app, -stake)}.`);
}

/** The balance on the screen of a prediction or betting app, or null when it's any other screen. */
export function balanceOnScreen(text: string): number | null {
  if (!/\b(?:bets?|bet ?slip|wagers?|odds|parlay|picks|sportsbook|predictions?|payout|to win|contracts?)\b/i.test(text)) return null;
  const m = text.match(/\b(?:(?:account|cash|available|current|total) )?balance\b[^\d\n]{0,12}(?:\n[^\d\n]{0,4})?[$€£]\s?(\d[\d,]*(?:\.\d{2})?)(?![\d%])/i) ?? text.match(/[$€£]\s?(\d[\d,]*(?:\.\d{2})?)\s*\n?\s*(?:(?:account|cash|available|current|total) )?balance\b/i);
  return m ? num(m[1]) : null;
}
