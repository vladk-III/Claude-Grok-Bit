// The way into widget.ts from Kotlin and Swift, which only pass text. Bundled into the
// phone app by mobile/plugins/with-widget-engine.js.
import { pressWidget, widgetForm, watchesCalendar, widgetReminders, widgetView, type WidgetApp, type WidgetEnv, type WidgetOp, type WidgetPlace } from "./widget";

const apps = new Map<string, WidgetApp>();
const lastText = new Map<string, string>();
/** Reading a big app again for every key would be slow. */
function read(text: string): WidgetApp {
  const id = text.slice(0, 80);
  const had = lastText.get(id) === text && apps.get(id);
  if (had) return had;
  const app = JSON.parse(text) as WidgetApp;
  if (apps.size > 8) (apps.clear(), lastText.clear());
  apps.set(id, app);
  lastText.set(id, text);
  return app;
}
const place = (text: string) => (text ? (JSON.parse(text) as WidgetPlace) : null);
const list = (text: string) => (JSON.parse(text || "[]") as WidgetOp[]).filter((o) => o?.req);

Object.assign(globalThis, {
  crewbitView: (app: string, ops: string, at: string, env: string) => JSON.stringify(widgetView(read(app), list(ops), place(at), JSON.parse(env) as WidgetEnv)),
  /** Nothing in it when there is no such entry. */
  crewbitForm: (app: string, ops: string, at: string, act: string, now: string) => JSON.stringify(widgetForm(read(app), list(ops), place(at), act, Number(now)) ?? {}),
  crewbitReminders: (app: string, ops: string, from: string) => JSON.stringify({ list: widgetReminders(read(app), list(ops), Number(from)), ...(watchesCalendar(read(app)) && { look: true }) }),
  /** {place, ops}, each as text to store as it is. */
  crewbitPress: (app: string, ops: string, at: string, act: string, now: string) => {
    const out = pressWidget(read(app), list(ops), place(at), act, Number(now));
    return JSON.stringify({ place: JSON.stringify(out.place), ops: out.ops.map((o) => ({ key: o.key, text: JSON.stringify(o) })) });
  },
});
