import { zonedToUtc } from "./calendars";

/** Choices for reminders before events and tasks, in minutes. */
export const EVENT_REMINDERS = [5, 10, 15, 30, 60, 120, 1440];
export const TASK_REMINDERS = [15, 30, 60, 180, 1440];

/**
 * When to remind about a task: a task with a time that many minutes before it; a task with only a
 * date at 09:00 on the day (at 09:00 the day before when the reminder is a day or more).
 */
export function taskReminderAt(day: string, time: string | null, minutes: number) {
  if (time) return zonedToUtc(day, time).getTime() - minutes * 60e3;
  return zonedToUtc(day, "09:00").getTime() - (minutes >= 1440 ? 1440 : 0) * 60e3;
}
