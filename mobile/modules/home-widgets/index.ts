import { requireOptionalNativeModule } from "expo";
import type { Reminder, WidgetApp, WidgetOp } from "@crewbit/shared";

interface HomeWidgetsNative {
  /** What the widgets work with: JSON list of {id, name, data}, `data` being a WidgetApp as text. */
  setApps(json: string): void;
  /** Changes made on the home screen that aren't stored yet: JSON list of WidgetOp. */
  taps(): string;
  clearTaps(keys: string[]): void;
  /** iPhone: false when the installed copy came without its widgets or their shared folder. */
  available(): boolean;
  /** Android: asks the home screen to place a widget for this app; false when it can't. */
  pin(app: string): boolean;
  /** iPhone: the reminders to show, soonest first: JSON list of {id, title, text, at}. Android works them out by itself. */
  remind?(json: string): void;
  addListener(event: "onTap", listener: () => void): { remove(): void };
}

// The installed Android and iPhone apps; null in Expo Go and on the web.
const native = requireOptionalNativeModule<HomeWidgetsNative>("HomeWidgets");

export const homeWidgets = native && {
  setApps: (apps: WidgetApp[]) => native.setApps(JSON.stringify(apps.map((a) => ({ id: a.app.id, name: a.app.name, data: JSON.stringify(a) })))),
  taps: () => JSON.parse(native.taps()) as WidgetOp[],
  clearTaps: (keys: string[]) => native.clearTaps(keys),
  available: () => native.available(),
  pin: (app: string) => native.pin(app),
  remind: (list: Reminder[]) => native.remind?.(JSON.stringify(list.map((r) => ({ id: `${r.app}-${r.row}`, title: r.title, text: r.text, at: r.at })))),
  onTap: (listener: () => void) => native.addListener("onTap", listener),
};
