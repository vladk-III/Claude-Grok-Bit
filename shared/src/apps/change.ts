// Changing an app by asking for it. First: is a message about the app itself, or about
// what is stored in it? Then the plain changes (a field more or less, another name, more
// options), which are read off the words, so any model on any phone gets them right.
import { planningFor, REPEATS, withPlanning } from "./todo";
import { fieldType, makeApp, type AppField, type AppTable, type FieldType, type MiniApp, type Widget } from "./spec";

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const KIND = "(?:app|widget|tracker|list|log|board|calculator|page|site|game|timer)";
const THE = "(?:the|my|this|that|our|your)";
const EDITS = "(?:change|edit|update|modify|adjust|alter|tweak|redesign|redo|improve|extend|expand|customi[sz]e|fix|rework)";
/** The name without "app" or "tracker", in one or many: "Tasks" is also "the task tracker widget". */
const stem = (app: Pick<MiniApp, "name">) => (app.name.toLowerCase().replace(/\b(app|widget|tracker|log|list|board)\b/g, "").replace(/\s+/g, " ").trim() || app.name.toLowerCase()).replace(/s$/, "");
const mention = (app: Pick<MiniApp, "name">) => `${escaped(stem(app))}(?:s|es)?(?:'s)?(?:[\\s-]+(?:home[\\s-]?screen[\\s-]+)?${KIND}){1,3}`;

const named = (app: Pick<MiniApp, "name">) => new RegExp(`${mention(app)}|${escaped(app.name)}`, "iu");
/** "Edit my tasks widget", and nothing about how. */
export const saysNoMore = (wish: string, app: MiniApp) => !/\p{L}/u.test(wish.replace(named(app), " ").replace(new RegExp(`\\b(?:${EDITS}|${THE}|it|app|widget)\\b`, "giu"), " "));
/** The same words without the app's name, or "the widget": those say nothing about which part is meant. */
export const unnamed = (text: string, app: MiniApp) => text.replace(new RegExp(`(?:\\b${THE} )?(?:${mention(app)})`, "giu"), "it").replace(new RegExp(`\\b${THE} (?:app|widget)\\b`, "giu"), "it");
/** Named together with what it is: "the tasks widget", "my task tracker". */
export const mentions = (app: Pick<MiniApp, "name">, lower: string) => stem(app).length > 2 && new RegExp(`(^|[^\\p{L}])${mention(app)}(?=$|[^\\p{L}])`, "u").test(lower);

const ADDS = "(?:add|include|put|insert|append|have|show|display|give (?:it|me))";
const REMOVES = "(?:remove|delete|drop|hide|get rid of|take (?:out|away|off)|lose)";
const PART = "(?:field|column|chart|graph|total|average|option|choice|timer)";
/** What may follow a part's name, so that "add chart review" stays something to do. */
const NEXT = "(?=\\W*$|\\s*[:,.;(“\"]|\\s+(?:for|of|with|that|to|by|called|named|showing|which|where|from|in|on|and|so|like|as|per|under|below|above|before|after|titled|please|too|also|now|again|instead)\\b)";
/** Reminders and repeats come as a set; "add a reminder" is about an entry. */
const PLANNING = /^(?:add|include|enable|turn on|set up|have|give (?:it|me)|show|support|allow) (?:(?:the|some|my) )?(?:(?:reminders|reminder times?|alarms|repeats|repeating|recurring|repetition)(?: (?:tasks|entries|items|options?|fields?))?(?:,? (?:and|or|&) (?:the )?|, )?)+$/i;
const PARTS_ASKED = [
  PLANNING,
  new RegExp(`^${ADDS} (?:in )?(?:an? |the |another |some |more |new |two |three |my )*(?:[\\p{L}\\p{N}/'’-]+,? (?:and )?){0,6}?${PART}s?${NEXT}`, "u"),
  new RegExp(`^(?:add|include|${REMOVES}) (?:an? |the |another )(?:entry |quick )?(?:form|table|section)s?${NEXT}`, "u"),
  new RegExp(`^(?:add|include) (?:the |some |more |new |these |two |three )*(?:following )?(?:fields|columns|options)\\b`, "u"),
  new RegExp(`^add (?:an? |another |the )(?:new )?(?:field|column|option|choice)\\b(?! (?:trip|day|notes?)\\b)`, "u"),
  new RegExp(`^(?:${REMOVES}|${EDITS}|rename|replace|move|make|turn|show|call) (?:the |my |its |all |all the )*(?:[\\p{L}\\p{N}/'’-]+,? (?:and )?){0,4}?${PART}s?${NEXT}`, "u"),
];

/** The message without the app it is about: "in my tasks app, add …", "… to the tasks widget". */
export function withoutMention(text: string, app: Pick<MiniApp, "name">): string {
  const named = `(?:${THE} )?(?:${mention(app)}|${escaped(app.name)}|(?:app|widget)(?= *$|[,:]))`;
  return text
    .replace(new RegExp(`^(?:in|on|for|to|with) ${named}[,:]?\\s+`, "iu"), "")
    .replace(new RegExp(`^${EDITS} ${named}\\s*(?:[:,-]|by|so that it has|so it has|to (?:have|include|show)(?= an? ))\\s*(?:adding|to )?`, "iu"), (m) => (/ (have|include|show|has)\s*$|adding\s*$/i.test(m) ? "add " : ""))
    .replace(new RegExp(`\\s+(?:from|in|on|to|of|for) ${named}(?=\\W*$|[,:])`, "iu"), "")
    .trim();
}

/** Whether a message to this app wants the app itself changed, not an entry. `lower`: without "please" and the like. */
export function wantsDesign(lower: string, app: MiniApp): boolean {
  const it = `(?:${THE} )?(?:${mention(app).replace("|list|log", "")}|(?<=(?:the|my|this|that|our) )(?:app|widget)|${escaped(app.name.toLowerCase())}(?= *:))`;
  const about = withoutMention(lower, app);
  // "Update the tasks widget with milk" is about milk.
  if (new RegExp(`^${EDITS} ${it}(?! with (?!an? )| to add )`, "u").test(lower)) return true;
  if (new RegExp(`^(?:make|turn|have|let|give|set up|rename|set|design|allow|enable) ${it}\\s+(?!that\\b|which\\b)\\S`, "u").test(lower)) return true;
  // "My tasks widget needs a shop field", "(I'd like) the tasks app to show …".
  if (new RegExp(`^${it} (?:should|needs?|must|has to|to (?:have|show|include|let|also|be|use|keep|track|ask)|could (?:use|have|show))\\b`, "u").test(lower)) return true;
  if (new RegExp(`^(?:let|allow|enable) .* (?:in|on|from) ${it}\\W*$`, "u").test(lower)) return true;
  if (/^(?:rename|call) (?:it|this|(?:the|my|this) (?:app|widget))\b/.test(lower) || /^change (?:the|its) (?:name|title|colou?rs?|icon)\b/.test(lower)) return true;
  if (/^(?:rename|replace) /.test(about) && app.tables.some((t) => t.fields.some((f) => about.startsWith(`rename ${f.name} `) || about.startsWith(`rename the ${f.name} `)))) return true;
  const into = about.match(/ (?:to|from|in|under) (?:the |my )?([^,:]+?)(?: (?:field|column|options|choices))?\W*$/)?.[1];
  if (/^(?:add|remove|delete) /.test(about) && into && app.tables.some((t) => t.fields.some((f) => f.type === "choice" && f.name === into))) return true;
  // "Show total time this week".
  const of = about.match(new RegExp(`^${ADDS} (?:an? |the |my )?(?:daily |weekly |monthly )?(?:total|average|sum|chart|graph)s? (?:of |for )?(?:the |my )?(.+)`, "u"))?.[1];
  if (of && app.tables.some((t) => t.fields.some((f) => of.startsWith(f.name)))) return true;
  // "Change priority to numbers from 1 to 5"; "change priority to high" is about an entry.
  const field = about.match(new RegExp(`^(?:${EDITS}|turn|make|switch) (?:the |my )?(.+?)(?: field| column)?(?: ${"(?:in|on|of) .+?"})? (?:to|into|a|an) (?:be )?(?:an? )?(?:numbers?|text|dates?|money|yes/no|check ?box|choices?|options|scale|drop-?down|list of)\\b`, "u"))?.[1];
  if (field && app.tables.some((t) => t.fields.some((f) => f.name === field))) return true;
  return PARTS_ASKED.some((re) => re.test(about));
}

/** Which app "the widget" is: the one this chat is about, the only one, or, when several could be meant, "which". */
export function appMeant(lower: string, apps: MiniApp[], recent?: MiniApp): MiniApp | "which" | undefined {
  const named = apps.find((a) => mentions(a, lower));
  if (named) return named;
  if (recent) return recent;
  if (!new RegExp(`\\b${THE} (?:home[\\s-]?screen )?widget\\b`).test(lower)) return undefined;
  return apps.length > 1 ? "which" : apps[0];
}

// ---- plain changes, without a model --------------------------------------------------------

/** What a field holds, going by its name. */
export function typeFor(name: string): FieldType {
  if (/^(repeats?|repetition|recurrence|recurring|repeating)$/.test(name)) return "choice";
  if (/\b(reminders?|remind(er)? (at|time)|alarm|time of day|clock|(start|end|due|appointment|meeting) time)\b/.test(name)) return "time";
  if (/\b(notes?|comments?|description|details|journal|thoughts|instructions)\b/.test(name)) return "long";
  if (/\b(date|day|due|deadline|when|birthday|start|end|appointment|expir\w*|until)\b/.test(name)) return "date";
  if (/\b(price|cost|amount|budget|fee|spent|paid amount|salary|income|expense|total)\b/.test(name)) return "money";
  if (/\b(done|completed?|finished|paid|bought|urgent|important|favou?rite|active|packed|sent|checked)\b/.test(name)) return "yesno";
  if (/\b(number|time|minutes|hours|duration|quantity|qty|count|how many|sets|reps|weight|distance|miles|km|steps|calories|age|score|rating|pages|height|size|percent\w*)\b/.test(name)) return "number";
  return "text";
}

const TYPES = "(?:time of day|long text|text|numbers?|money|dates?|yes/no|yes or no|checkbox|check ?box|tick ?box|choice|drop-?down|multiple choice|notes?)";
const typeSaid = (s: string): FieldType | null => (/^yes or no$|box$/.test(s) ? "yesno" : /^multiple choice$/.test(s) ? "choice" : /^notes?$/.test(s) ? null : fieldType(s));
const items = (s: string) => s.split(/\s*,\s*(?:and |or )?|\s+(?:and|or|&)\s+|\s*\/\s*/i).map((x) => x.replace(/^["“'‘]|["”'’.]$/g, "").trim()).filter(Boolean);
const bare = (s: string) => s.replace(/^(?:the|a|an|my|our|its|which|what|some|new|another|also|both)\s+/i, "").trim();
const CHOICES = /\s*(?::|\(|,?\s+with (?:the |these )?(?:options?|choices|values)?:?|,?\s+(?:options?|choices|either|it can be|that can be|which is|being)(?: are)?:?)\s*([^()]+?)\)?$/i;

function newFields(what: string): AppField[] | null {
  let text = what.trim();
  let type: FieldType | null = null;
  let options: string[] | undefined;
  const given = text.match(CHOICES);
  // "fields: shop, aisle" lists names; "size field: S, M, L" lists options.
  if (given && !/^(?:the |these )?(?:following )?(?:fields|columns)\s*:/i.test(text) && items(given[1]).length > 1 && given.index! > 0) {
    options = items(given[1]).map((o) => o.charAt(0).toUpperCase() + o.slice(1));
    text = text.slice(0, given.index).trim();
  }
  const a = text.match(new RegExp(`^(?:(?:the|these|following|new|an?|another|more|some|two|three) )*(?:(${TYPES}) )?(?:fields?|columns?)\\s*(?::|(?:for|called|named|to (?:enter|track|keep|store|log|record|put in|write)|where i can (?:enter|put|write|add))\\b)?\\s*(.+)$`, "i"));
  const b = text.match(/^(.+?)\s+(?:as (?:an? )?)?(?:fields?|columns?)(?: too| as well| please)?$/i);
  let names: string;
  if (a) [type, names] = [a[1] ? typeSaid(a[1].toLowerCase()) : null, a[2]];
  else if (b) {
    names = b[1];
    const lead = names.match(new RegExp(`^(?:(?:the|new|an?|another) )*(${TYPES})\\s+(.+)$`, "i"));
    if (lead && typeSaid(lead[1].toLowerCase())) [type, names] = [typeSaid(lead[1].toLowerCase()), lead[2]];
  } else return null;
  if (options && items(names).length === 1) type = "choice";
  if (type === "choice" && !options) return null;
  const out: AppField[] = [];
  for (const raw of items(names)) {
    const own = raw.match(new RegExp(`^(.+?)\\s*\\((${TYPES})\\)$`, "i"));
    const name = bare(own ? own[1] : raw).toLowerCase();
    // More than a few words is an explanation, for the model to read.
    if (!name || name.split(" ").length > 3 || /[^\p{L}\p{N} '’-]/u.test(name) || /\b(field|column|that|when|so|i|it|chart|total|button)\b/.test(name)) return null;
    const kind = (own && typeSaid(own[2].toLowerCase())) || type || typeFor(name);
    out.push(kind === "choice" ? { name, type: "choice", options: options ?? REPEATS } : { name, type: kind });
  }
  return out.length ? out : null;
}

const findField = (app: MiniApp, said: string) => {
  const name = bare(said.toLowerCase().replace(/\s+(?:fields?|columns?)$/, ""));
  for (const t of app.tables) {
    const f = t.fields.find((x) => x.name === name) ?? t.fields.find((x) => x.name.replace(/s$/, "") === name.replace(/s$/, ""));
    if (f) return { t, f };
  }
  return null;
};
/** The app with one field another way, and everything shown of it with it. */
const withField = (app: MiniApp, t: AppTable, f: AppField, to: AppField | null): MiniApp => ({
  ...app,
  tables: app.tables.map((x) => (x === t ? { ...t, fields: t.fields.flatMap((y) => (y === f ? (to ? [to] : []) : [y])) } : x)),
  widgets: app.widgets.flatMap((w): Widget[] => {
    if (!("table" in w) || w.table !== t.name) return [w];
    const uses = ("field" in w && w.field === f.name) || (w.kind === "chart" && w.by === f.name);
    if (!uses) return [w];
    if (!to) return [];
    return [{ ...w, ...("field" in w && w.field === f.name && { field: to.name }), ...(w.kind === "chart" && w.by === f.name && { by: to.name }) } as Widget];
  }),
});

function step(app: MiniApp, said: string): MiniApp | null {
  const text = said.replace(/(?:,? (?:please|thanks|thank you))?[.!?\s]+$/i, "").replace(/^(?:and|also|then|please)\s+/i, "").trim();
  let m = text.match(/^(?:rename|call) (?:it|this|(?:the|my|this) (?:\S+ ){0,3}?(?:app|widget))(?: to| as| into)? (.+)$/i) ?? text.match(/^change (?:the|its) (?:name|title)(?: of (?:it|the app|the widget))? to (.+)$/i);
  if (m) return { ...app, name: m[1].replace(/^["“]|["”]$/g, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase()) };

  m = text.match(/^(?:rename|change|call) (.+?)(?:'s name| name)? (?:to|into|as) (.+)$/i);
  if (m) {
    const hit = findField(app, m[1]);
    const to = bare(m[2].toLowerCase().replace(/^["“]|["”]$/g, "").replace(/\s+(?:field|column)$/, ""));
    if (!hit || !to || to.split(" ").length > 3 || new RegExp(`^${TYPES}$`, "i").test(to) || findField(app, to)?.f === hit.f) return null;
    return hit.t.fields.some((f) => f.name === to) ? null : withField(app, hit.t, hit.f, { ...hit.f, name: to });
  }

  m = text.match(new RegExp(`^${REMOVES} (.+)$`, "i"));
  if (m) {
    const option = m[1].match(/^(?:the )?(?:options? |choices? )?(.+?)(?: (?:option|choice)s?)?(?: (?:from|in|of|under) (.+?)(?: options| choices)?)?$/i);
    if (option) {
      for (const t of app.tables)
        for (const f of t.fields) {
          if (f.type !== "choice" || (option[2] && findField(app, option[2])?.f !== f)) continue;
          const gone = items(option[1]).map((x) => bare(x).toLowerCase());
          if (!gone.every((x) => f.options!.some((o) => o.toLowerCase() === x))) continue;
          const left = f.options!.filter((o) => !gone.includes(o.toLowerCase()));
          return left.length < 2 ? null : withField(app, t, f, { ...f, options: left });
        }
    }
    let next = app;
    for (const name of items(m[1])) {
      const hit = findField(next, name);
      if (!hit || hit.t.fields.length < 2) return null;
      next = withField(next, hit.t, hit.f, null);
    }
    return next;
  }

  m = text.match(/^(?:add|include|put in|insert|append|have|it (?:needs|should have)|give it|show) (.+)$/i);
  if (!m) return null;
  const more = m[1].match(/^(?:an? |another |the )?(?:new )?(?:options? |choices? )?(.+?)(?: as (?:an? )?(?:option|choice)s?)? (?:to|for|in|under) (?:the )?(.+?)(?: options| choices)?$/i);
  const into = more && findField(app, more[2]);
  if (into && into.f.type === "choice") {
    const add = items(more[1]).map((x) => x.replace(/ (?:option|choice)$/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase())).filter((x) => !into.f.options!.some((o) => o.toLowerCase() === x.toLowerCase()));
    return add.length && add.every((x) => x.length <= 30) ? withField(app, into.t, into.f, { ...into.f, options: [...into.f.options!, ...add] }) : null;
  }
  let what = m[1];
  let t = app.tables[0];
  for (const x of app.tables) {
    const cut = what.replace(new RegExp(`\\s+(?:to|in|on|for) (?:the |my |each |every )?${escaped(x.name.replace(/s$/, ""))}s?(?: table| list)?$`, "i"), "");
    if (cut !== what) [what, t] = [cut, x];
  }
  const fields = newFields(what);
  if (!fields || !t) return null;
  const fresh = fields.filter((f) => !t.fields.some((x) => x.name === f.name));
  if (fresh.length === 0) return null;
  return { ...app, tables: app.tables.map((x) => (x === t ? { ...x, fields: [...x.fields, ...fresh] } : x)) };
}

/** Does the change if the words say exactly what it is; null leaves it to the model. */
export function plainChange(request: string, app: MiniApp): MiniApp | null {
  if (app.tables.length === 0 && !/^(?:rename|call)\b/i.test(request)) return null;
  const about = withoutMention(request.replace(/\s+/g, " ").trim(), app);
  if (PLANNING.test(about.replace(/[.!\s]+$/, ""))) {
    if (planningFor(app)) return withPlanning(app);
  }
  const steps = about.split(/\s*(?:[;.,]|\band\b|\bthen\b)\s*(?:and |then |also )*(?=(?:add|remove|delete|rename|drop|hide|get rid of|call)\b)/i).filter(Boolean);
  let next: MiniApp | null = app;
  for (const s of steps) if (!(next = step(next, s))) return null;
  if (next === app) return null;
  return makeApp({ ...next, widgets: next.widgets as unknown as Record<string, unknown>[] }, app).app;
}
