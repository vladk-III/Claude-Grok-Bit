// What the phone's own calendars have.
import * as Calendar from "expo-calendar";
import { Platform } from "react-native";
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

/** Today and the week after; undefined when Crewbit may not look. */
export async function dayEvents(): Promise<DayEvent[] | undefined> {
  if (Platform.OS === "web" || !(await Calendar.getCalendarPermissions()).granted) return undefined;
  const now = new Date();
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const { events } = await eventsIn(day(0), day(8));
  return events
    .map((e): DayEvent => ({ title: (e.title || "(no title)").slice(0, 120), start: startOf(e).getTime(), end: endOf(e).getTime(), ...(e.allDay && { allDay: true }), ...(e.location && { place: e.location.slice(0, 80) }) }))
    // An all-day event of yesterday, seen from west of Greenwich.
    .filter((e) => e.end > day(0).getTime() || e.start >= day(0).getTime())
    .slice(0, 100);
}
