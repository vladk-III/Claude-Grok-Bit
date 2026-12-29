// Things said in passing that belong in one of the user's apps: "I ran 5k this morning",
// "I spent 12 euros on lunch", "we're out of milk". Read off the words, so it works with
// any model. Only plain statements about what the user did count; when in doubt, nothing.
import { buyOf, dueOf, habitsOf } from "./also";
import { localDate, type AppField, type AppTable, type MiniApp, type Row, type Value } from "./spec";
import { ledgerOf } from "./ledger";
import type { MiniAppStore } from "./store";
import { cap, clearParts, type Added } from "./tasks";
import { todoOf } from "./todo";
import { dateIn } from "./when";

export interface Log {
  app: string;
  table: string;
  values: Record<string, Value>;
}
type Lists = { app: MiniApp; rows: Record<string, Row[]> };

const DID = /^(?:(?:hey|hi|ok|okay|so|well|and|also|today|yesterday|this (?:morning|afternoon|evening)|last night)[, ]+)*(?:i|we)(?:'ve| have)?(?: just| finally| also| already)* /i;
const NOT = /\?|\b(didn'?t|did not|haven'?t|have not|couldn'?t|never|not|almost|nearly|used to|when i|if i|years? ago|last (?:year|month)|dream\w*|wish|would|want\w*|should|might|plan\w*)\b/i;

const SPORT: [RegExp, string, RegExp][] = [
  [/^(?:ran|jogged|went (?:for )?(?:a )?(?:run|running|jog|jogging)|did a run)\b/i, "Run", /\b(run|running|jog\w*)\b/i],
  [/^(?:walked|went (?:for )?a walk)\b/i, "Walk", /\bwalk\w*\b/i],
  [/^(?:swam|went (?:for a )?swim(?:ming)?)\b/i, "Swim", /\bswim\w*\b/i],
  [/^(?:cycled|biked|went (?:for a )?(?:bike ride|cycling|biking))\b/i, "Cycle", /\b(cycl\w*|bik\w*)\b/i],
  [/^(?:hiked|went (?:for a )?hik(?:e|ing))\b/i, "Hike", /\bhik\w*\b/i],
  [/^(?:did|practi[sc]ed) (?:some )?yoga\b/i, "Yoga", /\byoga\b/i],
  [/^(?:worked out|exercised|went to the gym|hit the gym|trained)\b/i, "Workout", /\b(gym|work ?out|train\w*)\b/i],
];
const HABIT: [RegExp, RegExp][] = [
  [/\b(exercise|work ?out|sport|gym|train\w*|move|fitness)\b/i, /^(?:worked out|exercised|went to the gym|hit the gym|trained|ran|jogged|swam|cycled|biked|went for a (?:run|swim|bike ride|jog))\b/i],
  [/\bread\w*\b/i, /^(?:read)(?= (?:for|\d+ pages?|a (?:book|chapter)|my book|some of my book)\b|$)(?: \d+ pages?| a (?:book|chapter)| my book| some of my book)?/i],
  [/\bwater\b/i, /^drank (?:enough |(?:\d+|eight|two) (?:glasses|liters|litres|bottles) of |all my |my )water\b/i],
  [/\bsleep\w*|\bearly\b/i, /^(?:went to bed early|slept early|was in bed early)\b/i],
  [/\bmeditat\w*\b/i, /^(?:meditated|did (?:my |a )?meditation)\b/i],
  [/\bjournal\w*\b|\bdiary\b/i, /^(?:journal(?:ed|led)|wrote in my (?:journal|diary))\b/i],
  [/\bstretch\w*\b/i, /^(?:stretched|did (?:my |some )?stretch(?:es|ing))\b/i],
  [/\bwalk\w*\b/i, /^(?:walked|went for a walk)\b/i],
  [/\byoga\b/i, /^(?:did|practi[sc]ed) (?:some )?yoga\b/i],
];
/** Where or how, which nobody needs to write down. */
const ASIDE = /\b(?:in|around|at|through|along) (?:the |my )?(?:park|gym|neighbou?rhood|beach|river|woods|block|city|town|home|pool)\b|\b(?:outside|again|earlier|already|before (?:work|breakfast|lunch|dinner|bed)|after (?:work|breakfast|lunch|dinner)|with (?:a friend|friends|my \w+))\b/gi;

const field = (t: AppTable, type: AppField["type"], re: RegExp) => t.fields.find((f) => f.type === type && re.test(f.name));
const minutesIn = (text: string) => {
  const m = text.match(/\b(?:for )?(?:about |around )?(\d+|an|a|half an|one|two) ?(minutes?|mins?|hours?|hrs?|h)\b/i);
  if (!m) return null;
  const n = /^half/i.test(m[1]) ? 0.5 : /^(an?|one)$/i.test(m[1]) ? 1 : /^two$/i.test(m[1]) ? 2 : Number(m[1]);
  return { minutes: Math.round(n * (/^h/i.test(m[2]) ? 60 : 1)), text: m[0] };
};
const farIn = (text: string) => text.match(/\b(\d+(?:\.\d+)?) ?(k|km|kilomet(?:er|re)s?|mi|miles?|m|met(?:er|re)s?|laps?)\b/i);

/** What to write down, and where. Nothing when it isn't clearly something the user did. */
export function logSaid(message: string, lists: Lists[], now = new Date()): Log[] {
  const whole = message.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  if (whole.length > 160 || /[.!?] \S/.test(whole)) return [];
  const out = toBuy(whole, lists);
  if (out.length) return out;
  if (!DID.test(whole) || NOT.test(whole)) return [];
  const when = dateIn(whole, false, now);
  const day = when?.date ?? localDate(now);
  if (day > localDate(now)) return [];
  const did = (when?.rest ?? whole).replace(DID, "").replace(/^(?:i|we) /i, "").replace(/\s+(?:this|on|at)$/i, "").trim();
  return spent(did, lists, day) ?? done(did, lists, day);
}

/** "We're out of milk", "I need to buy eggs and bread". */
function toBuy(text: string, lists: Lists[]): Log[] {
  const m = text.match(/^(?:oh,? |hey,? )?(?:we're|we are|i'm|i am|we|i)(?: all| just| almost| nearly)? (?:(?:ran |run )?out of|(?:need|have|'ve got) to buy(?: some| more)?|((?:need|have|'ve got) to (?:get|pick up)(?: some| more)?|need (?:more|some)|running (?:low|out) (?:on|of))) (.+)$/i);
  const list = m && lists.flatMap(({ app, rows }) => app.tables.flatMap((t) => (buyOf(t) && !/pack/.test(buyOf(t)!.name) ? [{ app, t, rows: rows[t.name] ?? [] }] : [])))[0];
  const name = list && list.t.fields.find((f) => f.type === "text");
  if (!m || !list || !name) return [];
  // "Get" and "need" are said of much else: only what has been on the list before.
  const known = new Set(list.rows.map((r) => String(r[name.name] ?? "").toLowerCase()));
  const things = m[2].split(/,\s*(?:and )?|\s+and\s+/i).map((x) => x.replace(/^(?:some|more|the|an?|any) /i, "").trim()).filter(Boolean);
  // "Out of ideas", "out of time" are not for the shop.
  if (things.length > 8 || things.some((x) => x.split(" ").length > 3 || /^(?:ideas?|time|office|town|here|money|luck|options?|energy|patience|control|reach|space|memory|battery|breath|it|that|this|help|sleep|rest|work|gas|a?round)\b|\b(tomorrow|today|to|for|because|from|by|at|on)\b/i.test(x))) return [];
  if (m[1] && !things.every((x) => known.has(x.toLowerCase()))) return [];
  const there = new Set(list.rows.filter((r) => !r[buyOf(list.t)!.name]).map((r) => String(r[name.name] ?? "").toLowerCase()));
  return things.filter((x) => !there.has(x.toLowerCase())).map((x) => ({ app: list.app.id, table: list.t.name, values: { [name.name]: cap(x) } }));
}

const KINDS: [RegExp, RegExp][] = [
  [/\b(food|groceries|eating|meals?|dining)\b/i, /\b(lunch|dinner|breakfast|coffee|groceries|food|pizza|snacks?|restaurant|takeout|drinks?)\b/i],
  [/\b(transport|travel|car|commut\w*)\b/i, /\b(gas|petrol|fuel|bus|train|taxi|uber|lyft|parking|ticket|flight|subway)\b/i],
  [/\b(home|house|bills?|utilities)\b/i, /\b(rent|electricity|internet|furniture|cleaning|water bill|power bill)\b/i],
  [/\b(fun|entertainment|leisure)\b/i, /\b(movies?|cinema|games?|concert|books?|netflix|spotify)\b/i],
];

/** "Spent 12.50 on lunch". Null when it isn't about money. */
function spent(did: string, lists: Lists[], day: string): Log[] | null {
  const m = did.match(/^(?:spent|paid)\b(.*)$/i) ?? did.match(/^bought\b(.*\bfor .*\d.*)$/i);
  if (!m) return null;
  const money = /[$€£¥₹]\s?\d|\d\s?(?:[$€£¥₹]|dollars?|bucks|euros?|pounds?)|\d+\.\d{2}\b|^ \d+(?= on\b| for\b)/i;
  if (!money.test(m[1])) return [];
  const places = lists.flatMap(({ app }) => app.tables.flatMap((t) => (t.fields.some((f) => f.type === "money") && t.fields.some((f) => f.type === "text") && !todoOf(t) && !dueOf(t) && !ledgerOf(t) ? [{ app, t }] : [])));
  const to = places.find(({ app, t }) => /\b(spend\w*|spent|expens\w*|budget\w*|costs?|money|purchases?)\b/i.test(`${app.name} ${t.name}`)) ?? (places.length === 1 && !/\b(job|client|income|sale)/i.test(`${places[0].app.name} ${places[0].t.name}`) ? places[0] : undefined);
  if (!to) return [];
  const amount = to.t.fields.find((f) => f.type === "money")!;
  const what = to.t.fields.find((f) => f.type === "text")!;
  // "12 on lunch" is money as well, here.
  const text = m[1].trim().replace(/^(\d+)(?= (?:on|for)\b)/, "$1.00");
  const { values, rest } = clearParts(text, to.t, [amount]);
  const n = Number(values[amount.name]);
  const name = rest.replace(/^\s*(?:on|for|at)\b\s*/i, "").replace(/\b(?:for|on|at)\s*$/i, "").replace(/^(?:an?|the|my|some) /i, "").trim();
  if (!(n > 0) || !name || name.split(" ").length > 6) return [];
  const date = to.t.fields.find((f) => f.type === "date");
  const kind = to.t.fields.find((f) => f.type === "choice");
  const option = kind?.options?.find((o) => new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(name)) ?? kind?.options?.find((o) => KINDS.some(([is, words]) => is.test(o) && words.test(name)));
  return [{ app: to.app.id, table: to.t.name, values: { [what.name]: cap(name), [amount.name]: n, ...(date && { [date.name]: day }), ...(kind && option && { [kind.name]: option }) } }];
}

/** A workout, a habit, or both. */
function done(did: string, lists: Lists[], day: string): Log[] {
  const out: Log[] = [];
  const time = minutesIn(did);
  const far = farIn(did);
  const bare = (re: RegExp) => {
    let left = did.replace(re, " ");
    if (time) left = left.replace(time.text, " ");
    if (far) left = left.replace(far[0], " ");
    // "Ran into Sam", "ran the numbers": something else.
    return left.replace(ASIDE, " ").replace(/\b(?:for|a|an|about|today|and)\b/gi, " ").trim() === "";
  };
  const sport = SPORT.find(([re]) => re.test(did) && bare(re));
  const sets = did.match(/^did (\d+) ?(?:x|sets? of) ?(\d+) (?:reps? of )?([\p{L} -]{3,30}?)(?: (?:at|with) (\d+(?:\.\d+)?) ?(kg|lbs?|pounds?|kilos?))?$/iu) ?? null;
  const many = !sets && did.match(/^did (\d+) (push-?ups|sit-?ups|pull-?ups|squats|burpees|lunges|crunches)$/i);
  for (const { app, rows } of lists)
    for (const t of app.tables) {
      const habit = habitsOf(app, t);
      if (habit) {
        for (const o of habit.what.options!) {
          const own = new RegExp(`^(?:did|finished|completed) (?:my |the |some )?${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
          const hit = own.test(did) || HABIT.some(([is, re]) => is.test(o) && re.test(did) && bare(re));
          const there = (rows[t.name] ?? []).some((r) => r[habit.what.name] === o && String(r[habit.day.name] ?? "").slice(0, 10) === day);
          if (hit && !there) out.push({ app: app.id, table: t.name, values: { [habit.what.name]: o, [habit.day.name]: day } });
        }
        continue;
      }
      const what = field(t, "text", /\b(exercise|workout|activity|sport)\b/);
      const date = t.fields.find((f) => f.type === "date");
      if (!what || !date || todoOf(t) || out.some((x) => x.table === t.name)) continue;
      const dated = { [date.name]: day };
      const number = (re: RegExp, n: number) => (([f]) => (f ? { [f.name]: n } : {}))([field(t, "number", re)]);
      if (sets) out.push({ app: app.id, table: t.name, values: { [what.name]: cap(sets[3].trim()), ...dated, ...number(/\bsets?\b/, Number(sets[1])), ...number(/\breps?\b/, Number(sets[2])), ...(sets[4] && number(/\bweight\b/, Number(sets[4]))) } });
      else if (many) out.push({ app: app.id, table: t.name, values: { [what.name]: cap(many[2]), ...dated, ...number(/\breps?\b/, Number(many[1])) } });
      else if (sport) {
        const length = field(t, "number", /\b(minutes?|mins|duration)\b/);
        const distance = far && field(t, "number", /\b(distance|km|kilomet\w+|miles)\b/);
        const unit = far && (/^k/i.test(far[2]) ? "km" : far[2].toLowerCase());
        const name = [sport[1], far && !distance && `${far[1]} ${unit}`, time && !length && `${time.minutes} min`].filter(Boolean).join(" ");
        out.push({ app: app.id, table: t.name, values: { [what.name]: name, ...dated, ...(length && time && { [length.name]: time.minutes }), ...(distance && { [distance.name]: Number(far![1]) }) } });
      }
    }
  return out;
}

/** Writes it down; what couldn't be is left out. */
export async function logAll(store: MiniAppStore, logs: Log[]): Promise<Added[]> {
  const added: Added[] = [];
  for (const l of logs) {
    const row = await store.handle(l.app, { op: "add", table: l.table, values: l.values }).catch(() => null);
    if (row) added.push({ app: l.app, table: l.table, row: row.id });
  }
  return added;
}
