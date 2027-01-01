// What the phone's own calendars have.
import * as Calendar from "expo-calendar";
import { PermissionsAndroid, Platform } from "react-native";
import type { DayEvent } from "@crewbit/shared";

type Event = { startDate: string | Date; endDate: string | Date; allDay: boolean };
/** On Android an all-day event starts and ends at midnight in Greenwich, wherever the phone is. */
const at = (e: Event, d: Date) => (e.allDay && Platform.OS === "android" ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : d);
export const startOf = (e: Event) => at(e, new Date(e.startDate));
export const endOf = (e: Event) => at(e, new Date(e.endDate));

export async function eventsIn(from: Date, to: Date) {
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return { calendars, events: await Calendar.listEvents(calendars, from, to) };
}

/** Whether Thingkin may look in the calendar. Android asks for reading and writing as one, but older installs only have reading. */
export async function calendarGranted(): Promise<boolean> {
  try {
    if (Platform.OS === "android") return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALENDAR);
    return Platform.OS !== "web" && (await Calendar.getCalendarPermissions()).granted;
  } catch {
    return false;
  }
}

/** Puts an event in the calendar the user keeps their own events in. They have seen and allowed it by now. */
export async function addEvent(i: { title: string; start: string; end?: string; place?: string; notes?: string }): Promise<string> {
  if (Platform.OS === "android") {
    const { WRITE_CALENDAR } = PermissionsAndroid.PERMISSIONS;
    if ((await PermissionsAndroid.request(WRITE_CALENDAR)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("The phone doesn't let Thingkin add to the calendar. The user can allow it in the phone's Settings → Apps → Thingkin → Permissions.");
  }
  const allDay = i.start.length <= 10;
  const day = (s: string, on = 0) => {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return Platform.OS === "android" ? new Date(Date.UTC(y, m - 1, d + on)) : new Date(y, m - 1, d + on);
  };
  const startDate = allDay ? day(i.start) : new Date(i.start);
  // An all-day event ends when the next day begins on Android, and on its last day on an iPhone.
  let endDate = allDay ? day(i.end && i.end > i.start ? i.end : i.start, Platform.OS === "android" ? 1 : 0) : new Date(i.end && i.end.length > 10 ? i.end : startDate.getTime() + 3600_000);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) throw new Error(`There is no such day: ${i.start}`);
  if (!allDay && endDate <= startDate) endDate = new Date(startDate.getTime() + 3600_000);
  const own = Platform.OS === "ios" ? Calendar.getDefaultCalendarSync() : await homeCalendar();
  if (!own) throw new Error("There is no calendar on this phone that events can be added to.");
  await own.createEvent({
    title: i.title,
    startDate,
    endDate,
    allDay,
    timeZone: allDay && Platform.OS === "android" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(i.place && { location: i.place }),
    ...(i.notes && { notes: i.notes }),
  });
  return `Added to the calendar "${own.title}".`;
}
/** Android has no default calendar: the first account's main one. */
async function homeCalendar() {
  const all = (await Calendar.getCalendars(Calendar.EntityTypes.EVENT)).filter((c) => c.allowsModifications);
  return all.find((c) => c.isPrimary && c.isVisible !== false) ?? all.find((c) => c.isPrimary) ?? all[0];
}

/** Today and the days after; undefined when Thingkin may not look. */
export async function dayEvents(days = 7): Promise<DayEvent[] | undefined> {
  if (!(await calendarGranted())) return undefined;
  const now = new Date();
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const { events } = await eventsIn(day(0), day(days + 1));
  return events
    .map((e): DayEvent => ({ title: (e.title || "(no title)").slice(0, 120), start: startOf(e).getTime(), end: endOf(e).getTime(), ...(e.allDay && { allDay: true }), ...(e.location && { place: e.location.slice(0, 80) }) }))
    // An all-day event of yesterday, seen from west of Greenwich.
    .filter((e) => e.end > day(0).getTime() || e.start >= day(0).getTime())
    .slice(0, days > 7 ? 1000 : 100);
}
